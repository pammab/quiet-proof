// "Before you share" card on the Passport tab: signs that a document may have been edited. Everything runs on this
// device: code checks (checks/tamper.js, computed from the current documents) and, for statement pictures and PDF pages,
// an optional look by private AI. Shown only to the owner, as warnings; never as proof.
import { esc, icon, badge } from "../ui.js";
import { codeSignals, lookSignals, checkLook, lookTargets, docsKey, LOOK_PROMPT, TEXT } from "../checks/tamper.js";
import { localToday } from "../checks/crosscheck.js";
import { pdfInfo, firstPage } from "../intake/intake.js";
import { logEvent } from "../privacy-log.js";
import { t, th, msg } from "../i18n/i18n.js";

export function mount(root, ctx) {
  let result = null, running = false, progress = "", builtFor = null, changedNote = false;
  const usable = () => (ctx.docs || []).filter((d) => d.data && ["green", "yellow"].includes(d.status));

  // The card is built once; later updates change only the button and the result area (one stable live region).
  const build = () => {
    root.innerHTML = `<div class="card wide tp" id="tp-card">
      <h2>${icon("search")} ${th("Before you share: signs of editing")} ${badge("ON_DEVICE")}</h2>
      <p class="small muted">${esc(t(TEXT.intro))}</p>
      <div class="btn-row"><button class="btn tonal" id="tp-run" type="button"></button></div>
      <div id="tp-out" aria-live="polite"></div>
    </div>`;
    builtFor = root.firstElementChild;
  };
  const paint = () => {
    if (!root.isConnected) return;
    if (!usable().length) { root.innerHTML = ""; builtFor = null; return; }
    if (!builtFor || !root.contains(builtFor)) build();
    const btn = root.querySelector("#tp-run");
    btn.disabled = running;
    btn.innerHTML = `${icon(running ? "hourglass" : "search")}${running ? th("Checking…") : result ? th("Check again") : th("Check my documents")}`;
    const out = root.querySelector("#tp-out");
    if (running) { out.innerHTML = `<p class="small muted">${esc(progress)}</p>`; return; }
    if (!result) { out.innerHTML = changedNote ? `<p class="state-msg warn small">${icon("info")}<span>${th("Your documents changed while checking. Check again.")}</span></p>` : ""; return; }
    const groups = new Map();
    for (const s of result.signals) { if (!groups.has(s.docId)) groups.set(s.docId, { name: s.name, items: [] }); groups.get(s.docId).items.push(s); }
    out.innerHTML = `
      ${result.sample ? `<p class="state-msg warn small">${icon("flask")}<span>${th("Sample result with fictional documents.")}</span></p>` : ""}
      ${result.aiSkipped ? `<p class="state-msg warn small">${icon("info")}<span>${th("Private AI is not ready, so statement pictures and PDF pages were not looked at. The code checks ran.")}</span></p>` : ""}
      ${result.notLooked.length ? `<p class="state-msg warn small">${icon("warning")}<span>${result.notLooked.length === 1 ? th("Private AI could not look at: {list}. The code checks still ran for it.", { list: result.notLooked[0] }) : th("Private AI could not look at: {list}. The code checks still ran for them.", { list: result.notLooked.join(", ") })}</span></p>` : ""}
      ${groups.size ? `<ul class="tp-list">${[...groups.values()].map((g) => `<li>${th("**{name}** — this document may have been edited:", { name: g.name })}
          <ul>${g.items.map((s) => `<li>${esc(msg(s.text, s))} <span class="small muted">(${s.by === "ai" ? th("private AI, on this device") : th("checked by code")})</span></li>`).join("")}</ul></li>`).join("")}</ul>
        <p class="small">${esc(t(TEXT.advice))}</p>`
      : `<p class="state-msg ok">${icon("checkCircle")}<span>${esc(t(TEXT.none))}</span></p>`}
      <p class="small muted">${result.checked === 1 ? th("Checked 1 document.") : th("Checked {n} documents.", { n: result.checked })}${result.looked ? ` ${result.looked === 1 ? th("Private AI looked at 1 statement page.") : th("Private AI looked at {n} statement pages.", { n: result.looked })}` : ""} ${th("Nothing was sent anywhere.")}</p>`;
  };

  async function run() {
    if (running) return;
    const docs = usable();
    const key = docsKey(docs);
    running = true; changedNote = false; progress = t("Checking with code…"); paint();
    try {
      const pdfMeta = {};
      for (const d of docs.filter((x) => x.type === "pdf" && x.kind === "statement")) { const m = await pdfInfo(d); if (m) pdfMeta[d.id] = m; }
      const signals = codeSignals({ docs, today: localToday(), pdfMeta });
      let looked = 0, aiSkipped = false;
      const notLooked = [];
      const targets = lookTargets(docs);
      if (targets.length && !ctx.ai.deviceReady()) aiSkipped = true;
      else {
        for (const [i, d] of targets.entries()) {
          if (!root.isConnected) return;
          progress = t("Private AI is looking at statement {i} of {n}…", { i: i + 1, n: targets.length }); paint();
          const page = await firstPage(d).catch(() => null);
          if (!page) { notLooked.push(d.name); continue; }
          const r = await ctx.ai.readOnDevice({ task: "tamper-look", prompt: LOOK_PROMPT, parts: [{ inlineData: page }], validate: checkLook });
          if (r.ok) { looked++; signals.push(...lookSignals(d, r.data)); }
          else if (!ctx.ai.deviceReady()) { aiSkipped = true; break; }
          else notLooked.push(d.name);
        }
      }
      // Documents changed while checking: this result belongs to an older set, so it is not shown.
      if (docsKey(usable()) !== key) { result = null; changedNote = true; return; }
      result = { signals, looked, aiSkipped, notLooked, checked: docs.length, key };
      logEvent(`Checked ${docs.length} document(s) for signs of editing: ${signals.length ? `${signals.length} warning(s)` : "no warnings"}`, "device");
    } finally {
      running = false;
      paint();
      if (root.contains(document.activeElement) || document.activeElement === document.body) root.querySelector("#tp-run")?.focus();
    }
  }

  root.addEventListener("click", (e) => { if (e.target.closest("#tp-run")) run(); });
  // Documents changed: an old result no longer applies.
  const refresh = () => { if (result && !result.sample && result.key !== docsKey(usable())) result = null; if (!running) paint(); };
  /** Smoke check only: show the warning state with fictional findings. */
  const showSample = (signals) => { result = { signals, looked: 1, aiSkipped: false, notLooked: [], checked: 3, key: "", sample: true }; paint(); };
  return { refresh, run, paint, showSample };
}
