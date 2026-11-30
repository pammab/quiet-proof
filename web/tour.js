// Guided demo for screen recordings (?tour=1). Loaded by app.js only when the URL asks for it, so normal visits never
// run this file. It follows the approved narration (tour-lines.js): one step per narration line, 11 in all (1 opening;
// 2a–2d the four areas; 3 private and hybrid; the bridge; 4 documents; 5 passport; 6 phone and language; 7 why trust + end
// card). Each step drives the app's own buttons, with gentle scrolling, timed to the words of its line.
//   Manual:   → (or PageDown, Space) runs the next step, ← runs the previous one again; H presenter HUD, C caption.
//             Without a voice, a step is paced for its line read at about 15 characters a second.
//   ?tour=1&autoplay=1  Hands-free: a start overlay picks the voice (ElevenLabs, MP3 files, browser voice; tour-voice.js),
//             ▶ Play shows a 3-2-1 countdown, then every line plays with its actions; the next starts when both ended
//             (+0.5 s). Esc stops. The end card stays, and "Done — stop recording" shows for 2 s.
//   ?tour=1&fresh=1     Reset demo first (keeps language, theme and the tour's voice settings), then reload without it.
//   ?tour=1&tourauto=1  Run every step in a row with short pauses (a dry run; also used by the smoke check). With
//             &autoplay=1 and ?mock=1 the whole autoplay runs with the silent test voice (no ElevenLabs).
//   ?tour=1&cursor=0    No fake cursor dot.
// Presenter-only text here stays English (it is never shown to the person using the app).
import { logo } from "./icons.js";
import { t, useLang, currentLang } from "./i18n/i18n.js";
import { docsList } from "./views/documents.js";
import { LINES, fracOf, estimate } from "./tour-lines.js";

const params = new URLSearchParams(location.search);
const AUTO = params.get("tourauto") === "1";
const AUTOPLAY = params.get("autoplay") === "1";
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
}
.tour-count { left: 50%; top: 50%; transform: translate(-50%, -50%); width: 120px; height: 120px; border-radius: 50%; pointer-events: none;
  display: grid; place-items: center; background: color-mix(in srgb, var(--inverse-surface) 80%, transparent); color: var(--inverse-on-surface);
  font: 600 56px/1 var(--font, system-ui); box-shadow: var(--shadow-2); transition: opacity .45s ease; }
.tour-count.out { opacity: 0; }
.tour-done { left: 50%; bottom: 20px; transform: translateX(-50%); padding: 6px 14px; border-radius: var(--r-full, 999px); pointer-events: none;
  background: var(--inverse-surface); color: var(--inverse-on-surface); font: 500 12px/16px var(--font, system-ui); opacity: .9; }`;

// One step per narration line (tour-lines.js). `prep` runs before the line's voice starts in autoplay (a wait that should
// not happen while the narrator talks); in manual mode it runs first too.
const RUN = {
  "1": opening,
  "2a": areas(["work", "documents", "clients", "invoices", "time"]),
  "2b": areas(["passport", "portfolio", "confirmations"]),
  "2c": areas(["extras", "money-taxes", "money-reminders", "money-accountant", "marketplace"]),
  "2d": areas(["news"]),
  "3": privateHybrid, bridge, "4": documents, "5": passport, "6": phoneLang, "7": whyTrust,
};
const PREP = { "4": documentsReady };
const STEPS = LINES.map((l) => ({ ...l, run: RUN[l.id], prep: PREP[l.id] }));
let app = null; // { ctx, show, openLog, repaintAll } from app.js
let at = 0; // the last scene started (0: none yet)
let token = null; // the running scene's token ({ dead }); null when idle
let running = null; // its promise
let hud, cap, cursor, startLang = "en";
const ui = { hud: false, cap: false };

// ---------- helpers (one set per scene run: an aborted scene stops at its next await) ----------
/** `dur`: how long the step's line lasts (ms, real time); `text`: the line, so actions can wait for its words. */
function helpers(tk, dur = 0, text = "") {
  const live = () => { if (tk.dead) throw new Abort(); };
  const t0 = Date.now();
  /** Wait until `frac` (0–1) of the line has been spoken (returns at once if that moment has passed). */
  const at = async (frac) => {
    const end = t0 + frac * dur;
    for (;;) { live(); const left = end - Date.now(); if (left <= 0) return; await sleep(Math.min(200, left)); }
  };
  /** Wait until the words `phrase` of the line. */
  const atWords = (phrase) => at(fracOf(text, phrase));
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
  return { live, wait, until, scrollY, scrollTo, scrollBox, point, click, type, ring, go, at, atWords, dur, text };
}

// ---------- scenes ----------
/** Private AI: ask Chrome to get it ready if it is not yet (call from a key press or a click: a user gesture). */
function prepareAI() {
  if (!["ready", "downloading", "unavailable"].includes(app.ctx.device.state)) app.ctx.ai.prepareDeviceModel?.().catch(() => {});
}

// Ana's sample, loaded in the background from the start of scene 2 (the same code path as the documents card's sample
// button: demo.js files → intake's addFiles), so it is read by the time scene 4 starts.
let sampleP = null;
function ensureSample() {
  if (docsList().length) return Promise.resolve();
  if (!sampleP) {
    prepareAI();
    sampleP = (async () => {
      const [{ demoDocuments }, { addFiles }] = await Promise.all([import("./demo.js"), import("./intake/intake.js")]);
      await addFiles(await demoDocuments(), app.ctx.ai);
    })().catch((e) => { console.warn("tour: the sample could not be loaded", e); sampleP = null; });
  }
  return sampleP;
}
const reading = () => docsList().some((d) => d.status === "reading" || d.status === "waiting");

async function opening(h) {
  await h.go("trust"); // the welcome screen from the top, still
  await h.at(1);
}

/** Scene 2: quick cuts through an area's pages, spread over the line, each with a little scroll. */
function areas(routes) {
  return async function area(h) {
    if (routes[0] === "work") ensureSample();
    const slot = h.dur / routes.length;
    const ms = Math.min(1600, (slot * 0.45) / SPEED);
    for (let i = 0; i < routes.length; i++) {
      await h.go(routes[i]);
      await h.wait(250);
      const triage = routes[i] === "work" && $("#tr-card"); // Work overview: the inbox triage in view
      if (triage) await h.scrollTo(triage, { ms });
      else await h.scrollY(window.scrollY + 200, ms);
      await h.at((i + 1) / routes.length);
    }
  };
}

let sawLangDlg = false;
async function privateHybrid(h) {
  await h.go("trust");
  const pill = $("#ai-pill");
  await h.point(pill);
  pill?.classList.add("tour-ring");
  try { await h.wait(1500); await h.atWords("Almost every AI call"); } finally { pill?.classList.remove("tour-ring"); }
  await h.point($("#log-btn"));
  app.openLog(true); // the privacy log with its donut, for the rest of the line
  raise();
  await h.wait(1500);
  await h.atWords("The app is available");
  app.openLog(false);
  await h.wait(300);
  app.ctx.openLangDialog?.(); // "four languages": the dialog, closed again without choosing
  raise();
  const dlg = $("dialog.lang-dlg[open]");
  sawLangDlg = !!dlg;
  await h.wait(1600);
  await h.at(1);
  dlg?.close();
}

async function bridge(h) {
  await h.go("passport");
  await h.at(1);
}

/** Before scene 4: Ana's sample is added and read (real Gemini Nano can take a while; continue after the timeouts). */
async function documentsReady(h) {
  let added = !!docsList().length;
  if (!added) ensureSample().then(() => { added = true; });
  await h.until(() => added, 120000, 300);
  await h.until(() => docsList().length && !reading(), 120000, 400);
}

async function documents(h) {
  await h.go("documents");
  const card = await h.until(() => (docsList().length && $("#docs-card:not([hidden]) li.doc")) && $("#docs-card"), 20000);
  if (card) {
    await h.scrollTo(card, { ms: 1400 });
    const dev = $("#docs .badge.device");
    if (dev) { await h.point(dev); await h.ring(dev, 1800); }
    const list = $("#docs");
    if (list) {
      const r = list.getBoundingClientRect();
      await h.scrollY(window.scrollY + r.bottom - window.innerHeight + 80, 5000);
    }
  }
  await h.atWords("Code adds up");
  const checks = await h.until(() => $("#checks-card:not([hidden])"), 20000);
  if (!checks) return;
  await h.scrollTo(checks, { ms: 1800 });
  await h.atWords("When names differ");
  const tip = $("#checks-card .lvl-btn");
  if (tip) {
    await h.scrollTo(tip, { block: "center", ms: 900 });
    await h.click(tip);
    await h.wait(3000);
    await h.at(0.97);
    if (tip.closest(".itip")?.classList.contains("open")) tip.click();
  }
  await h.wait(400);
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

async function phoneLang(h) {
  closeLandlord();
  await h.go("documents");
  const add = await h.until(() => $("#phone-add"), 5000);
  if (add) {
    // The phone capture dialog (its QR) for the first half of the line.
    await h.scrollTo(add, { block: "center", ms: 1000 });
    await h.click(add);
    const dlg = await h.until(() => $("dialog.phone-dlg .pc-qr svg") && $("dialog.phone-dlg"), 15000);
    raise();
    await h.wait(1500);
    await h.at(0.5);
    const close = (dlg || $("dialog.phone-dlg"))?.querySelector("#pc-close");
    if (close) await h.click(close);
    await h.wait(500);
  }
  // Português without reloading, the way the language checks do it; the passport for a moment; then back.
  const other = startLang === "pt" ? "en" : "pt";
  await useLang(other); app.repaintAll();
  await h.go("passport");
  await h.until(() => $("#pp-card:not([hidden])"), 8000);
  window.__tourSawLang = { lang: currentLang(), title: $(".view-title")?.textContent || "" };
  await h.wait(2500);
  await h.at(0.95);
  await useLang(startLang); app.repaintAll();
  await h.go("passport");
  await h.wait(600);
}

let endCard = null;
async function whyTrust(h) {
  closeEnd();
  await h.go("trust");
  await h.wait(500);
  await h.scrollTo($("#wl-trust-h"), { ms: 2200 }); // "Why you can trust it" and its cards
  await h.atWords("a passkey");
  await h.scrollTo($("#lk-card"), { block: "center", ms: 1600 }); // the passkey lock card
  await h.atWords("Quiet Proof: prove");
  showEnd(); // the tagline: logo, name and tagline
  await h.at(1);
}
function showEnd() {
  closeEnd();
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

const ran = []; // ids of the steps that ran to their end (the checks read it)
/**
 * Runs step n (1–11). A step already running is stopped first. Resolves when the step ends.
 * `dur`: the line's length (ms; autoplay passes the clip's); `onStart`: called after the clean-up and the step's prep,
 * right before its actions (autoplay starts the voice there).
 */
async function runScene(n, { dur = null, onStart = null } = {}) {
  n = Math.max(1, Math.min(STEPS.length, n));
  if (token) { token.dead = true; await running?.catch(() => {}); }
  const tk = { dead: false };
  token = tk; at = n;
  paintHud(true);
  const step = STEPS[n - 1];
  running = (async () => {
    await cleanup();
    if (step.prep) await step.prep(helpers(tk));
    if (tk.dead) throw new Abort();
    onStart?.();
    await step.run(helpers(tk, dur ?? estimate(step.text) * SPEED, step.text));
    ran.push(step.id);
  })();
  try { await running; } catch (e) { if (!(e instanceof Abort)) console.warn("tour scene", step.id, e); }
  finally { if (token === tk) { token = null; running = null; paintHud(false); } }
}

// ---------- autoplay ----------
let auto = null; // { stopped, clip } while the autoplay runs
async function autoplay(clips) {
  const state = { stopped: false, clip: null };
  auto = state;
  try {
    await countdown(state);
    for (let i = 0; i < STEPS.length && !state.stopped; i++) {
      const clip = clips[i];
      let voice = Promise.resolve();
      state.clip = clip;
      await runScene(i + 1, { dur: clip.duration, onStart: () => { if (!state.stopped) voice = clip.play(); } });
      await voice; // the line and its actions both ended
      state.clip = null;
      if (state.stopped) break;
      await sleep(500);
    }
    if (!state.stopped) {
      await sleep(FAST ? 200 : 1500); // the end card stays
      doneToast();
    }
  } finally { auto = null; paintHud(false); }
  return !state.stopped;
}
function stopAutoplay() {
  if (!auto) return;
  auto.stopped = true;
  auto.clip?.stop();
  if (token) token.dead = true;
}
/** 3-2-1 in the middle of the screen (time to start the recorder), then it fades out completely. */
async function countdown(state) {
  const c = pop("tour-count");
  showPop(c, true);
  for (const n of [3, 2, 1]) {
    if (state.stopped) break;
    c.textContent = String(n);
    await sleep(FAST ? 150 : 1000);
  }
  c.classList.add("out");
  await sleep(FAST ? 60 : 500);
  showPop(c, false); c.remove();
  await sleep(FAST ? 0 : 300);
}
function doneToast() {
  const d = pop("tour-done");
  d.textContent = "Done — stop recording";
  showPop(d, true);
  window.__tourDone = true;
  setTimeout(() => { showPop(d, false); d.remove(); }, 2000);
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
  const name = at ? `${STEPS[at - 1].id} · ${STEPS[at - 1].name}` : "Ready";
  hud.innerHTML = `<b>${at ? `Step ${at}/${STEPS.length} · ${name}` : "Tour ready · press → to start"}${busy ? " …" : ""}</b><span>${auto ? "Autoplay · Esc stops" : "→ next · ← back"} · H hide · C captions</span>`;
  cap.textContent = at ? name : "";
  showPop(hud, ui.hud);
  showPop(cap, ui.cap && !!at);
}

function onKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (document.querySelector("dialog.tv-start[open]")) return; // the autoplay start overlay: its own fields and buttons
  const k = e.key;
  const typing = e.target?.closest?.("input, textarea, select, [contenteditable]");
  const nav = ["ArrowRight", "PageDown", " ", "Spacebar", "ArrowLeft", "PageUp"].includes(k);
  if (auto && (k === "Escape" || nav)) {
    // Autoplay: Esc stops it (then → and ← work as in the manual tour); the arrows do nothing meanwhile.
    e.preventDefault(); e.stopPropagation();
    if (k === "Escape") stopAutoplay();
    return;
  }
  if (k === "ArrowRight" || k === "PageDown" || k === " " || k === "Spacebar") {
    e.preventDefault(); e.stopPropagation();
    if (token || at >= STEPS.length) return; // a scene is running: let it finish (← stops it)
    if (!at) prepareAI(); // a key press: Chrome lets private AI start getting ready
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
let autoRun = null; // the autoplay's promise, once ▶ Play was pressed
export async function startTour(deps) {
  app = deps;
  startLang = currentLang();
  if (params.get("fresh") === "1") {
    // Reset demo (clear data, keep language, theme and the tour's voice settings), then reload into ?tour=1 without "fresh".
    const { resetDemo } = await import("./views/reset.js");
    params.delete("fresh");
    history.replaceState(null, "", `${location.pathname}?${params}#trust`);
    await resetDemo({ delay: 50, keep: ["quietproof.tour.elevenKey", "quietproof.tour.voice"] });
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
  window.__tour = { runScene, scene: () => at, key, steps: STEPS.map((s) => s.id), ran };
  const need = (ok, what) => { if (!ok) throw new Error(`tour check: ${what}`); };
  const id = () => (at ? STEPS[at - 1].id : "");
  const allRan = () => STEPS.every((s) => ran.includes(s.id));

  if (AUTOPLAY) {
    const overlay = (async () => {
      const { startOverlay } = await import("./tour-voice.js");
      const res = await startOverlay({ lines: LINES, mock: app.ctx.aiMode === "mock", preferSilent: AUTO, onGesture: prepareAI });
      lockPage(!!endCard || !!landlord);
      if (res) { autoRun = autoplay(res.clips); await autoRun; }
    })().catch((e) => console.warn("tour autoplay:", e));
    // A dry run outside the checks presses Play by itself.
    if (AUTO && !window.__smoke) setTimeout(() => document.querySelector("dialog.tv-start #tv-play")?.click(), 800);
    window.__smokeScreens = [
      { name: "tour-autoplay-start", show: async () => {
        const end = Date.now() + 8000;
        while (!document.querySelector("dialog.tv-start[open]") && Date.now() < end) await sleep(100);
        const d = document.querySelector("dialog.tv-start[open]");
        need(d, "no start overlay");
        need(d.querySelector('input[value="silent"]')?.checked, "the silent test voice is not chosen in the automated run");
        need(d.querySelector("#tv-voice").value === "21m00Tcm4TlvDq8ikWAM" && d.querySelector("#tv-model").value === "eleven_multilingual_v2", "voice defaults");
        need(!d.querySelector("#tv-key").value, "an API key is filled in during the checks");
      } },
      { name: "tour-autoplay-end", show: async () => {
        document.querySelector("dialog.tv-start #tv-play").click();
        const end = Date.now() + 30000;
        while (!autoRun && Date.now() < end) await sleep(100);
        need(autoRun, "▶ Play did not start the autoplay");
        need(!document.querySelector("dialog.tv-start"), "the start overlay is still there during the autoplay");
        const finished = await autoRun;
        await overlay;
        need(finished && allRan(), `not every step ran (${ran.join(", ")})`);
        need(document.querySelector("dialog.tour-end[open] .logo"), "no end card at the end of the autoplay");
        need(window.__tourDone, "no Done toast");
        need(!document.querySelector(".tour-count"), "the countdown is still there");
        need(!hud.matches(":popover-open") && !cap.matches(":popover-open"), "the HUD or the caption showed without H / C");
        need(currentLang() === startLang && $("#drawer").hidden, "the language or the privacy log was not put back");
      } },
    ];
    return;
  }

  const dry = AUTO ? (async () => { for (let i = 1; i <= STEPS.length; i++) await runScene(i); })() : null;
  window.__smokeScreens = AUTO ? [{ name: "tour-auto", show: async () => {
    await dry;
    need(allRan(), `not every step ran (${ran.join(", ")})`);
    need(document.querySelector("dialog.tour-end[open]"), "no end card after the automatic run");
  } }] : [
    { name: "tour-1-opening", show: async () => {
      need(!document.getElementById("onpage")?.open, "the On this page list is open during the tour");
      await key("ArrowRight");
      need(id() === "1" && location.hash === "#trust", "→ did not run scene 1");
      await key("h"); await key("c");
      need(hud.matches(":popover-open") && cap.matches(":popover-open") && /Step 1\/11/.test(hud.textContent), "H / C did not show the HUD and the caption");
    } },
    { name: "tour-2-areas", show: async () => {
      await key("c");
      for (const [want, hash] of [["2a", "#time"], ["2b", "#confirmations"], ["2c", "#marketplace"], ["2d", "#news"]]) {
        await key("ArrowRight");
        need(id() === want && location.hash === hash, `→ did not run scene ${want} (at ${id()}, ${location.hash})`);
      }
      need(sampleP || docsList().length, "Ana's sample did not start loading in scene 2");
    } },
    { name: "tour-3-private", show: async () => {
      await key("ArrowRight");
      need(id() === "3" && sawLangDlg, "scene 3 did not show the language dialog");
      need($("#drawer").hidden && !document.querySelector("dialog.lang-dlg[open]") && currentLang() === startLang, "the log or the language dialog was left open");
      await key("ArrowRight");
      need(id() === "bridge" && location.hash === "#passport", "→ did not run the bridge");
    } },
    { name: "tour-4-documents", show: async () => {
      await key("ArrowRight");
      need(id() === "4" && location.hash === "#documents", "→ did not run scene 4");
      need(docsList().length > 0 && !reading(), "the sample was not read");
      need(document.getElementById("pk-nudge") === null, "the passkey reminder is shown during the tour");
      const n = docsList().length;
      await key("ArrowLeft"); need(id() === "bridge", "← did not go back to the bridge");
      await key("ArrowRight"); need(id() === "4" && docsList().length === n, "re-running scene 4 changed the documents");
    } },
    { name: "tour-5-landlord", show: async () => {
      await key("ArrowRight");
      const f = document.querySelector("dialog.tour-land[open] iframe");
      need(f && f.contentDocument?.querySelector(".fact .itip-btn"), "no landlord view with the passport");
      need(document.querySelectorAll("dialog.tour-land").length === 1, "more than one landlord overlay");
      need(/#pp-|verify\.html/.test(f.src) && (document.getElementById("pp-rent")?.value === "1500"), "the rent was not typed");
    } },
    { name: "tour-6-language", show: async () => {
      await key("ArrowRight"); need(id() === "6", "→ did not run scene 6");
      need(!document.querySelector("dialog.tour-land"), "the landlord overlay is still open");
      need(window.__tourSawLang?.lang === "pt" && window.__tourSawLang.title !== "Income passport", "the passport was not shown in Português");
      need(currentLang() === startLang && !document.querySelector("dialog.phone-dlg"), "the language or the phone dialog was not put back");
    } },
    { name: "tour-7-end", show: async () => {
      await key("ArrowRight");
      need(id() === "7" && document.querySelector("dialog.tour-end[open] .logo") && $("#drawer").hidden, "no end card");
      await key("ArrowRight"); need(at === STEPS.length && document.querySelector("dialog.tour-end[open]"), "→ after the last scene changed something");
    } },
  ];
}
