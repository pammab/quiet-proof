// The small "ⓘ" next to each claim on the viewer page and on the rent check card: 2–3 short lines, from plain to
// technical, saying what the figure means and how code computed it (engine/proof.js, engine/rentcard.js). Shown on hover,
// on keyboard focus and on click or tap (a disclosure: aria-expanded and aria-controls; Esc closes), and it is printed
// under the claim.
import { th, t, locale, currentLang } from "../i18n/i18n.js";
import { icon } from "../icons.js";

const SYMBOL = { USD: "$", EUR: "€", GBP: "£" };
const money = (n, c) => (locale() === "en-US" ? (SYMBOL[c] || c + " ") + Math.round(n).toLocaleString("en-US")
  : new Intl.NumberFormat(locale(), { style: "currency", currency: c, maximumFractionDigits: 0 }).format(Math.round(n)));
const nf = (x) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 6 }).format(x);

// Shared lines (also used by the rent check card).
export const INFO = {
  monthlyHow: () => th("**How:** code adds up the counted deposits of each calendar month and compares each monthly total with the amount."),
  clientsPlain: () => th("**Plain:** whether the income depends on one main client."),
  clientsHow: () => th("**How:** code groups the counted deposits by client (the invoice's client, or the payer named in the bank statement) and divides each client's total by the total of all counted deposits. Client names are never shared."),
};

/**
 * The lines for one claim already accepted by claimText() (so its fields are valid), as safe HTML strings, and for the
 * steadiness band a short value (the band's meaning moves into the lines).
 * @returns {{ lines: string[], value?: string }}
 */
export function claimInfo(d, { userChosen = 0 } = {}) {
  const { k, mode } = d || {};
  // Deposits the applicant chose to count themselves (passport evidence.userChosen) are part of the average.
  const own = Number.isInteger(userChosen) && userChosen > 0 && userChosen < 1e6 ? userChosen : 0;
  const ownPart = !own ? "" : ` ${own === 1 ? th("This includes 1 deposit the applicant chose to count.") : th("This includes {n} deposits the applicant chose to count.", { n: own })}`;
  if (k === "average") return { lines: [
    th("**Plain:** what a typical month of this period brought in."),
    mode === "exact" ? th("**Detail:** all counted deposits of the period, added up and divided by the number of months covered ({n}).", { n: d.months })
      : mode === "range" ? th("**Detail:** the exact average is inside this range; the applicant chose to show a range {step} wide instead of the amount.", { step: money(d.hi - d.lo, d.currency) })
        : th("**Detail:** Yes means the exact average is {amount} or more.", { amount: money(d.at, d.currency) }),
    th("**How:** code adds up the deposits seen in the bank statements for each calendar month (invoices without a matching deposit are not counted) and takes the mean of the monthly totals.") + ownPart,
  ] };
  if (k === "monthsAbove") return { lines: [
    th("**Plain:** how often a month reached this amount."),
    mode === "exact" ? th("**Detail:** {a} of the {b} months covered had a total of at least {amount}.", { a: d.above, b: d.of, amount: money(d.threshold, d.currency) })
      : th("**Detail:** Yes means at least {need} of the {b} months (half, rounded up) had a total of at least {amount}.", { need: d.need, b: d.of, amount: money(d.threshold, d.currency) }),
    INFO.monthlyHow(),
  ] };
  if (k === "rent") return { lines: [
    th("**Plain:** how many times the rent the average monthly income covers."),
    mode === "exact" ? th("**Detail:** the average monthly income divided by the rent of {rent}, rounded to one decimal.", { rent: money(d.rent, d.currency) })
      : mode === "range" ? th("**Detail:** the exact ratio is somewhere in this range, shown in half steps instead of the exact value.")
        : th("**Detail:** Yes means the average monthly income is at least {x} × {rent} = {amount}.", { x: nf(d.multiple), rent: money(d.rent, d.currency), amount: money(d.multiple * d.rent, d.currency) }),
    th("**How:** code divides the average monthly income (from the deposits in the bank statements) by the monthly rent the applicant typed.") + ownPart,
  ] };
  if (k === "clients") return { lines: [
    INFO.clientsPlain(),
    mode === "exact" ? th("**Detail:** the largest client brought {a}% of the counted income; the two largest together {b}%.", { a: d.top1, b: d.top2 })
      : mode === "range" ? th("**Detail:** the largest client's share is between {lo}% and {hi}%, shown in 10-point steps so the exact share is not revealed.", { lo: d.lo, hi: d.hi })
        : th("**Detail:** Yes means the largest client brought 50% of the counted income or less."),
    INFO.clientsHow(),
  ] };
  if (k === "stability") {
    const plain = th("**Plain:** how much the monthly income changes from month to month.");
    if (mode === "yesno") return { lines: [plain, th("**Detail:** Yes means a typical month is within 30% of the average."),
      th("**How:** code computes the standard deviation of the monthly totals divided by their mean (the coefficient of variation); the answer is Yes when it is 30% or less.")] };
    const band = { steady: [th("Steady"), th("**Detail:** a typical month is within 20% of the average.")],
      moderate: [th("Moderate"), th("**Detail:** a typical month is 20–40% away from the average.")],
      variable: [th("Variable"), th("**Detail:** a typical month is more than 40% away from the average.")] }[d.band];
    return { value: band[0], lines: [plain, band[1],
      th("**How:** code computes the standard deviation of the monthly totals divided by their mean (the coefficient of variation): under 20% is steady, 20% to 40% moderate, 40% or more variable.")] };
  }
  if (k === "work") return { lines: [
    th("**Plain:** how many of the applicant's work samples a client confirmed."),
    th("**Detail:** {a} of {b} work samples are linked to a confirmation link that the client answered with “yes”.", { a: d.confirmed, b: d.pieces }),
    th("**How:** code counts the samples linked to an answered confirmation. Quiet Proof cannot see who opened the link, so this is the client's word, not a check of who they are."),
  ] };
  return { lines: [] };
}

/** What a strict passport left out, as "1 item left out: …." (empty when the counts are missing). */
export function leftOutLine(excluded) {
  const n = (x) => (Number.isInteger(x) && x >= 0 && x < 1e6 ? x : 0);
  const e = excluded || {}, sr = n(e.selfReported), ur = n(e.unconfirmedRepair), us = n(e.uncheckedStatement), all = sr + ur + us;
  const parts = [sr && (sr === 1 ? t("1 self-reported item") : t("{n} self-reported items", { n: sr })),
    ur && (ur === 1 ? t("1 line whose direction code corrected") : t("{n} lines whose direction code corrected", { n: ur })),
    us && (us === 1 ? t("1 deposit from a statement that does not add up") : t("{n} deposits from statements that do not add up", { n: us }))].filter(Boolean);
  const list = parts.join(currentLang() === "zh" ? "、" : "; ");
  return !all ? th("Nothing was left out.") : all === 1 ? th("1 item left out: {list}.", { list }) : th("{n} items left out: {list}.", { n: all, list });
}
/**
 * Near the top of the viewer: a strict passport (every passport since strict became the only mode) says, in a large
 * container, that self-reported items are not included, and what was left out. A link signed before (no strict field,
 * or strict: false) still shows, with a notice that it may include self-reported items. Safe HTML.
 */
export function strictBlock(p, idSuffix = "") {
  if (p?.strict === true) {
    return `<section class="strict-seal" aria-labelledby="strict-h${idSuffix}">${icon("shield")}<div>
      <div class="strict-h" id="strict-h${idSuffix}">${th("**This passport does not include self-reported items.**")}${infoTip(`strict-i${idSuffix}`, t("Strict passport"), [
      th("**Plain:** this passport counts only deposits that a bank statement shows and that pass the app's checks."),
      th("**Detail:** counted are deposits matched to an invoice, confirmed by the client, or seen in a statement whose opening balance + money in − money out equals the closing balance. Left out are items the applicant reported themselves, lines whose direction code corrected without the applicant confirming them, and deposits from statements that do not add up."),
      th("**How:** the applicant's app left these items out before signing; only their number is in the link, never the items."),
    ])}</div>
      <p>${th("Only deposits backed by bank statements that add up are counted: matched to an invoice, confirmed by the client, or seen in the statement.")}</p>
      <p class="strict-left"><b>${leftOutLine(p.excluded)}</b></p></div></section>`;
  }
  return `<div class="st warn strict-old">${icon("warning")}<span>${th("**This passport was made before Quiet Proof counted only strong evidence.** It may include self-reported items.")}</span></div>`;
}

/** The ⓘ button and its lines (safe HTML strings). `name` is the claim's label (plain text), for the button's name. */
export function infoTip(id, name, lines) {
  if (!lines?.length) return "";
  return `<span class="itip"><button type="button" class="itip-btn" aria-expanded="false" aria-controls="${id}"><span aria-hidden="true">ⓘ</span><span class="sr-only">${th("About: {name}", { name })}</span></button><span class="itip-pop" id="${id}" role="note"><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul></span></span>`;
}

// One set of listeners for the whole page. A tip is open while hovered, while its button has keyboard focus, or after a
// click/tap (until clicked again, Esc, or a click elsewhere). Esc also hides a tip shown by hover or focus.
if (typeof document !== "undefined" && !globalThis.__itip) {
  globalThis.__itip = true;
  const set = (tip, open) => { tip.classList.toggle("open", open); tip.querySelector(".itip-btn")?.setAttribute("aria-expanded", String(open)); };
  document.addEventListener("click", (e) => {
    const btn = e.target.closest?.(".itip-btn");
    for (const t of document.querySelectorAll(".itip.open")) if (!btn || !t.contains(btn)) set(t, false);
    if (btn) { const tip = btn.closest(".itip"); tip.classList.remove("quiet"); set(tip, !tip.classList.contains("open")); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    for (const t of document.querySelectorAll(".itip.open, .itip:hover, .itip:focus-within")) { set(t, false); t.classList.add("quiet"); }
  });
  // "quiet" (after Esc) lasts until the pointer leaves and focus moves away.
  document.addEventListener("pointerout", (e) => { const t = e.target.closest?.(".itip.quiet"); if (t && !t.contains(e.relatedTarget) && !t.contains(document.activeElement)) t.classList.remove("quiet"); });
  document.addEventListener("focusout", (e) => { const t = e.target.closest?.(".itip"); if (t && !t.contains(e.relatedTarget)) { t.classList.remove("quiet"); set(t, false); } });
}
