// Quiet Proof app shell: header, tabs, private-AI status, privacy log drawer, demo profile.
import { ai, aiMode, aiError, aiErrorDetail } from "./ai-loader.js";
import { esc, badge, timeOf, el, icon, snackbar } from "./ui.js";
import { logo } from "./icons.js";
import { donut } from "./illustrations.js";
import { swReady, onNewVersion } from "./sw-register.js";
import { attachAI, entries, sentSummary, onLogChange, notify } from "./privacy-log.js";
import * as passport from "./views/passport.js";
import * as portfolio from "./views/portfolio.js";
import * as confirmations from "./views/confirmations.js";
import * as extras from "./views/extras.js";
import * as news from "./views/news.js";
import * as clientsView from "./views/clients.js";
import * as invoicesView from "./views/invoices.js";
import * as timeView from "./views/time.js";
import * as workView from "./views/work.js";
import * as model from "./views/model.js";
import * as developers from "./views/developers.js";
import * as trust from "./views/trust.js";
import * as request from "./views/request.js";
import * as settings from "./views/settings.js";
import * as marketplace from "./views/marketplace.js";
import * as moneyTaxes from "./views/money-taxes.js";
import * as moneyReminders from "./views/money-reminders.js";
import * as moneyAccountant from "./views/money-accountant.js";
import { getSettings, setSetting } from "./settings.js";
import { isLockOn, isUnlocked, lockScreen } from "./views/lock.js";
import { startAutoLock, useTestPasskey } from "./lock/lock.js";
import { t, th, LANGS, currentLang, initAppLang, chooseLang, useLang, appCoverage, englishLeft } from "./i18n/i18n.js";
import { useMockTranslator } from "./i18n/translate.js";
import { mountJump, stopJump } from "./views/jump.js";
import * as workDocuments from "./views/work-documents.js";
import { startDocs, onDocList, readWaitingDocs } from "./views/documents.js";
import { startChecks, lastResult as lastChecks } from "./views/checks.js";
import { localToday } from "./checks/crosscheck.js";
import { onPageHTML, wireOnPage } from "./views/onpage.js";
import { openResetDialog } from "./views/reset.js";
import { lockSupported } from "./lock/lock.js";

// The app is English unless the person picked another language (see initAppLang); a choice reloads the page.
await initAppLang();

const VIEWS = { passport, documents: workDocuments, portfolio, confirmations, extras, news, clients: clientsView, invoices: invoicesView, time: timeView, work: workView, model, developers, trust, request, settings, marketplace,
  "money-taxes": moneyTaxes, "money-reminders": moneyReminders, "money-accountant": moneyAccountant };
const $ = (id) => document.getElementById(id);
attachAI(ai);
const FIRSTRUN = new URLSearchParams(location.search).has("firstrun");
// ?tour=1: the presenter's guided demo (tour.js, loaded only then). Set before the first paint: no passkey nudge, and the
// "On this page" lists start closed (views/onpage.js).
const TOUR = new URLSearchParams(location.search).get("tour") === "1";
if (TOUR) window.__qpTourOn = true;
const NUDGE_SNOOZE_DAYS = 7;
let lockOk = false, nudgeShown = false, pipelineOn = false; // passkey nudge; the documents pipeline has started

// ---------- demo profile (fictional) ----------
// The sample's role stays English in the data (other code may quote it); only its display is translated.
const DEMO_ROLE = "Freelance brand designer";
async function loadProfile() {
  try {
    const data = await (await fetch("data/ana.json")).json();
    const name = data.user?.name || "Ana";
    return { name, first: name.split(" ")[0], role: DEMO_ROLE, demo: true };
  } catch {
    return { name: "Ana Reyes", first: "Ana", role: DEMO_ROLE, demo: true };
  }
}

const ctx = { ai, aiMode, aiError, aiErrorDetail, profile: null, device: { state: "unknown", extra: null }, go: (r) => (location.hash = r) };

// ---------- routing ----------
// Four areas (navigation rail / bottom bar, in this order: Work, Prove, Money, News); each lists its pages for the
// sub-navigation. The area ids and routes keep their first names ("money", "grow"), so every old link still works.
const areaPages = () => ({
  work: [["work", t("Overview")], ["documents", t("Documents")], ["clients", t("Clients")], ["invoices", t("Invoices")], ["time", t("Projects & time")]],
  prove: [["passport", t("Passport")], ["portfolio", t("Portfolio")], ["confirmations", t("Client confirmations")], ["request", t("Landlord request"), true]],
  money: [["extras", t("Overview")], ["money-taxes", t("Taxes")], ["money-reminders", t("Reminders")], ["money-accountant", t("Accountant")], ["marketplace", t("Find an accountant (preview)")]],
  grow: [["news", t("Industry news")]], // one page: no sub-navigation chips
});
const AREAS = areaPages(); // routes only (labels are read again at each paint, in the current language)
const areaNames = () => ({ work: t("Work"), prove: t("Prove"), money: t("Money"), grow: t("News") });
// Long pages get a "Go to" menu under the lead (views/jump.js).
const JUMP_ROUTES = new Set(["passport", "documents", "work", "extras", "money-taxes", "money-reminders", "money-accountant"]); // shown when 2+ cards
function current() {
  const r = location.hash.replace(/^#/, "").split("/")[0];
  return VIEWS[r] ? r : "passport";
}
let shown = null;
function show() {
  if (document.body.dataset.locked) return; // nothing is shown behind the lock screen
  const route = current();
  shown = route;
  shownHash = location.hash;
  document.body.dataset.route = route;
  const view = VIEWS[route];
  const area = Object.keys(AREAS).find((a) => AREAS[a].some(([r]) => r === route)) || null;
  document.body.dataset.area = area || ""; // the area's accent colour for the sub-navigation (style.css)
  // The rail tab is "page" on its own page, "true" (current area) when a sub-page is shown.
  document.querySelectorAll(".tab").forEach((t) => (t.dataset.area === area ? t.setAttribute("aria-current", t.dataset.route === route ? "page" : "true") : t.removeAttribute("aria-current")));
  const main = $("main");
  const pages = area ? areaPages()[area].filter(([r, , hidden]) => !hidden || r === route) : [];
  const sub = pages.length > 1 ? `<nav class="subnav" aria-label="${esc(areaNames()[area])}">${pages.map(([r, label]) => `<a href="#${r}" ${r === route ? 'aria-current="page"' : ""}>${esc(label)}</a>`).join("")}</nav>` : "";
  // Titles and leads of translated views are in the dictionaries; the others stay in English (t falls back).
  // "On this page": one short sentence per feature, under the lead (views/onpage.js).
  main.innerHTML = `${sub}<h2 class="view-title">${esc(t(view.title))}</h2><p class="view-lead">${esc(t(view.lead))}</p>${onPageHTML(route)}<div id="view"></div>`;
  wireOnPage(main);
  view.render(main.querySelector("#view"), ctx);
  if (JUMP_ROUTES.has(route)) mountJump(main.querySelector("#view")); else stopJump();
  document.title = `${t(view.title)} · Quiet Proof`;
  paintNudge();
  // Settings, client answers and choices may have changed since the last run: check again (code; cached AI answers).
  if (["passport", "documents", "confirmations"].includes(route)) ctx.recheck?.();
}
// Same view already shown (e.g. the "Add documents" button rendered it before the hash event): keep it, so an open file
// picker stays attached. A view with sub-routes (#view/part) must handle those itself.
// Exception: #request/<id> → #request/<other id> is a different request and must re-render.
let shownHash = "";
window.addEventListener("hashchange", () => { if (document.body.dataset.locked) return; if (current() === shown && !(shown === "request" && location.hash !== shownHash)) return; show(); window.scrollTo(0, 0); $("main").focus({ preventScroll: true }); });

// ---------- private AI status ----------
function paintPill() {
  const { state, extra } = ctx.device;
  const pill = $("ai-pill");
  pill.className = "chip assist " + ({ ready: "ready", downloading: "busy", unavailable: "off" }[state] || "");
  const pct = typeof extra === "number" ? `${Math.round(extra * 100)}%` : "…";
  $("ai-pill-text").textContent = {
    ready: t("Private AI: ready"),
    downloading: t("Private AI: preparing {pct}", { pct }),
    unavailable: t("Private AI: unavailable"),
  }[state] || t("Private AI: not set up");
  $("ai-pill-short").textContent = {
    ready: t("AI ready"), downloading: t("AI {pct}", { pct }), unavailable: t("AI off"),
  }[state] || t("Set up AI");
}
$("ai-pill").onclick = () => ctx.go("model");
ai.onDeviceState((state, extra) => {
  ctx.device = { state, extra };
  paintPill();
  // Documents saved while the model was not ready are read as soon as it is, whichever page is open.
  if (state === "ready" && pipelineOn) readWaitingDocs(ctx).catch(() => {});
  if (!navigator.onLine && state !== "downloading") banners();
  // Views repaint only their status parts (never a full re-render, so typed input and focus survive).
  const view = VIEWS[current()];
  if ($("view") && view.onDevice) view.onDevice($("view"), ctx);
});

// ---------- banners ----------
function banners() {
  const b = $("banners");
  b.innerHTML = "";
  if (!navigator.onLine) {
    const reading = ctx.device.state === "ready"
      ? th("Private AI is ready, so documents you add are read on this device.")
      : th("Documents you add are saved on this device and read when private AI is ready.");
    b.append(el(`<div class="banner offline">${icon("lock")}<span>${th("**Offline — private features still work.**")} ${reading}
      ${th("Checks, signing your passport and hiding words in your portfolio work too. Cloud writing, client confirmations and revoking links need a connection.")}</span></div>`));
  }
  if (aiMode === "mock") {
    b.append(el(`<div class="banner sample">${icon("flask")}<span>${th("**Sample answers.** The AI on this page is simulated for testing; no model runs and nothing is sent.")}</span></div>`));
  }
  nudgeShown = nudgeWanted();
  if (nudgeShown) b.append(el(`<div class="banner nudge" id="pk-nudge" role="region" aria-labelledby="pk-nudge-h">${icon("key")}
    <div class="nudge-body"><b id="pk-nudge-h">${th("Protect your documents with a passkey")}</b>
      <span class="small">${th("Encrypted in this browser, and unlocked with Windows Hello, Touch ID or your phone — no new password.")}</span>
      <div class="btn-row"><button class="btn small-btn" type="button" id="pk-now">${icon("lock")}${th("Activate now")}</button>
        <button class="btn ghost small-btn" type="button" id="pk-later">${th("Remind me later")}</button>
        <button class="link-btn small" type="button" id="pk-never">${th("Don't show again")}</button></div></div></div>`));
}

// ---------- passkey nudge ----------
// Once there is at least one document and the lock is off: a small banner, until the person chooses. "Remind me later"
// hides it for 7 days, "Don't show again" for good (both kept in settings). Never in ?firstrun=1, never on the screens that
// already show the lock card, and never while the automated smoke check runs (except its own screen: window.__smokeNudge).
lockSupported().then((x) => { lockOk = !!x?.ok; paintNudge(); }, () => {});
function nudgeWanted() {
  if (FIRSTRUN || TOUR || (window.__smoke && !window.__smokeNudge) || !lockOk || isLockOn() || document.body.dataset.locked) return false;
  if (!(ctx.docs || []).length || ["trust", "settings"].includes(shown)) return false;
  const n = getSettings().passkeyNudge || {};
  if (n.never) return false;
  return !(n.later && Date.now() < Date.parse(n.later) + NUDGE_SNOOZE_DAYS * 86400000);
}
function paintNudge() { if (nudgeWanted() !== nudgeShown) banners(); }
$("banners").addEventListener("click", async (e) => {
  const b = e.target.closest("#pk-now, #pk-later, #pk-never");
  if (!b) return;
  const n = getSettings().passkeyNudge || {};
  if (b.id === "pk-never") { setSetting("passkeyNudge", { ...n, never: true }); snackbar(t("You can turn on the lock any time in Profile & settings.")); }
  else setSetting("passkeyNudge", { ...n, later: new Date().toISOString() });
  if (b.id === "pk-later") snackbar(t("We will remind you in 7 days."));
  banners();
  if (b.id !== "pk-now") return $("main").focus({ preventScroll: true });
  // "Activate now": the trust screen's lock card, with focus on its button.
  ctx.go("trust");
  for (let i = 0; i < 40 && !document.getElementById("lk-on"); i++) await new Promise((r) => setTimeout(r, 75));
  const on = document.getElementById("lk-on");
  on?.scrollIntoView({ block: "center" });
  on?.focus({ preventScroll: true });
});

// One short announcement per change (the banner itself is not a live region, so it is not re-read on every repaint).
window.addEventListener("online", () => { banners(); snackbar(t("Back online.")); });
window.addEventListener("offline", () => { banners(); snackbar(t("Offline — private features still work.")); });
onNewVersion(() => snackbar(t("Quiet Proof was updated. Reload the page to use the new version.")));
window.__swReady = swReady; // used by the offline smoke check

// ---------- privacy log drawer ----------
let lastApproved = -1; // cloud AI requests approved in a receipt, at the last paint (-1: not painted yet, so no note at start)
function paintLog() {
  const list = entries();
  const sent = sentSummary();
  // The badge counts only what left this device (on-device reading would make it climb every second); the drawer lists all.
  $("log-count").textContent = sent.total > 99 ? "99+" : String(sent.total);
  $("log-count").hidden = !sent.total;
  $("log-btn").setAttribute("aria-label", !sent.total ? t("Privacy log") : sent.total === 1 ? t("Privacy log, 1 request sent to the cloud") : t("Privacy log, {n} requests sent to the cloud", { n: sent.total }));
  // One short note when AI data the person approved in a privacy receipt has just left the device (the receipt closes
  // without saying so). Other cloud requests (links, confirmations) are the click itself, so they get no note.
  const approved = (ai.callLog?.() || []).filter((c) => c.source === "IN_CLOUD" && ["approved", "plan"].includes(c.kind)).length;
  if (lastApproved >= 0 && approved > lastApproved) snackbar(t("1 request was sent to the cloud after you approved it. See the privacy log."));
  lastApproved = approved;
  if ($("drawer").hidden) return;
  const body = $("drawer-body");
  // Keep open "What was sent" sections open across repaints.
  const open = new Set([...body.querySelectorAll("details[open]")].map((d) => d.dataset.key));
  const parts = [];
  if (sent.approved) parts.push(sent.approved === 1 ? t("1 request with data you approved") : t("{n} requests with data you approved", { n: sent.approved }));
  if (sent.drafts) parts.push(sent.drafts === 1 ? t("1 short writing request with no documents") : t("{n} short writing requests with no documents", { n: sent.drafts }));
  const onDevice = list.filter((e) => e.source === "ON_DEVICE").length;
  body.innerHTML = `
    <div class="left-device ${sent.total ? "some" : ""}">${sent.total
      ? `${icon("cloud")}<span>${esc(t("Left this device: {list}. Each one is listed below with exactly what was sent.", { list: parts.join(t(" and ")) }))}</span>`
      : `${icon("lock")}<span>${th("Left this device: nothing.")}</span>`}</div>
    ${onDevice + sent.total ? donut(onDevice, sent.total) : ""}
    ${list.length ? `<ul class="log">${list.map((e) => { const key = e.at + e.text; return `
      <li><div>${esc(e.text)} ${e.source ? badge(e.source, e.kind) : ""}</div>
        <div class="when">${timeOf(e.at)}</div>
        ${e.sentToCloud ? `<details data-key="${esc(key)}" ${open.has(key) ? "open" : ""}><summary class="small">${th("What was sent")}</summary><pre>${esc(JSON.stringify(e.sentToCloud, null, 2))}</pre></details>` : ""}
      </li>`; }).join("")}</ul>` : `<p class="muted small">${th("Nothing has run yet. Every AI task and every cloud request will appear here.")}</p>`}`;
}
const background = () => document.querySelectorAll("header.appbar, nav.rail, #fab, #banners, main, footer.foot");
function openLog(open) {
  const wasOpen = !$("drawer").hidden;
  $("drawer").hidden = $("drawer-bg").hidden = !open;
  background().forEach((n) => (n.inert = open));
  if (open) { paintLog(); $("drawer-close").focus(); }
  else if (wasOpen) $("log-btn").focus();
}
$("log-btn").onclick = () => openLog(true);
$("drawer-close").onclick = $("drawer-bg").onclick = () => openLog(false);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("drawer").hidden) openLog(false); });
onLogChange(paintLog); // AI calls and app events both notify the log

// ---------- theme, icons, add-documents button ----------
function paintTheme() {
  const dark = window.qpTheme?.effective() === "dark";
  $("theme-icon").innerHTML = icon(dark ? "light" : "dark");
  $("theme-btn").setAttribute("aria-label", dark ? t("Switch to light theme") : t("Switch to dark theme"));
  $("theme-btn").title = dark ? t("Light theme") : t("Dark theme");
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", dark ? "#0e1515" : "#f4fbfb"));
}
$("theme-btn").onclick = () => { window.qpTheme?.toggle(); };
document.addEventListener("themechange", paintTheme);
$("brand-mark").innerHTML = logo(30);
$("log-icon").innerHTML = icon("log");
$("trust-icon").innerHTML = icon("shield");
$("trust-btn").onclick = () => ctx.go("trust");
$("drawer-close").innerHTML = icon("close");
$("fab-icon").innerHTML = icon("upload");
$("ai-pill-icon").innerHTML = icon("chip");
document.querySelectorAll(".rail .tab").forEach((t) => { t.querySelector(".ind").innerHTML = icon(t.dataset.icon); });
// "Add documents": go to Work → Documents and open the file picker (same click, so the browser allows it).
$("fab").onclick = () => {
  if (current() !== "documents") { location.hash = "documents"; show(); }
  const input = $("view")?.querySelector("#file");
  $("view")?.querySelector("#drop")?.scrollIntoView({ block: "center" });
  input?.click();
};
paintTheme();

// ---------- language ----------
// The fixed words of index.html (English in the file, so the page reads well before scripts run).
function paintStatic() {
  $("skip").textContent = t("Skip to content");
  document.querySelector(".brand").setAttribute("aria-label", t("Quiet Proof, go to the passport"));
  $("tagline").textContent = t("Prove your income and portfolio. Organize your work and money. Keep it private.");
  $("ai-pill").title = t("Private AI status");
  $("trust-btn").title = t("Why you can trust Quiet Proof"); $("trust-btn").setAttribute("aria-label", t("Why you can trust Quiet Proof"));
  $("log-btn").title = t("Privacy log: what ran where, and what left this device");
  $("drawer-title").textContent = t("Privacy log");
  $("drawer-close").setAttribute("aria-label", t("Close"));
  document.querySelector("nav.rail").setAttribute("aria-label", t("Sections"));
  document.querySelectorAll(".rail .tab").forEach((tab) => { tab.querySelector(".lbl").textContent = areaNames()[tab.dataset.area]; });
  $("fab").setAttribute("aria-label", t("Add documents")); document.querySelector(".fab-label").textContent = t("Add documents");
  $("foot-text").textContent = t("Education only, not tax, legal or financial advice. Demo data is fictional.");
  $("foot-dev-link").textContent = t("For developers");
  $("foot-reset").textContent = t("Reset demo");
  const l = LANGS.find((x) => x.code === currentLang()) || LANGS[0];
  $("lang-code").textContent = l.code === "zh" ? "中" : l.code.toUpperCase();
  $("lang-btn").title = t("Language"); $("lang-btn").setAttribute("aria-label", t("Language: {name}", { name: l.label }));
  if ($("loading")) $("loading").textContent = t("Loading…");
}
// The language dialog: one button per language (choosing reloads the page in it; arrow keys never reload by accident).
function openLangDialog() {
  let d = document.querySelector("dialog.lang-dlg");
  if (!d) {
    d = el(`<dialog class="lang-dlg" aria-labelledby="lang-dlg-h"></dialog>`);
    document.body.append(d);
    d.addEventListener("click", (e) => {
      if (e.target === d) return d.close(); // the backdrop
      const b = e.target.closest("button[data-lang]");
      if (b) { if (b.dataset.lang === currentLang()) d.close(); else chooseLang(b.dataset.lang); }
      else if (e.target.closest("#lang-dlg-close")) d.close();
    });
    d.addEventListener("close", () => (d._from?.isConnected ? d._from : $("lang-btn")).focus()); // back to the button that opened it
  }
  d.innerHTML = `<h2 id="lang-dlg-h">${icon("globe")} ${th("Language")}</h2>
    <ul class="lang-list">${LANGS.map((l) => `<li><button type="button" class="lang-opt" data-lang="${l.code}" lang="${l.code === "zh" ? "zh-Hans" : l.code}" aria-pressed="${l.code === currentLang()}">
      <span class="lang-check">${l.code === currentLang() ? icon("check") : ""}</span>${esc(l.label)}</button></li>`).join("")}</ul>
    <p class="small muted">${th("The app starts in English. Pages you share (passports, client confirmations, income requests) open in the viewer's own language.")}</p>
    <p class="small muted">${esc(appCoverage())}</p>
    <div class="btn-row"><button class="btn ghost" type="button" id="lang-dlg-close">${th("Close")}</button></div>`;
  d._from = document.activeElement;
  d.showModal();
  d.querySelector('[aria-pressed="true"]')?.focus();
}
$("lang-icon").innerHTML = icon("globe");
$("lang-btn").onclick = openLangDialog;
ctx.openLangDialog = openLangDialog;
paintStatic();
// Tonal app bar once the page scrolls under it.
const onScroll = () => document.querySelector(".appbar").classList.toggle("scrolled", window.scrollY > 4);
window.addEventListener("scroll", onScroll, { passive: true });

// ---------- start ----------
// App lock: with the lock on, nothing is shown until the passkey (or the recovery code) opens the documents.
if (aiMode === "mock") useTestPasskey(); // test mode only: a fake passkey, so the checks can run without Windows Hello
if (aiMode === "mock") useMockTranslator(); // test mode only: a clearly fake translator ("[pt] …"), like ai-mock.js
if (isLockOn() && !isUnlocked()) await lockScreen($("main"));
startAutoLock();
// The documents and their checks live at app level: they are read and checked whichever page is open.
startDocs(ctx);
startChecks(ctx, onDocList);
onDocList(() => paintNudge());
pipelineOn = true;
ctx.openReset = () => openResetDialog({ mock: aiMode === "mock" });
$("foot-reset").onclick = (e) => { e.preventDefault(); ctx.openReset(); };
ctx.demoProfile = await loadProfile(); // the fictional sample's owner (Ana): the sample stays hers
// The top-bar profile opens "Profile & settings"; a name typed there replaces the demo one on passports.
function paintProfile() {
  ctx.profile = settings.profileOf(ctx.demoProfile);
  // A role typed by the person is shown as typed; the sample's role is translated for display.
  const role = ctx.profile.role === DEMO_ROLE ? t("Freelance brand designer") : ctx.profile.role;
  $("profile").innerHTML = `<a class="profile-link" href="#settings" aria-label="${esc(t("Profile and settings: {name}", { name: ctx.profile.name }))}"><span class="avatar" aria-hidden="true">${esc((ctx.profile.first[0] || "?").toUpperCase())}</span>
    <span class="profile-text"><b>${esc(ctx.profile.name)}</b><span class="muted">${esc(role)}${ctx.profile.custom ? "" : esc(t(" · demo profile"))}</span></span></a>`;
  document.querySelector(".foot-dev").hidden = getSettings().showDevLink === false;
}
ctx.onProfile = paintProfile;
paintProfile();
banners();
paintPill();
// First visit: "Why you can trust Quiet Proof" once (skippable). Not when a link opens a section directly, and not in the
// ?firstrun=1 check, which starts from the empty passport.
if (!location.hash && !getSettings().trustSeen && !new URLSearchParams(location.search).has("firstrun")) history.replaceState(null, "", "#trust");
show();
notify();

// Hooks for the automated smoke check (harmless for users).
window.__smokeScreens = [
  { name: "portfolio", show: async () => ctx.go("portfolio") },
  { name: "portfolio-sample", show: async () => {
    const { sampleWork } = await import("./dev/sample-work.js");
    await $("view")._pf.add([await sampleWork()]);
  } },
  { name: "portfolio-pdf", show: async () => {
    const { pdfFile } = await import("./dev/sample-files.js");
    await $("view")._pf.add([pdfFile("case-study.pdf", "Bloom Studio: maya@bloom.example")]);
    const p = await $("view")._pf.selected();
    if (!p || p.ocr.by !== "pdf" || !p.findings.some((f) => f.kind === "email")) throw new Error("pdf check: email not found in the PDF text");
    await new Promise((r) => setTimeout(r, 200));
    document.getElementById("pf-editor")?.scrollIntoView();
  } },
  { name: "portfolio-pick-sample", show: async () => {
    document.querySelector("[data-pick]").click(); // oldest = the picture sample
    await new Promise((r) => setTimeout(r, 300));
  } },
  { name: "confirmations", show: async () => ctx.go("confirmations") },
  { name: "extras", show: async () => ctx.go("extras") },
  { name: "documents-waiting", show: async () => {
    const { sampleInvoice } = await import("./dev/sample-files.js");
    ctx.go("documents");
    await new Promise((r) => setTimeout(r, 100));
    await $("view")._docs.add([await sampleInvoice()]);
  } },
  { name: "phone-capture", show: async () => {
    // The phone side is simulated in this same browser (mock relay): a fictional receipt photo, locked and sent.
    ctx.go("documents");
    await new Promise((r) => setTimeout(r, 100));
    document.getElementById("phone-add").click();
    let dlg = null;
    for (let t = 0; t < 30 && !(dlg = document.querySelector("dialog.phone-dlg"))?._relay; t++) await new Promise((r) => setTimeout(r, 100));
    if (!dlg?._relay || !dlg.querySelector(".pc-qr svg")) throw new Error("phone capture: no QR code");
    const { sendPhoto } = await import("./capture/relay.js");
    const c = document.createElement("canvas"); c.width = 600; c.height = 800;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 600, 800); g.fillStyle = "#222"; g.font = "32px sans-serif";
    g.fillText("RECEIPT (fictional) Total $12.00", 30, 80);
    await sendPhoto({ id: dlg._relay.id, key: dlg._relay.key }, await new Promise((r) => c.toBlob(r, "image/jpeg", 0.8)));
    await dlg._poll();
    if (!/Received 1 photo/.test(dlg.querySelector("#pc-status").textContent)) throw new Error("phone capture: photo not received");
    const docs = await (await import("./intake/intake.js")).listDocs();
    if (!docs.some((d) => d.name.startsWith("phone-photo-"))) throw new Error("phone capture: photo not added to the documents");
  } },
  { name: "model", show: async () => { document.querySelector("dialog.phone-dlg #pc-close")?.click(); ctx.go("model"); } },
  { name: "model-after-prepare", show: async () => { await ai.prepareDeviceModel(); } },
  { name: "passport-ready", show: async () => { ctx.go("passport"); await new Promise((r) => setTimeout(r, 800)); } },
  { name: "documents-all", show: async () => {
    const { sampleFiles } = await import("./dev/sample-files.js");
    ctx.go("documents");
    for (let i = 0; i < 20 && !$("view")?._docs; i++) await new Promise((r) => setTimeout(r, 50));
    await $("view")._docs.add(await sampleFiles());
    // Read while another page is open: the checks run at app level, and the Passport page gets them.
    ctx.go("passport");
    for (let i = 0; i < 60 && document.getElementById("pp-card")?.hidden !== false; i++) await new Promise((r) => setTimeout(r, 100));
    if (document.getElementById("pp-card")?.hidden !== false) throw new Error("documents check: no passport after adding documents");
    if (document.getElementById("docs-card") || document.getElementById("checks-card")) throw new Error("documents check: the documents or checks are still on the Passport page");
    if (!/Your documents are in Work → Documents \(\d+\)/.test(document.getElementById("pp-docs-line")?.textContent || "") || !document.querySelector('#pp-docs-line a[href="#documents"]')) throw new Error("documents check: no line with a link to Work → Documents on the Passport page");
    ctx.go("documents");
    for (let i = 0; i < 40 && document.getElementById("checks-card")?.hidden !== false; i++) await new Promise((r) => setTimeout(r, 100));
    const chips = [...document.querySelectorAll(".subnav a")].map((a) => a.getAttribute("href")).join(" ");
    if (chips !== "#work #documents #clients #invoices #time") throw new Error(`documents check: the Work sub-navigation is wrong (${chips})`);
    for (const id of ["drop", "file", "demo-docs", "phone-add", "docs-card", "docs", "checks-card", "pay-card"]) if (!document.getElementById(id)) throw new Error(`documents check: #${id} is missing`);
    if (document.getElementById("pay-card").hidden || document.querySelector("#checks-card table.pay")) throw new Error("documents check: the payments are not in their own card");
    window.scrollTo(0, 0);
  } },
  { name: "passport-link", show: async () => {
    ctx.go("passport");
    for (let i = 0; i < 40 && !document.getElementById("pp-rent"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 400));
    const rent = document.getElementById("pp-rent");
    rent.value = "1200"; rent.dispatchEvent(new Event("input", { bubbles: true }));
    // Click the icon inside the button (what a mouse often hits), not the button itself.
    document.querySelector("#pp-create svg path").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 600));
    document.getElementById("pp-card").scrollIntoView();
    // The signed link must carry the rent check card (on by default once a rent is typed).
    const link = document.getElementById("pp-link-text")?.value || "";
    const payload = JSON.parse(atob(link.split("#")[1].split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (!payload.claims.some((c) => c.k === "rentCard")) throw new Error("rent card check: the signed link has no rent check card");
    if (!Number.isInteger(payload.evidence?.userChosen)) throw new Error("passport check: the signed evidence has no userChosen count");
  } },
  // The builder table: each claim is Claim | Share as, then one row across both columns with what the viewer sees and
  // what it means.
  { name: "passport-builder-rows", show: async () => {
    const table = document.querySelector("#pp-card table.pp");
    if ([...table.querySelectorAll("thead th")].map((x) => x.textContent.trim()).join("|") !== "Claim|Share as") throw new Error("builder check: the header is not Claim | Share as");
    const claims = table.querySelectorAll("tr.pp-claim-row"), sees = table.querySelectorAll("tr.pp-sees-row");
    if (claims.length !== 6 || sees.length !== 6 || [...claims].some((r) => r.nextElementSibling?.classList.contains("pp-sees-row") !== true || r.children.length !== 2)) throw new Error("builder check: a claim is not two rows");
    if ([...sees].some((r) => r.children.length !== 1 || r.firstElementChild.colSpan !== 2 || !/^What the viewer sees:/.test(r.textContent.trim()))) throw new Error("builder check: the viewer row does not span both columns");
    const avg = document.getElementById("pp-sees-average");
    if (!avg.querySelector(".pp-sees-text b") || !/^(Yes means|The exact average|All counted deposits)/.test(avg.querySelector(".pp-means")?.textContent || "")) throw new Error(`builder check: no plain explanation for the average (${avg.textContent.trim().slice(0, 120)})`);
    if (!document.getElementById("pp-mode-average-yesno") || !document.querySelector('[data-claim="average"]')) throw new Error("builder check: the share buttons lost their ids");
    table.scrollIntoView({ block: "start" });
  } },
  { name: "passport-month", show: async () => {
    const card = document.getElementById("ms-card");
    if (!card) throw new Error("month check: no 'your month' card");
    const n = card.querySelectorAll(".ms-lines li").length;
    if (n < 2 || n > 3) throw new Error("month check: not 2–3 lines");
    card.scrollIntoView({ block: "start" });
    await new Promise((r) => setTimeout(r, 300));
  } },
  { name: "passport-timeline", show: async () => {
    const card = document.getElementById("tl-card");
    if (!card) throw new Error("timeline check: no income-by-month card");
    if (!card.querySelectorAll(".tl-bar").length) throw new Error("timeline check: no bars");
    const rows = card.querySelectorAll(".tl-table tbody tr").length;
    if (rows !== card.querySelectorAll(".tl-bar").length + 1) throw new Error("timeline check: the table does not list every month");
    card.querySelector(".tl-bar").focus(); // keyboard tooltip
    if (card.querySelector("#tl-tip").hidden) throw new Error("timeline check: no tooltip on focus");
    card.scrollIntoView({ block: "start" });
    await new Promise((r) => setTimeout(r, 300));
  } },
  { name: "jump-menu", show: async () => {
    // "Go to" on the passport with the sample read: every visible card by its heading; choosing one scrolls and focuses.
    window.scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 400)); // the list is rebuilt shortly after cards change
    const sel = document.getElementById("jump-sel");
    if (!sel || document.getElementById("jump").hidden) throw new Error("jump check: no Go to menu on the passport");
    if (document.querySelector("#jump .jump-label")?.textContent !== t("Go to")) throw new Error("jump check: the menu is not called “Go to”");
    // Page order: the passport, your month, income by month, proof strength, signs of editing, the cover letter, then the two short cards.
    const order = ["#pp-docs-line", "#pp-card", "#ms-card", "#tl-card", "#ps-card", "#tp-card", "#cl-card"].map((q) => document.querySelector(q));
    if (order.some((c) => !c)) throw new Error("order check: a Passport card is missing");
    const after = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (order.some((c, i) => i && !after(order[i - 1], c))) throw new Error("order check: the Passport cards are not in the expected order");
    const last2 = [...$("view").querySelectorAll(":scope > .grid > .card:not(.wide)")];
    if (last2.length !== 2 || !last2.every((c) => after(order.at(-1), c))) throw new Error("order check: “What you can prove” and “How strong is each proof?” are not at the end");
    if (sel.options[0].value !== "" || sel.options[0].text !== t("Choose a section")) throw new Error("jump check: no placeholder");
    const names = [...sel.options].slice(1).map((o) => o.text);
    if (names.length < 5) throw new Error(`jump check: only ${names.length} sections listed`);
    const tl = document.getElementById("tl-card");
    const i = names.indexOf(t("Income by month"));
    if (i < 0) throw new Error(`jump check: "Income by month" is not listed (${names.join(" | ")})`);
    const cards = [...$("view").querySelectorAll('.card, [id$="-card"]')].filter((c) => c.querySelector("h2") && c.getClientRects().length && !c.closest("[hidden]"));
    if (cards.findIndex((c) => c === tl) > -1 && names.length > cards.length) throw new Error("jump check: more sections than visible cards");
    sel.value = String(i); sel.dispatchEvent(new Event("change", { bubbles: true }));
    // Smooth scroll: wait until it settles (the card is further down now that the passport comes first).
    let y = -1;
    for (let k = 0; k < 40 && window.scrollY !== y; k++) { y = window.scrollY; await new Promise((r) => setTimeout(r, 250)); }
    const h = tl.querySelector("h2"), box = tl.getBoundingClientRect();
    if (document.activeElement !== h || h.getAttribute("tabindex") !== "-1") throw new Error("jump check: focus is not on the card's heading");
    if (box.top < 0 || box.top > innerHeight * 0.5) throw new Error(`jump check: the card is not in view (top ${Math.round(box.top)})`);
    if (sel.value !== "") throw new Error("jump check: the menu did not go back to its placeholder");
  } },
  { name: "jump-menu-open", show: async () => { window.scrollTo(0, 0); document.getElementById("jump-sel").focus(); } },
  { name: "passport-timeline-sample", show: async () => {
    // A fixed fictional year with low months, to see hatching, "low" labels and arrow-key navigation.
    const amounts = [3200, 2900, 1200, 3400, 3100, 0, 2800, 3600, 2500, 900, 3300, 3000];
    const series = amounts.map((amount, i) => ({ month: `2025-${String(i + 1).padStart(2, "0")}`, amount }));
    $("view")._timeline.showSample({ ok: true, series, claims: { average: { currency: "USD" } } });
    const card = document.getElementById("tl-card");
    if (card.querySelectorAll(".tl-bar.low").length !== 3) throw new Error("timeline check: low months not marked");
    const first = card.querySelector(".tl-bar"); first.focus();
    first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    if (document.activeElement !== card.querySelectorAll(".tl-bar")[1]) throw new Error("timeline check: arrow keys do not move between months");
    card.scrollIntoView({ block: "start" });
    await new Promise((r) => setTimeout(r, 300));
  } },
  { name: "passport-strength", show: async () => {
    const card = document.getElementById("ps-card");
    if (!card) throw new Error("strength check: no proof strength card");
    const n = Number(card.querySelector(".ps-num")?.textContent);
    if (!(n >= 0 && n <= 100)) throw new Error("strength check: score out of range");
    if (!card.querySelector(".ps-actions li")) throw new Error("strength check: no next steps");
    card.querySelector("details.ps-how summary").click();
    card.scrollIntoView({ block: "start" });
    await new Promise((r) => setTimeout(r, 300));
  } },
  { name: "passport-tamper", show: async () => {
    const card = document.getElementById("tp-card");
    if (!card) throw new Error("editing check: no card");
    await $("view")._tamper.run();
    const out = document.getElementById("tp-out")?.textContent || "";
    if (!/Checked \d+ document/.test(out)) throw new Error("editing check: no result");
    if (/fraud|fake|forged/i.test(out)) throw new Error("editing check: dishonest wording");
    document.getElementById("tp-card").scrollIntoView({ block: "start" });
  } },
  { name: "passport-tamper-sample", show: async () => {
    // The warning state, with fictional findings worded by the same code.
    const { lookSignals } = await import("./checks/tamper.js");
    $("view")._tamper.showSample([
      { docId: "s1", name: "bank-statement-2026-03.pdf (fictional)", by: "code", text: "The totals do not add up: Opening + money in − money out is 3,100, but the closing balance is 3,900. This can also mean one line was not read correctly; check the page." },
      ...lookSignals({ id: "s1", name: "bank-statement-2026-03.pdf (fictional)" }, { edited: true, reasons: [{ where: "closing balance", why: "The digits of the closing balance sit slightly higher than the rest of the line." }] }),
      { docId: "i9", name: "invoice-INV-1099.pdf (fictional)", by: "code", text: "It has the same invoice number (INV-1099) as invoice-INV-1099-v1.pdf, but a different amount." },
    ]);
    if (document.querySelectorAll("#tp-out .tp-list > li").length !== 2) throw new Error("editing check: sample warnings not grouped by document");
    document.getElementById("tp-card").scrollIntoView({ block: "start" });
  } },
  { name: "passport-template-loan", show: async () => {
    document.querySelector('input[name="pp-template"][value="loan"]').click();
    await new Promise((r) => setTimeout(r, 300));
    if (document.getElementById("pp-months").value !== "12") throw new Error("template check: Loan did not pick 12 months");
    if (!document.getElementById("pp-mode-stability-range")?.checked) throw new Error("template check: Loan did not share how steady the income is");
    if (!/Loan/.test(document.getElementById("pp-template-about").textContent)) throw new Error("template check: no description");
    document.getElementById("pp-mode-clients-exact").click(); // the user can still edit
    await new Promise((r) => setTimeout(r, 200));
    if (!/edited by you/.test(document.getElementById("pp-template-about").textContent)) throw new Error("template check: an edit is not shown");
    document.getElementById("pp-template-reset").click(); // back to the preset
    await new Promise((r) => setTimeout(r, 200));
    if (!document.getElementById("pp-mode-clients-range")?.checked) throw new Error("template check: reset did not restore the preset");
    document.querySelector(".pp-templates").scrollIntoView({ block: "start" });
  } },
  { name: "passport-template-rent", show: async () => {
    document.querySelector('input[name="pp-template"][value="rent"]').click();
    await new Promise((r) => setTimeout(r, 300));
    if (!document.getElementById("pp-rc-on")?.checked) throw new Error("template check: Rent did not include the rent check card");
    document.querySelector('input[name="pp-template"][value="visa"]').click();
    await new Promise((r) => setTimeout(r, 200));
    if (document.getElementById("pp-thr-hint").hidden || document.activeElement?.id !== "pp-thr") throw new Error("template check: Visa did not ask for the embassy's amount");
    document.querySelector('input[name="pp-template"][value="client"]').click();
    await new Promise((r) => setTimeout(r, 300));
    if (!document.getElementById("pp-mode-work-exact")?.checked) throw new Error("template check: New client does not share confirmed work samples");
    document.querySelector('input[name="pp-template"][value="rent"]').click();
    await new Promise((r) => setTimeout(r, 300));
  } },
  { name: "passport-shared-links", show: async () => {
    // A labelled one-time link, then the shared links list: opened / status, and revoke in one click.
    const forIn = document.getElementById("pp-for"); forIn.value = "Landlord, Elm St (fictional)"; forIn.dispatchEvent(new Event("change", { bubbles: true }));
    document.getElementById("pp-once").click();
    document.getElementById("pp-create").click();
    for (let i = 0; i < 30 && !document.querySelector("#pp-shared tbody tr"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 400));
    const rows = [...document.querySelectorAll("#pp-shared tbody tr")];
    const row = rows.find((r) => /Elm St/.test(r.textContent));
    if (!row || !/one-time/.test(row.textContent)) throw new Error("share check: the labelled one-time link is not listed");
    row.querySelector("[data-revoke]").click();
    for (let i = 0; i < 30 && !/revoked/.test(document.querySelector(`#pp-shared tr[data-id="${row.dataset.id}"]`)?.textContent || ""); i++) await new Promise((r) => setTimeout(r, 100));
    if (!/revoked/.test(document.querySelector(`#pp-shared tr[data-id="${row.dataset.id}"]`)?.textContent || "")) throw new Error("share check: one-click revoke did not work");
    document.getElementById("pp-shared").scrollIntoView({ block: "center" });
  } },
  { name: "passport-rent-card", show: async () => {
    // Preview: switch one line to yes/no only and hide another; the preview shows exactly that.
    document.getElementById("pp-rc-ratio-yesno").click();
    document.getElementById("pp-rc-evidence-hide").click();
    await new Promise((r) => setTimeout(r, 300));
    const prev = document.querySelector(".pp-rc-preview .rc-card");
    if (!prev) throw new Error("rent card check: no preview");
    if (!/at least 3× the rent/.test(prev.textContent) || /Evidence for each month/.test(prev.textContent)) throw new Error("rent card check: preview does not follow the choices");
    prev.scrollIntoView({ block: "center" });
    document.getElementById("pp-rc-ratio-show").click();
    document.getElementById("pp-rc-evidence-show").click();
  } },
  { name: "letter-receipt", show: async () => {
    document.getElementById("cl-write").click();
    await new Promise((r) => setTimeout(r, 300));
    if (!document.querySelector("dialog.receipt[open]")) throw new Error("receipt check: no privacy receipt before the cloud call");
  } },
  { name: "letter-written", show: async () => {
    document.getElementById("rc-approve").click();
    await new Promise((r) => setTimeout(r, 500));
    // The figures are a read-only block from code with the seal line, and the copy is what is shown.
    const L = $("view")._letter;
    // No link signed with these exact choices yet: no seal line, and the block says where the figures come from.
    const status = () => document.querySelector(".cl-seal-status").textContent;
    if (L.link()) throw new Error("letter check: a link signed with other choices is named");
    // No figures and no "Edit figures" until a link is signed with these choices.
    if (!/Create a signed link first to add your figures\./.test(status()) || /From my income passport|This letter itself is not signed/.test(L.text()) || document.getElementById("cl-edit-figs")) throw new Error("letter check: a strict letter has figures without a matching signed link");
    // Sign a link with these choices: now the letter names it.
    document.getElementById("pp-create").click();
    for (let i = 0; i < 40 && !L.link(); i++) await new Promise((r) => setTimeout(r, 100));
    const made = (getSettings().sharedPassports || []).at(-1);
    window.__strictLink = made.link;
    if (!L.link() || L.link().id !== made.id || !made.claimsHash) throw new Error("letter check: the link signed with these choices is not matched");
    const figs = document.getElementById("cl-figs");
    if (!figs || figs.tagName !== "PRE" || !L.sealed()) throw new Error("letter check: the figures are not a sealed read-only block");
    if (!/Figures from your signed link \(/.test(status())) throw new Error(`letter check: the block does not name the signed link (${status()})`);
    const text = L.text();
    if (!/From my income passport/.test(text) || !text.includes("These figures are the ones in my signed passport link below; open it to check them. This letter itself is not signed.\n" + made.link) || !/Kind regards/.test(text)) throw new Error("letter check: the copied letter lacks the figures, the seal line with its link or the closing");
    const signed = JSON.parse(atob(made.link.split("#")[1].split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (signed.strict !== true || !signed.excluded || !["selfReported", "unconfirmedRepair", "uncheckedStatement"].every((k) => Number.isInteger(signed.excluded[k]))) throw new Error("strict check: the signed link is not marked strict with its left-out counts");
    if (document.getElementById("cl-edit-figs")) throw new Error("strict check: Edit figures is shown on a strict letter");
    if (/certif|verified by/i.test(text.replace(/not verified by a bank/g, ""))) throw new Error("letter check: the letter claims a certification");
    document.getElementById("cl-card")?.scrollIntoView();
  } },
  // Every passport is strict: the builder says so at the top, with what was left out; there is no switch. Changing a choice
  // takes the figures out of the letter (no matching signed link), and changing it back brings them back.
  { name: "strict-builder", show: async () => {
    const box = document.getElementById("pp-strict-left");
    if (document.getElementById("pp-strict") || !box || box.closest("#pp-body").firstElementChild !== box) throw new Error("strict check: the builder has a switch, or the statement is not at the top");
    if (!/^Your passport does not include self-reported items \((nothing left out|1 left out: .+|\d+ left out: .+)\)\./.test(box.querySelector("b").textContent.trim())) throw new Error(`strict check: the owner statement is wrong (${box.textContent.trim().slice(0, 120)})`);
    const L = $("view")._letter;
    const was = document.querySelector('input[name="pp-mode-monthsAbove"]:checked').value;
    document.getElementById(`pp-mode-monthsAbove-${was === "yesno" ? "exact" : "yesno"}`).click();
    for (let i = 0; i < 20 && L.sealed(); i++) await new Promise((r) => setTimeout(r, 50));
    if (L.sealed() || document.getElementById("cl-figs") || !/Create a signed link first to add your figures\./.test(document.querySelector(".cl-seal-status").textContent) || /From my income passport/.test(L.text())) throw new Error("letter check: figures without a matching signed link");
    if (document.getElementById("cl-edit-figs") || document.getElementById("cl-restore-figs")) throw new Error("letter check: the figures can still be edited");
    document.getElementById("cl-figs-box").scrollIntoView({ block: "center" });
    window.__restoreFigs = async () => {
      document.getElementById(`pp-mode-monthsAbove-${was}`).click();
      for (let i = 0; i < 20 && !L.sealed(); i++) await new Promise((r) => setTimeout(r, 50));
      if (!L.sealed() || L.link()?.link !== window.__strictLink) throw new Error("letter check: the figures did not come back with the matching signed link");
    };
  } },
  { name: "confirmations-created", show: async () => {
    await window.__restoreFigs?.(); delete window.__restoreFigs;
    ctx.go("confirmations");
    await new Promise((r) => setTimeout(r, 600));
    const sel = document.getElementById("cf-pay");
    sel.value = [...sel.options].findIndex((o) => o.text.includes("Juniper"));
    document.getElementById("cf-title").value = "Packaging design";
    document.getElementById("cf-email").value = "hello@juniperlane.example";
    document.querySelector("#cf-form button[type=submit]").click();
    await new Promise((r) => setTimeout(r, 400));
  } },
  { name: "confirmations-answered", show: async () => {
    const { cloud } = await import("./cloud-store.js");
    const { answerRequest } = await import("./confirm/requests.js");
    const { getSettings } = await import("./settings.js");
    const req = getSettings().confirmRequests.at(-1);
    await answerRequest(cloud, req.id, { paid: true, work: true, quote: "Delivered on time and easy to work with." });
    document.getElementById("cf-refresh").click();
    await new Promise((r) => setTimeout(r, 400));
  } },
  { name: "passport-confirmed", show: async () => {
    ctx.go("documents");
    for (let i = 0; i < 40 && !/Client-confirmed\s*[1-9]/.test(document.getElementById("checks-card")?.textContent || ""); i++) await new Promise((r) => setTimeout(r, 100));
    if (!/Client-confirmed\s*[1-9]/.test(document.getElementById("checks-card")?.textContent || "")) throw new Error("checks: the client's answer is not counted");
    document.getElementById("checks-card")?.scrollIntoView();
  } },
  { name: "portfolio-ready", show: async () => {
    ctx.go("portfolio");
    await new Promise((r) => setTimeout(r, 900));
    document.querySelector("[data-pick]").click(); // oldest = the picture sample
    await new Promise((r) => setTimeout(r, 300));
    document.getElementById("pf-editor")?.scrollIntoView();
    // The exported picture must have the email covered (black pixels in the middle of its box).
    const p = await $("view")._pf.selected();
    const { redactedPng } = await import("./portfolio/render.js");
    const bmp = await createImageBitmap(await redactedPng(await createImageBitmap(p.blob), p));
    const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext("2d"); g.drawImage(bmp, 0, 0);
    const w = p.words.find((x) => x.text.includes("@"));
    const [r, gg, b] = g.getImageData(Math.round(w.x + w.w / 2), Math.round(w.y + w.h / 2), 1, 1).data;
    if (r + gg + b > 120) throw new Error(`export check: email not covered (rgb ${r},${gg},${b})`);
  } },
  { name: "portfolio-edited", show: async () => {
    document.getElementById("pf-style-blur").click();
    await new Promise((r) => setTimeout(r, 300));
    // A brush stroke over the logo, as a mouse would draw it.
    const red = document.getElementById("pf-red"), r = red.getBoundingClientRect();
    const pt = (fx, fy) => ({ clientX: r.left + fx * r.width, clientY: r.top + fy * r.height, pointerId: 1, button: 0, bubbles: true });
    red.dispatchEvent(new PointerEvent("pointerdown", pt(0.08, 0.2)));
    for (let k = 1; k <= 8; k++) red.dispatchEvent(new PointerEvent("pointermove", pt(0.08 + k * 0.02, 0.2 + k * 0.015)));
    red.dispatchEvent(new PointerEvent("pointerup", pt(0.24, 0.32)));
    await new Promise((r) => setTimeout(r, 300));
    // "Show area" across the email must NOT uncover it (hidden words are drawn last).
    const p0 = await $("view")._pf.selected();
    const em = p0.words.find((x) => x.text.includes("@"));
    const fx = (x) => x / p0.width, fy = (y) => y / p0.height;
    document.getElementById("pf-tool-show").click();
    red.dispatchEvent(new PointerEvent("pointerdown", pt(fx(em.x), fy(em.y + em.h / 2))));
    red.dispatchEvent(new PointerEvent("pointermove", pt(fx(em.x + em.w), fy(em.y + em.h / 2))));
    red.dispatchEvent(new PointerEvent("pointerup", pt(fx(em.x + em.w), fy(em.y + em.h / 2))));
    document.getElementById("pf-tool-hide").click();
    await new Promise((r) => setTimeout(r, 300));
    // Exported blur: covered words must be flat colour (no letter shapes): low spread of brightness inside each box.
    const p1 = await $("view")._pf.selected();
    const { redactedPng } = await import("./portfolio/render.js");
    const { padBox } = await import("./portfolio/detect.js");
    const bmp = await createImageBitmap(await redactedPng(await createImageBitmap(p1.blob), p1));
    const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext("2d"); g.drawImage(bmp, 0, 0);
    for (const w of p1.hidden.map((i) => p1.words[i]).filter((x) => x.h >= 20)) {
      const b = padBox(w), inner = { x: b.x + b.h * 0.25, y: b.y + b.h * 0.25, w: Math.max(1, Math.min(b.h, b.w - b.h * 0.5)), h: b.h * 0.5 };
      const d = g.getImageData(Math.round(inner.x), Math.round(inner.y), Math.round(inner.w), Math.round(inner.h)).data;
      const lum = []; for (let k = 0; k < d.length; k += 4) lum.push(0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2]);
      const mean = lum.reduce((a, v) => a + v, 0) / lum.length, sd = Math.sqrt(lum.reduce((a, v) => a + (v - mean) ** 2, 0) / lum.length);
      if (sd > 14) throw new Error(`blur check: "${w.text}" still has letter detail (spread ${sd.toFixed(1)})`);
    }
    $("view")._pf.setCompare(35);
    document.getElementById("pf-editor")?.scrollIntoView();
  } },
  { name: "portfolio-linked", show: async () => {
    $("view")._pf.setCompare(0);
    const sel = document.getElementById("pf-confirm");
    sel.value = sel.options[1]?.value || "";
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
    document.getElementById("pf-link")?.scrollIntoView({ block: "center" });
  } },
  { name: "case-study-receipt", show: async () => {
    // Hide one more word AFTER the editor was built, and add a box: neither may reach the payload.
    document.querySelector(".pf-more summary")?.click();
    [...document.querySelectorAll('.pf-more [data-word]')].find((b) => b.textContent.includes("refresh"))?.click();
    await new Promise((r) => setTimeout(r, 300));
    document.getElementById("pf-addbox").click();
    await new Promise((r) => setTimeout(r, 300));
    document.getElementById("pf-cs-note").value = "Made for Okafor, see maya@bloomstudio.example";
    document.getElementById("pf-cs-write").click();
    await new Promise((r) => setTimeout(r, 300));
    const sent = document.querySelector("dialog.receipt .rc-json").textContent;
    const p = await $("view")._pf.selected();
    const { coveredWords } = await import("./portfolio/detect.js");
    const gone = coveredWords(p);
    if (!p.words.some((w, i) => w.text === "refresh" && gone.includes(i))) throw new Error("receipt check: the word hidden after the editor was built is not hidden");
    const shown = new Set(p.words.filter((_, i) => !gone.includes(i)).map((w) => w.text));
    const leak = gone.map((i) => p.words[i].text).filter((t) => t.length >= 4 && !shown.has(t) && sent.includes(t));
    if (leak.length) throw new Error(`receipt check: hidden words in the case-study payload: ${leak.join(", ")}`);
  } },
  { name: "case-study-written", show: async () => {
    document.getElementById("rc-approve").click();
    await new Promise((r) => setTimeout(r, 20));
    if (!document.getElementById("pf-cs-write").disabled) throw new Error("busy check: the button must be disabled while the request runs");
    await new Promise((r) => setTimeout(r, 500));
    document.getElementById("pf-cs-out")?.scrollIntoView({ block: "center" });
  } },
  { name: "demo-documents", show: async () => {
    ctx.go("documents");
    await new Promise((r) => setTimeout(r, 300));
    document.getElementById("demo-docs").click();
    const { listDocs } = await import("./intake/intake.js");
    let names = [];
    for (let t = 0; t < 40 && !names.includes("invoice-INV-1055.pdf"); t++) { await new Promise((r) => setTimeout(r, 250)); names = (await listDocs()).map((d) => d.name); }
    if (!names.includes("statement-2026-05.csv") || !names.includes("invoice-INV-1055.pdf")) throw new Error("demo check: sample documents were not added");
    document.getElementById("docs-card")?.scrollIntoView();
  } },
  // Adding the sample twice: one compact line ("N files skipped (already added)") with a Details list, not one block per file.
  { name: "documents-skipped", show: async () => {
    const { listDocs } = await import("./intake/intake.js");
    for (let t = 0; t < 80 && (await listDocs()).some((d) => ["reading"].includes(d.status)); t++) await new Promise((r) => setTimeout(r, 200));
    for (let t = 0; t < 150 && document.getElementById("demo-docs").disabled; t++) await new Promise((r) => setTimeout(r, 200)); // the first add is still reading
    document.getElementById("skipped").innerHTML = "";
    document.getElementById("demo-docs").click();
    for (let i = 0; i < 60 && !document.querySelector("#skipped .notice"); i++) await new Promise((r) => setTimeout(r, 100));
    const box = document.getElementById("skipped"), n = box.querySelector(".notice");
    if (!n || box.querySelectorAll(".notice").length !== 1 || box.querySelector(".state-msg")) throw new Error("skipped check: not one compact notice");
    const m = n.querySelector(".notice-line").textContent.match(/^(\d+) files skipped \(already added\)$/);
    if (!m || Number(m[1]) < 10) throw new Error(`skipped check: the line is wrong (${n.textContent.trim().slice(0, 80)})`);
    if (n.querySelectorAll(".notice-more li").length !== Number(m[1]) || n.querySelector(".notice-more").open) throw new Error("skipped check: the Details list is wrong or open");
    if (n.getBoundingClientRect().height > 60) throw new Error(`skipped check: the notice is not compact (${Math.round(n.getBoundingClientRect().height)}px)`);
    document.getElementById("add-card").scrollIntoView({ block: "start" });
  } },
  { name: "documents-skipped-details", show: async () => {
    const n = document.querySelector("#skipped .notice");
    n.querySelector(".notice-more summary").click();
    await new Promise((r) => setTimeout(r, 100));
    if (!n.querySelector(".notice-more").open) throw new Error("skipped check: Details did not open");
    window.__closeSkipped = () => { n.querySelector("[data-notice-close]").click(); if (document.querySelector("#skipped .notice")) throw new Error("skipped check: the close button did not work"); };
  } },
  // Find a document: search, type, status, and the date and amount ranges under "More filters" (code, on this device).
  { name: "documents-filter", show: async () => {
    window.__closeSkipped?.(); delete window.__closeSkipped;
    const { listDocs } = await import("./intake/intake.js");
    const { filterDocs } = await import("./views/documents.js");
    const all = await listDocs();
    const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); };
    const shownIds = () => [...document.querySelectorAll("#docs > li.doc")].map((li) => li.dataset.id);
    const expect = (f, what) => {
      const want = filterDocs(all, { q: "", kind: "all", status: "all", from: "", to: "", min: "", max: "", ...f }).map((d) => d.id);
      const got = shownIds();
      if (got.length !== Math.min(5, want.length) || got.some((id) => !want.includes(id))) throw new Error(`filter check (${what}): shows ${got.length}, expected ${Math.min(5, want.length)} of ${want.length}`);
      return want.length;
    };
    set("docs-q", "INV-1055");
    if (expect({ q: "INV-1055" }, "search") < 1 || ![...document.querySelectorAll("#docs > li.doc")].every((li) => /1055/.test(li.textContent))) throw new Error("filter check: search by invoice number");
    set("docs-q", "juniper");
    if (expect({ q: "juniper" }, "client") < 1) throw new Error("filter check: search by client found nothing");
    set("docs-q", "");
    set("docs-kind", "statement");
    if (expect({ kind: "statement" }, "type") < 2 || ![...document.querySelectorAll("#docs > li.doc .doc-sum")].every((x) => /Statement/.test(x.textContent))) throw new Error("filter check: type Statements");
    set("docs-kind", "all"); set("docs-st", "look"); expect({ status: "look" }, "needs a look");
    set("docs-st", "read"); expect({ status: "read" }, "read");
    set("docs-st", "all");
    document.getElementById("docs-more").open = true;
    set("docs-kind", "invoice"); set("docs-min", "1000"); set("docs-max", "2000");
    const n = expect({ kind: "invoice", min: "1000", max: "2000" }, "amount");
    if (n < 1 || !/of \d+ documents match/.test(document.getElementById("docs-shown").textContent) || document.getElementById("docs-clear").hidden) throw new Error("filter check: no count or no Clear filters");
    set("docs-from", "2026-03-01"); set("docs-to", "2026-06-30");
    expect({ kind: "invoice", min: "1000", max: "2000", from: "2026-03-01", to: "2026-06-30" }, "dates");
    document.getElementById("docs-card").scrollIntoView({ block: "start" });
  } },
  { name: "documents-show-all", show: async () => {
    document.getElementById("docs-clear").click();
    document.getElementById("docs-more").open = false;
    const { listDocs } = await import("./intake/intake.js");
    const n = (await listDocs()).length;
    if (document.getElementById("docs-count").textContent !== `(${n})` || !/No limit on the number of documents/.test(document.getElementById("docs-card").textContent)) throw new Error("show-all check: no count or no 'no limit' line");
    if (document.querySelectorAll("#docs > li.doc").length !== Math.min(5, n)) throw new Error("show-all check: the list does not start with 5");
    const b = document.getElementById("docs-all");
    if (b.hidden || b.textContent !== `Show all (${n})`) throw new Error(`show-all check: the button says "${b.textContent}"`);
    b.click();
    if (document.querySelectorAll("#docs > li.doc").length !== n || b.textContent !== "Show less" || b.getAttribute("aria-expanded") !== "true") throw new Error("show-all check: Show all did not list every document");
    b.click();
    if (document.querySelectorAll("#docs > li.doc").length !== 5) throw new Error("show-all check: Show less did not collapse the list");
    const added = [...document.querySelectorAll("#docs > li.doc")].map((li) => li.dataset.id);
    const newest = (await listDocs()).sort((a, c) => String(c.addedAt).localeCompare(String(a.addedAt))).slice(0, 5).map((d) => d.id);
    if (added.join() !== newest.join()) throw new Error("show-all check: the 5 shown are not the most recent");
    document.getElementById("docs-card").scrollIntoView({ block: "start" });
  } },
  { name: "payments-filter", show: async () => {
    const card = document.getElementById("pay-card");
    const rows = () => [...card.querySelectorAll("tbody tr")];
    const total = Number((document.getElementById("pay-count").textContent.match(/\d+/) || [0])[0]);
    if (card.hidden || total < 6 || rows().length !== 5) throw new Error(`payments check: not collapsed to 5 rows (${rows().length} of ${total})`);
    const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); };
    set("pay-q", "juniper");
    if (!rows().length || !rows().every((r) => /juniper/i.test(r.textContent))) throw new Error("payments check: the payer search does not work");
    set("pay-q", ""); set("pay-level", "cross-checked");
    if (!rows().length || !rows().every((r) => r.querySelector(".lvl-cross-checked"))) throw new Error("payments check: the evidence filter does not work");
    const shown = document.getElementById("pay-shown").textContent, found = Number((shown.match(/^(\d+) of \d+ payments match/) || [])[1]);
    if (!found) throw new Error(`payments check: no count (${shown})`);
    const b = document.getElementById("pay-all");
    if (found > 5) { b.click(); if (rows().length !== found || b.textContent !== "Show less") throw new Error("payments check: Show all does not list every match"); }
    else if (!b.hidden || rows().length !== found) throw new Error("payments check: rows and count differ");
    card.scrollIntoView({ block: "start" });
  } },
  // Reconciliation (Work → Documents): the four evidence levels as a 2 × 2 grid, the statement totals folded under one line
  // (those that do not add up stay in view), "Things to look at" compact.
  { name: "reconciliation", show: async () => {
    const card = document.getElementById("checks-card");
    if (!card || card.hidden) throw new Error("reconciliation check: no card");
    const h = card.querySelector("h2");
    if (!/^Reconciliation/.test(h.textContent.trim())) throw new Error(`reconciliation check: the heading is "${h.textContent.trim()}"`);
    await new Promise((r) => setTimeout(r, 400)); // the Go to menu is rebuilt shortly after cards change
    if (![...document.getElementById("jump-sel").options].some((o) => o.text === "Reconciliation")) throw new Error("reconciliation check: not in the Go to menu");
    if (!/Reconcile statements/.test(document.getElementById("onpage")?.textContent || "")) throw new Error("reconciliation check: not in the On this page list");
    const tiles = [...card.querySelectorAll(".levels .lvl-tile")], box = tiles.map((x) => x.getBoundingClientRect());
    const order = tiles.map((x) => x.querySelector(".lvl").className.replace(/.*lvl-/, ""));
    if (order.join() !== "self-reported,documented,cross-checked,client-confirmed") throw new Error(`reconciliation check: level order ${order}`);
    if (Math.abs(box[0].top - box[1].top) > 1 || Math.abs(box[2].top - box[3].top) > 1 || box[2].top <= box[0].bottom - 1 || Math.abs(box[0].left - box[2].left) > 1) throw new Error("reconciliation check: the levels are not a 2 × 2 grid");
    if (tiles.some((x) => !x.querySelector(".lvl-bar i") || !/^\d+$/.test(x.querySelector("b").textContent))) throw new Error("reconciliation check: a tile has no count or bar");
    const line = document.getElementById("tot-line")?.textContent || "";
    const m = line.match(/^(\d+) statements? adds? up · (\d+) (?:don't|doesn't) add up/);
    if (!m || Number(m[1]) < 10) throw new Error(`reconciliation check: no one-line summary (${line})`);
    const ok = document.getElementById("tot-ok"), b = card.querySelector("button[data-totals]");
    if (!ok.hidden || b.textContent.trim() !== "Show all" || b.getAttribute("aria-expanded") !== "false") throw new Error("reconciliation check: the totals are not folded");
    const bad = [...card.querySelectorAll(".checks.compact:not(#tot-ok) li")].length;
    if (Number(m[2]) && bad < Number(m[2])) throw new Error("reconciliation check: a statement that does not add up is hidden");
    b.click();
    const ok2 = document.getElementById("tot-ok"), b2 = card.querySelector("button[data-totals]");
    if (ok2.hidden || ok2.querySelectorAll("li").length !== Number(m[1]) || b2.textContent.trim() !== "Show less" || b2.getAttribute("aria-expanded") !== "true" || document.activeElement !== b2) throw new Error("reconciliation check: Show all does not list every statement");
    b2.click();
    if (!document.getElementById("tot-ok").hidden) throw new Error("reconciliation check: Show less does not fold them");
    if (!card.querySelector("h3.sub + ul.checks.compact")) throw new Error("reconciliation check: Things to look at is not compact");
    card.scrollIntoView({ block: "start" });
  } },
  // A level's tip: opened by a tap (and by hover or keyboard focus), Esc closes; the "Count as income" tip on focus.
  { name: "reconciliation-level-tip", show: async () => {
    const card = document.getElementById("checks-card");
    const tile = card.querySelectorAll(".lvl-tile")[2], btn = tile.querySelector(".lvl-btn"), pop = document.getElementById(btn.getAttribute("aria-controls"));
    if (!pop || btn.hasAttribute("aria-describedby") || pop.querySelectorAll("li").length < 2) throw new Error("level tip check: the tile's tip is not a plain disclosure");
    if (!/Cross-checked:/.test(pop.textContent) || !/proof strength/.test(pop.textContent)) throw new Error(`level tip check: wrong text (${pop.textContent.slice(0, 80)})`);
    const shown = () => getComputedStyle(pop).display !== "none";
    if (shown()) throw new Error("level tip check: open before it is asked for");
    btn.click();
    if (!shown() || btn.getAttribute("aria-expanded") !== "true") throw new Error("level tip check: a tap does not open it");
    btn.focus();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    if (shown() || btn.getAttribute("aria-expanded") !== "false") throw new Error("level tip check: Esc does not close it");
    const count = card.querySelector(".act-tip button[data-count]");
    if (count) {
      const tip = document.getElementById(count.getAttribute("aria-describedby"));
      if (!tip || !/You can undo it\./.test(tip.textContent) || !/does not raise your proof strength/.test(tip.textContent) || !/sees that you chose it/.test(tip.textContent)) throw new Error("count tip check: no true tip");
      count.focus();
      if (getComputedStyle(tip).display === "none") throw new Error("count tip check: not shown on keyboard focus");
      count.blur();
    }
    btn.blur();
    card.scrollIntoView({ block: "start" });
    btn.click(); // left open for the screenshot (the next screen's first click closes it)
    await new Promise((r) => setTimeout(r, 100));
  } },
  // "Count as income": the deposit is counted as self-reported (the person's own choice), never as documented; "Don't
  // count" puts it back. Proof strength is not raised by it.
  { name: "count-as-income", show: async () => {
    const card = document.getElementById("checks-card");
    const count = card.querySelector(".act-tip button[data-count]");
    if (!count) throw new Error("count check: the demo has no deposit to count");
    const key = count.dataset.count;
    const { proofStrength, WINDOW } = await import("./engine/strength.js");
    const { computeClaims } = await import("./engine/proof.js");
    const score = () => { const r = lastChecks(), st = (ctx.docs || []).filter((d) => d.kind === "statement" && ["green", "yellow"].includes(d.status) && d.data);
      return proofStrength(computeClaims({ payments: r.payments, statements: st, months: WINDOW }), r.payments, { today: ctx.today || localToday() }); };
    const before = score(), wait = async (ok) => { for (let i = 0; i < 40 && !ok(); i++) await new Promise((r) => setTimeout(r, 100)); };
    count.click();
    await wait(() => lastChecks()?.payments.some((p) => p.key === key));
    const p = lastChecks().payments.find((x) => x.key === key);
    if (!p || p.level !== "self-reported" || !p.userChosen) throw new Error(`count check: the counted deposit is ${p?.level}, not self-reported by choice`);
    const after = score();
    if (after.parts.some((x, i) => x.points > before.parts[i].points)) throw new Error("count check: a deposit counted by choice raised proof strength");
    const lvl = document.getElementById("pay-level"); lvl.value = "self-reported"; lvl.dispatchEvent(new Event("change", { bubbles: true }));
    const row = [...document.querySelectorAll("#pay-body tr")].find((tr) => tr.querySelector(`[data-count="${CSS.escape(key)}"][data-undo]`));
    if (!row || !/You chose to count it as income, so it is self-reported/.test(row.textContent) || !row.querySelector(".lvl-self-reported")) throw new Error("count check: the payment row does not say it was your choice");
    const undoTip = document.getElementById(row.querySelector("[data-undo]").getAttribute("aria-describedby"));
    if (!/no longer shows it as your own choice/.test(undoTip?.textContent || "")) throw new Error("count check: the Don't count tip is not updated");
    row.scrollIntoView({ block: "center" });
    await new Promise((r) => setTimeout(r, 50));
    window.__countKey = key;
  } },
  { name: "count-as-income-undo", show: async () => {
    const key = window.__countKey;
    document.querySelector(`#pay-body [data-count="${CSS.escape(key)}"][data-undo]`).click();
    for (let i = 0; i < 40 && lastChecks()?.payments.some((p) => p.key === key); i++) await new Promise((r) => setTimeout(r, 100));
    if (lastChecks().payments.some((p) => p.key === key) || !lastChecks().notCounted.some((n) => n.key === key)) throw new Error("count check: Don't count did not put it back");
    const lvl = document.getElementById("pay-level"); lvl.value = "all"; lvl.dispatchEvent(new Event("change", { bubbles: true }));
    document.getElementById("checks-card").scrollIntoView({ block: "start" });
  } },
  // ?mockfail=direction (node tools/smoke.mjs --pages index.html --query mockfail=direction): the October picture is read
  // with the BLOOM credit as a debit, as Gemini Nano did; code flips that one line, and the document is yellow with the note.
  ...(aiMode === "mock" && new URLSearchParams(location.search).getAll("mockfail").some((v) => v.startsWith("direction")) ? [{ name: "statement-direction-repaired", show: async () => {
    const { listDocs, addFiles } = await import("./intake/intake.js");
    ctx.go("documents");
    if (!ai.deviceReady()) await ai.prepareDeviceModel();
    const name = "statement-2026-10.png";
    if (!(await listDocs()).some((d) => d.name === name)) {
      const blob = await (await fetch("data/demo/" + name)).blob();
      await addFiles([new File([blob], name, { type: "image/png" })], ai);
    }
    let d = null;
    for (let i = 0; i < 60 && !["green", "yellow", "red"].includes((d = (await listDocs()).find((x) => x.name === name))?.status); i++) await new Promise((r) => setTimeout(r, 100));
    if (d?.status !== "yellow" || !/^The direction of “BLOOM STUDIO LLC ACH 4471” was corrected by code/.test(d.warnings[0] || "")) throw new Error(`direction check: not repaired (${d?.status}: ${(d?.warnings || []).join(" ")})`);
    const bloom = d.data.lines.find((l) => /BLOOM/.test(l.description));
    if (bloom.direction !== "credit" || d.data.period.to !== "2026-10-31") throw new Error("direction check: the line or the period is wrong");
    for (let i = 0; i < 40 && !document.getElementById("docs-q"); i++) await new Promise((r) => setTimeout(r, 100));
    const q = document.getElementById("docs-q"); q.value = "statement-2026-10"; q.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 300));
    const li = document.querySelector(`#docs > li.doc[data-id="${d.id}"]`);
    if (!li || !/was corrected by code/.test(li.textContent) || !li.querySelector(".chip-repaired")) throw new Error("direction check: the note or the chip is not shown on the document");
    // The flipped credit is self-reported and not counted until confirmed on its payment row.
    const key = `${d.id}:${d.data.lines.indexOf(bloom)}`;
    for (let i = 0; i < 40 && !lastChecks()?.payments.some((p) => p.key === key); i++) await new Promise((r) => setTimeout(r, 100));
    const pay = () => lastChecks().payments.find((p) => p.key === key);
    if (pay()?.level !== "self-reported" || !pay().repairPending) throw new Error(`direction check: the corrected line is ${pay()?.level}, not self-reported until confirmed`);
    const q2 = document.getElementById("pay-q"); q2.value = String(bloom.amount); q2.dispatchEvent(new Event("input", { bubbles: true }));
    const btn = document.querySelector(`[data-confirm-line="${CSS.escape(key)}"]:not([data-undo])`);
    if (!btn || !btn.closest("tr").querySelector(".chip-repaired")) throw new Error("direction check: no chip or Confirm this line on the payment row");
    btn.click();
    for (let i = 0; i < 40 && pay()?.repairPending; i++) await new Promise((r) => setTimeout(r, 100));
    if (pay()?.level === "self-reported" || !/confirmed by you/.test(pay().how)) throw new Error("direction check: confirming the line did not count it");
    q2.value = ""; q2.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("docs-card").scrollIntoView({ block: "start" });
  } }, { name: "statement-direction-cleared", show: async () => {
    const q = document.getElementById("docs-q"); q.value = ""; q.dispatchEvent(new Event("input", { bubbles: true }));
  } }] : []),
  // "On this page": every page has 1–5 short sentences under the lead; closing it is remembered for that page.
  { name: "on-this-page", show: async () => {
    if (!document.getElementById("pay-all").hidden && document.getElementById("pay-all").textContent === "Show less") document.getElementById("pay-all").click();
    const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); };
    set("pay-level", "all");
    const { onPageRoutes } = await import("./views/onpage.js");
    const need = [...Object.values(AREAS).flat().map(([r]) => r), "settings", "model", "trust"];
    const missing = need.filter((r) => !onPageRoutes().includes(r));
    if (missing.length) throw new Error(`on-this-page check: no list for ${missing.join(", ")}`);
    for (const r of need) {
      const div = document.createElement("div"); div.innerHTML = onPageHTML(r);
      const items = [...div.querySelectorAll("li")].map((li) => li.textContent);
      if (items.length < 1 || items.length > 5) throw new Error(`on-this-page check: ${r} has ${items.length} items`);
      const bad = items.find((x) => !/^[A-Z][a-z]+\b/.test(x) || x.length > 90 || !/[.)]$/.test(x));
      if (bad) throw new Error(`on-this-page check: "${bad}" (${r}) is not one short sentence starting with a verb`);
    }
    window.scrollTo(0, 0);
    const d = document.getElementById("onpage");
    if (!d?.open || d.dataset.route !== "documents" || d.querySelectorAll("li").length !== 4) throw new Error("on-this-page check: the Documents list is not shown open");
    if (d.compareDocumentPosition(document.querySelector(".view-lead")) & Node.DOCUMENT_POSITION_FOLLOWING) throw new Error("on-this-page check: the list is not under the lead");
    d.querySelector("summary").click();
    await new Promise((r) => setTimeout(r, 100));
    ctx.go("work"); await new Promise((r) => setTimeout(r, 200));
    if (!document.getElementById("onpage")?.open) throw new Error("on-this-page check: closing it on one page closed it on another");
    ctx.go("documents"); await new Promise((r) => setTimeout(r, 200));
    if (document.getElementById("onpage")?.open !== false) throw new Error("on-this-page check: the closed state was not remembered");
    document.querySelector("#onpage summary").click();
    await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("onpage").open) throw new Error("on-this-page check: it did not open again");
    window.scrollTo(0, 0);
  } },
  { name: "extras-money", show: async () => {
    const { listDocs } = await import("./intake/intake.js"); // wait until the sample is fully read
    for (let t = 0; t < 60 && (await listDocs()).some((d) => ["reading", "waiting"].includes(d.status)); t++) await new Promise((r) => setTimeout(r, 200));
    ctx.go("extras");
    for (let t = 0; t < 30 && !document.getElementById("mx-safe")?.textContent.includes("$"); t++) await new Promise((r) => setTimeout(r, 200));
    if (!document.getElementById("mx-safe")?.textContent.includes("$")) throw new Error("extras check: no safe-to-spend amount");
    const tax = document.getElementById("mx-tax");
    tax.value = "15"; tax.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));
  } },
  { name: "extras-pots", show: async () => {
    // Rent and Taxes pots feed safe to spend.
    const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); };
    const before = Number(document.getElementById("mx-bills").value);
    set("mx-rent", "1500"); set("mx-rent-saved", "300"); set("mx-tax-saved", "200");
    await new Promise((r) => setTimeout(r, 200));
    if (!/This month: put \$1,200 in/.test(document.getElementById("pot-rent-out").textContent)) throw new Error("pots check: rent pot math");
    if (!(Number(document.getElementById("mx-bills").value) <= before)) throw new Error("pots check: untouched bills did not follow the rent");
    if (!/Rent pot \(this month\)/.test(document.getElementById("mx-safe").textContent)) throw new Error("pots check: the rent pot does not feed safe to spend");
    document.querySelector(".pots").scrollIntoView({ block: "center" });
  } },
  // The Money area's sub-pages: each shows only its own cards, with the sub-navigation chips.
  { name: "money-taxes", show: async () => {
    ctx.go("money-taxes");
    for (let i = 0; i < 40 && !document.getElementById("mx-tax-out")?.textContent.includes("$"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("mx-tax-out")?.textContent.includes("$")) throw new Error("money check: no tax estimate on the Taxes page");
    if (document.getElementById("mx-safe") || document.getElementById("rm-slot") || document.getElementById("ac-slot")) throw new Error("money check: the Taxes page shows other cards");
    if (!/Income tax at your rate \(15%\)/.test(document.getElementById("mx-tax-out").textContent)) throw new Error("money check: the Taxes page does not use the rate typed on the Overview");
    const chips = [...document.querySelectorAll(".subnav a")].map((a) => a.textContent);
    if (chips.join("|") !== "Overview|Taxes|Reminders|Accountant|Find an accountant (preview)" || document.querySelector('.subnav a[aria-current="page"]')?.getAttribute("href") !== "#money-taxes") throw new Error(`money check: wrong sub-navigation (${chips.join(", ")})`);
  } },
  { name: "money-reminders", show: async () => {
    ctx.go("money-reminders");
    for (let i = 0; i < 40 && !document.getElementById("rm-card"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("rm-card") || document.getElementById("mx-safe") || document.getElementById("ac-slot")) throw new Error("money check: the Reminders page does not show only the reminders");
  } },
  { name: "money-accountant", show: async () => {
    ctx.go("money-accountant");
    for (let i = 0; i < 40 && !(document.getElementById("ac-card") && document.getElementById("rr-card")); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.querySelector("#view .bk-entry") || !document.getElementById("ac-card") || !document.getElementById("rr-card")) throw new Error("money check: the Accountant page is missing a card");
    if (document.getElementById("mx-safe") || document.getElementById("rm-card")) throw new Error("money check: the Accountant page shows other cards");
    await new Promise((r) => setTimeout(r, 400));
    if (document.getElementById("jump").hidden || document.getElementById("jump-sel").options.length < 4) throw new Error("money check: no Go to menu on the Accountant page");
  } },
  { name: "reminders", show: async () => {
    let b = document.querySelector('#rm-card [data-write]');
    for (let t = 0; t < 6 && !b && ctx.device.state !== "unavailable"; t++) { // documents may still be read: open Extras again
      ctx.go("passport"); await new Promise((r) => setTimeout(r, 300)); ctx.go("money-reminders"); await new Promise((r) => setTimeout(r, 900));
      b = document.querySelector('#rm-card [data-write]');
    }
    if (!b && ctx.device.state === "unavailable") return; // invoice pictures are not read without private AI: nothing to remind
    if (!b) throw new Error("reminder check: no late invoice listed");
    b.click();
    const ta = () => document.querySelector("#rm-card textarea");
    for (let t = 0; t < 30 && (!ta() || ta().value === "Writing…"); t++) await new Promise((r) => setTimeout(r, 150));
    const li = b.closest(".rm-row");
    if (!/INV-\d+/.test(ta().value) || !li.querySelector("[data-mail]").href.startsWith("mailto:")) throw new Error("reminder check: no draft or mailto link");
    ta().value += "\nPS: typed by me"; ta().dispatchEvent(new Event("input", { bubbles: true }));
    li.querySelector('[data-tone="firm"]').click();
    for (let t = 0; t < 30 && ta().readOnly; t++) await new Promise((r) => setTimeout(r, 150));
    if (li.querySelector(".rm-restore").hidden) throw new Error("reminder check: an edit was replaced without a way to restore it");
    li.querySelector("[data-restore]").click();
    li.querySelector('[data-tone="friendly"]').click();
    for (let t = 0; t < 30 && ta().readOnly; t++) await new Promise((r) => setTimeout(r, 150));
    if (li.querySelector(".rm-restore").hidden) throw new Error("reminder check: a restored edit was lost on the next tone change");
    document.getElementById("rm-card").scrollIntoView();
  } },
  { name: "clients", show: async () => {
    ctx.go("clients");
    for (let t = 0; t < 40 && !document.getElementById("cl-add-h"); t++) await new Promise((r) => setTimeout(r, 150));
    if (!document.getElementById("cl-add-h")) throw new Error("clients check: page did not load");
    for (let k = 0; k < 10 && document.querySelector("[data-addname]"); k++) { document.querySelector("[data-addname]").click(); await new Promise((r) => setTimeout(r, 500)); }
    const cards = [...document.querySelectorAll(".cl-card")];
    if (cards.length < 2) throw new Error("clients check: client cards missing");
    if (ctx.device.state !== "unavailable" && !cards.some((c) => /\d+ of \d+/.test(c.textContent))) throw new Error("clients check: no on-time record");
    document.querySelector(".cl-card details")?.setAttribute("open", "");
    window.scrollTo(0, 0);
  } },
  { name: "time", show: async () => {
    ctx.go("time");
    for (let t = 0; t < 40 && !document.getElementById("tm-project"); t++) await new Promise((r) => setTimeout(r, 150));
    const pf = document.getElementById("tm-project"); pf.querySelector('[name="name"]').value = "Menu design (sample)"; pf.querySelector('[name="client"]').value = "Juniper Lane Co."; pf.querySelector('[name="amount"]').value = "60";
    pf.requestSubmit();
    for (let t = 0; t < 20 && !document.getElementById("tm-entry"); t++) await new Promise((r) => setTimeout(r, 150));
    for (const d of ["1:30", "2.25"]) { const ef = document.getElementById("tm-entry"); ef.querySelector('[name="duration"]').value = d; ef.requestSubmit(); await new Promise((r) => setTimeout(r, 400)); }
    if (!/3:45/.test(document.querySelector(".tm-week tbody")?.textContent || "") || !/\$225/.test(document.querySelector(".tm-week tbody").textContent)) throw new Error("time check: the week does not show 3:45 hours worth $225");
    document.getElementById("tm-start").click();
    for (let t = 0; t < 20 && !document.getElementById("tm-stop"); t++) await new Promise((r) => setTimeout(r, 150));
    if (!document.getElementById("tm-stop")) throw new Error("time check: the timer did not start");
    document.getElementById("tm-discard") && (window.confirm = () => true);
    document.getElementById("tm-discard").click(); await new Promise((r) => setTimeout(r, 300));
    window.scrollTo(0, 0);
  } },
  { name: "time-to-invoice", show: async () => {
    document.querySelector("[data-bill]").click();
    for (let t = 0; t < 40 && !document.getElementById("iv-prefill"); t++) await new Promise((r) => setTimeout(r, 150));
    const f = document.getElementById("iv-f");
    if (f.querySelector('[name="q0"]').value !== "3.75" || f.querySelector('[name="p0"]').value !== "60.00") throw new Error("time check: the invoice was not filled in from the hours");
    f.querySelector('[name="sellerName"]').value ||= "Ana (sample)";
    f.requestSubmit();
    for (let t = 0; t < 40 && !/marked as invoiced/.test(document.getElementById("iv-new-h").closest("section").textContent); t++) await new Promise((r) => setTimeout(r, 150));
    if (!/marked as invoiced/.test(document.getElementById("iv-new-h").closest("section").textContent)) throw new Error("time check: the hours were not marked as invoiced");
    window.scrollTo(0, 0);
  } },
  { name: "invoices", show: async () => {
    ctx.go("invoices");
    for (let t = 0; t < 40 && !document.getElementById("iv-f"); t++) await new Promise((r) => setTimeout(r, 150));
    const f = document.getElementById("iv-f"), set = (n, v) => { f.querySelector(`[name="${n}"]`).value = v; };
    set("clientName", "Juniper Lane Co."); set("d0", "Menu design (sample)"); set("q0", "1"); set("p0", "900"); set("d1", "Extra revision round"); set("q1", "1.5"); set("p1", "80.10");
    set("paymentInstructions", "Bank transfer (sample details)");
    f.requestSubmit();
    const mine = () => [...document.querySelectorAll(".iv-list > li")].find((x) => /\$1,020\.15/.test(x.textContent));
    for (let t = 0; t < 40 && !mine(); t++) await new Promise((r) => setTimeout(r, 150));
    const li = mine();
    if (!li || !/\$1,020\.15/.test(li.textContent) || !/Not sent yet/.test(li.textContent)) throw new Error("invoices check: the made invoice is not listed with its total");
    if (!/self-issued/.test(document.getElementById("iv-new-h").closest("section").textContent)) throw new Error("invoices check: the self-issued note is missing");
    li.querySelector("[data-sent]").click();
    for (let t = 0; t < 20 && !/marked sent/.test(mine()?.textContent || ""); t++) await new Promise((r) => setTimeout(r, 150));
    if (!/marked sent/.test(mine().textContent)) throw new Error("invoices check: mark as sent did not work");
    mine().querySelector("[data-pay]").click();
    await new Promise((r) => setTimeout(r, 100));
    const pf = document.querySelector("[data-payform]"); pf.querySelector('[name="amount"]').value = "500"; pf.requestSubmit();
    for (let t = 0; t < 20 && !document.querySelector("[data-receipt]"); t++) await new Promise((r) => setTimeout(r, 150));
    if (!/Partly paid: \$520\.15 still due/.test(mine().textContent) || !document.querySelector("[data-receipt]")) throw new Error("invoices check: the payment or its receipt is missing");
    window.scrollTo(0, 0);
  } },
  { name: "industry-news", show: async () => {
    ctx.go("news");
    for (let t = 0; t < 30 && !document.getElementById("nw-sec-card"); t++) await new Promise((r) => setTimeout(r, 100));
    if (document.querySelector(".subnav")) throw new Error("news check: the News area has one page, so no sub-navigation chips");
    for (const v of ["design", "tourism"]) { const b = document.querySelector(`.nw-sectors input[value="${v}"]`); if (!b.checked) b.click(); }
    await new Promise((r) => setTimeout(r, 100));
    if (!document.querySelector('[data-exclude="dezeen"]')) throw new Error("news check: design sources not suggested");
    document.querySelector('[data-exclude="dezeen"]').click();
    if (document.querySelector('[data-exclude="dezeen"]') || !document.querySelector('[data-include="dezeen"]')) throw new Error("news check: exclude did not work");
    document.getElementById("nw-agree")?.click();
    for (let t = 0; t < 40 && !document.querySelector(".nw-items li a"); t++) await new Promise((r) => setTimeout(r, 150));
    const items = [...document.querySelectorAll(".nw-items > li")];
    if (items.length < 5) throw new Error("news check: feed not shown");
    if (items.some((li) => !li.querySelector(".nw-tag"))) throw new Error("news check: an item has no sector label");
    if ([...document.querySelectorAll(".nw-tag")].some((x) => /Health/.test(x.textContent))) throw new Error("news check: a label outside the chosen sectors was shown");
    if (ctx.device.state !== "unavailable") {
      document.getElementById("nw-ai-sug").click();
      for (let t = 0; t < 30 && !document.querySelector("[data-addai]"); t++) await new Promise((r) => setTimeout(r, 150));
      if (document.querySelectorAll("[data-addai]").length !== 1) throw new Error("news check: AI's other sources not checked");
    }
    const f = document.getElementById("nw-f-sector"); f.value = "tourism"; f.dispatchEvent(new Event("change", { bubbles: true }));
    if (document.querySelectorAll(".nw-items > li a").length < 1) throw new Error("news check: sector filter shows nothing");
    window.scrollTo(0, 0);
  } },
  // Period (default the last 12 months, newest first; kept in settings) and a source list with every source the person has.
  { name: "industry-news-period", show: async () => {
    const pick = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); };
    pick("nw-f-sector", "all");
    const per = document.getElementById("nw-f-period");
    if (!per || per.value !== "12m" || [...per.options].map((o) => o.value).join() !== "1m,3m,12m,all") throw new Error("news check: no Period select with the last 12 months chosen");
    const titles = () => [...document.querySelectorAll(".nw-items > li a")].map((a) => a.textContent);
    if (titles().some((x) => /sample notice, older/.test(x))) throw new Error("news check: an item older than 12 months is shown by default");
    const dates = [...document.querySelectorAll(".nw-items > li")].length;
    pick("nw-f-period", "all");
    if (!titles().some((x) => /sample notice, older/.test(x)) || titles().length <= dates - 1) throw new Error("news check: All does not show older items");
    if (getSettings().news?.period !== "all") throw new Error("news check: the period is not kept in settings");
    pick("nw-f-period", "12m");
    const listed = document.querySelectorAll("#nw-src-card > ul.nw-src > li").length;
    const opts = [...document.querySelectorAll("#nw-f-source option")].filter((o) => o.value !== "all");
    if (opts.length !== listed) throw new Error(`news check: the Source filter lists ${opts.length} sources, the Sources card ${listed}`);
    if (!opts.some((o) => o.disabled && /\(link only\)$/.test(o.textContent)) || opts.filter((o) => !o.disabled).length < 2 || !document.getElementById("nw-link-note")) throw new Error("news check: link-only sources are not marked");
    document.getElementById("nw-feed-card").scrollIntoView({ block: "start" });
  } },
  { name: "news-chat", show: async () => {
    if (!document.querySelector("[data-chat]")) throw new Error("news chat: no Talk to AI button");
    document.querySelector("[data-chat]").click();
    await new Promise((r) => setTimeout(r, 150));
    const q = document.getElementById("nc-q"); q.value = "What could this mean for a freelance illustrator?";
    document.getElementById("nc-ask").click();
    for (let t = 0; t < 20 && !document.querySelector("dialog.receipt:not(.nw-chat)") && !document.querySelector(".nc-a"); t++) await new Promise((r) => setTimeout(r, 150));
    const rc = document.querySelector("dialog.receipt:not(.nw-chat)");
    if (rc) {
      const sent = rc.querySelector(".rc-json").textContent;
      if (!/freelance illustrator/.test(sent) || /Ana Reyes|INV-\d|Bloom Studio/.test(sent)) throw new Error("news chat: the receipt must show only the item and the question");
      rc.querySelector("#rc-approve").click();
    }
    for (let t = 0; t < 30 && !document.querySelector(".nc-a"); t++) await new Promise((r) => setTimeout(r, 150));
    if (!document.querySelector(".nc-a")) throw new Error("news chat: no answer");
  } },
  { name: "inbox-triage", show: async () => {
    document.querySelectorAll("dialog[open]").forEach((x) => x.close());
    if (location.hash !== "#work" || !document.getElementById("tr-sample")) { document.querySelectorAll("dialog[open]").forEach((x) => x.close()); ctx.go("work"); for (let t = 0; t < 40 && !document.getElementById("tr-sample"); t++) await new Promise((r) => setTimeout(r, 150)); }
    document.getElementById("tr-sample").click();
    document.getElementById("tr-check").click();
    for (let t = 0; t < 30 && !document.querySelector(".tr-list"); t++) await new Promise((r) => setTimeout(r, 150));
    const chips = [...document.querySelectorAll(".tr-list .tr-chip")].map((c) => c.textContent);
    if (chips.join("|") !== "New lead|Payment|Change request|Scam risk|Other") throw new Error("inbox triage: labels not as expected: " + chips.join("|"));
    if (/\bsafe\b/i.test(document.getElementById("tr-out").textContent.replace("never says a message is safe", ""))) throw new Error("inbox triage: must never call a message safe");
    document.querySelector('#tr-out [data-act="scope"]').click();
    if (!/fifth label/.test(document.getElementById("sg-msg").value)) throw new Error("inbox triage: the change request did not reach the scope guard");
    document.getElementById("sg-msg").value = ""; document.getElementById("sg-msg").dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("tr-card").scrollIntoView();
  } },
  { name: "contract-check", show: async () => {
    if (location.hash !== "#work" || !document.getElementById("ct-sample")) { document.querySelectorAll("dialog[open]").forEach((x) => x.close()); ctx.go("work"); for (let t = 0; t < 40 && !document.getElementById("ct-sample"); t++) await new Promise((r) => setTimeout(r, 150)); }
    document.getElementById("ct-sample").click();
    document.getElementById("ct-check").click();
    for (let t = 0; t < 30 && !document.querySelector(".ct-list"); t++) await new Promise((r) => setTimeout(r, 150));
    const items = [...document.querySelectorAll(".ct-list > li")].map((li) => li.textContent);
    if (items.length !== 6) throw new Error(`contract check: expected 6 points, got ${items.length}`);
    if (/never to work for anyone else/.test(document.getElementById("ct-out").textContent)) throw new Error("contract check: a quote not in the contract was shown");
    if (!/Not legal advice/.test(document.getElementById("ct-card").textContent)) throw new Error("contract check: the not-legal-advice note is missing");
    if (!/within 30 days/.test(document.getElementById("ct-reply").value)) throw new Error("contract check: no counter-proposal");
    if (ctx.device.state !== "unavailable") {
      document.getElementById("ct-reword").click();
      await new Promise((r) => setTimeout(r, 300));
      const sent = document.querySelector("dialog.receipt .rc-json")?.textContent || "";
      if (!sent || /Designer|60 days/.test(sent)) throw new Error("contract check: the receipt must show only the asks, no clause text");
      document.getElementById("rc-approve").click();
      for (let t = 0; t < 30 && !document.getElementById("ct-note").textContent; t++) await new Promise((r) => setTimeout(r, 150));
      if (!/AI wrote the opening/.test(document.getElementById("ct-note").textContent) || !/Payment within 30 days/.test(document.getElementById("ct-reply").value)) throw new Error("contract check: the re-worded reply was not used: " + document.getElementById("ct-note").textContent);
    }
    document.getElementById("ct-card").scrollIntoView();
  } },
  { name: "scope-guard", show: async () => {
    if (location.hash !== "#work" || !document.getElementById("sg-sample")) { document.querySelectorAll("dialog[open]").forEach((x) => x.close()); ctx.go("work"); for (let t = 0; t < 40 && !document.getElementById("sg-sample"); t++) await new Promise((r) => setTimeout(r, 150)); }
    document.getElementById("sg-sample").click();
    document.getElementById("sg-check").click();
    for (let t = 0; t < 30 && !document.querySelector("#sg-out .sg-list"); t++) await new Promise((r) => setTimeout(r, 150));
    if (ctx.device.state === "unavailable") return;
    const items = [...document.querySelectorAll("#sg-out .sg-list li")].map((li) => li.textContent);
    if (items.length < 2 || !items.some((x) => /Not in scope/.test(x)) || !items.some((x) => /Check against your scope/.test(x))) throw new Error("scope check: requests not listed as expected");
    if (/Everything here is covered|In scope”|>In scope</.test(document.getElementById("sg-out").innerHTML)) throw new Error("scope check: the app must never claim a request is covered");
    document.getElementById("sg-price").value = "$600"; document.getElementById("sg-days").value = "5";
    document.getElementById("sg-write").click();
    for (let t = 0; t < 30 && document.getElementById("sg-reply").hidden; t++) await new Promise((r) => setTimeout(r, 150));
    if (!document.getElementById("sg-reply").value.includes("$600")) throw new Error("scope check: the reply lacks the typed price");
    const reply = document.getElementById("sg-reply");
    reply.value += "\nPS mine"; reply.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("sg-write").click();
    for (let t = 0; t < 30 && document.getElementById("sg-restore").hidden; t++) await new Promise((r) => setTimeout(r, 150));
    if (document.getElementById("sg-restore").hidden) throw new Error("scope check: an edited reply was replaced without a way to restore it");
    document.getElementById("sg-card").scrollIntoView();
  } },
  { name: "job-check", show: async () => {
    if (location.hash !== "#work" || !document.getElementById("jb-sample")) { document.querySelectorAll("dialog[open]").forEach((x) => x.close()); ctx.go("work"); for (let t = 0; t < 40 && !document.getElementById("jb-sample"); t++) await new Promise((r) => setTimeout(r, 150)); }
    document.getElementById("jb-sample").click();
    document.getElementById("jb-check").click();
    for (let t = 0; t < 30 && !document.querySelector(".jb-list"); t++) await new Promise((r) => setTimeout(r, 150));
    const items = [...document.querySelectorAll(".jb-list > li")].map((li) => li.textContent);
    if (items.length !== 3 || !/Asks you to pay/.test(items[1]) || /safe/i.test(items.join(" "))) throw new Error("job check: results not as expected");
    if (ctx.device.state === "unavailable") return;
    document.getElementById("jb-write").click();
    await new Promise((r) => setTimeout(r, 300));
    const sent = document.querySelector("dialog.receipt .rc-json")?.textContent || "";
    if (!sent || /Telegram|registration fee/.test(sent)) throw new Error("job check: the receipt must show only the chosen post");
    document.getElementById("rc-approve").click();
    for (let t = 0; t < 30 && !document.getElementById("jb-text"); t++) await new Promise((r) => setTimeout(r, 150));
    if (!document.getElementById("jb-text")) throw new Error("job check: no proposal");
    document.getElementById("jb-card").scrollIntoView();
  } },
  { name: "demo-work", show: async () => {
    ctx.go("portfolio");
    await new Promise((r) => setTimeout(r, 300));
    document.getElementById("pf-demo").click();
    let p = null;
    const ok = (x) => x && x.ocr.by === "sample" && x.findings.some((f) => f.kind === "email");
    for (let t = 0; t < 40 && !ok(p); t++) { await new Promise((r) => setTimeout(r, 250)); p = await $("view")._pf.selected(); }
    if (!ok(p)) throw new Error(`demo check: sample work was not added with its words (${p?.name}, ${p?.ocr?.by})`);
    document.getElementById("pf-editor")?.scrollIntoView();
  } },
  { name: "developers", show: async () => { ctx.go("developers"); await new Promise((r) => setTimeout(r, 200)); } },
  { name: "trust", show: async () => {
    document.getElementById("trust-btn").click();
    await new Promise((r) => setTimeout(r, 200));
    const net = document.getElementById("trust-net")?.textContent || "";
    if (!(navigator.onLine ? /online now/ : /offline now/).test(net)) throw new Error(`trust check: the online/offline line is wrong (${net})`);
    if (!/: (none|\d+ requests?)/.test(document.getElementById("trust-left")?.textContent || "")) throw new Error("trust check: no 'left this device' line");
  } },
  // The welcome part on top of the same screen: the hero and its two buttons, one tile per area (each with its link), 3 steps.
  { name: "welcome", show: async () => {
    ctx.go("trust"); show();
    await new Promise((r) => setTimeout(r, 300));
    const v = $("view");
    if (!document.getElementById("wl-sample") || !document.getElementById("wl-own")) throw new Error("welcome check: a hero button is missing");
    const links = [...v.querySelectorAll(".wl-tile h4 a")].map((a) => a.getAttribute("href")).join(" ");
    if (links !== "#work #passport #extras #news") throw new Error(`welcome check: the area tiles are wrong (${links})`);
    if (v.querySelectorAll(".wl-steps li").length !== 3) throw new Error("welcome check: 'How it works' does not have 3 steps");
    if (!document.getElementById("t1") || !document.getElementById("lk-card")) throw new Error("welcome check: the trust cards are missing");
    window.scrollTo(0, 0);
  } },
  { name: "passport-currencies", show: async () => {
    // A statement in EUR next to the USD ones: the passport asks for a rate, then states the conversion rule.
    const { addFiles, listDocs, removeDoc } = await import("./intake/intake.js");
    const { setSetting } = await import("./settings.js");
    const saved = Object.fromEntries(["fx", "rent", "passportThreshold"].map((k) => [k, structuredClone(getSettings()[k])]));
    ctx.go("passport");
    await new Promise((r) => setTimeout(r, 300));
    // Put the EUR deposit inside the passport period: the latest month the USD statements cover.
    const ends = (await listDocs()).filter((d) => d.kind === "statement" && d.data?.period?.to).map((d) => d.data.period.to).sort();
    const ym = (ends.at(-1) || "2026-10-31").slice(0, 7);
    const eur = new File([`Date,Description,Amount,Balance,Currency
${ym}-02,LUMEN STUDIO GMBH (fictional),1000.00,1000.00,EUR
${ym}-25,CARD PAYMENT,-20.00,980.00,EUR
`], "bank-statement-eur.csv", { type: "text/csv" });
    await addFiles([eur], ai);
    for (let i = 0; i < 30 && !document.getElementById("pp-fx"); i++) await new Promise((r) => setTimeout(r, 200));
    if (!document.getElementById("pp-fx")) throw new Error("currency check: no Currencies section");
    if (document.getElementById("pp-create")) throw new Error("currency check: a passport could be made before the EUR rate was added");
    for (let i = 0; i < 20 && !/several currencies/.test(document.getElementById("ps-card")?.textContent || ""); i++) await new Promise((r) => setTimeout(r, 100));
    for (const id of ["ps-card", "tl-card", "ms-card"]) {
      const c = document.getElementById(id);
      if (c && !/several currencies/.test(c.textContent)) throw new Error(`currency check: #${id} shows a figure before the EUR rate was added`);
    }
    // Confirming the currency already shown (USD) must not clear the rent typed in USD.
    const rent = document.getElementById("pp-rent"); rent.value = "1500"; rent.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));
    const base = document.getElementById("pp-fx-base"); base.value = "USD"; base.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));
    if (document.getElementById("pp-rent").value !== "1500") throw new Error("currency check: confirming the shown currency cleared the rent");
    const set = (sel, v) => { const el = document.querySelector(sel); el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); };
    set('[data-fx="EUR"][data-f="rate"]', "1.08"); set('[data-fx="EUR"][data-f="date"]', "2026-09-30"); set('[data-fx="EUR"][data-f="source"]', "my bank's rate (fictional)");
    // A rate needs a proof file before a passport can be made.
    for (let i = 0; i < 20 && !document.getElementById("pp-need-proof"); i++) await new Promise((r) => setTimeout(r, 200));
    if (document.getElementById("pp-create") || !document.getElementById("pp-need-proof")) throw new Error("rate proof check: a passport could be made without a proof");
    // A fictional rate table picture as the proof (the test AI "reads" its rows: EUR 0.926 per 1 USD).
    const cv = document.createElement("canvas"); cv.width = 700; cv.height = 260;
    const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 700, 260); g.fillStyle = "#222"; g.font = "22px sans-serif";
    ["Sample rate table (fictional) — units per 1 USD, 2026-09-30", "Euro Zone-Euro  0.926", "Mozambique-Metical  63.88", "China-Renminbi  7.12"].forEach((l, i) => g.fillText(l, 24, 50 + i * 50));
    const proof = new File([await new Promise((r) => cv.toBlob(r, "image/png"))], "rate-table-fictional.png", { type: "image/png" });
    const input = document.querySelector('[data-fxproof="EUR"]');
    const dt = new DataTransfer(); dt.items.add(proof); input.files = dt.files; input.dispatchEvent(new Event("change", { bubbles: true }));
    for (let i = 0; i < 40 && !/Rate found/.test(document.querySelector('[data-fxcheck="EUR"]')?.textContent || ""); i++) await new Promise((r) => setTimeout(r, 200));
    if (!/Rate found in the proof \(0\.926 EUR per 1 USD, 2026-09-30\)/.test(document.querySelector('[data-fxcheck="EUR"]')?.textContent || "")) throw new Error(`rate proof check: the rate was not found in the proof (${document.querySelector('[data-fxcheck="EUR"]')?.textContent || document.querySelector('[data-fxproof="EUR"]')?.closest("td")?.textContent})`);
    if ((await listDocs()).some((d) => d.name === "rate-table-fictional.png")) throw new Error("rate proof check: the proof shows up as a document");
    window.__rateProofId = getSettings().fx?.rates?.EUR?.proof?.id;
    for (let i = 0; i < 20 && !document.getElementById("pp-create"); i++) await new Promise((r) => setTimeout(r, 200));
    if (!document.getElementById("pp-create")) throw new Error("currency check: the passport did not come back after adding a rate and its proof");
    await new Promise((r) => setTimeout(r, 300));
    for (const id of ["ps-card", "tl-card", "ms-card"]) {
      if (/several currencies/.test(document.getElementById(id)?.textContent || "")) throw new Error(`currency check: #${id} did not update after the rate was added`);
    }
    if (!document.getElementById("ps-card")) throw new Error("currency check: no proof strength card after the rate was added");
    const orig = document.getElementById("pp-fx")?.textContent || "";
    if (!/Originals in this period: [^.]*€[^.]*/.test(orig) || !/Originals in this period: [^.]*\$/.test(orig)) throw new Error("currency check: the originals line does not show both currencies");
    document.getElementById("pp-fx").scrollIntoView({ block: "center" });
    await new Promise((r) => setTimeout(r, 300));
    window.__eurDoc = (await listDocs()).find((d) => d.name === "bank-statement-eur.csv")?.id;
    window.__removeEur = async () => {
      if (window.__eurDoc) await removeDoc(window.__eurDoc);
      const rp = await import("./intake/rateproofs.js");
      for (const p of await rp.listRateProofs()) await rp.removeRateProof(p.id);
      for (const [k, v] of Object.entries(saved)) setSetting(k, v ?? null);
      const rentIn = document.getElementById("pp-rent");
      if (rentIn) { rentIn.value = saved.rent ?? ""; rentIn.dispatchEvent(new Event("input", { bubbles: true })); }
      window.dispatchEvent(new CustomEvent("qp-fx-changed"));
    };
  } },
  { name: "passport-rate-proof-mismatch", show: async () => {
    // The table's own number typed as the rate: the app offers 1 ÷ it.
    const typeRate = (v) => { const el = document.querySelector('[data-fx="EUR"][data-f="rate"]'); el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); };
    typeRate("0.926");
    for (let i = 0; i < 20 && !document.querySelector('[data-fxuse="EUR"]'); i++) await new Promise((r) => setTimeout(r, 100));
    if (!/typed the table's number/.test(document.querySelector('[data-fxcheck="EUR"]')?.textContent || "")) throw new Error("rate proof check: the table's number typed as the rate was not explained");
    document.querySelector('[data-fxuse="EUR"]').click();
    for (let i = 0; i < 20 && !/Rate found/.test(document.querySelector('[data-fxcheck="EUR"]')?.textContent || ""); i++) await new Promise((r) => setTimeout(r, 100));
    if (document.querySelector('[data-fx="EUR"][data-f="rate"]').value !== "1.07991" || !/Rate found/.test(document.querySelector('[data-fxcheck="EUR"]')?.textContent || "")) throw new Error("rate proof check: “Use 1 ÷ the table's number” did not work");
    // A rate that is not in the proof: shown as "not found"; the signed passport carries the proof fingerprint and the result.
    typeRate("1.2");
    for (let i = 0; i < 20 && !/not found/.test(document.querySelector('[data-fxcheck="EUR"]')?.textContent || ""); i++) await new Promise((r) => setTimeout(r, 100));
    if (!/not found in the proof \(the proof shows 0\.926 for EUR\)/.test(document.querySelector('[data-fxcheck="EUR"]')?.textContent || "")) throw new Error("rate proof check: a wrong rate was not flagged");
    document.getElementById("pp-create").click();
    for (let i = 0; i < 40 && !document.getElementById("pp-link-text"); i++) await new Promise((r) => setTimeout(r, 100));
    const frag = (document.getElementById("pp-link-text")?.value || "").split("#")[1] || "";
    const body = JSON.parse(atob(frag.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    const r = body.fx?.rates?.[0];
    if (!r || !/^[0-9a-f]{64}$/.test(r.p) || r.v !== "not-found" || `rp-${r.p}` !== window.__rateProofId) throw new Error("rate proof check: the passport does not carry the proof fingerprint and result");
    document.getElementById("pp-fx").scrollIntoView({ block: "center" });
  } },
  { name: "passport-treasury-ask", show: async () => {
    // "Get the U.S. Treasury rate": first the exact payload is shown, and nothing is sent until the person agrees.
    const { entries } = await import("./privacy-log.js");
    window.__cloudBefore = entries().filter((e) => e.source === "IN_CLOUD").length;
    document.querySelector('[data-fxtreas="EUR"]').click();
    const ask = document.getElementById("pp-fx-ask")?.textContent.replace(/\s+/g, " ") || "";
    if (!/asks api\.fiscaldata\.treasury\.gov for the currency name “Euro Zone-Euro” and the date 2026-09-30.*IP\) address/.test(ask)) throw new Error(`treasury check: the request is not shown before sending (${ask.slice(0, 200)})`);
    if (entries().filter((e) => e.source === "IN_CLOUD").length !== window.__cloudBefore) throw new Error("treasury check: something was sent before the OK");
    document.getElementById("pp-fx-ask").scrollIntoView({ block: "center" });
  } },
  { name: "passport-treasury-filled", show: async () => {
    document.getElementById("pp-fx-send").click();
    for (let i = 0; i < 40 && document.querySelector('[data-fx="EUR"][data-f="rate"]')?.value !== "1.07991"; i++) await new Promise((r) => setTimeout(r, 100));
    for (let i = 0; i < 20 && !/Rate found/.test(document.querySelector('[data-fxcheck="EUR"]')?.textContent || ""); i++) await new Promise((r) => setTimeout(r, 100));
    const src = document.querySelector('[data-fx="EUR"][data-f="source"]')?.value;
    if (document.querySelector('[data-fx="EUR"][data-f="rate"]')?.value !== "1.07991" || src !== "U.S. Treasury, 2026-09-30") throw new Error("treasury check: the rate was not filled");
    if (!/Rate found in the proof \(0\.926 EUR per 1 USD, 2026-09-30\)/.test(document.querySelector('[data-fxcheck="EUR"]')?.textContent || "")) throw new Error("treasury check: the Treasury answer is not the proof");
    const { entries } = await import("./privacy-log.js");
    if (!entries().some((e) => /Asked the U\.S\. Treasury for the EUR exchange rate \(test mode: sample answer, nothing was sent\)/.test(e.text))) throw new Error("treasury check: the request is not in the privacy log");
    document.getElementById("pp-fx").scrollIntoView({ block: "center" });
  } },
  { name: "passport-currencies-cleanup", show: async () => { await window.__removeEur?.(); await new Promise((r) => setTimeout(r, 500)); } },
  { name: "income-request", show: async () => {
    // A landlord's request arrives (sample: created in this browser); the freelancer reviews exactly what will be answered.
    const { createIncomeRequest } = await import("./request/requests.js");
    const { cloud } = await import("./cloud-store.js");
    const { id } = await createIncomeRequest(cloud, { role: "landlord", minIncome: 2500, currency: "USD", months: 6, rent: 800 });
    window.__lastIncomeRequest = id;
    ctx.go(`request/${id}`);
    for (let i = 0; i < 30 && !document.getElementById("rq-send"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("rq-send")) throw new Error("income request check: no review screen");
  } },
  { name: "income-request-sent", show: async () => {
    document.getElementById("rq-send").click();
    const { cloud } = await import("./cloud-store.js");
    let d = null;
    for (let i = 0; i < 30 && d?.status !== "answered"; i++) { await new Promise((r) => setTimeout(r, 100)); d = await cloud.get("incomeRequests", window.__lastIncomeRequest); }
    if (d?.status !== "answered" || typeof d.answer !== "boolean" || !d.passport) throw new Error("income request check: the answer was not stored");
    if (/Bloom|Juniper|NORTHWIND|ACH/i.test(JSON.stringify(d))) throw new Error("income request check: a client or bank name was stored");
  } },
  // Send to my accountant (Extras): the pack is made on this device; the ZIP holds the tables and the ticked originals.
  { name: "accountant-pack", show: async () => {
    // Two different receipts with the same file name: the review list, the table and the ZIP must agree on "(2)".
    const { addFiles } = await import("./intake/intake.js");
    const pic = async (text) => { const c = document.createElement("canvas"); c.width = 300; c.height = 120; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 300, 120); g.fillStyle = "#222"; g.font = "18px sans-serif"; g.fillText(text, 10, 60); return new Blob([await new Promise((r) => c.toBlob(r, "image/png"))], { type: "image/png" }); };
    await addFiles([new File([await pic("RECEIPT A (fictional) $10.00")], "receipt-same.png", { type: "image/png" }), new File([await pic("RECEIPT B (fictional) $12.00")], "receipt-same.png", { type: "image/png" })], ai);
    ctx.go("money-accountant");
    for (let i = 0; i < 40 && !document.getElementById("ac-download"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("ac-download")) throw new Error("accountant check: no pack card in Money → Accountant");
    const firstReceipt = document.querySelector('#ac-card input[data-ac]');
    if (firstReceipt && !firstReceipt.checked) throw new Error("accountant check: receipts are not ticked by default");
    document.getElementById("ac-review").open = true;
    document.getElementById("ac-card").scrollIntoView({ block: "start" });
  } },
  { name: "accountant-pack-downloaded", show: async () => {
    const { readZip } = await import("./lib/zip.js");
    const { entries } = await import("./privacy-log.js");
    const sentBefore = entries().filter((e) => e.source === "IN_CLOUD").length;
    document.getElementById("ac-download").click();
    for (let i = 0; i < 40 && !window.__lastAccountantZip; i++) await new Promise((r) => setTimeout(r, 100));
    const files = readZip(window.__lastAccountantZip);
    const names = files.map((f) => f.name);
    const listed = [...document.querySelectorAll("#ac-review code")].map((c) => c.textContent);
    if (JSON.stringify(names) !== JSON.stringify(listed)) throw new Error("accountant check: the ZIP is not exactly the reviewed list");
    if (!files.every((f) => f.crcOk) || !names.includes("income-by-month.csv") || !names.some((n) => n.startsWith("receipts/"))) throw new Error("accountant check: the ZIP is incomplete");
    if (entries().filter((e) => e.source === "IN_CLOUD").length !== sentBefore) throw new Error("accountant check: something left the device");
    if (!/Nothing was uploaded/.test(document.getElementById("ac-done").textContent)) throw new Error("accountant check: no confirmation");
    if (!names.includes("receipts/receipt-same.png") || !names.includes("receipts/receipt-same (2).png")) throw new Error("accountant check: duplicate file names were not made unique");
    const table = new TextDecoder().decode(files.find((f) => f.name === "expenses-receipts.csv").data);
    if (!table.includes("receipts/receipt-same (2).png")) throw new Error("accountant check: the receipts table does not use the names in the ZIP");
    // Remove the two test receipts again.
    const { listDocs, removeDoc } = await import("./intake/intake.js");
    for (const d of (await listDocs()).filter((x) => x.name === "receipt-same.png")) await removeDoc(d.id);
  } },
  // Review room for the accountant: pick, see the receipt, open; the accountant's marks and messages come back here.
  { name: "room-invite", show: async () => {
    ctx.go("money-accountant");
    for (let i = 0; i < 40 && !document.getElementById("rr-create"); i++) await new Promise((r) => setTimeout(r, 100));
    const lbl = document.getElementById("rr-label"); lbl.value = "Maria (fictional)"; lbl.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("rr-create").click();
    for (let i = 0; i < 40 && !document.querySelector("dialog.receipt[open]"); i++) await new Promise((r) => setTimeout(r, 100));
    const d = document.querySelector("dialog.receipt[open]");
    if (!/locked on this device/.test(d?.textContent || "") || !/Income by month/.test(d.textContent)) throw new Error("room check: no privacy receipt before opening the room");
    document.getElementById("rr-card").scrollIntoView({ block: "start" });
  } },
  { name: "room-open", show: async () => {
    document.getElementById("rr-approve").click();
    for (let i = 0; i < 40 && !document.getElementById("rr-lnk"); i++) await new Promise((r) => setTimeout(r, 100));
    const link = document.getElementById("rr-lnk")?.value || "";
    if (!/review\.html\?mock=1#r=[A-Za-z0-9_-]{24}&k=[A-Za-z0-9_-]{43}$/.test(link)) throw new Error("room check: no room link");
    // Stand-in for the accountant (the real one uses review.html): opened, a question, a message.
    const { roomFromHash, addNote } = await import("./room/room.js");
    const r = await roomFromHash(link.split("#")[1]);
    await addNote(r.id, r.key, { type: "opened", who: "Maria Costa (fictional)" });
    await addNote(r.id, r.key, { type: "mark", item: "tax-estimate.csv", mark: "question", text: "Did you pay anything in June?", who: "Maria Costa (fictional)" });
    await addNote(r.id, r.key, { type: "chat", text: "Looks good overall.", who: "Maria Costa (fictional)" });
    window.__roomId = r.id;
    document.querySelector(`[data-rcheck="${r.id}"]`)?.click();
    for (let i = 0; i < 40 && !/Did you pay anything in June/.test(document.getElementById("rr-card").textContent); i++) await new Promise((res) => setTimeout(res, 100));
    const t = document.getElementById("rr-card").textContent;
    if (!/Opened 1 time: Maria Costa \(fictional\)/.test(t) || !/Did you pay anything in June/.test(t) || !/Looks good overall/.test(t)) throw new Error("room check: the accountant's notes are not shown");
    const { entries } = await import("./privacy-log.js");
    if (!entries().some((e) => e.source === "IN_CLOUD" && /review room/.test(e.text))) throw new Error("room check: not in the privacy log");
    // The freelancer answers: marked as hers (the server record says "owner").
    const ta = document.getElementById(`rr-m-${window.__roomId}`); ta.value = "No payments in June (fictional)."; ta.closest("form").requestSubmit();
    for (let i = 0; i < 40 && !/No payments in June/.test(document.getElementById("rr-card").textContent); i++) await new Promise((res) => setTimeout(res, 100));
    const mine = [...document.querySelectorAll(`#rr-room-${window.__roomId} .rv-chat li.mine`)].map((x) => x.textContent).join(" ");
    if (!/You/.test(mine) || !/No payments in June/.test(mine)) throw new Error("room check: the freelancer's answer is not shown as hers");
    document.getElementById(`rr-room-${window.__roomId}`).scrollIntoView({ block: "center" });
  } },
  { name: "room-closed-owner", show: async () => {
    document.querySelector(`[data-rclose="${window.__roomId}"]`).click();
    for (let i = 0; i < 40 && document.getElementById(`rr-room-${window.__roomId}`); i++) await new Promise((r) => setTimeout(r, 100));
    const { cloud } = await import("./cloud-store.js");
    if (await cloud.get("reviewRooms", window.__roomId) || (await cloud.list(`reviewRooms/${window.__roomId}/items`)).length || (await cloud.list(`reviewRooms/${window.__roomId}/notes`)).length) throw new Error("room check: closing did not delete everything");
  } },
  // Find an accountant (preview): sample profiles, filters by code, and the demo booking flow.
  { name: "marketplace", show: async () => {
    ctx.go("money-accountant");
    for (let i = 0; i < 40 && !document.getElementById("rr-market"); i++) await new Promise((r) => setTimeout(r, 100));
    document.getElementById("rr-market").click();
    for (let i = 0; i < 30 && !document.getElementById("mk-list"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!/Preview — sample profiles, not real accountants/.test(document.body.textContent)) throw new Error("market check: no preview banner");
    // Under Money now (the last sub-page, after Accountant); the rail shows the Money area.
    const subs = [...document.querySelectorAll(".subnav a")].map((a) => a.getAttribute("href"));
    if (document.body.dataset.area !== "money" || subs.at(-1) !== "#marketplace" || subs.at(-2) !== "#money-accountant" || document.querySelector('.subnav a[aria-current="page"]')?.getAttribute("href") !== "#marketplace") throw new Error(`market check: not the last Money sub-page (${subs.join(" ")})`);
    if (document.querySelector('.rail .tab[aria-current]')?.dataset.area !== "money") throw new Error("market check: the Money tab is not marked as current");
    const lang = document.getElementById("mk-lang"); lang.value = "Portuguese"; lang.dispatchEvent(new Event("input", { bubbles: true }));
    if (document.querySelectorAll("#mk-list .mk-card").length !== 2) throw new Error("market check: the language filter is wrong");
    document.querySelector("#mk-list [data-book]").click();
    const d = document.querySelector("dialog.mk-dialog[open]");
    if (!/Demo — no real accountant, no real payment/.test(d?.textContent || "")) throw new Error("market check: no demo banner on step 1");
  } },
  { name: "marketplace-booked", show: async () => {
    const d = document.querySelector("dialog.mk-dialog[open]");
    d.querySelector('input[value="quarter"]').click();
    for (let s = 1; s <= 4; s++) {
      if (!/Demo — no real accountant, no real payment/.test(d.textContent)) throw new Error(`market check: no demo banner on step ${s}`);
      if (s === 2 && !/\$160[\s\S]*\$16[\s\S]*\$144/.test(d.textContent)) throw new Error("market check: the price summary is wrong");
      if (d.querySelector('input[type="text"], input[autocomplete^="cc"]')) throw new Error("market check: a card field is shown");
      d.querySelector("[data-next]").click();
    }
    if (!/Invite your own accountant/.test(d.textContent)) throw new Error("market check: no way to the real review room");
    if (/Paid \(demo\)/.test(d.textContent)) throw new Error("market check: a step says it was paid");
    if (/\bBook(ed|ing)?\b/i.test(document.getElementById("view").textContent + d.textContent)) throw new Error("market check: 'Book' wording");
  } },
  { name: "marketplace-to-room", show: async () => {
    document.querySelector("dialog.mk-dialog[open] [data-room]").click();
    await new Promise((r) => setTimeout(r, 800));
    for (let i = 0; i < 20 && !document.getElementById("rr-card"); i++) await new Promise((r) => setTimeout(r, 100));
    if (location.hash !== "#money-accountant" || !document.getElementById("rr-card")) throw new Error("market check: the link does not reach the review room");
  } },
  // "Verify your books": one sheet from the money card, the tax card and the passport; real options first.
  { name: "books", show: async () => {
    ctx.go("money-taxes");
    for (let i = 0; i < 40 && !document.getElementById("books-open-tax"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("books-open-tax")) throw new Error("books check: no button on the tax card");
    ctx.go("extras");
    for (let i = 0; i < 40 && !document.getElementById("books-open-money"); i++) await new Promise((r) => setTimeout(r, 100));
    document.getElementById("books-open-money").click();
    const d = document.querySelector("dialog.books[open]");
    const t = d?.textContent || "";
    if (!/Your own accountant/.test(t) || !/Other places to find one/.test(t) || !/not affiliated/.test(t) || !/Coming next/.test(t)) throw new Error("books check: the sheet is incomplete");
    if (/\bBook\b/.test(t)) throw new Error("books check: 'Book' wording in the sheet");
    if (d.querySelectorAll('a[target="_blank"]:not([rel*="noopener"])').length) throw new Error("books check: a new-tab link without noopener");
  } },
  { name: "books-post", show: async () => {
    const d = document.querySelector("dialog.books[open]");
    d.querySelector("#bk-post").open = true;
    d.querySelector("#bk-service").value = "quarterly"; d.querySelector("#bk-budget").value = "150"; d.querySelector("#bk-lang").value = "Portuguese";
    d.querySelector("#bk-write").click();
    for (let i = 0; i < 40 && !d.querySelector("#bk-text"); i++) await new Promise((r) => setTimeout(r, 100));
    const post = d.querySelector("#bk-text").value;
    if (!/\$150/.test(post) || !/Portuguese/.test(post) || /Ana|Bloom|Juniper|@/.test(post)) throw new Error("books check: the job post is wrong or carries private data");
    if (!/Worded by private AI on this device/.test(d.textContent)) throw new Error("books check: the checked AI wording was not used");
    d.querySelector("#bk-text").scrollIntoView({ block: "center" });
  } },
  { name: "books-to-room", show: async () => {
    document.querySelector("dialog.books[open] [data-room]").click();
    await new Promise((r) => setTimeout(r, 900));
    for (let i = 0; i < 20 && !document.getElementById("rr-card"); i++) await new Promise((r) => setTimeout(r, 100));
    if (document.querySelector("dialog.books[open]") || location.hash !== "#money-accountant" || !document.getElementById("rr-card")) throw new Error("books check: the review room link did not work");
    ctx.go("passport");
    for (let i = 0; i < 40 && !document.getElementById("books-open-passport"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("books-open-passport")) throw new Error("books check: no button on the passport");
  } },
  // Profile & settings: opened from the top-bar profile; each value reaches the screen that uses it.
  { name: "settings", show: async () => {
    window.__settingsBefore = JSON.stringify(getSettings());
    document.querySelector("#profile .profile-link").click();
    for (let i = 0; i < 20 && !document.getElementById("st-name"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("st-name") || !document.getElementById("lk-card")?.textContent.includes("passkey")) throw new Error("settings check: the page did not open from the profile");
  } },
  { name: "settings-changed", show: async () => {
    const type = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); };
    const pick = (name, v) => document.querySelector(`input[name="${name}"][value="${v}"]`).click();
    type("st-name", "Jo Dias (fictional)"); type("st-role", "Illustrator");
    pick("st-days", "7"); pick("st-mult", "2.5"); pick("st-ai", "device"); pick("st-step", "100"); pick("st-mode-average", "range");
    // A client with the name the bank uses, and reminders off.
    document.getElementById("st-client-add").click();
    const nm = [...document.querySelectorAll('[data-cf="name"]')].at(-1), al = [...document.querySelectorAll('[data-cf="aliases"]')].at(-1);
    nm.value = "Bloom Studio (fictional)"; nm.dispatchEvent(new Event("input", { bubbles: true }));
    al.value = "BLM STD, BLOOM ST"; al.dispatchEvent(new Event("input", { bubbles: true }));
    if (JSON.stringify((getSettings().clients || []).at(-1)) !== JSON.stringify({ name: "Bloom Studio (fictional)", aliases: ["BLM STD", "BLOOM ST"] })) throw new Error("settings check: the client list was not saved");
    document.getElementById("st-reminders").click();
    if (!/Jo Dias \(fictional\)/.test(document.getElementById("profile").textContent) || /demo profile/.test(document.getElementById("profile").textContent)) throw new Error("settings check: the top bar did not take the new name");
    document.getElementById("st-ai").scrollIntoView({ block: "center" });
  } },
  { name: "settings-applied", show: async () => {
    ctx.go("passport");
    for (let i = 0; i < 30 && !document.getElementById("pp-days"); i++) await new Promise((r) => setTimeout(r, 100));
    if (document.getElementById("pp-days").value !== "7") throw new Error("settings check: the link expiry default was not used");
    if (!/Show my name as “Jo D\.”/.test(document.getElementById("pp-card").textContent)) throw new Error("settings check: the passport does not use the new name");
    const rentIn = document.getElementById("pp-rent"); rentIn.value = "1000"; rentIn.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 300));
    if (!/2\.5× rent|at least 2\.5×/.test(document.getElementById("pp-card").textContent)) throw new Error("settings check: the rent multiple did not reach the rent check card");
    if (!document.getElementById("pp-mode-average-range")?.checked || !/\$\d,\d00 – \$\d,\d00/.test(document.getElementById("pp-card").textContent)) throw new Error("settings check: the default disclosure or range width was not used");
    const rng = document.getElementById("pp-card").textContent.match(/\$(\d),(\d)00 – \$(\d),(\d)00/);
    if (rng && (Number(rng[3] + rng[4]) - Number(rng[1] + rng[2])) !== 1) throw new Error("settings check: the range is not $100 wide");
    // Reminders off: Money → Reminders shows no reminders, only how to turn them on.
    ctx.go("money-reminders");
    for (let i = 0; i < 30 && !document.getElementById("rm-slot"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));
    if (document.getElementById("rm-card") || !document.getElementById("rm-off")) throw new Error("settings check: reminders are still shown when off");
    ctx.go("passport");
    for (let i = 0; i < 30 && !document.getElementById("pp-days"); i++) await new Promise((r) => setTimeout(r, 100));
    // Cloud AI off: the receipt says "this device only", and the text is written on the device.
    const { cloudWrite } = await import("./cloud/receipt.js");
    const p = cloudWrite(ai, { task: "cover-letter", title: "Write a cover letter", purpose: "Check.", instructions: "Write.", payload: { claims: ["fictional"] } });
    for (let i = 0; i < 20 && !document.querySelector("dialog.receipt[open]"); i++) await new Promise((r) => setTimeout(r, 50));
    if (!/Written on this device only/.test(document.querySelector("dialog.receipt[open]")?.textContent || "")) throw new Error("settings check: the receipt does not say device only");
    document.getElementById("rc-approve").click();
    const r = await p;
    if (!r.ok || r.source !== "ON_DEVICE") throw new Error("settings check: device-only writing did not stay on the device");
    document.getElementById("pp-card").scrollIntoView({ block: "start" });
  } },
  { name: "settings-restored", show: async () => {
    const { setSetting } = await import("./settings.js");
    const before = JSON.parse(window.__settingsBefore);
    for (const k of ["profile", "linkDays", "rentMultiple", "aiPrivacy", "rent", "oneTimeDefault", "showDevLink", "rangeStep", "disclosure", "clients", "aiNameCheck", "remindersOn", "money"]) setSetting(k, before[k] ?? null);
    paintProfile(); ctx.go("trust");
  } },
  // The one-time passkey nudge (hidden on every other smoke screen): shown with documents and the lock off; "Remind me
  // later" hides it for 7 days, "Don't show again" for good, "Activate now" opens the trust screen's lock card.
  { name: "passkey-banner", show: async () => {
    const { setSetting } = await import("./settings.js");
    if (document.getElementById("pk-nudge")) throw new Error("nudge check: the banner showed during the other smoke screens");
    window.__nudgeBefore = getSettings().passkeyNudge ?? null;
    setSetting("passkeyNudge", null);
    window.__smokeNudge = true;
    ctx.go("documents"); show();
    for (let i = 0; i < 30 && !document.getElementById("pk-nudge"); i++) await new Promise((r) => setTimeout(r, 100));
    const b = document.getElementById("pk-nudge");
    if (!b || !/Protect your documents with a passkey/.test(b.textContent) || !document.getElementById("pk-now") || !document.getElementById("pk-later") || !document.getElementById("pk-never")) throw new Error("nudge check: no banner with its three choices");
    document.getElementById("pk-later").click();
    if (document.getElementById("pk-nudge") || !getSettings().passkeyNudge?.later) throw new Error("nudge check: Remind me later did not hide it for 7 days");
    setSetting("passkeyNudge", { later: new Date(Date.now() - 8 * 86400000).toISOString() }); banners();
    if (!document.getElementById("pk-nudge")) throw new Error("nudge check: it did not come back after 7 days");
    document.getElementById("pk-never").click();
    if (document.getElementById("pk-nudge") || !getSettings().passkeyNudge?.never) throw new Error("nudge check: Don't show again did not stick");
    setSetting("passkeyNudge", null); banners();
    if (!document.getElementById("pk-nudge")) throw new Error("nudge check: the banner did not come back for the screenshot");
    window.scrollTo(0, 0);
  } },
  { name: "passkey-banner-activate", show: async () => {
    const { setSetting } = await import("./settings.js");
    document.getElementById("pk-now").click();
    for (let i = 0; i < 40 && document.activeElement?.id !== "lk-on"; i++) await new Promise((r) => setTimeout(r, 100));
    if (location.hash !== "#trust" || document.activeElement?.id !== "lk-on") throw new Error("nudge check: Activate now did not focus the lock card's button");
    if (document.getElementById("pk-nudge")) throw new Error("nudge check: the banner is still shown after Activate now");
    if (!document.querySelectorAll("#lk-card .lk-benefits li").length) throw new Error("nudge check: the lock card has no benefits");
    window.__smokeNudge = false;
    setSetting("passkeyNudge", window.__nudgeBefore); delete window.__nudgeBefore;
    banners();
  } },
  // App lock with the test passkey (?mock=1): turn on, check the stored data is sealed, lock, unlock both ways, turn off.
  { name: "lock-setup", show: async () => {
    const { allDocs } = await import("./intake/store.js");
    const { allPieces } = await import("./portfolio/store.js");
    const snap = async () => JSON.stringify([...(await allDocs()), ...(await allPieces())].map((d) => ({ ...d, blob: d.blob ? [d.blob.size, d.blob.type] : null })));
    window.__lockSnap = snap; window.__lockBefore = await snap();
    if ((await allDocs()).length < 3) throw new Error("lock check: expected the demo documents");
    ctx.go("trust");
    for (let i = 0; i < 30 && !document.getElementById("lk-on"); i++) await new Promise((r) => setTimeout(r, 100));
    document.getElementById("lk-on").click();
    for (let i = 0; i < 30 && !document.getElementById("lk-code"); i++) await new Promise((r) => setTimeout(r, 100));
    window.__lockCode = document.getElementById("lk-code")?.textContent;
    if (!/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/.test(window.__lockCode || "")) throw new Error("lock check: no recovery code shown");
    if (!document.getElementById("lk-finish").disabled) throw new Error("lock check: the lock can be turned on before the code is saved");
    document.getElementById("lk-ack").click();
    document.getElementById("lk-card").scrollIntoView({ block: "center" });
  } },
  { name: "lock-on", show: async () => {
    document.getElementById("lk-finish").click();
    for (let i = 0; i < 50 && !document.getElementById("lk-now"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("lk-now")) throw new Error("lock check: the lock did not turn on");
    const { rawDocs } = await import("./intake/store.js");
    const { rawPieces } = await import("./portfolio/store.js");
    const { isSealed } = await import("./lock/vault.js");
    const raw = [...(await rawDocs()), ...(await rawPieces())];
    if (!raw.length || !raw.every(isSealed)) throw new Error("lock check: a stored record is not encrypted");
    if (raw.some((r) => Object.keys(r).some((k) => !["id", "sealed", "iv", "ct", "blobs"].includes(k)))) throw new Error("lock check: a stored record has a field in the clear");
    if (/Bloom|Juniper|NORTHWIND|statement|invoice/i.test(JSON.stringify(raw))) throw new Error("lock check: readable text in the stored records");
    { const now = await window.__lockSnap(), was = window.__lockBefore; let i = 0; while (i < now.length && now[i] === was[i]) i++;
      if (now !== was) throw new Error(`lock check: the documents read back differently after encrypting: …${was.slice(i - 80, i + 80)}… vs …${now.slice(i - 80, i + 80)}…`); }
    document.getElementById("lk-card").scrollIntoView({ block: "center" });
  } },
  { name: "lock-screen", show: async () => {
    const { setVaultKey } = await import("./lock/state.js");
    const { allDocs } = await import("./intake/store.js");
    // A record left in the clear (as if the tab closed while the lock was being turned on): unlocking must seal it.
    await new Promise((res, rej) => { const q = indexedDB.open("quietproof"); q.onerror = rej; q.onsuccess = () => {
      const t = q.result.transaction("documents", "readwrite"); t.objectStore("documents").put({ id: "smoke-plain", name: "left-plain.txt", addedAt: "2026-01-01T00:00:00Z", status: "yellow", kind: "other", data: null });
      t.oncomplete = () => { q.result.close(); res(); }; t.onerror = rej; }; });
    setVaultKey(null); // what a reload does
    if ((await allDocs()).some((d) => d.id !== "smoke-plain")) throw new Error("lock check: documents readable while locked");
    window.scrollTo(0, 0);
    window.__lockOpen = lockScreen($("main"));
    // Neither a link nor Back may show the app behind the lock screen, and nothing can be written in the clear.
    location.hash = "developers";
    await new Promise((r) => setTimeout(r, 300));
    if (!document.getElementById("lk-unlock") || document.querySelector(".foot a")?.offsetParent) throw new Error("lock check: the app showed behind the lock screen");
    const { putDoc } = await import("./intake/store.js");
    if (await putDoc({ id: "x", name: "x" }).then(() => true, () => false)) throw new Error("lock check: a document was written while locked");
    if (document.querySelector(".rail")?.offsetParent !== null && getComputedStyle(document.querySelector(".rail")).display !== "none") throw new Error("lock check: the tabs are shown on the lock screen");
  } },
  { name: "lock-unlocked-passkey", show: async () => {
    document.getElementById("lk-unlock").click();
    await window.__lockOpen;
    const { rawDocs, deleteDoc } = await import("./intake/store.js");
    const { isSealed } = await import("./lock/vault.js");
    const left = (await rawDocs()).find((d) => d.id === "smoke-plain");
    if (!isSealed(left)) throw new Error("lock check: a record left in the clear was not sealed at unlock");
    await deleteDoc("smoke-plain");
    location.hash = "trust";
    if (await window.__lockSnap() !== window.__lockBefore) throw new Error("lock check: the passkey did not open the documents");
    show();
  } },
  { name: "lock-recovery-wrong", show: async () => {
    const { setVaultKey } = await import("./lock/state.js");
    setVaultKey(null);
    window.__lockOpen = lockScreen($("main"));
    document.getElementById("lk-rec").open = true;
    document.getElementById("lk-rec-in").value = "0000-0000-0000-0000-0000-0000-0000-0000";
    document.getElementById("lk-rec-form").requestSubmit();
    for (let i = 0; i < 50 && document.getElementById("lk-err").hidden; i++) await new Promise((r) => setTimeout(r, 100));
    if (!/does not open/.test(document.getElementById("lk-err").textContent)) throw new Error("lock check: a wrong recovery code was not refused");
  } },
  { name: "lock-recovery", show: async () => {
    document.getElementById("lk-rec-in").value = window.__lockCode.toLowerCase().replace(/-/g, " ");
    document.getElementById("lk-rec-form").requestSubmit();
    await window.__lockOpen;
    if (await window.__lockSnap() !== window.__lockBefore) throw new Error("lock check: the recovery code did not open the documents");
    ctx.go("trust"); show();
    document.getElementById("lk-card")?.scrollIntoView({ block: "center" });
  } },
  { name: "lock-off", show: async () => {
    for (let i = 0; i < 30 && !document.getElementById("lk-off"); i++) await new Promise((r) => setTimeout(r, 100));
    document.getElementById("lk-off").click();
    document.getElementById("lk-off-yes").click();
    for (let i = 0; i < 150 && !document.getElementById("lk-on") && !document.querySelector("#lk-card .state-msg"); i++) await new Promise((r) => setTimeout(r, 100));
    const { rawDocs } = await import("./intake/store.js");
    const { isSealed } = await import("./lock/vault.js");
    if ((await rawDocs()).some(isSealed) || getSettings().appLock) throw new Error(`lock check: the lock did not turn off cleanly (${document.getElementById("lk-card")?.textContent.replace(/\s+/g, " ").slice(0, 300)})`);
    if (await window.__lockSnap() !== window.__lockBefore) throw new Error("lock check: the documents changed after turning the lock off");
    document.getElementById("lk-card").scrollIntoView({ block: "center" });
  } },
  { name: "privacy-log", show: async () => openLog(true) },
];
// The log badge counts only requests that left this device: private AI work never moves it, one cloud call adds 1.
const badgeShows = () => ($("log-count").hidden ? "" : $("log-count").textContent);
if (aiMode === "mock") window.__smokeScreens.push({ name: "privacy-log-with-calls", show: async () => {
  const before = sentSummary().total, cloud = () => entries().filter((e) => e.source === "IN_CLOUD").length;
  if (badgeShows() !== (before ? String(before) : "")) throw new Error(`log badge check: the badge shows "${badgeShows()}" for ${before} cloud request(s)`);
  await ai.readOnDevice({ task: "invoice", prompt: "Read this invoice." });
  await ai.writeApproved("proposal", "Write a short proposal.", { jobPost: "Logo for a fictional bakery", freelancerSkills: "logo design" }); // private AI is ready: written on this device
  paintLog();
  if (cloud() !== before || badgeShows() !== (before ? String(before) : "")) throw new Error("log badge check: on-device AI calls changed the badge");
  await ai.planInCloud("proposal", "Write a short proposal.", { jobPost: "Logo for a fictional bakery", freelancerSkills: "logo design" });
  paintLog();
  if (badgeShows() !== String(before + 1)) throw new Error(`log badge check: after one cloud call the badge shows "${badgeShows()}", not ${before + 1}`);
} });
// From a clean start (first screen): on-device work leaves the badge hidden; one approved cloud call shows "1".
if (aiMode === "mock") window.__smokeScreens.unshift({ name: "log-badge", show: async () => {
  const { logEvent } = await import("./privacy-log.js");
  if (sentSummary().total) throw new Error(`log badge check: ${sentSummary().total} cloud request(s) before the check`);
  logEvent("Fingerprinted a file (smoke check)", "device");
  await ai.readOnDevice({ task: "invoice", prompt: "Read this invoice." });
  logEvent("Read a document (smoke check)", "device");
  paintLog();
  if (entries().length < 2 || badgeShows() !== "" || $("log-btn").getAttribute("aria-label") !== t("Privacy log")) throw new Error("log badge check: the badge is shown for on-device work");
  await ai.planInCloud("proposal", "Write a short proposal.", { jobPost: "Logo for a fictional bakery", freelancerSkills: "logo design" });
  if (badgeShows() !== "1") throw new Error(`log badge check: after one approved cloud call the badge shows "${badgeShows()}"`);
  if ($("log-btn").getAttribute("aria-label") !== t("Privacy log, 1 request sent to the cloud")) throw new Error("log badge check: the button's label does not say 1 request was sent");
  if (!/1 request was sent to the cloud after you approved it/.test($("snackbar").textContent)) throw new Error("log badge check: no note after the approved cloud call");
} });
// Languages (smoke only): the language dialog, then the translated screens in Portuguese and Chinese, then English again.
// A person's choice reloads the page; here the language is switched in place and every translated part is repainted.
const repaintAll = () => { paintStatic(); paintTheme(); paintPill(); paintProfile(); banners(); paintLog(); };
const noEnglishLeft = async (code, nodes, what) => {
  const dict = await (await fetch(`i18n/${code}.json`)).json();
  const text = nodes.map((n) => `${n?.textContent || ""} ${n?.getAttribute?.("aria-label") || ""}`).join(" ");
  const left = englishLeft(dict, text);
  if (left.length) throw new Error(`language check (${code}, ${what}): English left: ${left.slice(0, 3).join(" | ")}`);
};
// languages-9: the messages written by the checking code are shown through their twins. The editing check's warnings are
// produced here by the same code from fictional documents (the demo documents give none), so they are checked too; and
// private AI never re-words a code sentence in another language (its "worded by private AI" notes must not show).
const codeMessagesShown = async (code) => {
  const { codeSignals, lookSignals } = await import("./checks/tamper.js");
  const st = (id, name, type, lines) => ({ id, name, type, kind: "statement", status: "green", data: { period: { from: "2026-03-01", to: "2026-03-31" }, currency: "USD", openingBalance: 100, closingBalance: 900, lines } });
  const ln = (date, amount) => ({ date, amount, direction: "credit", description: "X" });
  const inv = (id, total, date) => ({ id, name: `${id} (fictional)`, type: "pdf", kind: "invoice", status: "green", data: { number: "INV-1099", date, total, client: "Bloom Studio" } });
  const fictional = [st("s1", "bank-statement-2026-03.pdf (fictional)", "pdf", [ln("2026-03-05", 300), ln("2026-04-20", 100)]), st("s2", "bank-statement-2026-03-copy.pdf (fictional)", "pdf", [ln("2026-03-05", 300)]),
    inv("invoice-INV-1099-v1.pdf", 500, "2026-03-01"), inv("invoice-INV-1099.pdf", 900, "2026-03-04")];
  const signals = [...codeSignals({ docs: fictional, today: "2026-11-23", pdfMeta: { s1: { producer: "Canva", created: "D:20260401", modified: "D:20260415" } } }),
    ...lookSignals({ id: "s1", name: "bank-statement-2026-03.pdf (fictional)" }, { edited: true, reasons: [{ where: "closing balance", why: "The digits sit slightly higher than the rest of the line." }] })];
  if (signals.length < 5 || signals.some((x) => !x.k)) throw new Error("language check: the editing check's sample warnings have no twins");
  $("view")._tamper.showSample(signals);
  const worded = ["Worded by private AI on this device; the numbers come from the app's code.", "Tips worded by private AI on this device; the steps and points come from the app's code.", "Sentence worded by private AI on this device; the numbers come from the app's code."];
  const text = ["#ms-card", "#ps-card", "#tl-card"].map((q) => document.querySelector(q)?.textContent || "").join(" ");
  if (worded.some((w) => text.includes(t(w)))) throw new Error(`language check (${code}): a code sentence was re-worded by private AI`);
  const tp = document.getElementById("tp-out")?.textContent || "";
  if (/The totals do not add up|same invoice number|Private AI noticed/.test(tp)) throw new Error(`language check (${code}): the editing check's warnings are not translated`);
};
// Work → Documents in another language: the cards, and the payments' evidence lines written by the checking code.
const documentsShown = async (code) => {
  ctx.go("documents"); show();
  for (let i = 0; i < 40 && !document.querySelector("#pay-card .pay .how"); i++) await new Promise((r) => setTimeout(r, 100));
  const how = document.querySelector("#pay-card .pay .how")?.textContent || "";
  if (!how || /Deposit in|matches this deposit|Your invoice/.test(how)) throw new Error(`language check (${code}): the payments' evidence lines are not translated (${how.slice(0, 80)})`);
  document.getElementById("docs-more").open = true;
  const cards = ["#add-card", "#docs-card", "#checks-card", "#pay-card"].map((q) => document.querySelector(q));
  if (cards.some((c) => !c)) throw new Error(`language check (${code}): a Documents card is missing`);
  await noEnglishLeft(code, [document.querySelector(".subnav"), document.querySelector(".view-title"), document.querySelector(".view-lead"), document.getElementById("onpage"), ...cards], "documents");
  document.getElementById("docs-more").open = false;
};
window.__smokeScreens.push(
  { name: "lang-dialog", show: async () => {
    openLog(false);
    $("lang-btn").click();
    const d = document.querySelector("dialog.lang-dlg");
    if (!d?.open || d.querySelectorAll("button[data-lang]").length !== 4) throw new Error("language check: the dialog does not list 4 languages");
    if (document.activeElement?.dataset.lang !== "en") throw new Error("language check: focus is not on the current language");
  } },
  { name: "lang-pt-trust", show: async () => {
    document.querySelector("dialog.lang-dlg")?.close();
    await useLang("pt"); repaintAll(); ctx.go("trust"); show();
    for (let i = 0; i < 30 && !document.getElementById("lk-on"); i++) await new Promise((r) => setTimeout(r, 100));
    if (document.documentElement.lang !== "pt") throw new Error("language check: <html lang> is not pt");
    await noEnglishLeft("pt", [document.querySelector("header.appbar"), document.querySelector("nav.rail"), $("main"), document.querySelector("footer.foot"), $("banners")], "trust screen");
  } },
  { name: "welcome-pt", show: async () => {
    window.scrollTo(0, 0);
    if (!/sem entregar os seus documentos/.test(document.querySelector(".wl-display")?.textContent || "")) throw new Error("language check: the welcome hero is not in Portuguese");
    if (document.querySelector(".wl-tile h4 a")?.textContent !== "Trabalho") throw new Error("language check: the area tiles are not in Portuguese");
  } },
  { name: "lang-pt-passport", show: async () => {
    ctx.go("passport"); show();
    await new Promise((r) => setTimeout(r, 400));
    // The Passport page's own cards (the AI card and the empty state too, when they are shown), and the cards mounted inside it.
    const own = [...$("view").querySelectorAll(":scope > .grid > .card:not(.wide), #ai-cta:not([hidden]), #no-docs:not([hidden])")];
    // languages-4: the documents, checks, month, timeline, strength and editing-check cards (languages-9: with the
    // messages written by the checking code, and the editing check's warnings shown from fictional documents).
    // languages-4b: the passport builder and the cover letter card too.
    const cards = ["#pp-docs-line", "#ms-card", "#tl-card", "#ps-card", "#tp-card", "#pp-card", "#cl-card"].map((q) => document.querySelector(q));
    if (cards.some((c) => !c) || document.getElementById("pp-card").hidden) throw new Error("language check: a Passport card is missing");
    await codeMessagesShown("pt");
    await noEnglishLeft("pt", [document.querySelector(".subnav"), document.querySelector(".view-title"), document.querySelector(".view-lead"), document.getElementById("onpage"), ...own, ...cards], "passport cards");
    if (!/Criar link assinado/.test(document.getElementById("pp-card").textContent) || !/Carta de apresentação/.test(document.getElementById("cl-card").textContent)) throw new Error("language check: the passport builder or cover letter is not in Portuguese");
    document.getElementById("pp-card").scrollIntoView({ block: "start" });
  } },
  { name: "lang-pt-passport-cards", show: async () => {
    document.getElementById("ps-card").scrollIntoView({ block: "start" });
    await new Promise((r) => setTimeout(r, 200));
  } },
  { name: "lang-pt-letter-receipt", show: async () => {
    // The cover letter's privacy receipt in Portuguese: every line on screen is translated (the name fact too); only the
    // data and the exact request text stay as they are sent. Left open for the screenshot; cancelled by the next screen.
    const name = document.getElementById("pp-name");
    if (name && !name.checked) name.click();
    await new Promise((r) => setTimeout(r, 300));
    document.getElementById("cl-write").click();
    for (let i = 0; i < 20 && !document.querySelector("dialog.receipt[open]"); i++) await new Promise((r) => setTimeout(r, 50));
    const d = document.querySelector("dialog.receipt[open]");
    if (!d) throw new Error("language check: the cover letter receipt did not open");
    // Everything but the data and the exact request text (shown as sent, in English).
    await noEnglishLeft("pt", [...d.querySelectorAll(".rc-head, form > p, .rc-facts, .rc-actions, details > summary")], "cover letter receipt");
    const shown = [...d.querySelectorAll("h2, p, .rc-facts li, button, summary")].map((x) => x.textContent).join(" ");
    if (!/Escrever uma carta de apresentação/.test(d.querySelector("h2").textContent)) throw new Error("language check: the receipt title is not in Portuguese");
    if (/Your name as shown|Write a cover letter/.test(shown)) throw new Error("language check: an English line is left in the receipt");
    if (!/"purpose": "income cover letter/.test(d.querySelector(".rc-json").textContent)) throw new Error("language check: the receipt data must stay as sent");
  } },
  // languages-5: the Portfolio, Client confirmations and the main Money card (their own words only: cards mounted from
  // other files, and text found in the pictures or read from documents, are not checked).
  { name: "lang-pt-portfolio", show: async () => {
    document.getElementById("rc-cancel")?.click(); // the receipt left open by lang-pt-letter-receipt: nothing is sent
    ctx.go("portfolio"); show();
    await new Promise((r) => setTimeout(r, 500));
    const own = [...$("view").querySelectorAll(":scope > .grid > .card:not([hidden]), #pf-gallery-slot > .card, #pf-editor")];
    if (!document.getElementById("pf-drop")) throw new Error("language check: the Portfolio page did not load");
    await noEnglishLeft("pt", [document.querySelector(".subnav"), document.querySelector(".view-title"), document.querySelector(".view-lead"), ...own], "portfolio");
    if (!/Adicionar uma amostra de trabalho/.test($("view").textContent)) throw new Error("language check: the Portfolio is not in Portuguese");
  } },
  { name: "lang-pt-documents", show: async () => {
    await documentsShown("pt");
    const kind = document.getElementById("docs-kind"); kind.value = "statement"; kind.dispatchEvent(new Event("change", { bubbles: true }));
    const stText = document.getElementById("docs-card").textContent;
    kind.value = "all"; kind.dispatchEvent(new Event("change", { bubbles: true }));
    if (!/entradas/.test(stText) || !/Mais filtros/.test(stText) || !/Os seus documentos/.test(document.getElementById("docs-card").textContent)) throw new Error("language check: Work → Documents is not in Portuguese");
    document.getElementById("checks-card").scrollIntoView({ block: "start" });
  } },
  { name: "lang-pt-confirmations", show: async () => {
    ctx.go("confirmations"); show();
    for (let i = 0; i < 30 && !document.getElementById("cf-list"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));
    if (!document.getElementById("cf-list")) throw new Error("language check: the Client confirmations page did not load");
    await noEnglishLeft("pt", [document.querySelector(".subnav"), document.querySelector(".view-title"), document.querySelector(".view-lead"), ...$("view").querySelectorAll(":scope > .grid > .card")], "client confirmations");
    if (!/Pedidos/.test(document.getElementById("cf-list-card").textContent)) throw new Error("language check: Client confirmations is not in Portuguese");
  } },
  { name: "lang-es-money", show: async () => {
    await useLang("es"); repaintAll(); ctx.go("extras"); show();
    for (let i = 0; i < 40 && !document.getElementById("mx-safe")?.textContent.trim() && !document.querySelector("#view .empty"); i++) await new Promise((r) => setTimeout(r, 100));
    // This file's own cards (the reminders, accountant and review room cards are mounted from other files; the books button too).
    const own = [...$("view").querySelectorAll(":scope > .grid > .card")].map((c) => { const x = c.cloneNode(true); x.querySelectorAll("[data-books]").forEach((b) => b.remove()); return x; });
    if (!own.length) throw new Error("language check: the Money page did not load");
    await noEnglishLeft("es", [document.querySelector(".view-title"), document.querySelector(".view-lead"), ...own], "money card");
    if (document.getElementById("mx-safe") && !/Disponible para gastar/.test($("view").textContent)) throw new Error("language check: the Money card is not in Spanish");
    // languages-5b: the reminders, accountant pack and review room cards too, when they are shown.
    const more = ["#rm-card", "#ac-card", "#rr-card"].map((q) => document.querySelector(q)).filter((c) => c && c.offsetParent !== null);
    await noEnglishLeft("es", more, "money page cards");
  } },
  { name: "lang-es-books", show: async () => {
    document.querySelector("#view [data-books]")?.click();
    const d = document.querySelector("dialog.books[open]");
    if (!d) throw new Error("language check: the Verify your books sheet did not open");
    await noEnglishLeft("es", [d], "verify your books");
    if (!/Verificar tus cuentas/.test(d.textContent)) throw new Error("language check: the Verify your books sheet is not in Spanish");
  } },
  { name: "lang-es-money-pages", show: async () => {
    // The Money sub-pages in Spanish: chips, titles, leads and their cards (reminders, pack and review room).
    document.querySelector("dialog.books[open]")?.close();
    const page = async (route, ready, what) => {
      ctx.go(route); show();
      for (let i = 0; i < 40 && !ready(); i++) await new Promise((r) => setTimeout(r, 100));
      if (!ready()) throw new Error(`language check: the ${what} page did not load`);
      await noEnglishLeft("es", [document.querySelector(".subnav"), document.querySelector(".view-title"), document.querySelector(".view-lead"), document.querySelector(".jump"), ...[...$("view").querySelectorAll(":scope > .grid > .card, #rm-card, #ac-card, #rr-card")].map((c) => { const x = c.cloneNode(true); x.querySelectorAll("[data-books]").forEach((n) => n.remove()); return x; })], what);
    };
    await page("money-taxes", () => document.getElementById("mx-tax-card"), "taxes");
    await page("money-reminders", () => document.getElementById("rm-card") || document.getElementById("rm-off"), "reminders");
    await page("money-accountant", () => document.getElementById("ac-card") && document.getElementById("rr-card"), "accountant");
    if ([...document.querySelectorAll(".subnav a")].map((a) => a.textContent).join("|") !== "Resumen|Impuestos|Recordatorios|Contable|Encontrar un contable (vista previa)") throw new Error("language check: the Money sub-navigation is not in Spanish");
  } },
  // languages-6: the Work area's own cards (the overview's link card, Clients, Invoices, Projects & time). The cards mounted
  // on the overview from other files, and texts written by the invoice, client and time code, are not checked.
  { name: "lang-pt-work", show: async () => {
    document.querySelector("dialog.books[open]")?.close(); // left open by lang-es-books for its screenshot
    await useLang("pt"); repaintAll(); ctx.go("work"); show();
    await new Promise((r) => setTimeout(r, 400));
    const card = document.getElementById("wk-links");
    if (!card) throw new Error("language check: the Work overview did not load");
    await noEnglishLeft("pt", [document.querySelector(".subnav"), document.querySelector(".view-title"), document.querySelector(".view-lead"), document.getElementById("onpage"), card], "work overview");
    if (!/Clientes, faturas e horas/.test(card.textContent)) throw new Error("language check: the Work overview is not in Portuguese");
  } },
  { name: "lang-pt-clients", show: async () => {
    ctx.go("clients"); show();
    for (let i = 0; i < 40 && !document.getElementById("cl-add-h"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 400));
    if (!document.getElementById("cl-add-h")) throw new Error("language check: the Clients page did not load");
    document.querySelectorAll("#view .cl-card details").forEach((x) => x.setAttribute("open", ""));
    await noEnglishLeft("pt", [document.querySelector(".subnav"), document.querySelector(".view-title"), document.querySelector(".view-lead"), ...$("view").querySelectorAll(":scope > .grid > .card")], "clients");
    if (!/Os seus clientes/.test(document.getElementById("cl-add-h").textContent)) throw new Error("language check: the Clients page is not in Portuguese");
    window.scrollTo(0, 0);
  } },
  { name: "lang-es-invoices", show: async () => {
    await useLang("es"); repaintAll(); ctx.go("invoices"); show();
    for (let i = 0; i < 40 && !document.getElementById("iv-f"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 400));
    if (!document.getElementById("iv-f")) throw new Error("language check: the Invoices page did not load");
    document.querySelector("#view [data-pay]")?.click(); // the payment form too, when an invoice can take one
    await new Promise((r) => setTimeout(r, 100));
    await noEnglishLeft("es", [document.querySelector(".subnav"), document.querySelector(".view-title"), document.querySelector(".view-lead"), ...$("view").querySelectorAll(":scope > .grid > .card")], "invoices");
    if (!/Nueva factura/.test(document.getElementById("iv-new-h").textContent) || !/autoemitida/.test($("view").textContent)) throw new Error("language check: the Invoices page is not in Spanish");
    window.scrollTo(0, 0);
  } },
  { name: "lang-zh-time", show: async () => {
    await useLang("zh"); repaintAll(); ctx.go("time"); show();
    for (let i = 0; i < 40 && !document.getElementById("tm-project"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 400));
    if (!document.getElementById("tm-project")) throw new Error("language check: the Projects & time page did not load");
    await noEnglishLeft("zh", [document.querySelector(".subnav"), document.querySelector(".view-title"), document.querySelector(".view-lead"), ...$("view").querySelectorAll(":scope > .grid > .card")], "projects and time");
    if (!/计时器/.test(document.getElementById("tm-timer-h").textContent)) throw new Error("language check: Projects & time is not in Chinese");
    window.scrollTo(0, 0);
  } },
  // languages-7: Industry news, the accountant preview (with its demo booking dialog), Profile & settings and Private AI.
  // News items, the sample profiles' names and texts written by other modules are not checked.
  { name: "lang-pt-news", show: async () => {
    await useLang("pt"); repaintAll(); ctx.go("news"); show();
    for (let i = 0; i < 40 && !document.getElementById("nw-sec-card"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 400));
    if (!document.getElementById("nw-sec-card")) throw new Error("language check: the Industry news page did not load");
    await noEnglishLeft("pt", [document.querySelector(".subnav"), document.querySelector(".view-title"), document.querySelector(".view-lead"), ...$("view").querySelectorAll(".card")], "industry news");
    if (!/Os seus setores/.test(document.getElementById("nw-sec-card").textContent)) throw new Error("language check: Industry news is not in Portuguese");
    // The "Talk to AI" chat for one item (its own words; the item itself is not checked).
    const talk = document.querySelector("#view [data-chat]");
    if (talk) {
      talk.click();
      for (let i = 0; i < 20 && !document.querySelector("dialog.nw-chat[open]"); i++) await new Promise((r) => setTimeout(r, 50));
      const chat = document.querySelector("dialog.nw-chat[open]");
      if (!chat) throw new Error("language check: the news chat did not open");
      const own = chat.cloneNode(true); own.querySelector("#nc-item")?.remove();
      await noEnglishLeft("pt", [own], "news chat");
      if (!/Falar com a IA sobre esta notícia/.test(chat.textContent)) throw new Error("language check: the news chat is not in Portuguese");
      chat.close();
    }
    window.scrollTo(0, 0);
  } },
  { name: "lang-es-marketplace", show: async () => {
    await useLang("es"); repaintAll(); ctx.go("marketplace"); show();
    for (let i = 0; i < 40 && !document.getElementById("mk-list"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 400));
    if (!document.getElementById("mk-list")) throw new Error("language check: the accountant preview did not load");
    await noEnglishLeft("es", [document.querySelector(".subnav"), document.querySelector(".view-title"), document.querySelector(".view-lead"), $("view").querySelector(".mk-banner"), ...$("view").querySelectorAll(".card")], "accountant preview");
    if (!/Vista previa: perfiles de ejemplo, no son contables reales/.test($("view").querySelector(".mk-banner").textContent)) throw new Error("language check: the preview banner is not in Spanish");
    document.querySelector("#mk-list [data-book]").click();
    const d = document.querySelector("dialog.mk-dialog[open]");
    if (!d) throw new Error("language check: the demo dialog did not open");
    await noEnglishLeft("es", [d], "accountant preview dialog");
    if (!/Demostración: ningún contable real, ningún pago real/.test(d.querySelector(".mk-demo")?.textContent || "")) throw new Error("language check: the demo banner is not in Spanish");
  } },
  { name: "lang-zh-settings", show: async () => {
    document.querySelector("dialog.mk-dialog[open]")?.close(); // left open by lang-es-marketplace for its screenshot
    await useLang("zh"); repaintAll(); ctx.go("settings"); show();
    for (let i = 0; i < 40 && !document.getElementById("st-name"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 400));
    if (!document.getElementById("st-name")) throw new Error("language check: Profile & settings did not load");
    await noEnglishLeft("zh", [document.querySelector(".view-title"), document.querySelector(".view-lead"), ...$("view").querySelectorAll(".card")], "profile and settings");
    if (!/个人资料/.test(document.getElementById("st-profile").textContent)) throw new Error("language check: Profile & settings is not in Chinese");
    window.scrollTo(0, 0);
  } },
  { name: "lang-zh-request", show: async () => {
    // A landlord's request (sample, as in the income-request screen), answered in the app: the review screen in Chinese.
    const { createIncomeRequest } = await import("./request/requests.js");
    const { cloud } = await import("./cloud-store.js");
    const { id } = await createIncomeRequest(cloud, { role: "landlord", minIncome: 2500, currency: "USD", months: 6, rent: 800 });
    ctx.go(`request/${id}`);
    for (let i = 0; i < 40 && !document.getElementById("rq-send"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));
    if (!document.getElementById("rq-send")) throw new Error("language check: the request review screen did not load");
    document.querySelectorAll("#view details").forEach((x) => x.setAttribute("open", ""));
    await noEnglishLeft("zh", [document.querySelector(".subnav"), document.querySelector(".view-title"), document.querySelector(".view-lead"), ...$("view").querySelectorAll(".card")], "income request");
    if (!/房东询问/.test($("view").textContent) || !/签名并发送此回答/.test(document.getElementById("rq-send").textContent)) throw new Error("language check: the request review screen is not in Chinese");
    window.scrollTo(0, 0);
  } },
  // languages-8: the Work area's tools with fictional samples, the privacy receipt's frame and the phone photo window.
  // What the person pasted, the labels, quotes and reasons written by the AI or by other modules, the drafts for clients and
  // the receipt's data and per-call title, purpose and facts stay English and are not checked.
  { name: "lang-es-triage", show: async () => {
    await useLang("es"); repaintAll(); ctx.go("work"); show();
    for (let i = 0; i < 40 && !document.getElementById("tr-sample"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("tr-sample")) throw new Error("language check: the inbox triage did not load");
    document.getElementById("tr-sample").click();
    document.getElementById("tr-check").click();
    for (let t = 0; t < 30 && !document.querySelector(".tr-list"); t++) await new Promise((r) => setTimeout(r, 150));
    if (!document.querySelector(".tr-list")) throw new Error("language check: the inbox triage gave no result");
    await noEnglishLeft("es", [document.getElementById("tr-card")], "inbox triage");
    const chips = [...document.querySelectorAll(".tr-list .tr-chip")].map((c) => c.textContent).join("|");
    if (!/Clasificación de la bandeja de entrada/.test(document.getElementById("tr-card").textContent) || chips !== "Nuevo cliente potencial|Pago|Solicitud de cambio|Riesgo de estafa|Otro") throw new Error("language check: the inbox triage is not in Spanish: " + chips);
    document.getElementById("tr-card").scrollIntoView({ block: "start" });
  } },
  { name: "lang-pt-contract", show: async () => {
    await useLang("pt"); repaintAll(); ctx.go("work"); show();
    for (let i = 0; i < 40 && !document.getElementById("ct-sample"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("ct-sample")) throw new Error("language check: the contract check did not load");
    document.getElementById("ct-sample").click();
    document.getElementById("ct-check").click();
    for (let t = 0; t < 30 && !document.querySelector(".ct-list"); t++) await new Promise((r) => setTimeout(r, 150));
    if (!document.querySelector(".ct-list")) throw new Error("language check: the contract check gave no result");
    const own = document.getElementById("ct-card").cloneNode(true); own.querySelector("#ct-reply")?.remove(); // the draft for the client stays English
    await noEnglishLeft("pt", [own], "contract check");
    const card = document.getElementById("ct-card").textContent;
    if (!/Verificação de contratos/.test(card) || !/Não é aconselhamento jurídico/.test(card) || !/Revisões ilimitadas/.test(card)) throw new Error("language check: the contract check is not in Portuguese");
    document.getElementById("ct-card").scrollIntoView({ block: "start" });
  } },
  { name: "lang-zh-scope", show: async () => {
    await useLang("zh"); repaintAll(); ctx.go("work"); show();
    for (let i = 0; i < 40 && !document.getElementById("sg-sample"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("sg-sample")) throw new Error("language check: the scope guard did not load");
    document.getElementById("sg-sample").click();
    document.getElementById("sg-check").click();
    for (let t = 0; t < 30 && !document.querySelector("#sg-out .sg-list, #sg-out .state-msg"); t++) await new Promise((r) => setTimeout(r, 150));
    if (ctx.device.state !== "unavailable") {
      if (!document.querySelector("#sg-out .sg-list")) throw new Error("language check: the scope guard gave no result");
      document.getElementById("sg-price").value = "$600"; document.getElementById("sg-days").value = "5";
      document.getElementById("sg-write").click();
      for (let t = 0; t < 30 && document.getElementById("sg-reply").hidden; t++) await new Promise((r) => setTimeout(r, 150));
    }
    const own = document.getElementById("sg-card").cloneNode(true); own.querySelector("#sg-reply")?.remove(); // the change order for the client stays English
    await noEnglishLeft("zh", [own], "scope guard");
    if (!/范围守护/.test(document.getElementById("sg-card").textContent) || (ctx.device.state !== "unavailable" && !/不在范围内/.test(document.getElementById("sg-out").textContent))) throw new Error("language check: the scope guard is not in Chinese");
    document.getElementById("sg-card").scrollIntoView({ block: "start" });
  } },
  { name: "lang-pt-jobs", show: async () => {
    await useLang("pt"); repaintAll(); ctx.go("work"); show();
    for (let i = 0; i < 40 && !document.getElementById("jb-sample"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("jb-sample")) throw new Error("language check: the job post check did not load");
    document.getElementById("jb-sample").click();
    document.getElementById("jb-check").click();
    for (let t = 0; t < 30 && !document.querySelector(".jb-list"); t++) await new Promise((r) => setTimeout(r, 150));
    if (!document.querySelector(".jb-list")) throw new Error("language check: the job post check gave no result");
    await noEnglishLeft("pt", [document.getElementById("jb-card")], "job post check");
    if (!/Verificação de anúncios de trabalho/.test(document.getElementById("jb-card").textContent) || !/sinais? de alerta/.test(document.getElementById("jb-out").textContent)) throw new Error("language check: the job post check is not in Portuguese");
    document.getElementById("jb-card").scrollIntoView({ block: "start" });
  } },
  { name: "lang-es-receipt", show: async () => {
    // A privacy receipt with fictional data: the frame is translated; the data stays as sent, and a caller's words with no
    // translation (this test's fictional title) are shown as they are.
    await useLang("es"); repaintAll(); ctx.go("work"); show();
    for (let i = 0; i < 40 && !document.getElementById("jb-card"); i++) await new Promise((r) => setTimeout(r, 100));
    const { cloudWrite } = await import("./cloud/receipt.js");
    window.__langReceipt = cloudWrite(ai, { task: "cover-letter", title: "Receipt language check", purpose: "Fictional data.", instructions: "Write.", payload: { claims: ["fictional"] }, facts: ["Fictional fact."] });
    for (let i = 0; i < 20 && !document.querySelector("dialog.receipt[open]"); i++) await new Promise((r) => setTimeout(r, 50));
    const d = document.querySelector("dialog.receipt[open]");
    if (!d) throw new Error("language check: the privacy receipt did not open");
    await noEnglishLeft("es", [d], "privacy receipt");
    if (!/Recibo de privacidad/.test(d.textContent) || !/sin traducir/.test(d.textContent) || !/Cancelar/.test(document.getElementById("rc-cancel").textContent)) throw new Error("language check: the privacy receipt is not in Spanish");
    if (!d.querySelector(".rc-json").textContent.includes('"fictional"') || !/Receipt language check/.test(d.textContent)) throw new Error("language check: the receipt must show the data and the caller's title as they are");
  } },
  { name: "lang-pt-phone", show: async () => {
    // Cancel the receipt left open by lang-es-receipt for its screenshot: nothing is sent.
    document.getElementById("rc-cancel")?.click();
    const r = await window.__langReceipt; delete window.__langReceipt;
    if (!r?.cancelled) throw new Error("language check: cancelling the privacy receipt did not cancel");
    await useLang("pt"); repaintAll(); ctx.go("documents"); show();
    for (let i = 0; i < 30 && !document.getElementById("phone-add"); i++) await new Promise((r) => setTimeout(r, 100));
    document.getElementById("phone-add").click();
    let dlg = null;
    for (let t = 0; t < 30 && !(dlg = document.querySelector("dialog.phone-dlg"))?._relay; t++) await new Promise((r) => setTimeout(r, 100));
    if (!dlg?._relay || !dlg.querySelector(".pc-qr svg")) throw new Error("language check: the phone window has no QR code");
    await noEnglishLeft("pt", [dlg], "phone photo window");
    if (!/Tire uma foto com o telemóvel/.test(dlg.textContent) || !/À espera de fotos/.test(dlg.querySelector("#pc-status").textContent)) throw new Error("language check: the phone window is not in Portuguese");
  } },
  { name: "lang-pt-model", show: async () => {
    document.querySelector("dialog.phone-dlg #pc-close")?.click(); // left open by lang-pt-phone for its screenshot
    await useLang("pt"); repaintAll(); ctx.go("model"); show();
    for (let i = 0; i < 40 && !document.getElementById("m-head"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 400));
    if (!document.getElementById("m-head")) throw new Error("language check: the Private AI page did not load");
    await noEnglishLeft("pt", [document.querySelector(".view-title"), document.querySelector(".view-lead"), ...$("view").querySelectorAll(".card")], "private AI");
    if (!/IA privada/.test(document.getElementById("m-head").textContent) || !/Gemini Nano/.test(document.querySelector(".view-lead").textContent)) throw new Error("language check: the Private AI page is not in Portuguese");
    window.scrollTo(0, 0);
  } },
  // "Translate on this device" on an AI answer (test mode: the fake translator adds "[pt] "); "Show original" brings the
  // English back. The real layer without the browser's translator shows no button (smoke --mock 0).
  { name: "lang-pt-translate", show: async () => {
    if (aiMode !== "mock") return;
    document.querySelectorAll("dialog[open]").forEach((x) => x.close());
    await useLang("pt"); repaintAll(); ctx.go("news"); show();
    for (let i = 0; i < 40 && !document.querySelector("#view [data-chat]"); i++) await new Promise((r) => setTimeout(r, 100));
    const talk = document.querySelector("#view [data-chat]");
    if (!talk) throw new Error("translate check: no news item to talk about");
    talk.click();
    for (let i = 0; i < 20 && !document.querySelector("dialog.nw-chat[open]"); i++) await new Promise((r) => setTimeout(r, 50));
    const chat = document.querySelector("dialog.nw-chat[open]");
    if (!chat) throw new Error("translate check: the news chat did not open");
    chat.querySelector("#nc-q").value = "What could this mean for a freelance illustrator?";
    chat.querySelector("#nc-ask").click();
    for (let t = 0; t < 30 && !document.querySelector("dialog.receipt:not(.nw-chat)") && !chat.querySelector(".nc-a"); t++) await new Promise((r) => setTimeout(r, 150));
    document.querySelector("dialog.receipt:not(.nw-chat) #rc-approve")?.click();
    for (let t = 0; t < 30 && !chat.querySelector(".nc-a"); t++) await new Promise((r) => setTimeout(r, 150));
    const a = chat.querySelector(".nc-a");
    if (!a) throw new Error("translate check: no answer");
    const p = a.querySelector("[data-xl-text]"), en = p?.dataset.xlEn;
    if (!p || !en || p.textContent !== en) throw new Error("translate check: the answer is not shown in English first");
    for (let i = 0; i < 20 && a.querySelector("[data-xl-bar]")?.hidden; i++) await new Promise((r) => setTimeout(r, 50));
    const go = a.querySelector("[data-xl-bar]:not([hidden]) [data-xl-go]");
    if (!go || !/Traduzir neste dispositivo/.test(go.textContent)) throw new Error("translate check: no Portuguese \"Translate on this device\" button");
    go.focus(); go.click();
    if (go.disabled || go.getAttribute("aria-disabled") !== "true" || document.activeElement !== go) throw new Error("translate check: the busy button must stay focusable (aria-disabled), with focus on it");
    const status = a.querySelector("[data-xl-note]");
    for (let i = 0; i < 40 && a.querySelector("[data-xl-orig]").hidden; i++) await new Promise((r) => setTimeout(r, 50));
    if (status !== a.querySelector("[data-xl-note]") || getComputedStyle(status).display === "none") throw new Error("translate check: the note's live region was replaced or hidden");
    if (document.activeElement !== a.querySelector("[data-xl-orig]")) throw new Error("translate check: focus did not move to \"Show original\"");
    const note = a.querySelector("[data-xl-note]").textContent;
    if (p.textContent !== `[pt] ${en}` || !note.includes(t("Translated on this device (the browser's built-in translator); the original English is kept.")) || note.includes("original English is kept"))
      throw new Error(`translate check: the answer was not translated with the note (${p.textContent.slice(0, 40)} | ${note.slice(0, 60)})`);
    if (!entries().some((e) => /built-in translator on this device/.test(e.text) && e.source === "ON_DEVICE")) throw new Error("translate check: not in the privacy log as on this device");
    a.querySelector("[data-xl-orig]").click();
    if (p.textContent !== en || go.hidden || !a.querySelector("[data-xl-orig]").hidden || a.querySelector("[data-xl-note]").textContent) throw new Error("translate check: \"Show original\" did not bring the English back");
    go.click(); // translated again (the model is ready now: no download) and left open for the screenshot
    for (let i = 0; i < 40 && a.querySelector("[data-xl-orig]").hidden; i++) await new Promise((r) => setTimeout(r, 50));
    if (p.textContent !== `[pt] ${en}`) throw new Error("translate check: a second translation did not work");
  } },
  { name: "lang-zh-passport", show: async () => {
    document.querySelector("dialog.books[open]")?.close(); // left open by lang-es-books for its screenshot
    document.querySelector("dialog.nw-chat[open]")?.close(); // left open by lang-pt-translate for its screenshot
    await useLang("zh"); repaintAll(); ctx.go("passport"); show();
    await new Promise((r) => setTimeout(r, 400));
    const cards = ["#pp-docs-line", "#ms-card", "#tl-card", "#ps-card", "#tp-card"].map((q) => document.querySelector(q));
    await codeMessagesShown("zh");
    await noEnglishLeft("zh", cards, "passport cards");
    document.getElementById("tl-card").scrollIntoView({ block: "start" });
    await new Promise((r) => setTimeout(r, 200));
  } },
  { name: "lang-zh-documents", show: async () => {
    await documentsShown("zh");
    window.scrollTo(0, 0);
  } },
  { name: "lang-zh-lock", show: async () => {
    await useLang("zh"); repaintAll();
    window.__langLock = lockScreen($("main"));
    await noEnglishLeft("zh", [document.querySelector(".lk-screen"), document.querySelector("header.appbar")], "lock screen");
    document.getElementById("lk-rec").open = true;
    document.getElementById("lk-rec-in").value = "abc";
    document.getElementById("lk-rec-form").requestSubmit();
    for (let i = 0; i < 30 && document.getElementById("lk-err").hidden; i++) await new Promise((r) => setTimeout(r, 100));
    if (!/恢复码/.test(document.getElementById("lk-err").textContent)) throw new Error("language check: the lock screen error is not in Chinese");
  } },
  { name: "lang-en-again", show: async () => {
    delete document.body.dataset.locked; // the lock was never on: only its screen was shown
    await useLang("en"); repaintAll(); ctx.go("passport"); show();
    if ($("lang-code").textContent !== "EN" || document.documentElement.lang !== "en") throw new Error("language check: not back in English");
  } },
);
// Reset demo (last: it reloads the page): from the footer link, a confirmation first; then everything kept in this
// browser is deleted but the language and the theme, and the page opens the welcome screen as on a first visit.
window.__smokeScreens.push(
  { name: "reset-demo", show: async () => {
    document.querySelectorAll("dialog[open]").forEach((x) => x.close());
    openLog(false);
    ctx.go("settings"); show();
    for (let i = 0; i < 30 && !document.getElementById("st-reset"); i++) await new Promise((r) => setTimeout(r, 100));
    if (!document.getElementById("st-reset")) throw new Error("reset check: no Reset demo button in Profile & settings");
    const link = document.getElementById("foot-reset");
    if (!link || link.textContent !== "Reset demo" || !link.closest(".foot")?.textContent.includes("For developers")) throw new Error("reset check: no Reset demo link in the footer");
    try { localStorage.setItem("quietproof.theme", "light"); localStorage.setItem("quietproof.lang", "en"); } catch { /* checked below */ }
    window.__resetBefore = (await (await import("./intake/intake.js")).listDocs()).length;
    link.click();
    const d = document.querySelector("dialog.reset-dlg[open]");
    if (!d || !/keep working until they expire/.test(d.textContent) || !/language and theme stay/.test(d.textContent)) throw new Error("reset check: no confirmation first");
    if (aiMode === "mock" && !/fake passkey/.test(d.textContent)) throw new Error("reset check: the test-mode note is missing");
    if (!window.__resetBefore) throw new Error("reset check: no documents before the reset");
  } },
  { name: "reset-demo-done", show: async () => {
    const { setSetting } = await import("./settings.js");
    setSetting("trustSeen", true);
    try { localStorage.setItem("quietproof.test-passkey", "{}"); } catch { /* ignore */ }
    const d = document.querySelector("dialog.reset-dlg[open]");
    d.querySelector("#rs-yes").click();
    for (let i = 0; i < 50 && Object.keys(localStorage).some((k) => k.startsWith("quietproof.settings")); i++) await new Promise((r) => setTimeout(r, 20));
    const left = Object.keys(localStorage).filter((k) => k.startsWith("quietproof")).sort();
    if (left.some((k) => !["quietproof.lang", "quietproof.theme", "quietproof.mockcloud.v1"].includes(k))) throw new Error(`reset check: left in this browser: ${left.join(", ")}`);
    if (!left.includes("quietproof.lang") || !left.includes("quietproof.theme")) throw new Error("reset check: the language or the theme was not kept");
    if (location.hash !== "#trust") throw new Error("reset check: it does not open the welcome screen");
    // The page reloads right after this screen (the screenshot shows the welcome screen of a first visit).
  } },
);
// ?firstrun=1 (smoke only): from a clean start, the one-click sample path on both empty screens.
if (new URLSearchParams(location.search).has("firstrun")) window.__smokeScreens = [
  { name: "first-run-passport", show: async () => {
    document.getElementById("start-demo").click();
    for (let t = 0; t < 60 && document.getElementById("pp-card")?.hidden !== false; t++) await new Promise((r) => setTimeout(r, 250));
    if (document.getElementById("pp-card")?.hidden !== false) throw new Error("first-run check: no passport after the sample button");
    await new Promise((r) => setTimeout(r, 800));
  } },
  { name: "first-run-portfolio", show: async () => {
    ctx.go("portfolio");
    await new Promise((r) => setTimeout(r, 300));
    document.getElementById("pf-start-demo").click();
    let p = null;
    for (let t = 0; t < 40; t++) { await new Promise((r) => setTimeout(r, 250)); p = await $("view")._pf.selected(); if (p && /bloom/.test(p.name) && p.hidden.length) break; }
    if (!p || !/bloom/.test(p.name) || !p.hidden.length) throw new Error("first-run check: the sample work did not open with hidden words");
    for (let t = 0; t < 20 && !document.activeElement?.closest?.("#pf-editor"); t++) await new Promise((r) => setTimeout(r, 150));
    if (!document.activeElement?.closest?.("#pf-editor")) throw new Error("first-run check: focus did not move to the editor");
  } },
  { name: "first-run-again", show: async () => {
    // Remove the sample: the empty screen and its button must work again.
    const { listDocs, removeDoc } = await import("./intake/intake.js");
    ctx.go("passport");
    for (const d of await listDocs()) await removeDoc(d.id);
    await new Promise((r) => setTimeout(r, 400));
    const b = document.getElementById("start-demo");
    if (!b || b.disabled || document.getElementById("no-docs").hidden) throw new Error("first-run check: the sample button is not ready again");
  } },
];
// The guided demo replaces the smoke screens with its own (tour.js).
if (TOUR) await import("./tour.js").then((m) => m.startTour({ ctx, show, openLog, repaintAll })).catch((e) => console.error("tour:", e));
window.__smokeReady = true;
