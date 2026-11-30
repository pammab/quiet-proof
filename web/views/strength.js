// "Proof strength" card on the Passport tab: a 0–100 ring, how it is scored, and the next best actions with their exact gain.
// Scores and gains are computed by code (engine/strength.js). Private AI may only re-word a tip, on this device; the
// wording is checked (same numbers and names) and the code's sentence is used otherwise.
import { esc, icon, badge, ratesCard } from "../ui.js";
import { getSettings } from "../settings.js";
import { computeClaims } from "../engine/proof.js";
import { proofStrength, tipPrompt, checkTip, monthName } from "../engine/strength.js";
import { onChecks, lastResult } from "./checks.js";
import { localToday } from "../checks/crosscheck.js";
import { t, th, msg, currentLang, monthName as langMonth } from "../i18n/i18n.js";

function ring(total, label) {
  const r = 34, c = 2 * Math.PI * r, on = (Math.max(0, Math.min(100, total)) / 100) * c;
  return `<svg class="ps-ring" viewBox="0 0 88 88" width="112" height="112" aria-hidden="true" focusable="false">
    <circle cx="44" cy="44" r="${r}" class="ps-track"/>
    ${total > 0 ? `<circle cx="44" cy="44" r="${r}" class="ps-arc ps-${label.toLowerCase()}" stroke-dasharray="${on.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 44 44)"/>` : ""}
    <text x="44" y="44" class="ps-num" text-anchor="middle" dominant-baseline="central">${total}</text>
  </svg>`;
}

export function mount(root, ctx) {
  const wording = new Map(); // tip text → AI wording that passed the check (kept for the session)
  let last = null;

  const paint = () => {
    if (!root.isConnected) return;
    const res = lastResult();
    const statements = (ctx.docs || []).filter((d) => d.kind === "statement" && ["green", "yellow"].includes(d.status) && d.data);
    if (!res || !statements.length) { root.innerHTML = ""; last = null; return; }
    // Every covered month (the score picks its own window); if that fails (e.g. an old deposit in another currency), the last 6.
    const fx = getSettings().fx || null;
    let claims = computeClaims({ payments: res.payments, statements, months: 120, fx });
    if (!claims.ok) claims = computeClaims({ payments: res.payments, statements, months: 6, fx });
    if (!claims.ok && claims.needsRates) { root.innerHTML = ratesCard(t("Proof strength"), claims, "ps-card"); last = null; return; }
    const s = proofStrength(claims, res.payments, { today: ctx.today || localToday() });
    if (!s) { root.innerHTML = ""; last = null; return; }
    last = s;
    const openDetails = root.querySelector("details.ps-how")?.open;
    const en = currentLang() === "en"; // AI wording of the tips is for English only
    root.innerHTML = `<div class="card wide ps" id="ps-card">
      <h2>${icon("checkCircle")} ${th("Proof strength")} ${badge("ON_DEVICE")}</h2>
      <p class="small muted">${th("Scored on the last 6 completed months, {from} – {to}, whatever period you choose for the passport below.", { from: langMonth(s.window[0], "short"), to: langMonth(s.window[1], "short") })}
        ${th("Your passport counts only the strong items; this score is computed on everything you added.")}</p>
      <div class="ps-top">
        <div class="ps-ringbox">${ring(s.total, s.band)}<p class="ps-band"><b>${esc(({ Strong: t("Strong"), Good: t("Good"), Building: t("Building") })[s.band] || s.band)}</b><span class="small muted">${th("{n} of 100", { n: s.total })}</span></p></div>
        <div class="ps-next">
          <h3>${th("Next best steps")}</h3>
          ${s.actions.length ? `<ol class="ps-actions">${s.actions.map((a) => `<li><span class="ps-tip" data-tip="${esc(a.text)}">${esc((en && wording.get(a.text)) || msg(a.text, a))}</span>
              <span class="ps-gain">+${a.gain}<span class="sr-only"> ${th("points")}</span></span>
              ${a.tab === "confirmations" ? `<a class="small" href="#${a.tab}">${th("Open Confirmations")}</a>` : ""}</li>`).join("")}</ol>`
            : `<p class="small muted">${th("Nothing quick left to add. Keep adding statements as new months end.")}</p>`}
          ${en && s.actions.some((a) => wording.get(a.text)) ? `<p class="small muted">${th("Tips worded by private AI on this device; the steps and points come from the app's code.")}</p>` : ""}
        </div>
      </div>
      <details class="ps-how" ${openDetails ? "open" : ""}><summary>${th("How is this scored?")}</summary>
        <table class="ps-table"><thead><tr><th scope="col">${th("Part")}</th><th scope="col">${th("Points")}</th><th scope="col">${th("Now")}</th><th scope="col">${th("How")}</th></tr></thead><tbody>
        ${s.parts.map((p) => `<tr><th scope="row">${esc(t(p.label))}</th><td data-label="${esc(t("Points"))}" class="ps-pts">${p.points} / ${p.max}</td><td data-label="${esc(t("Now"))}">${esc(msg(p.detail, p.detailK))}</td><td data-label="${esc(t("How"))}" class="small">${esc(msg(p.how, p.howK))}</td></tr>`).join("")}
        </tbody></table>
        <p class="small muted">${th("Each step's points assume nothing else changes. The score only describes how well your own documents back up your income. It is computed on this device and is never shared; it is not a credit score.")}</p>
      </details>
    </div>`;
    wordTips(s);
  };

  // Optional: private AI re-words each tip (on this device only). Never blocks the card; a failed check keeps the code's text.
  async function wordTips(s) {
    // Re-wording is checked against the English sentence: other languages show the code's translated sentence as it is.
    if (currentLang() !== "en" || ctx.device?.state !== "ready" || !ctx.ai?.writeOnDevice) return;
    for (const a of s.actions) {
      if (wording.has(a.text)) continue;
      wording.set(a.text, null); // asked once per tip
      try {
        const r = await ctx.ai.writeOnDevice("strength-tip", tipPrompt(a.text));
        const ok = checkTip(r.text, a);
        if (!ok) continue; // the check failed: keep the code's sentence
        wording.set(a.text, ok);
        const el = root.querySelector(`.ps-tip[data-tip="${CSS.escape(a.text)}"]`);
        if (el && currentLang() === "en") el.textContent = ok;
      } catch { /* code text stays */ }
    }
    if (currentLang() === "en" && root.isConnected && last === s && s.actions.some((a) => wording.get(a.text))) {
      const note = root.querySelector(".ps-next .small.muted");
      if (!note) root.querySelector(".ps-next")?.insertAdjacentHTML("beforeend", `<p class="small muted">${th("Tips worded by private AI on this device; the steps and points come from the app's code.")}</p>`);
    }
  }

  const unsub = onChecks(() => (root.isConnected ? paint() : unsub()));
  const onFx = () => (root.isConnected ? paint() : window.removeEventListener("qp-fx-changed", onFx));
  window.addEventListener("qp-fx-changed", onFx);
  paint();
  return { refresh: paint, current: () => last };
}
