// "Welcome to Quiet Proof": shown once on the first visit (skippable), and any time from the shield in the top bar. The top
// shows what the app does (hero, the four areas, how it works); "Why you can trust it" follows.
// Every sentence here must stay true: it is checked against the code (offline service worker, no bank sign-in, anonymous
// IDs for shared links, the privacy log). Keep it modest rather than broad.
import { esc, icon } from "../ui.js";
import { laptopLock, noPassword, openCode, welcomeHero } from "../illustrations.js";
import { sentSummary, onLogChange, offLogChange } from "../privacy-log.js";
import { setSetting } from "../settings.js";
import { REPO_URL, AI_CODE_URL } from "../links.js";
import { mountLockCard } from "./lock.js";
import { openSample } from "./passport.js";
import { t, th } from "../i18n/i18n.js";

export const title = "Welcome to Quiet Proof";
export const lead = "Here is what Quiet Proof does, and why you can trust it with your documents.";

// The four areas, in the navigation's order (data-area gives each its accent colour; the names come from the shell).
const AREA_TILES = () => [
  ["work", "work", "doc", t("Work"), th("Clients, invoices, hours, your inbox and contracts, in one place.")],
  ["prove", "passport", "passport", t("Prove"), th("Your income passport, client confirmations and a private portfolio.")],
  ["money", "extras", "wallet", t("Money"), th("What is safe to spend, your taxes, reminders, your accountant, and finding one (preview).")],
  ["grow", "news", "news", t("News"), th("News for the work you do, from sources you pick.")],
];
const STEPS = () => [
  ["upload", th("Add your statements and invoices")],
  ["chip", th("Private AI reads them on this device")],
  ["link", th("Share only what you choose, as a signed link")],
];

function welcome(first) {
  return `
    <section class="wl-hero">
      <div class="wl-hero-text">
        <p class="wl-display">${th("Prove your freelance income and your work, without handing over your documents.")}</p>
        <p class="wl-sub">${th("Private AI reads your statements and invoices on this device. You choose what others see, and share it as a signed link.")}</p>
        <div class="btn-row">
          <button class="btn" id="wl-sample" type="button">${icon("passport")}${th("See it with {name}'s sample", { name: first })}</button>
          <button class="btn tonal" id="wl-own" type="button">${icon("upload")}${th("Start with my own documents")}</button>
        </div>
        <ul class="wl-chips">
          <li>${icon("lock")}${th("Runs on this device")}</li>
          <li>${icon("person")}${th("No sign-up")}</li>
          <li>${icon("code")}${th("Open source")}</li>
        </ul>
      </div>
      <div class="wl-art">${welcomeHero()}</div>
    </section>
    <section class="wl-sec" aria-labelledby="wl-areas-h">
      <h3 class="wl-h" id="wl-areas-h">${th("What you can do in Quiet Proof")}</h3>
      <ul class="wl-tiles">${AREA_TILES().map(([area, route, ic, name, text]) => `
        <li class="wl-tile" data-area="${area}">
          <span class="wl-ic">${icon(ic)}</span>
          <h4><a href="#${route}">${esc(name)}</a></h4>
          <p>${text}</p>
          <span class="wl-go" aria-hidden="true">→</span>
        </li>`).join("")}
      </ul>
    </section>
    <section class="wl-sec" aria-labelledby="wl-how-h">
      <h3 class="wl-h" id="wl-how-h">${th("How it works")}</h3>
      <ol class="wl-steps">${STEPS().map(([ic, text], i) => `
        <li><span class="wl-step-ic">${icon(ic)}<span class="wl-n" aria-hidden="true">${i + 1}</span></span><span>${text}</span></li>`).join("")}
      </ol>
    </section>`;
}

const newTab = () => `<span class="sr-only"> ${th("(opens in a new tab)")}</span>`;

function netLine(ctx) {
  if (navigator.onLine) {
    return `<p class="trust-live on">${icon("cloud")}<span>${th("**You are online now.** Switch off Wi-Fi (or use airplane mode) and watch this change.")}</span></p>`;
  }
  const reading = ctx.device.state === "ready"
    ? th("Add a document or open your passport: it still works, and documents are read on this device.")
    : th("Your passport, checks and portfolio still work. Documents you add are saved here and read once private AI is ready.");
  return `<p class="trust-live off">${icon("wifiOff")}<span>${th("**You are offline now.**")} ${reading}</span></p>`;
}
function leftLine() {
  const s = sentSummary();
  return `${icon(s.total ? "cloud" : "lock")} ${!s.total ? th("Your data that left this device in this session: none.")
    : s.total === 1 ? th("Your data that left this device in this session: 1 request you approved (it is in the privacy log).")
      : th("Your data that left this device in this session: {n} requests you approved (each one is in the privacy log).", { n: s.total })}`;
}

export function render(root, ctx) {
  setSetting("trustSeen", true); // shown once by itself; the shield in the top bar opens it again
  const first = (ctx.demoProfile || ctx.profile).first;
  root.innerHTML = `
    <div class="trust-skip"><button class="btn ghost small-btn" id="trust-skip" type="button">${th("Skip")}</button></div>
    ${welcome(first)}
    <section class="wl-sec" aria-labelledby="wl-trust-h">
    <h3 class="wl-h" id="wl-trust-h">${th("Why you can trust it")}</h3>
    <p class="wl-lead">${th("Three things you can check yourself, in a minute.")}</p>
    <div class="grid trust">
      <section class="card tc-blue" aria-labelledby="t1">
        ${laptopLock()}
        <h4 id="t1">${icon("wifiOff")} ${th("Turn off your Wi-Fi and try it")}</h4>
        <p>${th("Once this page has loaded and private AI is ready, your documents are read, checked and turned into a signed passport **on this device**. Private AI runs in your browser, so these steps keep working without a connection.")}</p>
        <div id="trust-net" aria-live="polite">${netLine(ctx)}</div>
        <p class="small muted">${th("A connection is needed to download private AI once, to load the word finder for work samples the first time, and for anything that leaves this device on purpose: photos sent from your phone, client confirmation links, registering or revoking a shared link, and writing you approve in a privacy receipt.")}</p>
        <p class="small muted" id="trust-left">${leftLine()}</p>
      </section>
      <section class="card tc-amber" aria-labelledby="t2">
        ${noPassword()}
        <h4 id="t2">${icon("key")} ${th("No account, no bank password")}</h4>
        <p>${th("Quiet Proof never asks you to sign in to your bank or to give anyone a password. You add the statements and invoices you already have; they stay in this browser.")}</p>
        <p>${th("There is no sign-up. A link you share is tied to a random anonymous ID, not to your email. Your name appears on it only if you choose to show it.")}</p>
        <p class="small muted">${th("You can remove each document and work sample in the app, and revoke a shared link if you made it revocable.")}</p>
      </section>
      <section class="card tc-green" aria-labelledby="t3">
        ${openCode()}
        <h4 id="t3">${icon("code")} ${th("Open source: read the code")}</h4>
        <p>${th("Quiet Proof's code is public: where the AI is called, the exact text of each privacy receipt, and how every figure is computed (code does the math, never the AI).")}</p>
        <div class="btn-row">
          <a class="btn ghost" href="${esc(REPO_URL)}" target="_blank" rel="noopener">${icon("open")} ${th("Read the code")}${newTab()}</a>
          <a class="btn ghost" href="${esc(AI_CODE_URL)}" target="_blank" rel="noopener">${icon("chip")} ${th("Where the AI is called")}${newTab()}</a>
        </div>
      </section>
      <section class="card wide lk-card tc-teal" id="lk-card" aria-labelledby="lk-h"></section>
    </div>
    </section>
    <div class="btn-row trust-actions">
      <button class="btn" id="trust-start" type="button">${icon("check")} ${th("Start with my passport")}</button>
      <button class="btn ghost" id="trust-log" type="button">${icon("log")} ${th("Open the privacy log")}</button>
    </div>`;

  mountLockCard(root.querySelector("#lk-card"), { level: 4 });
  root.querySelector("#wl-sample").onclick = () => openSample(ctx); // the passport's own sample flow
  root.querySelector("#wl-own").onclick = () => document.getElementById("fab")?.click(); // "Add documents": Work → Documents + file picker
  root.querySelector("#trust-start").onclick = root.querySelector("#trust-skip").onclick = () => ctx.go("passport");
  root.querySelector("#trust-log").onclick = () => document.getElementById("log-btn")?.click();

  // Live parts repaint inside persistent containers (#trust-net is a polite live region); the page is never re-rendered.
  const repaintNet = () => { const n = root.querySelector("#trust-net"); if (n) n.innerHTML = netLine(ctx); };
  const repaintLeft = () => { const n = root.querySelector("#trust-left"); if (n) n.innerHTML = leftLine(); };
  const stop = () => {
    window.removeEventListener("online", repaintNet); window.removeEventListener("offline", repaintNet);
    window.removeEventListener("hashchange", stop); offLogChange(repaintLeft);
  };
  window.addEventListener("online", repaintNet);
  window.addEventListener("offline", repaintNet);
  window.addEventListener("hashchange", stop); // leaving the screen removes every listener at once
  onLogChange(repaintLeft);
}

/** Device state changed (private AI became ready, …): only the offline line depends on it. */
export function onDevice(root, ctx) {
  const n = root.querySelector("#trust-net");
  if (n && !navigator.onLine) n.innerHTML = netLine(ctx);
}
