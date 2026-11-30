// Passport builder (inside the Passport tab): choose what to share for each claim, sign on this device, share a link
// and a QR code, revoke later. Every number comes from web/engine/proof.js (code), never from AI.
import { esc, badge, money, icon, mark, snackbar } from "../ui.js";
import { computeClaims, discloseClaim, claimText, DISCLOSURE } from "../engine/proof.js";
import { rentCard, discloseRentCard, checkRentCard, LINES as RC_LINES, LINE_MODES as RC_MODES } from "../engine/rentcard.js";
import { rentCardHTML } from "../passport/rentcard-view.js";
import { claimInfo } from "../passport/claim-info.js";
import { TEMPLATES, byId, applyTemplate } from "../passport/templates.js";
import { allPieces, onPiecesChange } from "../portfolio/store.js";
import { onChecks, lastResult } from "./checks.js";
import { signPassport, newId, deviceKey, keyFingerprint } from "../passport/link.js";
import { registerPassport, revokePassport, passportStatusFull, cloudMode } from "../cloud-store.js";
import { qrSvg } from "../lib/qr.js";
import { getSettings, setSetting } from "../settings.js";
import { logEvent } from "../privacy-log.js";
import { localToday } from "../checks/crosscheck.js";
import { REFERENCES, matchRate, matchText } from "../engine/rateproof.js";
import { sharingDefaults } from "./settings.js";
import { booksButton, wireBooks } from "./books.js";
import { addRateProof, getRateProof, readRateProof, pruneRateProofs, addFetchedProof } from "../intake/rateproofs.js";
import { t as tr, th, num, locale, currentLang, monthName } from "../i18n/i18n.js";
import { treasuryRequest, readTreasury, proofData as treasuryProof, supported as treasurySupports, SAMPLE as TREASURY_SAMPLE } from "../engine/treasury.js";

const CLAIMS = ["average", "monthsAbove", "rent", "clients", "stability", "work"].map((k) => [k]);
// Labels are functions so they follow the language in use (an in-page switch repaints them).
const claimName = (k) => ({ average: tr("Average monthly income"), monthsAbove: tr("Months above an amount"), rent: tr("Income compared with your rent"),
  clients: tr("How much comes from your largest clients"), stability: tr("How steady your income is"), work: tr("Work samples confirmed by a client") })[k];
const modeLabel = (m) => ({ hide: th("Don't share"), yesno: th("Yes / no"), range: th("Range"), exact: th("Exact") })[m];
const rcLabel = (l) => ({ range: tr("Lowest, average and highest month"), ratio: tr("Income ÷ rent"), atMultiple: tr("Months at {x}× the rent", { x: num(sharingDefaults().rentMultiple) }), // the rent multiple from Profile & settings
  client: tr("Largest client share"), evidence: tr("Evidence per month") })[l];
const rcModeLabel = (m) => ({ show: th("Show"), yesno: th("Yes / no only"), hide: th("Hide") })[m];
/** A "2026-04" month: as is in English (unchanged), as a month name in the other languages. */
const ymShow = (ym) => (currentLang() === "en" ? ym : monthName(ym));
const CARD_COVERS = ["rent", "clients"]; // claims the rent check card replaces when it is included
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export function mount(root, ctx) {
  const s = getSettings();
  const opts = { months: [3, 6, 12].includes(s.passportMonths) ? s.passportMonths : 6, rent: s.rent || "", threshold: s.passportThreshold || "",
    modes: { average: "yesno", monthsAbove: "exact", rent: "yesno", clients: "range", stability: "hide", work: "hide", ...(s.disclosure || {}) }, days: 30, showName: true, revocable: true, forLabel: "", oneTime: false,
    rentCard: s.rentCardOn !== false, ...(({ days, oneTime }) => ({ days, oneTime }))(sharingDefaults()), rcModes: { ...(s.rentCardModes || {}) }, template: s.passportTemplate || "", edited: !!s.passportTemplateEdited };
  let current = null, confirmId = null, errId = null, currencies = [], fxCleared = false;
  const proofs = new Map(); // proof id → stored proof record (rows read on this device)
  const reading = new Set();
  const missing = new Set(); // proof ids referenced by a rate but no longer stored on this device (checked again on each mount)
  const adding = new Set(); // proof ids being attached right now (never pruned)
  const announced = new Map(); // currency → last check sentence read out in #pp-fx-live
  let proofMsg = null; // { c, text } after a failed attach
  let asking = null; // currency whose Treasury request is waiting for the person's OK
  let askReq = null; // { c, date, q }: the exact request the consent box showed (sent and logged as is)
  let fetching = null;
  let work = { pieces: 0, confirmed: 0 }; // portfolio samples, and how many are linked to a confirmation the client answered "yes"
  root.innerHTML = `<div class="card wide" id="pp-card" hidden>
    <h2>${th("Your income passport")} ${badge("ON_DEVICE")}</h2>
    <p class="small muted">${th("Choose what the person you share it with sees. Exact amounts are never shared unless you choose “Exact”. The passport is signed on this device.")}</p>
    <p class="pp-label" aria-hidden="true">${th("Who is it for?")}</p>
    <fieldset class="seg pp-templates"><legend>${th("Who is it for?")}</legend>${TEMPLATES.map((t) => `<label><input type="radio" name="pp-template" value="${t.id}" ${opts.template === t.id ? "checked" : ""}>${icon("check")}${esc(tplText(t).label)}</label>`).join("")}<label><input type="radio" name="pp-template" value="" ${byId(opts.template) ? "" : "checked"}>${icon("check")}${th("Custom")}</label></fieldset>
    <p class="small pp-template-about" id="pp-template-about" aria-live="polite">${templateAbout()}</p>
    <div class="pp-form">
      <label>${th("Months")} <select id="pp-months">${[3, 6, 12].map((m) => `<option value="${m}" ${opts.months === m ? "selected" : ""}>${th("Last {n}", { n: m })}</option>`).join("")}</select></label>
      <label>${th("Monthly rent")}<span class="pp-cur"></span> <span class="small muted">${th("(optional)")}</span> <input id="pp-rent" type="number" min="0" step="50" inputmode="decimal" placeholder="${esc(tr("e.g. 1500"))}" value="${esc(opts.rent)}"></label>
      <label>${th("Amount for “months above”")}<span class="pp-cur"></span> <span class="small muted">${th("(optional)")}</span> <input id="pp-thr" type="number" min="0" step="100" inputmode="decimal" placeholder="${esc(tr("auto"))}" value="${esc(opts.threshold)}" aria-describedby="pp-thr-hint"></label>
    </div>
    <p class="small pp-thr-hint" id="pp-thr-hint" ${byId(opts.template)?.needsThreshold && !opts.threshold ? "" : "hidden"}>${icon("info")} ${th("Type the monthly amount the embassy asks for in “Amount for months above”. Until then the passport uses your average rounded down to the nearest {n}.", { n: num(1000) })}</p>
    <div id="pp-body"></div>
    <p class="sr-only" id="pp-fx-live" aria-live="polite"></p>
  </div>`;
  // The presets' wording in the current language (the English is in passport/templates.js).
  function tplText(t) {
    const x = {
      rent: { label: tr("Rent"), for: tr("a landlord"), about: tr("Income compared with the rent: the rent check card (lowest, average and highest month, the ratio and how it was calculated) and the average as a range. Type the monthly rent above.") },
      loan: { label: tr("Loan"), for: tr("a lender"), about: tr("The average over up to 12 months as a range, how steady the income is, months above an amount and how much depends on one client.") },
      visa: { label: tr("Visa / embassy"), for: tr("an embassy or immigration office"), about: tr("Months with income above an amount (type the amount they ask for in “Amount for months above”), steady deposits, and a yes/no on the average.") },
      client: { label: tr("New client"), for: tr("a new client"), about: tr("No income figures. How many of your work samples a client confirmed, how many clients confirmed payments, and your largest client's share as a range. Share the samples themselves from the Portfolio tab.") },
    }[t.id];
    return x || { label: t.label, for: t.for, about: t.about };
  }
  function templateAbout() {
    const t = byId(opts.template);
    if (!t) return th("Custom: choose each line yourself below. A preset above picks the months and lines for a landlord, a lender, an embassy or a new client.");
    const n = current?.period?.months;
    const have = !t.portfolio && current?.ok && n < opts.months ? ` ${n === 1 ? th("Your statements cover 1 month.") : th("Your statements cover {n} months.", { n })}` : "";
    const vars = tplText(t);
    return `${opts.edited ? th("**{label}** (for {for}) · edited by you: {about}", vars) : th("**{label}** (for {for}): {about}", vars)}${have}
      ${t.portfolio ? ` <a href="#portfolio">${icon("portfolio")} ${th("Open the Portfolio")}</a>` : ""}
      ${opts.edited ? ` <button class="btn ghost small-btn" id="pp-template-reset" type="button">${th("Reset to {label}", { label: tplText(t).label })}</button>` : ""}`;
  }
  // The description is a polite live region: only rewrite it when its text really changes.
  const setAbout = () => { const el = root.querySelector("#pp-template-about"); const html = templateAbout(); if (el && el.innerHTML !== html) el.innerHTML = html; };
  const body = root.querySelector("#pp-body");
  const card = root.querySelector("#pp-card");

  const changeFns = [];
  const compute = () => {
    queueMicrotask(() => changeFns.forEach((fn) => fn()));
    const res = lastResult();
    const statements = (ctx.docs || []).filter((d) => d.kind === "statement" && ["green", "yellow"].includes(d.status) && d.data);
    if (!res || !statements.length) { card.hidden = true; current = null; return; }
    card.hidden = false;
    const statementStatus = Object.fromEntries((res.arithmetic || []).map((a) => [a.docId, a.status]));
    // Every passport is strict: only deposits backed by bank statements that add up (engine/proof.js isStrong).
    current = computeClaims({ strict: true, statementStatus, payments: res.payments, statements, months: opts.months, rent: Number(opts.rent) || 0, threshold: Number(opts.threshold) || 0, rentMultiple: sharingDefaults().rentMultiple, fx: getSettings().fx || null });
    currencies = current.currencies || []; // the currencies of the deposits IN this period
    const cur = current.ok ? current.claims.average.currency : (getSettings().fx?.base || "");
    root.querySelectorAll(".pp-cur").forEach((el) => (el.textContent = cur ? ` (${cur})` : ""));
    if (current.ok) current.claims.work = { ...work };
    paint();
    setAbout();
    announceChecks();
  };
  // Rate-proof results change after reading or typing: say the new sentence once (the table itself is rebuilt each time).
  function announceChecks() {
    const live = root.querySelector("#pp-fx-live");
    const said = [];
    for (const c of currencies) {
      const pr = getSettings().fx?.rates?.[c]?.proof ? proofOf(c) : null;
      const text = proofMsg?.c === c ? proofMsg.text : pr?.text || "";
      if (text && announced.get(c) !== text) said.push(`${c}: ${text}`);
      announced.set(c, text);
    }
    if (said.length && live) live.textContent = said.join(" ");
  }

  function paint() {
    const focusId = document.activeElement?.id;
    if (!current.ok) { body.innerHTML = `<p class="state-msg warn">${esc(current.reason)}</p>${fxSection()}`; return; }
    const c = current.claims, ev = current.evidence;
    // Each claim is two rows: (1) the claim with the owner-only detail | the segmented buttons; (2) one cell across both
    // columns: what the viewer sees, and one plain line on what that result means (claim-info.js "Detail").
    const sees = (k, html, means) => `<tr class="pp-sees-row" data-sees="${k}"><td colspan="2" class="pp-sees" id="pp-sees-${k}">
        <span class="pp-sees-label">${th("What the viewer sees:")}</span> ${html}${means ? `<span class="pp-means">${means}</span>` : ""}</td></tr>`;
    const rows = CLAIMS.map(([k]) => {
      const claim = c[k], name = claimName(k);
      if (!claim) return `<tr class="pp-claim-row"><th scope="row">${esc(name)}</th><td class="small muted">${th("Type your monthly rent above to add this claim.")}</td></tr>
        ${sees(k, `<span class="small muted">${th("Not shared")}</span>`, th("The viewer does not see this line."))}`;
      const rc = opts.rentCard ? rcClaim() : null;
      if (rc && CARD_COVERS.includes(k)) {
        const line = rc.lines[k === "rent" ? "ratio" : "client"];
        return `<tr class="pp-claim-row"><th scope="row">${esc(name)}</th><td class="small muted">${line
          ? th("Shown in the rent check card below (with its own rounding), so it is not repeated.")
          : th("Not shared: the rent check card replaces this line, and its matching line is hidden or has nothing to show.")}</td></tr>
          ${sees(k, line ? `<span class="small muted">${th("The rent check card below")}</span>` : `<span class="small muted">${th("Not shared")}</span>`, "")}`;
      }
      // What the viewer sees, in the language in use (the viewer page shows it in the viewer's own language).
      const d = discloseClaim(k, claim, opts.modes[k], { at: Number(opts.avgAt) || 0, step: sharingDefaults().rangeStep });
      const shown = claimText(d, { t: tr, locale: locale() });
      const atInput = k === "average" && opts.modes[k] === "yesno"
        ? `<label class="small pp-at">${th("Amount to ask about")} <input id="pp-at" type="number" min="0" step="100" inputmode="decimal" value="${esc(opts.avgAt || discloseClaim(k, claim, "yesno").at)}"></label>` : "";
      const means = shown ? meansLine(d) : opts.modes[k] === "hide" ? th("The viewer does not see this line.") : th("Nothing to show yet, so this line is left out.");
      return `<tr class="pp-claim-row"><th scope="row">${esc(name)}<div class="how">${th("{text} (only you see this)", { text: exactText(k, claim) })}</div></th>
        <td><fieldset class="seg"><legend>${th("What to share for: {name}", { name })}</legend>${DISCLOSURE[k].map((m) => `<label><input type="radio" name="pp-mode-${k}" id="pp-mode-${k}-${m}" value="${m}" data-claim="${k}" ${opts.modes[k] === m ? "checked" : ""}>${icon("check")}${modeLabel(m)}</label>`).join("")}</fieldset>${atInput}</td></tr>
        ${sees(k, shown ? `<span class="pp-sees-text">${esc(shown.label)}: <b>${esc(shown.value)}</b></span>` : `<span class="small muted">${th("Not shared")}</span>`, means)}`;
    }).join("");
    const shared = (getSettings().sharedPassports || []).slice().reverse();
    body.innerHTML = `
      ${strictLine()}
      <p class="small">${periodLine(current.period)}
        ${countedLine(ev)}
        ${ev.selfReportedNotCounted ? (ev.selfReportedNotCounted === 1 ? th("1 invoice without a deposit is not counted.") : th("{n} invoices without a deposit are not counted.", { n: ev.selfReportedNotCounted })) : ""}
        ${ev.repairPending ? (ev.repairPending === 1 ? th("1 deposit whose direction was corrected by code is not counted until you confirm it under Payments.") : th("{n} deposits whose direction was corrected by code are not counted until you confirm them under Payments.", { n: ev.repairPending })) : ""}</p>
      <div class="table-wrap"><table class="pp"><thead><tr><th scope="col">${th("Claim")}</th><th scope="col">${th("Share as")}</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${rentCardSection()}
      ${fxSection()}
      <div class="pp-form">
        <label><input type="checkbox" class="switch" role="switch" id="pp-name" ${opts.showName ? "checked" : ""}> ${th("Show my name as “{name}”", { name: shortName(ctx.profile.name) })}</label>
        <label>${th("Link expires after")} <select id="pp-days">${[7, 30, 90].map((d) => `<option value="${d}" ${opts.days === d ? "selected" : ""}>${th("{n} days", { n: d })}</option>`).join("")}</select></label>
        <label><input type="checkbox" class="switch" role="switch" id="pp-revoc" ${opts.revocable ? "checked" : ""}> ${th("Let me revoke this link later and see if it was opened")} <span class="small muted">${th("(sends a random ID, the expiry date and an anonymous account ID to the cloud; nothing about your income)")}</span></label>
        <label><input type="checkbox" class="switch" role="switch" id="pp-once" ${opts.oneTime ? "checked" : ""} ${opts.revocable ? "" : "disabled"}> ${th("One-time link")} <span class="small muted">${opts.revocable ? th("(the page shows its figures only in the browser where it is first opened — a courtesy check, not copy protection; opening it yourself on another device counts as that first open)") : th("(the page shows its figures only in the browser where it is first opened — a courtesy check, not copy protection; opening it yourself on another device counts as that first open; needs the switch above)")}</span></label>
        <label>${th("Who is this link for?")} <span class="small muted">${th("(optional, shown on their page)")}</span> <input id="pp-for" type="text" maxlength="40" placeholder="${esc(tr("e.g. Landlord, Elm St flat"))}" value="${esc(opts.forLabel)}"></label>
      </div>
      ${missingProofs().length ? `<p class="state-msg warn" id="pp-need-proof">${icon("info")}<span>${th("Attach a proof for the {list} rate under “Currencies” to create the passport.", { list: missingProofs().join(", ") })}</span></p>`
        : `<div class="btn-row"><button class="btn" id="pp-create">${icon("key")}${th("Create signed link")}</button></div>`}
      <div id="pp-result" aria-live="polite"></div>
      <p class="small pp-books">${th("Want an accountant to check the figures first?")} ${booksButton("books-open-passport", th("Verify your books"))}</p>
      ${shared.length ? `<h3 class="sub" id="pp-shared-title">${th("Shared links")}</h3>
        <div class="table-wrap"><table class="pp-shared" id="pp-shared" aria-labelledby="pp-shared-title"><thead><tr><th scope="col">${th("Created")}</th><th scope="col">${th("For")}</th><th scope="col">${th("Expires")}</th><th scope="col">${th("Opened")}</th><th scope="col">${th("Status")}</th><th scope="col"><span class="sr-only">${th("Actions")}</span></th></tr></thead><tbody>
        ${shared.map((p) => `<tr data-id="${esc(p.id)}">
          <td data-label="${esc(tr("Created"))}">${esc(p.iat)}</td>
          <td data-label="${esc(tr("For"))}">${p.for ? esc(p.for) : `<span class="muted">—</span>`}${p.oneTime ? ` <span class="badge none">${th("one-time")}</span>` : ""}</td>
          <td data-label="${esc(tr("Expires"))}">${esc(p.exp)}</td>
          <td data-label="${esc(tr("Opened"))}"><span class="pp-opened" data-id="${esc(p.id)}">${p.revocable ? th("checking…") : `<span class="muted">${th("not tracked")}</span>`}</span></td>
          <td data-label="${esc(tr("Status"))}"><span class="pp-status" data-id="${esc(p.id)}">${p.revoked ? th("revoked") : p.revocable ? th("checking…") : th("cannot be revoked")}</span></td>
          <td class="pp-actions"><a class="btn ghost small-btn" href="${esc(p.link)}" target="_blank" rel="noopener">${icon("open")}${th("Open")}<span class="sr-only"> ${th("(opens in a new tab)")}</span></a>
            ${p.revocable && !p.revoked ? `<button class="btn ghost small-btn" data-revoke="${esc(p.id)}">${icon("close")}${th("Revoke now")}<span class="sr-only"> ${th("the link for {name} (cannot be undone)", { name: p.for || p.iat })}</span></button>` : ""}
            ${errId === p.id ? `<span class="small bad-text" role="alert">${th("Could not revoke right now (offline?). Try again later.")}</span>` : ""}</td></tr>`).join("")}
        </tbody></table></div>
        <p class="small muted">${th("“Opened” is reported by the recipient's page the first time the link is opened (date and time only); their page tells them it does this. It shows that the link was opened somewhere, not by whom: an email program that checks links can also open it. Links that cannot be revoked are not tracked. Revoking cannot be undone.")}</p>` : ""}
      <p class="small muted">${th("Your key code: **{code}** · it is the same for every passport you sign on this device.", { code: "…" }).replace("<b>…</b>", `<b id="pp-keycode">…</b>`)}</p>`;
    deviceKey().then(async (k) => { const el = root.querySelector("#pp-keycode"); if (el) el.textContent = await keyFingerprint(await crypto.subtle.exportKey("raw", k.publicKey)); });
    if (focusId) document.getElementById(focusId)?.focus();
    statuses(shared);
  }

  /** The landlord's rent check card: on by default when a rent is typed; each line can be shown, yes/no only or hidden. */
  function rcClaim() {
    const card = rentCard(current, { rent: Number(opts.rent) || 0, multiple: sharingDefaults().rentMultiple });
    return card ? discloseRentCard(card, opts.rcModes) : null;
  }
  function rentCardSection() {
    const claim = rcClaim();
    if (!claim) return `<p class="small muted">${th("Type your monthly rent above to add a **rent check card** for a landlord: lowest, average and highest month, the ratio to the rent and how it was calculated.")}</p>`;
    const clean = checkRentCard(claim, current.period);
    return `<div class="pp-rc">
      <h3 class="sub">${th("Rent check card for a landlord")}</h3>
      <label><input type="checkbox" class="switch" role="switch" id="pp-rc-on" ${opts.rentCard ? "checked" : ""}> ${th("Include the rent check card in the link")}</label>
      ${opts.rentCard ? `<div class="pp-rc-grid">
        <div class="pp-rc-modes">${RC_LINES.map((l) => `<div class="pp-rc-line"><span class="pp-rc-name" aria-hidden="true">${esc(rcLabel(l))}</span><fieldset class="seg"><legend>${esc(rcLabel(l))}</legend>${RC_MODES[l].map((m) => `<label><input type="radio" name="pp-rc-${l}" id="pp-rc-${l}-${m}" value="${m}" data-rc="${l}" ${(opts.rcModes[l] || "show") === m ? "checked" : ""}>${icon("check")}${rcModeLabel(m)}</label>`).join("")}</fieldset></div>`).join("")}
          <p class="small muted">${th("Never shared: transactions, client names, expenses, balances, account numbers.")}</p></div>
        <div class="pp-rc-preview"><p class="small muted">${th("Preview: exactly what the landlord sees")}</p>${clean ? rentCardHTML(clean, { strict: true, period: current.period, level: 4, idSuffix: "-preview" }) : ""}</div>
      </div>` : ""}
    </div>`;
  }

  /**
   * "Currencies": shown when the counted deposits are in more than one currency. The user picks the passport's currency
   * and types each rate (with its date and where it came from); no live rates are fetched. The rule goes into the passport.
   */
  /** The passport currency in use: the saved one, else the default the list shows (USD if present, else the first). */
  function shownBase() {
    const b = getSettings().fx?.base;
    const main = getSettings().profile?.currency; // "Main currency" in Profile & settings
    return b && /^[A-Z]{3}$/.test(b) ? b : main && currencies.includes(main) ? main : currencies.includes("USD") ? "USD" : currencies[0];
  }

  function fxSection() {
    if (currencies.length < 2) return "";
    const fx = getSettings().fx || {};
    const base = shownBase();
    const choices = [...new Set([...currencies, base, "USD", "EUR", "GBP"])];
    const others = [...new Set([...currencies, base])].filter((c) => c !== base);
    const orig = current?.originals ? Object.entries(current.originals).map(([c, v]) => `${money(v, c)}`).join(" · ") : "";
    return `<div class="pp-fx" id="pp-fx">
      <h3 class="sub">${th("Currencies")}</h3>
      <p class="small">${th("Your deposits are in {list}. Choose the currency of the passport and type the rate for each other currency. The passport states these rates, their dates and where they came from.", { list: currencies.join(", ") })}${orig ? ` ${th("Originals in this period: {list}.", { list: orig })}` : ""}</p>
      <label>${th("Passport currency")} <select id="pp-fx-base">${choices.map((c) => `<option ${c === base ? "selected" : ""}>${c}</option>`).join("")}</select></label>
      ${fxCleared ? `<p class="state-msg warn small">${icon("info")}<span>${th("The passport currency changed, so the monthly rent and the “months above” amount were cleared: type them again in {base}.", { base })}</span></p>` : ""}
      <p class="small">${th("Suggested reference:")} <a href="${esc(REFERENCES[0].url)}" target="_blank" rel="noopener">${esc(REFERENCES[0].label)}<span class="sr-only"> ${th("(opens in a new tab)")}</span></a>
        (${esc(REFERENCES[0].about)}). ${base === "USD" ? th("It lists how many units of each currency make 1 US dollar: type that number and the app offers 1 ÷ it, or type 1 ÷ it yourself.") : th("It lists rates against the US dollar, so it can prove a rate only when the passport currency is USD; for {base}, attach a table quoted in {base}.", { base })}
        ${th("For a tax estimate over a year:")} <a href="${esc(REFERENCES[1].url)}" target="_blank" rel="noopener">${esc(REFERENCES[1].label)}<span class="sr-only"> ${th("(opens in a new tab)")}</span></a>.
        ${th("Then attach a screenshot or PDF of the page as proof: private AI on this device copies the rates it shows, and the app's code checks your rate and its date are there.")}
        ${base === "USD" ? th("Or use “Get the U.S. Treasury rate”: it fills the rate and keeps the Treasury's answer as the proof.") : ""}</p>
      <div class="table-wrap"><table class="pp-fx-table"><thead><tr><th scope="col">${th("Currency")}</th><th scope="col">${th("Rate")}</th><th scope="col">${th("Rate date")}</th><th scope="col">${th("Where the rate comes from")}</th><th scope="col">${th("Proof")}</th></tr></thead><tbody>
      ${others.map((c) => { const r = fx.rates?.[c] || {}; return `<tr>
        <th scope="row">${esc(c)}</th>
        <td data-label="${esc(tr("Rate"))}"><label class="pp-fx-rate">1 ${esc(c)} = <input type="number" min="0" max="9999999" step="any" inputmode="decimal" data-fx="${esc(c)}" data-f="rate" value="${esc(r.rate ?? "")}" aria-label="${esc(tr("How many {base} for 1 {c}", { base, c }))}"> ${esc(base)}</label></td>
        <td data-label="${esc(tr("Rate date"))}"><input type="date" data-fx="${esc(c)}" data-f="date" value="${esc(r.date || "")}" aria-label="${esc(tr("Date of the {c} rate", { c }))}"></td>
        <td data-label="${esc(tr("Source"))}"><input type="text" maxlength="60" data-fx="${esc(c)}" data-f="source" value="${esc(r.source || "")}" placeholder="${esc(tr("e.g. U.S. Treasury, Sept 30 2026"))}" aria-label="${esc(tr("Where the {c} rate comes from", { c }))}"></td>
        <td data-label="${esc(tr("Proof"))}">${proofCell(c, base)}${base === "USD" && treasurySupports(c) ? `<button class="btn ghost small-btn pp-fx-treas" type="button" data-fxtreas="${esc(c)}" aria-expanded="${asking === c}" aria-controls="pp-fx-ask" ${fetching ? "disabled" : ""}>${icon("cloud")}${fetching === c ? th("Asking the Treasury…") : th("Get the U.S. Treasury rate")}</button>` : ""}</td></tr>`; }).join("")}
      </tbody></table></div>
      ${treasuryAsk()}
      <p class="small muted">${th("Rates are typed by you, or fetched from the U.S. Treasury when you ask. Use the rate your bank applied, or a public reference rate for that date.")}</p>
    </div>`;
  }

  /** The proof attached to a rate, and what the check found: { rec, check: "found"|"not-found"|"unread"|"missing", text, m }. */
  function proofOf(c) {
    const fx = getSettings().fx || {};
    const ref = fx.rates?.[c]?.proof;
    const rec = ref && proofs.get(ref.id);
    if (!ref) return { rec: null };
    if (missing.has(ref.id)) return { rec: { name: tr("proof file"), sha256: ref.sha256 }, check: "missing", text: tr("The proof file is no longer on this device. Attach it again.") };
    if (!rec) { loadProof(ref.id); return { rec: { name: tr("proof file"), sha256: ref.sha256 }, check: "unread", text: tr("Opening the proof…") }; }
    if (rec.read !== "done") {
      if (rec.read === "waiting" && ctx.ai?.deviceReady?.()) readProof(rec);
      return { rec, check: "unread", text: rec.read === "failed" ? tr("The rates in this file could not be read. Attach a clearer screenshot or the PDF.") : tr("Waiting for private AI to read the proof (on this device).") };
    }
    const m = matchRate({ currency: c, base: fx.base || "", rate: Number(fx.rates[c]?.rate), date: fx.rates[c]?.date || null }, rec.data || {});
    return { rec, check: m.status === "found" ? "found" : "not-found", text: matchText(m, { currency: c, base: fx.base || "" }), m };
  }
  /** Currencies in this passport whose rate has no proof attached. */
  function missingProofs() {
    if (!(current?.ok && current.fx)) return [];
    return current.fx.rates.filter((r) => { const ref = getSettings().fx?.rates?.[r.currency]?.proof; return !ref || missing.has(ref.id); }).map((r) => r.currency);
  }
  async function loadProof(id) {
    if (reading.has(`load:${id}`)) return; reading.add(`load:${id}`);
    const rec = await getRateProof(id);
    reading.delete(`load:${id}`);
    if (rec) proofs.set(id, rec); else missing.add(id);
    compute();
  }
  /** The date to ask the Treasury for: the rate date typed, else today (the latest quarterly rate on or before it). */
  const treasDate = (c) => (/^\d{4}-\d{2}-\d{2}$/.test(getSettings().fx?.rates?.[c]?.date || "") ? getSettings().fx.rates[c].date : localToday());
  /** The consent box: exactly what leaves the device, before anything is sent. */
  function treasuryAsk() {
    if (!asking) return "";
    const date = treasDate(asking), q = treasuryRequest(asking, date);
    if (!q) return "";
    askReq = { c: asking, date, q };
    return `<div class="pp-fx-ask" id="pp-fx-ask" role="group" aria-labelledby="pp-fx-ask-h">
      <p id="pp-fx-ask-h">${th("**Get the {c} rate from the U.S. Treasury?**", { c: asking })}</p>
      <p class="small">${th("This asks **{to}** for the currency name “{currency}” and the date {date}.", { to: q.sent.to, currency: q.sent.currency, date: q.sent.onOrBefore })}
        ${th("No documents, income figures or names are sent. Like any website, the Treasury's server also sees your internet (IP) address and browser type. It answers with its latest quarterly rate on or before that date; the answer is saved on this device as the rate's proof.")}</p>
      ${navigator.onLine ? "" : `<p class="small bad-text">${th("You are offline: connect first, or type the rate and attach a proof.")}</p>`}
      <div class="btn-row"><button class="btn" type="button" id="pp-fx-send" ${navigator.onLine ? "" : "disabled"}>${icon("cloud")}${th("Send and fill the rate")}</button>
        <button class="btn ghost" type="button" id="pp-fx-cancel">${th("Cancel")}</button></div></div>`;
  }
  async function fetchTreasury() {
    if (!askReq || askReq.c !== asking) return;
    const { c, date, q } = askReq; // exactly what the consent box showed
    askReq = null; fetching = c; asking = null; compute();
    const fail = (text) => { proofMsg = { c, text: `${text} ${tr("Type the rate and attach a proof instead.")}` }; };
    let text = null;
    if (ctx.aiMode === "mock") logEvent(`Asked the U.S. Treasury for the ${c} exchange rate (test mode: sample answer, nothing was sent)`, "note");
    else logEvent(`Asked the U.S. Treasury for the ${c} exchange rate (the server also sees your IP address and browser type)`, "cloud", q.sent);
    try {
      if (ctx.aiMode === "mock") text = JSON.stringify({ data: TREASURY_SAMPLE[c] ? [TREASURY_SAMPLE[c]] : [] }); // test mode: no network
      else {
        const r = await fetch(q.url, { headers: { Accept: "application/json" }, credentials: "omit", referrerPolicy: "no-referrer" });
        if (!r.ok) fail(tr("The U.S. Treasury answered with an error ({status}). Try again later.", { status: r.status }));
        else text = await r.text();
      }
    } catch { fail(tr("The U.S. Treasury could not be reached (offline, or blocked by the network or the browser).")); }
    let json = null;
    if (text != null) { try { json = JSON.parse(text); } catch { fail(tr("The U.S. Treasury's answer was not in the expected format.")); } }
    const res = json ? readTreasury(json, c, date) : null;
    try {
      if (res?.ok) {
        const rec = await addFetchedProof({ code: c, text, data: treasuryProof(res), recordDate: res.recordDate });
        const fx = { base: null, rates: {}, ...(getSettings().fx || {}) };
        fx.base = fx.base || shownBase();
        fx.rates = { ...fx.rates, [c]: { ...(fx.rates?.[c] || {}), rate: res.rate, date: res.recordDate, source: `U.S. Treasury, ${res.recordDate}`.slice(0, 60), proof: { id: rec.id, sha256: rec.sha256 } } };
        setSetting("fx", fx);
        proofs.set(rec.id, rec); missing.delete(rec.id);
        proofMsg = null;
        prune();
        window.dispatchEvent(new CustomEvent("qp-fx-changed"));
      } else if (res) fail(res.why);
    } catch { fail(tr("The rate arrived but could not be saved on this device (storage full?).")); }
    fetching = null; compute();
    root.querySelector(`[data-fx="${CSS.escape(c)}"][data-f="rate"]`)?.focus();
  }

  /** What the signed passport says about a rate's proof (the verify page words each one). */
  function signedCheck(pr) {
    const st = pr.m?.status;
    if (pr.check === "found") return "found";
    if (["date-mismatch", "other-base", "direction-unclear"].includes(st)) return st;
    if (st === "not-found" || st === "typed-as-printed") return "not-found";
    return "unread";
  }
  /**
   * Delete proof files that nothing uses any more (after a currency change, a replace or a remove). Kept: proofs of current
   * rates, proofs being attached right now, and proofs behind shared links that have not expired or been revoked (the viewer
   * may ask the applicant for that file).
   */
  function prune() {
    const today = localToday();
    const live = (getSettings().sharedPassports || []).filter((p) => !p.revoked && String(p.exp) >= today).flatMap((p) => p.proofs || []);
    const keep = [...Object.values(getSettings().fx?.rates || {}).map((r) => r?.proof?.id).filter(Boolean), ...adding, ...live];
    for (const id of [...proofs.keys()]) if (!keep.includes(id)) proofs.delete(id);
    pruneRateProofs(keep);
  }
  async function readProof(rec) {
    if (reading.has(rec.id)) return; reading.add(rec.id);
    try { proofs.set(rec.id, await readRateProof(rec, ctx.ai)); } catch { rec.read = "failed"; } finally { reading.delete(rec.id); }
    compute();
  }
  function proofCell(c) {
    const pr = proofOf(c);
    const attach = (label, aria) => `<label class="btn ghost small-btn pp-fx-attach">${icon("upload")}${label}<input type="file" class="sr-only" accept="image/png,image/jpeg,application/pdf" data-fxproof="${esc(c)}" aria-label="${esc(aria)}"></label>`;
    const err = proofMsg?.c === c ? `<p class="small bad-text">${esc(proofMsg.text)}</p>` : "";
    if (!pr.rec) return `${attach(th("Attach proof"), tr("Attach proof for the {c} rate (screenshot or PDF)", { c }))}${err}`;
    const cls = pr.check === "found" ? "ok" : ["not-found", "missing"].includes(pr.check) ? "warn" : "";
    const use = pr.m?.status === "typed-as-printed" ? ` <button class="btn ghost small-btn" type="button" data-fxuse="${esc(c)}" data-v="${pr.m.suggested}">${th("Use {n}", { n: pr.m.suggested })}</button>` : "";
    return `<p class="small pp-fx-proof"><b>${esc(pr.rec.name || tr("proof"))}</b></p>
      <p class="small pp-fx-check ${cls}" data-fxcheck="${esc(c)}">${icon(pr.check === "found" ? "checkCircle" : cls === "warn" ? "warning" : "hourglass")}<span>${esc(pr.text)}</span></p>${use}
      ${attach(th("Replace"), tr("Replace for the {c} rate (screenshot or PDF)", { c }))} <button class="btn ghost small-btn" type="button" data-fxproof-rm="${esc(c)}">${th("Remove")}<span class="sr-only"> ${th("the {c} proof", { c })}</span></button>${err}`;
  }

  async function statuses(shared) {
    for (const p of shared.filter((x) => x.revocable)) {
      const st = await passportStatusFull(p.id);
      const sel = (c) => root.querySelector(`.${c}[data-id="${CSS.escape(p.id)}"]`);
      const el = sel("pp-status"), op = sel("pp-opened");
      if (el) el.textContent = p.revoked ? tr("revoked") : { active: tr("active"), revoked: tr("revoked"), "not-registered": tr("not registered"), unknown: tr("status unknown (offline?)") }[st.state];
      if (op) op.innerHTML = st.state === "unknown" ? `<span class="muted">${th("unknown (offline?)")}</span>` : st.openedAt ? th("Yes, {date}", { date: new Date(st.openedAt).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" }) }) : th("Not yet");
    }
  }

  /** The claims a link would sign for the current choices. */
  function currentClaims() {
    const c = current.claims;
    const rc = opts.rentCard ? rcClaim() : null;
    // With the rent check card, the card answers the rent and largest-client questions (with its own rounding and band):
    // the older rent and client lines are left out so the landlord never sees two different answers.
    const claims = CLAIMS.filter(([k]) => !(rc && CARD_COVERS.includes(k)))
      .map(([k]) => discloseClaim(k, c[k], opts.modes[k], { at: Number(opts.avgAt) || 0, step: sharingDefaults().rangeStep })).filter(Boolean);
    if (rc) claims.push(rc);
    return claims;
  }
  const evidenceOf = (ev) => ({ statements: ev.statements, payments: ev.payments, crossChecked: ev["cross-checked"], clientConfirmed: ev["client-confirmed"], documented: ev.documented, userChosen: ev.userChosen || 0, clientsConfirmed: ev.clientsConfirmed });
  /** Fingerprint of what a link signs for these choices (claims, period, name, evidence): the cover letter names a link only when it matches. */
  const strictOf = () => ({ strict: !!current.strict, ...(current.strict ? { excluded: current.excluded } : {}) });
  const choicesHash = () => (current?.ok ? claimsHash({ claims: currentClaims(), period: current.period, name: opts.showName ? shortName(ctx.profile.name) : null, evidence: evidenceOf(current.evidence), ...strictOf() }) : null);
  /** Owner only, at the top of the builder: self-reported items are never included; what was left out and how to bring it in. */
  function strictLine() {
    const x = current.excluded, parts = [
      x.selfReported && (x.selfReported === 1 ? tr("1 self-reported item") : tr("{n} self-reported items", { n: x.selfReported })),
      x.unconfirmedRepair && (x.unconfirmedRepair === 1 ? tr("1 line whose direction code corrected") : tr("{n} lines whose direction code corrected", { n: x.unconfirmedRepair })),
      x.uncheckedStatement && (x.uncheckedStatement === 1 ? tr("1 deposit from a statement that does not add up") : tr("{n} deposits from statements that do not add up", { n: x.uncheckedStatement }))].filter(Boolean);
    const n = x.selfReported + x.unconfirmedRepair + x.uncheckedStatement, list = parts.join(currentLang() === "zh" ? "、" : "; ");
    return `<div class="pp-strict-box" id="pp-strict-left" role="note">${icon("shield")}<div><b>${!n ? th("Your passport does not include self-reported items (nothing left out).")
      : n === 1 ? th("Your passport does not include self-reported items (1 left out: {list}).", { list }) : th("Your passport does not include self-reported items ({n} left out: {list}).", { n, list })}</b>
      ${n ? `<span class="small">${th("To bring them in: confirm a corrected line under Payments, ask a client to confirm a payment, or add a statement that adds up.")}</span>` : ""}</div></div>`;
  }
  async function create() {
    const claims = currentClaims();
    if (!claims.length) { root.querySelector("#pp-result").innerHTML = `<p class="state-msg warn">${th("Choose at least one claim to share.")}</p>`; return; }
    const iat = localToday(), exp = addDays(iat, opts.days), id = newId(), ev = current.evidence;
    // Several currencies: the conversion rule (rates typed by the user, with date and source) is signed with the claims.
    if (missingProofs().length) return;
    const fxRule = current.fx ? { base: current.fx.base, rates: current.fx.rates.map((r) => { const pr = proofOf(r.currency); return { c: r.currency, r: r.rate, d: r.date, s: r.source, p: pr.rec.sha256, v: signedCheck(pr), ...(pr.rec.fetched && pr.check === "found" ? { k: "treasury" } : {}) /* edited by hand afterwards: no longer "fetched" */ }; }) } : null;
    const passport = {
      v: 1, id, iat, exp, name: opts.showName ? shortName(ctx.profile.name) : null,
      period: current.period, claims, revocable: !!opts.revocable, ...(fxRule ? { fx: fxRule } : {}),
      // userChosen: deposits counted by the applicant's own choice (self-reported). Signed with the rest; older links
      // have no such field and read as 0.
      evidence: evidenceOf(ev), ...strictOf(),
    };
    // Register for revoking BEFORE signing: if that fails (offline), the link is signed as not revocable, so the viewer
    // page never looks for a record that does not exist.
    let revocable = false, regWarning = "";
    if (opts.revocable) {
      try { const sent = await registerPassport(id, exp, { oneTime: opts.oneTime }); revocable = true; logEvent(`Registered a passport ID so it can be revoked${cloudMode === "mock" ? " (sample: kept in this browser)" : ""}`, "cloud", sent); }
      catch {
        regWarning = `${navigator.onLine ? tr("The server did not answer, so this link could not be registered for revoking.") : tr("You are offline, so this link could not be registered for revoking.")} ${opts.oneTime
          ? tr("It was signed as a link that cannot be revoked, is not one-time and will not show whether it was opened; it stays valid until it expires.")
          : tr("It was signed as a link that cannot be revoked and will not show whether it was opened; it stays valid until it expires.")}`;
      }
    }
    passport.revocable = revocable;
    passport.oneTime = revocable && !!opts.oneTime; // a one-time link needs the cloud record
    const label = String(opts.forLabel || "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (label) passport.for = label;
    const { fragment, fingerprint } = await signPassport(passport);
    logEvent("Signed an income passport on this device", "device");
    const base = new URL("verify.html", location.href);
    if (cloudMode === "mock") base.search = "?mock=1";
    const link = `${base.href}#${fragment}`;
    const hash = claimsHash({ claims: passport.claims, period: passport.period, name: passport.name, evidence: passport.evidence, ...strictOf() });
    setSetting("sharedPassports", [...(getSettings().sharedPassports || []), { id, iat, exp, link, fingerprint, revocable, oneTime: passport.oneTime, for: label || null, claimsHash: hash,
      ...(fxRule ? { proofs: current.fx.rates.map((r) => getSettings().fx?.rates?.[r.currency]?.proof?.id).filter(Boolean) } : {}) }]);
    paint();
    root.querySelector("#pp-result").innerHTML = `
      <div class="pp-share">
        <div class="pp-qr ${link.length > 1400 ? "big" : ""}">${qrSvg(link, { ecl: "L", title: tr("QR code for the passport link") })}</div>
        <div class="pp-link">
          <p class="req-status">${mark("ok").replace("mark ", "mark sm ")}<span>${th("**Signed link ready.** Anyone with this link sees only what you chose. It expires on {date}.", { date: exp })}</span></p>
          <label class="small muted" for="pp-link-text">${th("Link")}</label>
          <textarea id="pp-link-text" readonly rows="3">${esc(link)}</textarea>
          <div class="btn-row"><button class="btn tonal" id="pp-copy">${icon("copy")}${th("Copy link")}</button> <a class="btn ghost" href="${esc(link)}" target="_blank" rel="noopener">${icon("open")}${th("Open as a viewer")}</a></div>
          ${regWarning ? `<p class="state-msg warn small">${icon("warning")}<span>${esc(regWarning)}</span></p>` : ""}
          <p class="small muted">${th("Your key code: **{code}**. Tell the viewer this code (for example by phone): the viewer page shows the code of the key that signed the link. The signature shows the passport was not changed after signing; it does not make the numbers bank-verified.", { code: fingerprint })}</p>
        </div></div>`;
    root.querySelector("#pp-copy").onclick = async (e) => {
      try { await navigator.clipboard.writeText(link); snackbar(tr("Link copied")); } catch { root.querySelector("#pp-link-text").select(); }
    };
    root.querySelector("#pp-result .pp-share")?.scrollIntoView({ block: "nearest" });
    changeFns.forEach((fn) => fn()); // the cover letter can now name this link
  }

  // Any change after picking a preset keeps the preset's name but marks it "edited by you".
  const markEdited = () => { if (byId(opts.template) && !opts.edited) { opts.edited = true; setSetting("passportTemplateEdited", true); } };
  const snapshotOwn = () => ({ months: opts.months, modes: { ...opts.modes }, rentCard: opts.rentCard, rcModes: { ...opts.rcModes } });
  const useOptions = (p) => {
    Object.assign(opts, { months: p.months, rentCard: p.rentCard });
    opts.modes = { ...opts.modes, ...p.modes }; opts.rcModes = { ...p.rcModes };
    setSetting("disclosure", opts.modes); setSetting("rentCardOn", p.rentCard); setSetting("rentCardModes", opts.rcModes); setSetting("passportMonths", p.months);
    root.querySelector("#pp-months").value = String(p.months);
  };
  const pickTemplate = (id) => {
    // Leaving "Custom" for a preset: keep the user's own choices so "Custom" can bring them back.
    if (!byId(opts.template)) setSetting("customPassport", snapshotOwn());
    opts.template = id; opts.edited = false;
    setSetting("passportTemplate", id); setSetting("passportTemplateEdited", false);
    const p = applyTemplate(id) || getSettings().customPassport;
    if (p) useOptions(p);
    const hint = root.querySelector("#pp-thr-hint");
    hint.hidden = !(byId(id)?.needsThreshold && !opts.threshold);
    if (!hint.hidden) root.querySelector("#pp-thr").focus();
    setAbout();
    changeFns.forEach((fn) => fn());
    compute();
  };
  wireBooks(root, ctx, () => (ctx.docs || []).length);
  root.addEventListener("click", (e) => {
    const tb = e.target.closest("[data-fxtreas]");
    if (tb) { asking = asking === tb.dataset.fxtreas ? null : tb.dataset.fxtreas; compute(); (root.querySelector("#pp-fx-send") || tb).focus(); return; }
    if (e.target.closest("#pp-fx-send") && asking) { fetchTreasury(); return; }
    if (e.target.closest("#pp-fx-cancel")) { const c = asking; asking = null; compute(); root.querySelector(`[data-fxtreas="${CSS.escape(c)}"]`)?.focus(); return; }
    const use = e.target.closest("[data-fxuse]");
    if (use) {
      const inp = root.querySelector(`[data-fx="${CSS.escape(use.dataset.fxuse)}"][data-f="rate"]`);
      if (inp) { inp.value = use.dataset.v; inp.dispatchEvent(new Event("change", { bubbles: true })); root.querySelector(`[data-fx="${CSS.escape(use.dataset.fxuse)}"][data-f="rate"]`)?.focus(); }
      return;
    }
    const rm = e.target.closest("[data-fxproof-rm]");
    if (rm) {
      // The file is deleted from this device unless another rate uses the same proof.
      const c = rm.dataset.fxproofRm, fx = { ...(getSettings().fx || {}) };
      fx.rates = { ...(fx.rates || {}), [c]: { ...(fx.rates?.[c] || {}) } };
      delete fx.rates[c].proof;
      setSetting("fx", fx); prune(); compute();
      root.querySelector(`[data-fxproof="${CSS.escape(c)}"]`)?.focus();
      return;
    }
    if (e.target.closest("#pp-template-reset")) { pickTemplate(opts.template); root.querySelector(`input[name="pp-template"][value="${opts.template}"]`)?.focus(); }
  });
  root.addEventListener("change", (e) => {
    const t = e.target;
    if (t.name === "pp-template") { pickTemplate(t.value); return; }
    if (t.dataset.fxproof && t.files?.[0]) {
      const c = t.dataset.fxproof;
      (async () => {
        const r = await addRateProof(t.files[0]);
        if (!r.ok) { proofMsg = { c, text: r.why }; compute(); return; }
        adding.add(r.rec.id);
        proofMsg = null;
        const fx = { base: null, rates: {}, ...(getSettings().fx || {}) };
        fx.base = fx.base || shownBase();
        // Only the id and fingerprint go into settings (kept in plain storage); the name stays with the (sealed) file.
        fx.rates = { ...fx.rates, [c]: { ...(fx.rates?.[c] || {}), proof: { id: r.rec.id, sha256: r.rec.sha256 } } };
        setSetting("fx", fx);
        proofs.set(r.rec.id, r.rec); missing.delete(r.rec.id);
        adding.delete(r.rec.id);
        prune(); // the replaced file, if no other rate uses it
        compute();
        await readProof(r.rec);
        root.querySelector(`[data-fxcheck="${CSS.escape(c)}"]`)?.closest("td")?.querySelector("input,button")?.focus();
      })();
      return;
    }
    if (t.id === "pp-fx-base" || t.dataset.fx) {
      const fx = { base: null, rates: {}, ...(getSettings().fx || {}) };
      fx.rates = { ...fx.rates };
      if (t.id === "pp-fx-base" && shownBase() === t.value) {
        fx.base = t.value; // the currency already in use was confirmed: nothing to clear
      }
      else if (t.id === "pp-fx-base") {
        // Rates are per passport currency, and so are the rent and the "months above" amount: start them again.
        fx.rates = {}; fx.base = t.value;
        if (opts.rent || opts.threshold) {
          opts.rent = ""; opts.threshold = ""; setSetting("rent", ""); setSetting("passportThreshold", "");
          root.querySelector("#pp-rent").value = ""; root.querySelector("#pp-thr").value = ""; fxCleared = true;
        }
      }
      else {
        fx.base = fx.base || shownBase();
        const c = t.dataset.fx, f = t.dataset.f;
        fx.rates[c] = { ...(fx.rates[c] || {}), [f]: f === "rate" ? (Number(t.value) > 0 ? Number(t.value) : null) : String(t.value).trim().slice(0, 60) || null };
      }
      setSetting("fx", fx);
      if (t.id === "pp-fx-base") prune(); // a new passport currency starts without rates or proofs
      // The other Passport cards (strength, income by month, your month) recompute with the new rates.
      window.dispatchEvent(new CustomEvent("qp-fx-changed"));
      logEvent(`Saved a currency rate on this device`, "note");
      compute();
      return;
    }
    if (t.dataset.claim || t.dataset.rc || t.id === "pp-rc-on" || t.id === "pp-months") { markEdited(); }
    if (t.dataset.claim) { opts.modes[t.dataset.claim] = t.value; setSetting("disclosure", opts.modes); }
    else if (t.dataset.rc) { opts.rcModes[t.dataset.rc] = t.value; setSetting("rentCardModes", opts.rcModes); }
    else if (t.id === "pp-rc-on") { opts.rentCard = t.checked; setSetting("rentCardOn", t.checked); }
    else if (t.id === "pp-months") { opts.months = Number(t.value); setSetting("passportMonths", opts.months); }
    else if (t.id === "pp-name") opts.showName = t.checked;
    else if (t.id === "pp-days") opts.days = Number(t.value);
    else if (t.id === "pp-revoc") { opts.revocable = t.checked; if (!t.checked) opts.oneTime = false; changeFns.forEach((fn) => fn()); paint(); return; }
    else if (t.id === "pp-once") opts.oneTime = t.checked;
    else if (t.id === "pp-for") opts.forLabel = t.value;
    else if (t.id === "pp-at") opts.avgAt = t.value;
    else return;
    changeFns.forEach((fn) => fn());
    if (t.dataset.claim || t.dataset.rc || t.id === "pp-rc-on" || t.id === "pp-months" || t.id === "pp-at") { setAbout(); compute(); }
  });
  root.addEventListener("input", (e) => {
    if ((e.target.id === "pp-rent" || e.target.id === "pp-thr") && fxCleared) { fxCleared = false; root.querySelector("#pp-fx .state-msg")?.remove(); }
    if (e.target.id === "pp-rent") { opts.rent = e.target.value; setSetting("rent", Number(e.target.value) || ""); compute(); }
    if (e.target.id === "pp-thr") {
      opts.threshold = e.target.value; setSetting("passportThreshold", Number(e.target.value) || "");
      root.querySelector("#pp-thr-hint").hidden = !(byId(opts.template)?.needsThreshold && !opts.threshold);
      compute();
    }

  });
  root.addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (btn?.id === "pp-create") {
      btn.disabled = true; btn.innerHTML = `${icon("hourglass")}${th("Signing…")}`;
      try { await create(); } finally { const b = root.querySelector("#pp-create"); if (b) { b.disabled = false; b.innerHTML = `${icon("key")}${th("Create signed link")}`; } }
    }
    const d = btn?.dataset || {};
    if (d.revoke) {
      // One click: the button itself says it cannot be undone.
      const rid = d.revoke;
      errId = null;
      try {
        const sent = await revokePassport(rid);
        setSetting("sharedPassports", (getSettings().sharedPassports || []).map((p) => (p.id === rid ? { ...p, revoked: true } : p)));
        logEvent("Revoked a shared passport", "cloud", sent);
        snackbar(tr("Link revoked"));
      } catch { errId = rid; }
      paint();
      root.querySelector("#pp-shared-title")?.setAttribute("tabindex", "-1");
      root.querySelector("#pp-shared-title")?.focus();
    }
  });
  const unsub = onChecks(() => (root.isConnected ? (compute(), loadWork()) : unsub()));
  const loadWork = async () => {
    const confirmedIds = new Set((getSettings().confirmRequests || []).filter((r) => r.status === "confirmed").map((r) => r.id));
    const pieces = await allPieces().catch(() => []);
    work = { pieces: pieces.length, confirmed: pieces.filter((p) => p.confirmId && confirmedIds.has(p.confirmId)).length };
    if (root.isConnected) compute();
  };
  const unsubPieces = onPiecesChange(() => (root.isConnected ? loadWork() : unsubPieces()));
  loadWork();
  compute();
  /** What a viewer would see right now (for the cover letter): wording from claimText, never raw numbers. */
  const snapshot = () => {
    if (!current?.ok) return null;
    const shown = CLAIMS.map(([k]) => claimText(discloseClaim(k, current.claims[k], opts.modes[k], { at: Number(opts.avgAt) || 0, step: sharingDefaults().rangeStep }))).filter(Boolean)
      .map(({ label, value }) => ({ label, value }));
    const ev = current.evidence;
    if (current.fx) {
      const how = (r) => { const pr = proofOf(r.currency); return pr.rec?.fetched && pr.check === "found" ? "fetched from the U.S. Treasury" : "typed by the applicant, with a proof file"; };
      shown.push({ label: "Currencies", value: `amounts converted to ${current.fx.base}: ${current.fx.rates.map((r) => `1 ${r.currency} = ${r.rate} ${current.fx.base}${r.date ? ` (${r.date})` : ""}, ${how(r)}`).join("; ")}` });
    }
    return { name: opts.showName ? shortName(ctx.profile.name) : null, period: current.period, shown,
      evidence: { statements: ev.statements, payments: ev.payments, crossChecked: ev["cross-checked"], clientConfirmed: ev["client-confirmed"], documented: ev.documented, userChosen: ev.userChosen || 0 } };
  };
  return { refresh: compute, snapshot, choicesHash, onChange: (fn) => { changeFns.push(fn); } };
}

/** One plain line on what a shared result means: the "Detail" line of the viewer's ⓘ (claim-info.js), without its label. */
function meansLine(d) {
  const line = claimInfo(d).lines[1] || "";
  const text = line.replace(/^\s*<b>[^<]*<\/b>\s*/, "");
  return text ? text.charAt(0).toLocaleUpperCase(locale()) + text.slice(1) : "";
}
function exactText(k, c) {
  if (k === "average") return tr("{amount} per month", { amount: money(c.value, c.currency) });
  if (k === "monthsAbove") return tr("{above} of {of} months at least {amount}", { above: c.above, of: c.of, amount: money(c.threshold, c.currency) });
  if (k === "rent") return tr("{x}× a rent of {rent}", { x: num(c.ratio), rent: money(c.rent, c.currency) });
  if (k === "clients") return c.count === 1 ? tr("largest client {top1}%, largest 2 {top2}% (1 payer)", { top1: c.top1, top2: c.top2 }) : tr("largest client {top1}%, largest 2 {top2}% ({n} payers)", { top1: c.top1, top2: c.top2, n: c.count });
  if (k === "stability") return c.cv == null || c.months < 3 ? tr("needs at least 3 months of statements and some income") : tr("a typical month is about {pct}% away from the average", { pct: Math.round(c.cv * 100) });
  if (k === "work") return c.pieces === 1 ? tr("{confirmed} of 1 work sample linked to a confirmed client", { confirmed: c.confirmed }) : tr("{confirmed} of {pieces} work samples linked to a confirmed client", { confirmed: c.confirmed, pieces: c.pieces });
  return "";
}
/** "Period: April 2026 to September 2026 (6 months with bank statements; …)." */
function periodLine(p) {
  const v = { from: ymShow(p.from), to: ymShow(p.to), n: p.months };
  return p.months === 1 ? th("Period: **{from} to {to}** (1 month with bank statements; months with fewer than 15 days of statements are left out).", v)
    : th("Period: **{from} to {to}** ({n} months with bank statements; months with fewer than 15 days of statements are left out).", v);
}
/** "Counted: 12 deposits (3 cross-checked, 1 client-confirmed, 8 documented)." */
function countedLine(ev) {
  const deposits = ev.payments === 1 ? tr("1 deposit") : tr("{n} deposits", { n: ev.payments });
  const levels = [ev["cross-checked"] === 1 ? tr("1 cross-checked") : tr("{n} cross-checked", { n: ev["cross-checked"] }),
    ev["client-confirmed"] === 1 ? tr("1 client-confirmed") : tr("{n} client-confirmed", { n: ev["client-confirmed"] }),
    ev.documented === 1 ? tr("1 documented") : tr("{n} documented", { n: ev.documented }),
    ...(ev.userChosen ? [ev.userChosen === 1 ? tr("1 by your own choice") : tr("{n} by your own choice", { n: ev.userChosen })] : [])].join(", ");
  return th("Counted: {deposits} ({levels}).", { deposits, levels });
}
/** A short fingerprint of a signed payload part (cyrb53 of its JSON): the same choices give the same text. Not a security check. */
export function claimsHash(x) {
  const str = JSON.stringify(x);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
const shortName = (n) => { const [a, b] = String(n || "").split(" "); return b ? `${a} ${b[0]}.` : a; };
