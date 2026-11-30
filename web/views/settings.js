// "Profile & settings" (avatar in the top app bar). Everything is kept in this browser (settings.js); each control has a
// one-line explanation and is read by the code that uses it (passport builder, rent check card, privacy receipt, app shell).
import { esc, icon, snackbar } from "../ui.js";
import { getSettings, setSetting } from "../settings.js";
import { mountLockCard } from "./lock.js";
import { t as tr, th, LANGS, currentLang, appCoverage } from "../i18n/i18n.js";
import { eraseLocalData } from "../lock/lock.js";
import { logEvent } from "../privacy-log.js";
import { DISCLOSURE, RANGE_STEPS } from "../engine/proof.js";
import { usableAlias } from "../checks/crosscheck.js";
import { byId } from "../passport/templates.js";

export const title = "Profile & settings";
export const lead = "Kept in this browser only. Each change applies to every screen right away.";

export const LINK_DAYS = [7, 30, 90];
export const RENT_MULTIPLES = [2.5, 3, 3.5];
export const MAIN_CURRENCIES = ["USD", "EUR", "GBP", "MZN", "ZAR", "BRL", "CNY", "AOA", "CAD"];
const CLAIM_NAMES = () => ({ average: tr("Average monthly income"), monthsAbove: tr("Months above an amount"), rent: tr("Income compared with your rent"), clients: tr("Share from your largest clients"), stability: tr("How steady your income is"), work: tr("Work samples confirmed by a client") });
const MODE_NAMES = () => ({ hide: tr("Don't share"), yesno: tr("Yes / no"), range: tr("Range"), exact: tr("Exact") });
// The presets' names as the Passport page shows them (passport/templates.js keeps the English).
const presetName = (tpl) => ({ rent: tr("Rent"), loan: tr("Loan"), visa: tr("Visa / embassy"), client: tr("New client") }[tpl.id] || tpl.label);
const aiNoteText = (mode) => (mode === "device"
  ? tr("Cloud AI is off: cover letters, case studies and job proposals are written only when private AI is ready on this device, and nothing is sent. Reading documents is always on this device.")
  : tr("Reading documents is always on this device. For a cover letter, case study or job proposal, cloud AI is used only when this device cannot write it, and only after you approve the exact data in a privacy receipt."));
export const DEFAULT_MODES = { average: "yesno", monthsAbove: "exact", rent: "yesno", clients: "range", stability: "hide", work: "hide" };
/** The client list (Profile & settings): [{ name, aliases: [..] }], cleaned. */
/**
 * "Custom" sharing choices: while a preset (Rent, Loan…) is active the builder's `disclosure` holds the preset's choices,
 * so Custom's own choices live in customPassport.modes; otherwise they are `disclosure`.
 */
export function customModes() {
  const s = getSettings();
  return { ...DEFAULT_MODES, ...(byId(s.passportTemplate) ? s.customPassport?.modes || {} : s.disclosure || {}) };
}
export function setCustomMode(k, m) {
  const s = getSettings();
  const modes = { ...customModes(), [k]: m };
  if (byId(s.passportTemplate)) setSetting("customPassport", { months: 6, rentCard: true, rcModes: {}, ...(s.customPassport || {}), modes });
  else setSetting("disclosure", modes);
}
export function clientsOf(list) {
  return (Array.isArray(list) ? list : []).map((c) => ({ name: String(c?.name || "").trim().slice(0, 60), aliases: (Array.isArray(c?.aliases) ? c.aliases : String(c?.aliases || "").split(",")).map((a) => String(a).trim().slice(0, 60)).filter(Boolean).slice(0, 8) }))
    .filter((c) => c.name).slice(0, 50);
}

/** The saved profile merged over the demo profile (the sample's own name stays the sample's). */
export function profileOf(demo) {
  const p = getSettings().profile || {};
  const name = String(p.name || "").trim().slice(0, 60) || demo.name;
  return { ...demo, name, first: name.split(/\s+/)[0], role: String(p.role || "").trim().slice(0, 60) || demo.role, country: p.country || "", currency: p.currency || "", custom: !!String(p.name || "").trim() };
}
/** Sharing defaults read by the passport builder. */
export function sharingDefaults() {
  const s = getSettings();
  return {
    days: LINK_DAYS.includes(s.linkDays) ? s.linkDays : 30,
    oneTime: s.oneTimeDefault === true,
    rentMultiple: RENT_MULTIPLES.includes(s.rentMultiple) ? s.rentMultiple : 3,
    rangeStep: RANGE_STEPS.includes(s.rangeStep) ? s.rangeStep : 500,
  };
}
/** "device" = private AI on this device only (no cloud writing); "hybrid" (default) = device, or cloud after approval. */
export const aiMode = () => (getSettings().aiPrivacy === "device" ? "device" : "hybrid");

const clientRows = (list) => clientRowsRaw(Array.isArray(list) ? list : []);
function clientRowsRaw(list) {
  const rows = list.map((c) => ({ name: String(c?.name || ""), aliases: Array.isArray(c?.aliases) ? c.aliases : [] }));
  if (!rows.length) return `<p class="small muted">${th("No clients yet.")}</p>`;
  return `<ul class="st-clients">${rows.map((c, i) => `<li data-i="${i}">
    <label>${th("Client name")} <input data-cf="name" data-i="${i}" maxlength="60" value="${esc(c.name)}"></label>
    <label>${th("Names on your bank statements")} <span class="small muted">${th("(comma between names)")}</span> <input data-cf="aliases" data-i="${i}" maxlength="300" value="${esc(c.aliases.join(", "))}" placeholder="${esc(tr("e.g. BLOOM STD LTD"))}" aria-describedby="st-al-${i}"></label>
    <button class="btn ghost small-btn" type="button" data-crm="${i}" aria-label="${esc(tr("Remove client {n}", { n: i + 1 }))}">${icon("close")}${th("Remove")}</button>
    <p class="small bad-text st-al-note" id="st-al-${i}">${ignoredNote(c.aliases)}</p></li>`).join("")}</ul>`;
}
const ignoredNote = (aliases) => { const bad = aliases.filter((a) => !usableAlias(a)); return bad.length ? th("Ignored (too short or too general): {names}", { names: bad.join(", ") }) : ""; };

const radios = (name, values, current, label = (v) => v) => values.map((v) => `<label><input type="radio" name="${name}" value="${esc(String(v))}" ${String(v) === String(current) ? "checked" : ""}>${icon("check")}${esc(label(v))}</label>`).join("");

export function render(root, ctx) {
  const s = getSettings(), p = s.profile || {}, d = sharingDefaults();
  const theme = (() => { try { return localStorage.getItem("quietproof.theme") || "system"; } catch { return "system"; } })();
  const shared = (s.sharedPassports || []).filter((x) => !x.revoked && String(x.exp) >= new Date().toISOString().slice(0, 10)).length;
  root.innerHTML = `<div class="grid settings">
    <section class="card wide" aria-labelledby="st-profile">
      <h2 id="st-profile">${icon("person")} ${th("Profile")}</h2>
      <p class="small muted">${th("Used on the passports you sign and in the top bar. The sample's documents stay Ana's.")}</p>
      <div class="st-form">
        <label>${th("Display name")} <span class="small muted">${th("(on passports as first name + initial while “Show my name” is on)")}</span>
          <input id="st-name" maxlength="60" autocomplete="name" value="${esc(p.name || "")}" placeholder="${esc(ctx.demoProfile?.name || "")}"></label>
        <label>${th("Profession")} <span class="small muted">${th("(in the top bar, and in case studies you choose to write)")}</span> <input id="st-role" maxlength="60" value="${esc(p.role || "")}" placeholder="${esc(ctx.demoProfile?.role || "")}"></label>
        <label>${th("Country")} <span class="small muted">${th("(for your own reference; nothing uses it yet)")}</span> <input id="st-country" maxlength="40" autocomplete="country-name" value="${esc(p.country || "")}" placeholder="${esc(tr("e.g. Mozambique"))}"></label>
        <label>${th("Main currency")} <span class="small muted">${th("(the starting passport currency when deposits are in several; a currency you pick on the Passport page wins)")}</span>
          <select id="st-currency"><option value="">${th("Automatic")}</option>${MAIN_CURRENCIES.map((c) => `<option ${p.currency === c ? "selected" : ""}>${c}</option>`).join("")}</select></label>
        <label>${th("Typical monthly rent")} <span class="small muted">${th("(fills the rent on the passport)")}</span>
          <input id="st-rent" type="number" min="0" step="50" inputmode="decimal" value="${esc(s.rent || "")}" placeholder="${esc(tr("e.g. 1500"))}"></label>
      </div>
    </section>

    <section class="card wide" aria-labelledby="st-share">
      <h2 id="st-share">${icon("link")} ${th("Sharing defaults")}</h2>
      <p class="pp-label" aria-hidden="true">${th("Links expire after")}</p><fieldset class="seg"><legend>${th("Links expire after")}</legend>${radios("st-days", LINK_DAYS, d.days, (v) => tr("{n} days", { n: v }))}</fieldset>
      <p class="small muted">${th("The starting choice for new passport links; you can still change it per link.")}</p>
      <label class="st-switch"><input type="checkbox" class="switch" role="switch" id="st-once" ${d.oneTime ? "checked" : ""}> ${th("One-time links by default")}</label>
      <p class="small muted">${th("The page shows its figures only in the browser where it is first opened (a courtesy check, not copy protection).")}</p>
      <p class="pp-label" aria-hidden="true">${th("Rent multiple")}</p><fieldset class="seg"><legend>${th("Rent multiple")}</legend>${radios("st-mult", RENT_MULTIPLES, d.rentMultiple, (v) => `${v}×`)}</fieldset>
      <p class="small muted">${th("Many landlords ask for an income of about 3× the rent. Used by the rent check card and the “income is at least N× the rent” line.")}</p>
      <p class="pp-label" aria-hidden="true">${th("Range width for average income")}</p>
      <fieldset class="seg"><legend>${th("Range width for average income")}</legend>${radios("st-step", RANGE_STEPS, d.rangeStep, (v) => `$${v}`)}</fieldset>
      <p class="small muted">${th("When you share your average income as a range: $100 is more precise, $500 reveals less (e.g. $3,000–$3,500).")}</p>
      <h3 class="sub">${th("What to share by default")}</h3>
      <p class="small muted">${byId(s.passportTemplate) ? th("Your choices for “Custom” on the Passport page. Presets such as Rent or Loan keep their own (you are using {preset} now; pick Custom there to use these).", { preset: presetName(byId(s.passportTemplate)) }) : th("Your choices for “Custom” on the Passport page. Presets such as Rent or Loan keep their own.")} ${th("Links you already shared do not change: they are signed.")}</p>
      <div class="table-wrap"><table class="st-modes"><tbody>${Object.keys(DEFAULT_MODES).map((k) => { const cur = customModes()[k];
        return `<tr><th scope="row">${esc(CLAIM_NAMES()[k])}</th><td><fieldset class="seg"><legend>${esc(CLAIM_NAMES()[k])}</legend>${DISCLOSURE[k].map((m) => `<label><input type="radio" name="st-mode-${k}" value="${m}" data-mode="${k}" ${cur === m ? "checked" : ""}>${icon("check")}${esc(MODE_NAMES()[m])}</label>`).join("")}</fieldset></td></tr>`; }).join("")}</tbody></table></div>
    </section>

    <section class="card wide" aria-labelledby="st-clients">
      <h2 id="st-clients">${icon("person")} ${th("Your clients")}</h2>
      <p class="small muted">${th("Banks often shorten a payer's name (“BLOOM STD LTD” for Bloom Studio). Add the names your bank uses: a deposit with one of them and the amount and date of that client's invoice counts as **cross-checked** on your passports, without asking private AI. Never add a payment service (Zelle, PayPal, Stripe…), a freelance platform (Upwork, Fiverr…) or a common word: those are ignored. Kept on this device; never shared.")}</p>
      <div id="st-client-list">${clientRows(s.clients)}</div>
      <p class="sr-only" id="st-client-live" aria-live="polite"></p>
      <div class="btn-row"><button class="btn ghost" id="st-client-add" type="button">${icon("add")} ${th("Add a client")}</button></div>
      <label class="st-switch"><input type="checkbox" class="switch" role="switch" id="st-ainames" ${s.aiNameCheck === false ? "" : "checked"}> ${th("Check unclear payer names with private AI")}</label>
      <p class="small muted">${th("On: when code cannot tell whether a bank line is from an invoice's client, private AI on this device is asked (yes/no). Off: only code and your list above; those deposits stay “documented”.")}</p>
    </section>

    <section class="card wide" aria-labelledby="st-money">
      <h2 id="st-money">${icon("wallet")} ${th("Money helpers (Money area)")}</h2>
      <div class="st-form">
        <label>${th("Income tax rate (%)")} <span class="small muted">${th("(a flat rate you choose; used by the tax estimate and the Taxes pot)")}</span>
          <input id="st-tax" type="number" min="0" max="50" step="0.5" inputmode="decimal" value="${Math.round(((s.money || {}).incomeTaxRate ?? 0.1) * 1000) / 10}"></label>
        <label>${th("Save each month (%)")} <span class="small muted">${th("(set aside before “safe to spend”)")}</span>
          <input id="st-save" type="number" min="0" max="90" step="1" inputmode="decimal" value="${Math.round(((s.money || {}).savePct ?? 0.1) * 100)}"></label>
      </div>
      <p class="small muted">${th("Filing status is not asked: the estimate uses the flat rate above plus self-employment tax, with no deductions. Education only, not tax advice.")}</p>
      <label class="st-switch"><input type="checkbox" class="switch" role="switch" id="st-reminders" ${s.remindersOn === false ? "" : "checked"}> ${th("Late-invoice reminders")}</label>
      <p class="small muted">${th("Shows invoices with no matching deposit after their due date, with a reminder you can send. Off hides the card in the Money area.")}</p>
    </section>

    <section class="card wide" aria-labelledby="st-ai">
      <h2 id="st-ai">${icon("chip")} ${th("Private AI")}</h2>
      <p class="pp-label" aria-hidden="true">${th("Where AI may write")}</p><fieldset class="seg st-ai-mode"><legend>${th("Where AI may write")}</legend>${radios("st-ai", ["device", "hybrid"], aiMode(), (v) => (v === "device" ? tr("On this device only") : tr("This device, or cloud AI after I approve")))}</fieldset>
      <p class="small muted" id="st-ai-note">${esc(aiNoteText(aiMode()))}</p>
    </section>

    <section class="card wide" aria-labelledby="st-look">
      <h2 id="st-look">${icon("light")} ${th("Look and language")}</h2>
      <p class="pp-label" aria-hidden="true">${th("Theme")}</p><fieldset class="seg"><legend>${th("Theme")}</legend>${radios("st-theme", ["light", "dark", "system"], theme, (v) => ({ light: tr("Light"), dark: tr("Dark"), system: tr("Same as this device") }[v]))}</fieldset>
      <div class="st-lang"><span>${th("Language")}: <b>${esc(LANGS.find((l) => l.code === currentLang())?.label || "English")}</b></span>
        <button class="btn ghost small-btn" id="st-lang" type="button">${icon("globe")} ${th("Change language")}</button></div>
      <p class="small muted">${th("The app starts in English. Pages you share (passports, client confirmations, income requests) open in the viewer's own language.")} ${esc(appCoverage())}</p>
      <label class="st-switch"><input type="checkbox" class="switch" role="switch" id="st-dev" ${s.showDevLink === false ? "" : "checked"}> ${th("Show the “For developers” link")}</label>
      <p class="small muted">${th("A page with what ran on this device and what went to the cloud in this session, with costs. It is in the footer.")}</p>
    </section>

    <section class="card wide lk-card" id="lk-card" aria-labelledby="lk-h"></section>

    <section class="card wide st-reset" aria-labelledby="st-reset-h">
      <h2 id="st-reset-h">${icon("refresh")} ${th("Reset demo")}</h2>
      <p class="small muted">${th("Start again as on a first visit: deletes every document, work sample, setting, shared-link list, confirmation request and review room kept in this browser, and the key that signs your passports. Your language and theme stay. Links you already shared keep working until they expire.")}</p>
      <div class="btn-row"><button class="btn tonal" id="st-reset" type="button">${icon("refresh")} ${th("Reset demo")}</button></div>
    </section>

    <section class="card wide st-danger" aria-labelledby="st-del">
      <h2 id="st-del">${icon("warning")} ${th("Delete all my data on this device")}</h2>
      <p>${th("Deletes your documents, work samples, settings and the key that signs your passports from this browser. It cannot be undone.")}</p>
      ${shared ? `<p class="state-msg warn small">${icon("info")}<span>${shared === 1 ? th("You have 1 shared link still valid. It keeps working until it expires, and you will no longer be able to revoke it from here. Revoke it first on the Passport page if you need to.") : th("You have {n} shared links still valid. They keep working until they expire, and you will no longer be able to revoke them from here. Revoke them first on the Passport page if you need to.", { n: shared })}</span></p>` : ""}
      <label class="lk-ack"><input type="checkbox" id="st-del-ack"> ${th("I understand everything Quiet Proof keeps in this browser will be deleted")}</label>
      <button class="btn ghost danger" id="st-del-btn" type="button" disabled>${th("Delete all my data")}</button>
    </section>
  </div>`;

  mountLockCard(root.querySelector("#lk-card"));
  root.querySelector("#st-lang").onclick = () => ctx.openLangDialog?.();
  // The theme button in the top bar changes the same choice: keep the radios in step.
  const onTheme = () => {
    if (!root.isConnected) return document.removeEventListener("themechange", onTheme);
    let v = "system"; try { v = localStorage.getItem("quietproof.theme") || "system"; } catch { /* system */ }
    const r = root.querySelector(`input[name="st-theme"][value="${v}"]`); if (r) r.checked = true;
  };
  document.addEventListener("themechange", onTheme);
  const profile = () => ({ ...(getSettings().profile || {}) });
  const saveProfile = (k, v) => { setSetting("profile", { ...profile(), [k]: v }); ctx.onProfile?.(); };
  const clients = () => (getSettings().clients || []).map((c) => ({ ...c }));
  root.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.cf) {
      const list = clients(), i = Number(t.dataset.i);
      if (list[i]) {
        list[i][t.dataset.cf] = t.dataset.cf === "aliases" ? t.value.split(",").map((x) => x.trim()).filter(Boolean) : t.value;
        setSetting("clients", list);
        if (t.dataset.cf === "aliases") { const n = root.querySelector(`#st-al-${i}`); if (n) n.innerHTML = ignoredNote(list[i].aliases); }
      }
      return;
    }
    if (t.id === "st-tax" || t.id === "st-save") {
      const m = { ...(getSettings().money || {}) }, v = Math.max(0, Number(t.value) || 0);
      if (t.id === "st-tax") m.incomeTaxRate = Math.min(v, 50) / 100; else m.savePct = Math.min(v, 90) / 100;
      setSetting("money", m); return;
    }
    if (t.id === "st-name") saveProfile("name", t.value.slice(0, 60));
    else if (t.id === "st-role") saveProfile("role", t.value.slice(0, 60));
    else if (t.id === "st-country") saveProfile("country", t.value.slice(0, 40));
    else if (t.id === "st-rent") setSetting("rent", Number(t.value) > 0 ? Number(t.value) : "");
  });
  root.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "st-currency") { saveProfile("currency", t.value); snackbar(t.value ? tr("Main currency: {code}", { code: t.value }) : tr("Main currency: automatic")); }
    else if (t.name === "st-days") setSetting("linkDays", Number(t.value));
    else if (t.id === "st-once") setSetting("oneTimeDefault", t.checked);
    else if (t.name === "st-mult") setSetting("rentMultiple", Number(t.value));
    else if (t.name === "st-step") setSetting("rangeStep", Number(t.value));
    else if (t.dataset.mode) setCustomMode(t.dataset.mode, t.value);
    else if (t.id === "st-ainames") setSetting("aiNameCheck", t.checked);
    else if (t.id === "st-reminders") setSetting("remindersOn", t.checked);
    else if (t.name === "st-ai") {
      setSetting("aiPrivacy", t.value);
      logEvent(t.value === "device" ? "Set private AI to “on this device only” (cloud writing off)" : "Allowed cloud AI after approval", "note");
      root.querySelector("#st-ai-note").textContent = aiNoteText(t.value);
    } else if (t.name === "st-theme") {
      if (t.value === "system") { try { localStorage.removeItem("quietproof.theme"); } catch { /* not saved */ } delete document.documentElement.dataset.theme; document.dispatchEvent(new CustomEvent("themechange", { detail: window.qpTheme?.effective() })); }
      else window.qpTheme?.set(t.value);
    } else if (t.id === "st-dev") { setSetting("showDevLink", t.checked); ctx.onProfile?.(); }
    else if (t.id === "st-del-ack") root.querySelector("#st-del-btn").disabled = !t.checked;
  });
  root.addEventListener("click", (e) => {
    const list = root.querySelector("#st-client-list");
    if (e.target.closest("#st-client-add")) {
      const all = clients(); all.push({ name: "", aliases: [] });
      setSetting("clients", all); list.innerHTML = clientRowsRaw(all);
      list.querySelector(`input[data-i="${all.length - 1}"][data-cf="name"]`)?.focus();
    } else if (e.target.closest("[data-crm]")) {
      const i = Number(e.target.closest("[data-crm]").dataset.crm), all = clients(), gone = all[i]?.name || "";
      all.splice(i, 1);
      setSetting("clients", all); list.innerHTML = clientRowsRaw(all);
      root.querySelector("#st-client-live").textContent = gone ? tr("Removed {name}.", { name: gone }) : tr("Removed the client.");
      (list.querySelector(`input[data-i="${Math.min(i, all.length - 1)}"][data-cf="name"]`) || root.querySelector("#st-client-add")).focus();
    }
  });
  root.querySelector("#st-reset").onclick = () => ctx.openReset?.();
  root.querySelector("#st-del-btn").onclick = async () => {
    if (!root.querySelector("#st-del-ack").checked) return;
    await eraseLocalData(); // also removes the theme choice; settings are no longer written until the reload
    location.replace(location.pathname + location.search); // start again without a section in the address
  };
}
