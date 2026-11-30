// "Your month in a few lines" on the Passport tab. The lines are computed by code (engine/month.js); private AI may re-word
// them on this device, and each re-worded line is kept only if it passes checkLine (same facts in order, only the line's
// own words plus a few neutral ones, required words kept).
// Nothing leaves the device.
import { esc, icon, badge, ratesCard } from "../ui.js";
import { getSettings } from "../settings.js";
import { computeClaims } from "../engine/proof.js";
import { monthSummary, summaryPrompt, checkLine } from "../engine/month.js";
import { longMonth } from "../engine/timeline.js";
import { localToday } from "../checks/crosscheck.js";
import { onChecks, lastResult } from "./checks.js";
import { t, th, msg, currentLang, monthName } from "../i18n/i18n.js";

export function mount(root, ctx) {
  const worded = new Map(); // code line → checked AI wording (or null when asked and refused)
  let asked = new Set();

  const paint = () => {
    if (!root.isConnected) return;
    const res = lastResult();
    const statements = (ctx.docs || []).filter((d) => d.kind === "statement" && ["green", "yellow"].includes(d.status) && d.data);
    if (!res || !statements.length) { root.innerHTML = ""; return; }
    // Strict, like every passport: only deposits backed by statements that add up.
    const claims = computeClaims({ payments: res.payments, statements, months: 7, fx: getSettings().fx || null, strict: true, statementStatus: Object.fromEntries((res.arithmetic || []).map((a) => [a.docId, a.status])) });
    if (!claims.ok && claims.needsRates) { root.innerHTML = ratesCard(t("Your month"), claims, "ms-card"); return; }
    const s = monthSummary(claims, res.payments, { today: ctx.today || localToday(), statements });
    if (!s) { root.innerHTML = ""; return; }
    // Re-wording is checked against the English lines: other languages show the code's translated lines, never re-worded.
    const en = currentLang() === "en";
    const ai = en && s.lines.some((l) => worded.get(l.text));
    root.innerHTML = `<div class="card wide ms" id="ms-card">
      <h2>${icon("calendar")} ${s.lines.length === 1 ? th("Your month in 1 line") : th("Your month in {n} lines", { n: s.lines.length })} ${badge("ON_DEVICE")}</h2>
      <p class="small muted">${s.partialTo ? th("{month}, the latest finished month with bank statements. Your statements cover it only up to {date}, so it is not compared with earlier months.", { month: monthName(s.month), date: s.partialTo }) : th("{month}, the latest finished month with bank statements.", { month: monthName(s.month) })}</p>
      <ul class="ms-lines">${s.lines.map((l, i) => `<li data-i="${i}">${esc((en && worded.get(l.text)) || msg(l.text, l))}</li>`).join("")}</ul>
      <p class="small muted" id="ms-note">${ai ? th("Worded by private AI on this device; the numbers come from the app's code.") : th("Numbers computed by the app's code.")} ${th("Nothing left this device.")}</p>
    </div>`;
    if (en) word(s);
  };

  async function word(s) {
    const key = s.lines.map((l) => l.text).join("|");
    if (asked.has(key) || ctx.device?.state !== "ready" || !ctx.ai?.writeOnDevice) return;
    asked.add(key);
    try {
      const r = await ctx.ai.writeOnDevice("month-summary", summaryPrompt(s.lines));
      const out = String(r.text || "").split("\n").map((x) => x.trim()).filter(Boolean);
      if (out.length !== s.lines.length) return; // wrong shape: keep the code's lines
      let changed = false;
      s.lines.forEach((l, i) => {
        const ok = checkLine(out[i], l);
        worded.set(l.text, ok);
        const li = root.querySelector(`.ms-lines li[data-i="${i}"]`);
        if (ok && li && li.textContent === l.text) { li.textContent = ok; changed = true; } // only that line changes
      });
      if (changed) { const n = root.querySelector("#ms-note"); if (n) n.textContent = `${t("Worded by private AI on this device; the numbers come from the app's code.")} ${t("Nothing left this device.")}`; }
    } catch { /* the code's lines stay */ }
  }

  const unsub = onChecks(() => (root.isConnected ? paint() : unsub()));
  const onFx = () => (root.isConnected ? paint() : window.removeEventListener("qp-fx-changed", onFx));
  window.addEventListener("qp-fx-changed", onFx);
  paint();
  return { refresh: paint };
}
