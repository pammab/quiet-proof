// Headless smoke check: serves web/, opens each page with ?mock=1, records console errors, takes screenshots.
//
//   node tools/smoke.mjs [--out <dir>] [--pages index.html,verify.html] [--url http://localhost:8765]
//                        [--query mockfail=invoice] [--mock unavailable|0]   (0 = real AI layer)  [--width 390]
//                        [--theme light|dark]   (emulates the system colour scheme)
//                        [--offline 1]   (load once online, let the service worker save the app, then go offline and reload)
//
// Pages may expose `window.__smokeScreens = [{ name, show: async () => {} }, ...]`; each screen is shown and
// captured in turn. Pages may also set `window.__smokeReady = true` when they finished loading (waited for up to 5 s).
// Writes <out>/smoke.json and <out>/<page>[-<screen>].png. Exit code 1 if any page has console or page errors.
import { createServer } from "node:http";
import { readFile, mkdir, writeFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, extname, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = await import("playwright").catch(() => import("/opt/npm-tools/node_modules/playwright/index.mjs"));

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1]]);
  return acc;
}, []));
const root = fileURLToPath(new URL("../web/", import.meta.url));
const out = args.out || "smoke-out";
const defaultPages = ["index.html", "verify.html", "confirm.html", "request.html", "capture.html", "review.html", "dev/mock-check.html"];
const pages = (args.pages ? args.pages.split(",") : defaultPages).filter((p) => args.url || existsSync(join(root, p)));
const extraQuery = args.query || "";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".csv": "text/csv",
  ".webmanifest": "application/manifest+json", ".wasm": "application/wasm", ".pdf": "application/pdf" };

let server, base = args.url;
if (!base) {
  server = createServer(async (req, res) => {
    try {
      let p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "");
      if (p.includes("..")) throw new Error("bad path");
      let file = join(root, p || "index.html");
      if ((await stat(file)).isDirectory()) file = join(file, "index.html");
      res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
      res.end(await readFile(file));
    } catch { res.writeHead(404); res.end("not found"); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const results = [];
for (const page of pages) {
  const ctx = await browser.newContext({ viewport: { width: Number(args.width || 1280), height: 860 }, deviceScaleFactor: 1, colorScheme: args.theme === "dark" ? "dark" : "light" });
  const tab = await ctx.newPage();
  // Pages can tell they run under this check (the app hides its one-time passkey nudge except on its own screen).
  await tab.addInitScript(() => { window.__smoke = true; });
  const errors = [], warnings = [];
  // With --mock 0 in a sandbox the blocked CDN request is expected: keep it as a warning, not an error.
  const expectedNetErr = (t) => (args.mock === "0" || args.offline) && /Failed to load resource: net::ERR_(TUNNEL|NAME|INTERNET|CONNECTION|PROXY)/.test(t);
  tab.on("console", (m) => { if (m.type() === "error" && !expectedNetErr(m.text())) errors.push(m.text());
    else if (m.type() === "error") warnings.push(m.text()); else if (m.type() === "warning") warnings.push(m.text()); });
  tab.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  // Files a page offers as a download (the viewer's "Save as PDF") are kept next to the screenshots.
  tab.on("download", (d) => { d.saveAs(join(out, d.suggestedFilename())).catch((e) => warnings.push("download: " + e.message)); });
  const url = `${base}/${page}?mock=${args.mock ?? "1"}${extraQuery ? "&" + extraQuery : ""}`;
  const shots = [];
  try {
    await tab.goto(url, { waitUntil: "load", timeout: 20000 });
    await tab.waitForFunction(() => window.__smokeReady === true, null, { timeout: 5000 })
      .catch(() => warnings.push("page never set window.__smokeReady"));
    if (args.offline) {
      // Pages that do not register the service worker (dev pages) are checked online only.
      const controlled = await tab.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 5000 }).then(() => true, () => false);
      if (!controlled) warnings.push("no service worker controls the page (checked online only)");
      // Fetch the test helpers once while online, so the service worker has them too.
      if (controlled) await tab.evaluate(() => Promise.all(["dev/sample-files.js", "dev/sample-work.js"]
        .map((u) => import(new URL(u, navigator.serviceWorker.controller.scriptURL).href).catch(() => null))));
      if (controlled) await ctx.setOffline(true);
      if (controlled) await tab.reload({ waitUntil: "load", timeout: 20000 });
      if (controlled) await tab.waitForFunction(() => window.__smokeReady === true, null, { timeout: 8000 })
        .catch(() => errors.push("offline: page never became ready"));
      if (controlled && !(await tab.evaluate(() => navigator.onLine === false))) warnings.push("offline: navigator.onLine is still true");
    }
    const slug = page.replace(/\.html$/, "").replace(/\//g, "_");
    const text = (await tab.evaluate(() => document.body?.innerText || "")).trim();
    if (!text) errors.push("page is blank");
    await tab.screenshot({ path: join(out, `${slug}.png`), fullPage: true });
    shots.push(`${slug}.png`);
    const screens = await tab.evaluate(() => (window.__smokeScreens || []).map((s) => s.name));
    for (let i = 0; i < screens.length; i++) {
      await tab.evaluate(async (i) => { await window.__smokeScreens[i].show(); }, i);
      await tab.waitForTimeout(400);
      // A screen may reload the page (the app's "Reset demo"): wait until the new page is ready before the screenshot.
      await tab.waitForLoadState("load").catch(() => {});
      await tab.waitForFunction(() => window.__smokeReady === true, null, { timeout: 8000 }).catch(() => {});
      const name = `${slug}-${screens[i].replace(/[^a-z0-9-]+/gi, "-").toLowerCase()}.png`;
      const fullPage = !(await tab.evaluate(() => !!window.__smokeViewportShot).catch(() => false));
      await tab.screenshot({ path: join(out, name), fullPage });
      shots.push(name);
    }
  } catch (e) {
    errors.push("smoke: " + e.message);
  }
  results.push({ page, url, errors, warnings, screenshots: shots });
  console.log(`${errors.length ? "✗" : "✓"} ${page}  errors: ${errors.length}  screenshots: ${shots.length}`);
  errors.forEach((e) => console.log("    " + e));
  await ctx.close();
}
await browser.close();
server?.close();
await writeFile(join(out, "smoke.json"), JSON.stringify(results, null, 2));
if (!results.length) console.log("No pages found to check.");
process.exit(results.some((r) => r.errors.length) ? 1 : 0);
