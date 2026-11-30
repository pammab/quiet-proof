// Guided demo for screen recordings (?tour=1). Loaded by app.js only when the URL asks for it, so normal visits never
// run this file. The presenter presses → (or PageDown, Space) to run the next scene and ← to run the previous one again;
// H shows a small presenter HUD, C a caption bar. Each scene drives the app's own buttons, with gentle scrolling and short
// pauses, so the recording looks like a person using it. Works with real Gemini Nano and with ?mock=1.
//   ?tour=1&fresh=1     Reset demo first (keeps language and theme), then reload into ?tour=1.
//   ?tour=1&tourauto=1  Run every scene in a row with short pauses (a dry run; also used by the smoke check).
//   ?tour=1&cursor=0    No fake cursor dot.
// Presenter-only text here stays English (it is never shown to the person using the app).
import { logo } from "./icons.js";
import { t, useLang, currentLang } from "./i18n/i18n.js";
import { docsList } from "./views/documents.js";

const params = new URLSearchParams(location.search);
const AUTO = params.get("tourauto") === "1";
const FAST = AUTO || !!window.__smoke; // short pauses for the automated runs
const SPEED = FAST ? 0.12 : 1;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (s, root = document) => root.querySelector(s);

class Abort extends Error {}

// ---------- look ----------
const CSS = `
html.tour-locked, html.tour-locked body { overflow: hidden; height: 100%; }
.tour-pop { position: fixed; inset: auto; margin: 0; padding: 0; border: 0; background: transparent; overflow: visible; color: inherit; }
.tour-hud { left: 16px; bottom: 16px; padding: 8px 12px; border-radius: var(--r-m, 12px); background: var(--inverse-surface); color: var(--inverse-on-surface);
  font: 500 12px/16px var(--font, system-ui); box-shadow: var(--shadow-2); opacity: .92; pointer-events: none; }
.tour-hud b { display: block; font-size: 13px; }
.tour-hud span { opacity: .8; }
.tour-cap { left: 50%; bottom: 28px; transform: translateX(-50%); padding: 10px 22px; border-radius: var(--r-full, 999px);
  background: color-mix(in srgb, var(--inverse-surface) 88%, transparent); color: var(--inverse-on-surface);
  font: 500 18px/24px var(--font, system-ui); box-shadow: var(--shadow-2); pointer-events: none; white-space: nowrap; }
.tour-cursor { left: 0; top: 0; width: 22px; height: 22px; border-radius: 50%; pointer-events: none;
  background: color-mix(in srgb, var(--primary) 45%, transparent); border: 2px solid var(--surface, #fff);
  box-shadow: 0 1px 6px rgba(0,0,0,.35); transform: translate(var(--x, 50vw), var(--y, 50vh)) translate(-50%, -50%); }
.tour-cursor.move { transition: transform .65s cubic-bezier(.4, 0, .2, 1); }
.tour-cursor.press { animation: tour-press .35s ease-out; }
@keyframes tour-press { 50% { box-shadow: 0 0 0 10px color-mix(in srgb, var(--primary) 25%, transparent); } }
.tour-ring { outline: 3px solid var(--primary); outline-offset: 4px; border-radius: var(--r-full, 999px); }
.trust-live.tour-ring { border-radius: var(--r-m, 12px); }
@media (prefers-reduced-motion: no-preference) {
  .tour-ring { animation: tour-ring 1.2s ease-in-out infinite; }
  @keyframes tour-ring { 0%, 100% { outline-color: color-mix(in srgb, var(--primary) 35%, transparent); outline-offset: 2px; }
    50% { outline-color: var(--primary); outline-offset: 6px; } }
}
dialog.tour-land { width: min(960px, calc(100% - 48px)); height: calc(100% - 32px); max-height: none; padding: 0; border: 0;
  border-radius: var(--r-l, 16px); background: var(--surface); box-shadow: var(--shadow-2); overflow: hidden; }
dialog.tour-land[open] { display: flex; flex-direction: column; }
dialog.tour-land::backdrop { background: var(--scrim); }
.tour-land-bar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 10px 8px 16px;
  background: var(--surface-container); border-bottom: 1px solid var(--outline-variant); }
.tour-land iframe { flex: 1; width: 100%; border: 0; display: block; background: var(--surface); }
.tour-land-close { width: 32px; height: 32px; border-radius: 50%; border: 0; cursor: pointer;
  background: var(--surface-high); color: var(--on-surface); font-size: 18px; line-height: 32px; }
.tour-land-tag { padding: 4px 10px; border-radius: var(--r-full, 999px);
  background: var(--secondary-container); color: var(--on-secondary-container); font: 500 13px/16px var(--font, system-ui); }
dialog.tour-end { width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0;
  background: var(--surface); color: var(--on-surface); }
dialog.tour-end::backdrop { background: var(--surface); }
.tour-end-in { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; text-align: center; padding: 24px;
  background: radial-gradient(60% 50% at 50% 42%, color-mix(in srgb, var(--primary-container) 70%, transparent), transparent 70%); }
.tour-end-in .logo { width: 160px; height: 160px; filter: drop-shadow(0 6px 18px color-mix(in srgb, var(--primary) 30%, transparent)); }
.tour-end-in h1 { margin: 8px 0 0; font: 600 56px/64px var(--font, system-ui); letter-spacing: -.5px; color: var(--on-surface); }
.tour-end-in p { margin: 0; max-width: 720px; font: 400 22px/32px var(--font, system-ui); color: var(--on-surface-variant); }
@media (prefers-reduced-motion: no-preference) {
  dialog.tour-end[open] .tour-end-in > * { animation: tour-rise .8s cubic-bezier(.2, 0, 0, 1) both; }
  dialog.tour-end[open] .tour-end-in > :nth-child(2) { animation-delay: .15s; }
  dialog.tour-end[open] .tour-end-in > :nth-child(3) { animation-delay: .3s; }
  @keyframes tour-rise { from { opacity: 0; transform: translateY(12px); } }
}`;

const SCENES = [
  ["Welcome", welcome], ["Private AI", privateAI], ["Documents", documents], ["Passport", passport],
  ["Cover letter", coverLetter], ["Money & Work", moneyWork], ["Phone & language", phoneLang], ["Privacy log", privacyLog],
];

let app = null; // { ctx, show, openLog, repaintAll } from app.js
let at = 0; // the last scene started (0: none yet)
let token = null; // the running scene's token ({ dead }); null when idle
let running = null; // its promise
let hud, cap, cursor, startLang = "en";
const ui = { hud: false, cap: false };

// ---------- helpers (one set per scene run: an aborted scene stops at its next await) ----------
function helpers(tk) {
  const live = () => { if (tk.dead) throw new Abort(); };
  const wait = async (ms) => { await sleep(ms * SPEED); live(); };
  /** Polls fn() until it returns something truthy, or the timeout (ms, real time) passes: then returns null. */
  const until = async (fn, timeout = 10000, every = 150) => {
    const end = Date.now() + timeout;
    for (;;) { live(); let v = null; try { v = fn(); } catch { v = null; } if (v) return v; if (Date.now() > end) return null; await sleep(every); }
  };
  const tween = (ms, step) => new Promise((r) => {
    ms *= SPEED;
    if (reduced() || ms < 16) { step(1); return r(); }
    const t0 = performance.now();
    const f = (now) => { if (tk.dead) return r(); const p = Math.min(1, (now - t0) / ms); step(p < .5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2); if (p < 1) requestAnimationFrame(f); else r(); };
    requestAnimationFrame(f);
  }).then(live);
  /** Scroll a window to y, slowly (ms). */
  const scrollY = (y, ms = 1200, win = window) => {
    const se = win.document.scrollingElement, from = win.scrollY;
    const to = Math.max(0, Math.min(y, se.scrollHeight - win.innerHeight));
    if (Math.abs(to - from) < 2) return wait(0);
    return tween(Math.min(4000, Math.max(ms, Math.abs(to - from) * 0.9)), (e) => win.scrollTo({ top: from + (to - from) * e, behavior: "instant" }));
  };
  /** Scroll the page (or a frame's page) so `el` is near the top (under the app bar) or centred. */
  const scrollTo = (el, { block = "start", ms = 1200, offset = 88, win = window } = {}) => {
    if (!el) return wait(0);
    const r = el.getBoundingClientRect();
    const y = win.scrollY + r.top - (block === "center" ? Math.max(offset, (win.innerHeight - r.height) / 2) : offset);
    return scrollY(y, ms, win);
  };
  /** Scroll an element's own content (a dialog) to `top`. */
  const scrollBox = (box, top, ms = 2500) => {
    const from = box.scrollTop, to = Math.max(0, Math.min(top, box.scrollHeight - box.clientHeight));
    return tween(ms, (e) => { box.scrollTop = from + (to - from) * e; });
  };
  /** The fake cursor glides to `el` (in a frame too: pass the iframe). */
  const point = async (el, frame = null) => {
    if (!cursor || !el) return;
    const r = el.getBoundingClientRect(), f = frame?.getBoundingClientRect() || { left: 0, top: 0 };
    raise();
    cursor.hidden = false;
    cursor.classList.toggle("move", !reduced());
    cursor.style.setProperty("--x", `${Math.round(f.left + r.left + Math.min(r.width / 2, 60))}px`);
    cursor.style.setProperty("--y", `${Math.round(f.top + r.top + r.height / 2)}px`);
    await wait(reduced() ? 120 : 700);
  };
  const click = async (el, frame = null) => {
    if (!el) return false;
    await point(el, frame);
    if (cursor && !reduced()) { cursor.classList.remove("press"); void cursor.offsetWidth; cursor.classList.add("press"); }
    await wait(180);
    el.click();
    return true;
  };
  const type = async (input, text) => {
    await click(input);
    input.focus({ preventScroll: true });
    input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true }));
    for (const ch of text) { await wait(140); input.value += ch; input.dispatchEvent(new Event("input", { bubbles: true })); }
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const ring = async (el, ms = 3000) => {
    if (!el) return;
    el.classList.add("tour-ring");
    try { await wait(ms); } finally { el.classList.remove("tour-ring"); }
  };
  /** Show a route from the top (re-rendered even when it is already open, so a scene starts the same way each time). */
  const go = async (route) => {
    app.ctx.go(route); app.show();
    window.scrollTo({ top: 0, behavior: "instant" });
    $("#main")?.focus({ preventScroll: true });
    await wait(300);
  };
  return { live, wait, until, scrollY, scrollTo, scrollBox, point, click, type, ring, go };
}

// ---------- scenes ----------
async function welcome(h) {
  await h.go("trust");
  await h.wait(1800);
  await h.scrollTo($(".wl-tiles"), { block: "center", ms: 2600 });
  await h.wait(2500);
}

async function privateAI(h) {
  if (location.hash !== "#trust") await h.go("trust");
  await h.scrollY(0, 1200);
  await h.point($("#ai-pill"));
  await h.ring($("#ai-pill"), 3000);
  // The offline line: the presenter switches off Wi-Fi now, and the app's own line and banner change by themselves.
  await h.scrollTo($("#trust-net"), { block: "center", ms: 1800 });
  await h.ring($("#trust-net .trust-live") || $("#trust-net"), 3000);
}

async function documents(h) {
  await h.go("documents");
  await h.until(() => $("#demo-docs"), 5000);
  // Like the passport's sample button: ask Chrome to get private AI ready if it is not yet (a key press is a user gesture).
  if (!["ready", "downloading", "unavailable"].includes(app.ctx.device.state)) app.ctx.ai.prepareDeviceModel?.().catch(() => {});
  if (!docsList().length) {
    // The documents card's own sample button (same code path as a person clicking it).
    await h.scrollTo($("#demo-docs"), { block: "center", ms: 900 });
    await h.click($("#demo-docs"));
  }
  const card = await h.until(() => (docsList().length && $("#docs-card:not([hidden]) li.doc")) && $("#docs-card"), 20000);
  if (card) {
    await h.wait(600);
    await h.scrollTo(card, { ms: 1400 });
    // Gently down the list while items turn green, then back to its top.
    const list = $("#docs");
    if (list) {
      const r = list.getBoundingClientRect();
      await h.scrollY(window.scrollY + r.bottom - window.innerHeight + 80, 9000);
      await h.wait(800);
    }
  }
  const busy = () => docsList().some((d) => d.status === "reading" || d.status === "waiting");
  await h.until(() => !busy(), 120000, 400); // timeout: continue anyway
  await h.wait(600);
  const checks = await h.until(() => $("#checks-card:not([hidden])"), 20000);
  if (!checks) return;
  await h.scrollTo(checks, { ms: 1800 });
  await h.wait(1200);
  const tip = $("#checks-card .lvl-btn");
  if (tip) {
    await h.scrollTo(tip, { block: "center", ms: 900 });
    await h.click(tip);
    await h.wait(3000);
    if (tip.closest(".itip")?.classList.contains("open")) tip.click();
  }
  await h.wait(500);
}

let landlord = null;
async function passport(h) {
  closeLandlord();
  await h.go("passport");
  const card = await h.until(() => $("#pp-card:not([hidden])"), 20000);
  if (!card) return; // no passport yet (no documents): nothing to sign
  await h.wait(600);
  await h.scrollTo($("#pp-strict-left") || card, { ms: 1600 });
  await h.ring($("#pp-strict-left"), 2600);
  const range = $("#pp-mode-average-range");
  if (range) {
    await h.scrollTo(range.closest("tr") || range, { block: "center", ms: 1200 });
    await h.click(range.closest("label") || range);
    await h.wait(900);
  }
  const rent = $("#pp-rent");
  if (rent) {
    await h.scrollTo(rent, { block: "center", ms: 1000 });
    await h.type(rent, "1500");
    await h.wait(900);
  }
  const create = $("#pp-create");
  if (!create) return;
  await h.scrollTo(create, { block: "center", ms: 1400 });
  const before = $("#pp-link-text")?.value || "";
  await h.click(create);
  const link = await h.until(() => { const v = $("#pp-link-text")?.value; return v && v !== before ? v : null; }, 30000);
  if (!link) return;
  await h.scrollTo($("#pp-result .pp-share"), { block: "center", ms: 1000 });
  await h.wait(1500);
  // The landlord's view, inside the app: verify.html with the new link, in an overlay.
  landlord = document.createElement("dialog");
  landlord.className = "tour-land";
  landlord.setAttribute("aria-label", "What the landlord sees");
  landlord.innerHTML = `<div class="tour-land-bar"><span class="tour-land-tag">What the landlord sees</span><button class="tour-land-close" type="button" aria-label="Close">×</button></div><iframe title="What the landlord sees"></iframe>`;
  document.body.append(landlord);
  landlord.querySelector(".tour-land-close").onclick = closeLandlord;
  landlord.addEventListener("close", () => { landlord?.remove(); landlord = null; lockPage(!!endCard); });
  const frame = landlord.querySelector("iframe");
  frame.src = link;
  landlord.showModal();
  lockPage(true);
  raise();
  const doc = () => frame.contentDocument;
  const btn = await h.until(() => doc()?.querySelector(".fact .itip-btn"), 20000);
  if (!btn) return;
  await h.wait(1500);
  const win = frame.contentWindow;
  const fact = btn.closest(".fact");
  await h.scrollTo(fact, { block: "center", ms: 2200, win, offset: 24 });
  await h.wait(600);
  await h.click(btn, frame);
  await h.wait(3000);
  if (btn.closest(".itip")?.classList.contains("open")) btn.click();
  await h.wait(400);
}
function closeLandlord() { if (landlord?.open) landlord.close(); landlord?.remove(); landlord = null; lockPage(!!endCard); }
/** No page scroll behind a full overlay (and a page-sized screenshot shows the overlay, not the page under it). */
function lockPage(on) { document.documentElement.classList.toggle("tour-locked", on); window.__smokeViewportShot = on; }

async function coverLetter(h) {
  closeLandlord();
  if (location.hash !== "#passport") await h.go("passport");
  const write = await h.until(() => $("#cl-write"), 20000);
  if (!write) return;
  await h.wait(500);
  await h.scrollTo($("#cl-card"), { ms: 1600 });
  await h.wait(800);
  await h.click(write);
  const rc = await h.until(() => $("dialog.receipt[open] #rc-approve") && $("dialog.receipt[open]"), 10000);
  if (!rc) return;
  raise();
  await h.wait(1500);
  await h.scrollBox(rc, rc.scrollHeight, 4500);
  await h.wait(1200);
  await h.click(rc.querySelector("#rc-approve"));
  const result = await h.until(() => $("#cl-out .cl-result") || $("#cl-out .state-msg"), 60000, 300);
  if (!result) return;
  await h.wait(600);
  await h.scrollTo($("#cl-out"), { ms: 1600 });
  await h.wait(800);
  const badge = $("#cl-out .badge");
  if (badge) { await h.point(badge); await h.ring(badge, 2500); }
}

async function moneyWork(h) {
  await h.go("extras");
  await h.wait(1200);
  await h.scrollY(260, 1600);
  await h.wait(1600);
  await h.go("money-taxes");
  await h.wait(1200);
  await h.scrollY(220, 1400);
  await h.wait(1600);
  await h.go("money-accountant");
  const room = await h.until(() => $("#rr-card"), 8000);
  await h.wait(900);
  await h.scrollTo(room, { ms: 1800 });
  await h.wait(2200);
  await h.go("clients");
  await h.wait(1200);
  await h.scrollY(200, 1400);
  await h.wait(1600);
  await h.go("invoices");
  await h.wait(1200);
  await h.scrollY(200, 1400);
  await h.wait(1600);
}

async function phoneLang(h) {
  await h.go("documents");
  const add = await h.until(() => $("#phone-add"), 5000);
  if (add) {
    await h.scrollTo(add, { block: "center", ms: 1000 });
    await h.click(add);
    const dlg = await h.until(() => $("dialog.phone-dlg .pc-qr svg") && $("dialog.phone-dlg"), 15000);
    raise();
    await h.wait(4000);
    const close = (dlg || $("dialog.phone-dlg"))?.querySelector("#pc-close");
    if (close) await h.click(close);
    await h.wait(600);
  }
  // Português without reloading, the way the language checks do it; then back.
  const other = startLang === "pt" ? "en" : "pt";
  await useLang(other); app.repaintAll();
  await h.go("passport");
  await h.until(() => $("#pp-card:not([hidden])"), 8000);
  window.__tourSawLang = { lang: currentLang(), title: $(".view-title")?.textContent || "" };
  await h.wait(3000);
  await useLang(startLang); app.repaintAll();
  await h.go("passport");
  await h.wait(1000);
}

let endCard = null;
async function privacyLog(h) {
  closeEnd();
  await h.point($("#log-btn"));
  await h.wait(200);
  app.openLog(true);
  await h.wait(4000);
  await h.point($("#drawer-close"));
  app.openLog(false);
  await h.wait(700);
  endCard = document.createElement("dialog");
  endCard.className = "tour-end";
  endCard.setAttribute("aria-label", "Quiet Proof");
  endCard.innerHTML = `<div class="tour-end-in">${logo(160)}<h1>Quiet Proof</h1><p>${t("Prove your income and portfolio. Organize your work and money. Keep it private.")}</p></div>`;
  document.body.append(endCard);
  endCard.addEventListener("close", () => { endCard?.remove(); endCard = null; lockPage(!!landlord); });
  endCard.showModal();
  lockPage(true);
  if (cursor) cursor.hidden = true;
  raise();
}
function closeEnd() { if (endCard?.open) endCard.close(); endCard?.remove(); endCard = null; lockPage(!!landlord); }

// ---------- running ----------
/** Put the app back to a neutral state before a scene: no overlay, dialog or drawer left open, the tour's language. */
async function cleanup() {
  closeLandlord(); closeEnd();
  document.querySelectorAll("dialog.receipt[open]:not(.phone-dlg)").forEach((d) => d.close("cancel"));
  document.querySelector("dialog.phone-dlg #pc-close")?.click();
  document.querySelectorAll("dialog.lang-dlg[open], dialog.reset-dlg[open]").forEach((d) => d.close());
  app.openLog(false);
  document.querySelectorAll(".itip.open").forEach((x) => { x.classList.remove("open"); x.querySelector(".itip-btn")?.setAttribute("aria-expanded", "false"); });
  document.querySelectorAll(".tour-ring").forEach((x) => x.classList.remove("tour-ring"));
  if (currentLang() !== startLang) { await useLang(startLang); app.repaintAll(); app.show(); }
}

/** Runs scene n (1–8). A scene already running is stopped first. Resolves when the scene ends. */
async function runScene(n) {
  n = Math.max(1, Math.min(SCENES.length, n));
  if (token) { token.dead = true; await running?.catch(() => {}); }
  const tk = { dead: false };
  token = tk; at = n;
  paintHud(true);
  const [, fn] = SCENES[n - 1];
  running = (async () => {
    await cleanup();
    await fn(helpers(tk));
  })();
  try { await running; } catch (e) { if (!(e instanceof Abort)) console.warn("tour scene", n, e); }
  finally { if (token === tk) { token = null; running = null; paintHud(false); } }
}

// ---------- presenter HUD, captions, cursor ----------
function pop(cls) {
  const d = document.createElement("div");
  d.className = `tour-pop ${cls}`;
  d.setAttribute("popover", "manual");
  d.setAttribute("aria-hidden", "true");
  document.body.append(d);
  return d;
}
const showPop = (d, on) => { try { if (on && !d.matches(":popover-open")) d.showPopover(); if (!on && d.matches(":popover-open")) d.hidePopover(); } catch { /* no popover API */ } };
/** Top-layer order follows the opening order: show the HUD, caption and cursor again above a dialog that just opened. */
function raise() {
  for (const [d, on] of [[hud, ui.hud], [cap, ui.cap], [cursor, !!cursor && !cursor.hidden]]) if (d && on) { showPop(d, false); showPop(d, true); }
}
function paintHud(busy = !!token) {
  const name = at ? SCENES[at - 1][0] : "Ready";
  hud.innerHTML = `<b>${at ? `Scene ${at}/${SCENES.length} · ${name}` : "Tour ready · press → to start"}${busy ? " …" : ""}</b><span>→ next · ← back · H hide · C captions</span>`;
  cap.textContent = at ? name : "";
  showPop(hud, ui.hud);
  showPop(cap, ui.cap && !!at);
}

function onKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  const typing = e.target?.closest?.("input, textarea, select, [contenteditable]");
  if (k === "ArrowRight" || k === "PageDown" || k === " " || k === "Spacebar") {
    e.preventDefault(); e.stopPropagation();
    if (token || at >= SCENES.length) return; // a scene is running: let it finish (← stops it)
    runScene(at + 1);
  } else if (k === "ArrowLeft" || k === "PageUp") {
    e.preventDefault(); e.stopPropagation();
    runScene(Math.max(1, at - 1));
  } else if (!typing && (k === "h" || k === "H")) {
    e.preventDefault(); ui.hud = !ui.hud; paintHud();
  } else if (!typing && (k === "c" || k === "C")) {
    e.preventDefault(); ui.cap = !ui.cap; paintHud();
  }
}

// Snackbars: notes that would distract the recording are dropped; confirmations stay, shorter.
const QUIET = [/^Loading .*sample/, /^This is the passport/, /^Sample added/, /^Offline/, /^Back online/, /sent to the cloud after you approved/,
  /was updated/, /remind you/, /^Cancelled/, /^You can turn on the lock/];
const snack = (text) => (QUIET.some((r) => r.test(String(text))) ? 0 : 1800);

// ---------- start ----------
export async function startTour(deps) {
  app = deps;
  startLang = currentLang();
  if (params.get("fresh") === "1") {
    // Reset demo (clear data, keep language and theme), then reload into ?tour=1 without "fresh".
    const { resetDemo } = await import("./views/reset.js");
    params.delete("fresh");
    history.replaceState(null, "", `${location.pathname}?${params}#trust`);
    await resetDemo({ delay: 50 });
    await new Promise(() => {}); // the page reloads
  }
  globalThis.__qpTourSnack = snack;
  // Test mode: the simulated private AI gets "ready" right away, as it is on a recording machine.
  if (app.ctx.aiMode === "mock" && app.ctx.device.state === "unknown") app.ctx.ai.prepareDeviceModel?.().catch(() => {});
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  hud = pop("tour-hud"); cap = pop("tour-cap");
  if (params.get("cursor") !== "0") { cursor = pop("tour-cursor"); cursor.hidden = true; showPop(cursor, true); }
  paintHud(false);
  window.addEventListener("keydown", onKey, true);
  // Before scene 1: the welcome screen, nothing else.
  if (location.hash !== "#trust") { app.ctx.go("trust"); app.show(); }
  window.scrollTo({ top: 0, behavior: "instant" });

  // Hooks for the automated checks (node tools/smoke.mjs --pages index.html --query tour=1).
  const key = async (k) => { window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })); await sleep(50); await running?.catch(() => {}); };
  window.__tour = { runScene, scene: () => at, key };
  const auto = AUTO ? (async () => { for (let i = 1; i <= SCENES.length; i++) await runScene(i); })() : null;
  const need = (ok, what) => { if (!ok) throw new Error(`tour check: ${what}`); };
  window.__smokeScreens = AUTO ? [{ name: "tour-auto", show: async () => { await auto; need(document.querySelector("dialog.tour-end[open]"), "no end card after the automatic run"); } }] : [
    { name: "tour-1-welcome", show: async () => {
      need(!document.getElementById("onpage")?.open, "the On this page list is open during the tour");
      await key("ArrowRight");
      need(at === 1 && location.hash === "#trust", "→ did not run scene 1");
      await key("h"); await key("c");
      need(hud.matches(":popover-open") && cap.matches(":popover-open") && /Scene 1\/8/.test(hud.textContent), "H / C did not show the HUD and the caption");
    } },
    { name: "tour-3-documents", show: async () => {
      await key("c");
      await key("ArrowRight"); need(at === 2, "→ did not run scene 2");
      await key("ArrowRight"); need(at === 3 && location.hash === "#documents", "→ did not run scene 3");
      need(docsList().length > 0 && !docsList().some((d) => ["reading", "waiting"].includes(d.status)), "the sample was not read");
      need(document.getElementById("pk-nudge") === null, "the passkey reminder is shown during the tour");
      const n = docsList().length;
      await key("ArrowLeft"); need(at === 2, "← did not go back to scene 2");
      await key("ArrowRight"); need(at === 3 && docsList().length === n, "re-running scene 3 changed the documents");
    } },
    { name: "tour-4-landlord", show: async () => {
      await key("ArrowRight");
      const f = document.querySelector("dialog.tour-land[open] iframe");
      need(f && f.contentDocument?.querySelector(".fact .itip-btn"), "no landlord view with the passport");
      need(document.querySelectorAll("dialog.tour-land").length === 1, "more than one landlord overlay");
      need(/#pp-|verify\.html/.test(f.src) && (document.getElementById("pp-rent")?.value === "1500"), "the rent was not typed");
    } },
    { name: "tour-5-letter", show: async () => {
      await key("ArrowRight");
      need(!document.querySelector("dialog.tour-land"), "the landlord overlay is still open");
      need(document.querySelector("#cl-out .cl-result .badge"), "no cover letter with its badge");
    } },
    { name: "tour-7-language", show: async () => {
      await key("ArrowRight"); need(at === 6, "→ did not run scene 6");
      await key("ArrowRight"); need(at === 7, "→ did not run scene 7");
      need(window.__tourSawLang?.lang === "pt" && window.__tourSawLang.title !== "Income passport", "the passport was not shown in Português");
      need(currentLang() === startLang && !document.querySelector("dialog.phone-dlg"), "the language or the phone dialog was not put back");
    } },
    { name: "tour-8-end", show: async () => {
      await key("ArrowRight");
      need(document.querySelector("dialog.tour-end[open] .logo") && $("#drawer").hidden, "no end card");
      await key("ArrowRight"); need(at === 8 && document.querySelector("dialog.tour-end[open]"), "→ after the last scene changed something");
    } },
  ];
}
