// HTML for the landlord's rent check card. Used by the viewer page (verify.html) and by the passport builder's preview,
// so the applicant sees exactly what the landlord will see. Input: a claim already cleaned by checkRentCard().
import { icon } from "../icons.js";
import { stepFor, BAND } from "../engine/rentcard.js";
import { th, t, locale, currentLang, num, monthName as monthOf } from "../i18n/i18n.js";
import { infoTip, INFO } from "./claim-info.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SYMBOL = { USD: "$", EUR: "€", GBP: "£" };
const money = (n, cur) => (currentLang() === "en" ? (SYMBOL[cur] || cur + " ") + Math.round(n).toLocaleString("en-US")
  : new Intl.NumberFormat(locale(), { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(Math.round(n)));
const monthName = (ym) => monthOf(ym, "short");
const yn = (b) => `<b class="${b ? "yes" : "no"}">${icon(b ? "check" : "close")}${b ? th("Yes") : th("No")}</b>`;

/** Lowest–highest band, average mark and the rent-multiple line on one scale. Decorative: the same facts are in text. */
function rangeBar(r, rent, multiple) {
  const W = 320, H = 46, pad = 8;
  const target = rent * multiple;
  const max = Math.max(r.high, target) * 1.1 || 1;
  const x = (v) => pad + (v / max) * (W - 2 * pad);
  return `<svg class="rc-bar" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" aria-hidden="true" focusable="false">
    <rect x="${pad}" y="18" width="${W - 2 * pad}" height="10" rx="5" class="rc-track"/>
    <rect x="${x(r.low)}" y="18" width="${Math.max(4, x(r.high) - x(r.low))}" height="10" rx="5" class="rc-band"/>
    <circle cx="${x(r.avg)}" cy="23" r="7" class="rc-avg"/>
    <line x1="${x(target)}" x2="${x(target)}" y1="8" y2="38" class="rc-target"/>
    <text x="${Math.min(x(target) + 4, W - 70)}" y="46" class="rc-label">${esc(t("{x}× rent", { x: num(multiple) }))}</text>
  </svg>`;
}

/**
 * @param {object} c       cleaned rentCard claim
 * @param {object} [opt]
 * @param {{ from: string, to: string }} [opt.period]   from the passport header
 * @param {boolean} [opt.void]  expired or revoked: shown struck through, for reference only
 */
export function rentCardHTML(c, { period, void: isVoid = false, level = 2, idSuffix = "", strict = false } = {}) {
  const L = c.lines, cur = c.currency, target = c.rent * c.multiple, N = c.months;
  const rows = [];
  // Each row's name with its ⓘ (what it means, then how code computed it): the explanation is not in the row itself.
  let n = 0;
  const name = (html, lines) => `<span class="rc-name">${html}${infoTip(`rc-i${idSuffix}-${n++}`, html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'"), lines)}</span>`;
  const ratioLines = [th("**Plain:** how many times the rent the average month covers."),
    th("**How:** code divides the exact average monthly income by the rent, rounded __down__ to one decimal, so it is never higher than the real value. It can differ slightly from the rounded average shown above.")];
  rows.push(`<li class="rc-row">${name(th("Months covered by bank statements"), [th("**Plain:** how many months of bank statements the figures below are based on."),
    th("**How:** a calendar month counts when the statements cover at least 15 of its days; the most recent months are used, and a month without statements is left out, not counted as zero.")])}<b>${N}${period ? ` <small>(${esc(monthName(period.from))} – ${esc(monthName(period.to))})</small>` : ""}</b></li>`);
  rows.push(`<li class="rc-row">${name(th("Monthly rent entered by the applicant"), [th("**Plain:** the monthly rent the applicant typed; the other lines compare the income with it."),
    th("**How:** typed by the applicant, not checked by Quiet Proof.")])}<b>${money(c.rent, cur)}</b></li>`);
  if (L.range?.mode === "show") {
    rows.push(`<li class="rc-row rc-range"><div class="rc-range-text">
        ${name(th("Monthly income, rounded to the nearest {step}", { step: money(stepFor(cur), cur) }), [th("**Plain:** the weakest, a typical and the strongest month."),
          th("**Detail:** each figure is rounded to the nearest {step}, so exact amounts are not revealed.", { step: money(stepFor(cur), cur) }),
          th("**How:** code adds up the counted deposits of each month (invoices without a matching deposit are not counted) and takes the smallest, the mean and the largest monthly total.")])}
        <dl><div><dt>${th("Lowest month")}</dt><dd>${money(L.range.low, cur)}</dd></div><div><dt>${th("Average")}</dt><dd>${money(L.range.avg, cur)}</dd></div><div><dt>${th("Highest month")}</dt><dd>${money(L.range.high, cur)}</dd></div></dl>
      </div>${rangeBar(L.range, c.rent, c.multiple)}</li>`);
  } else if (L.range?.mode === "yesno") {
    rows.push(`<li class="rc-row">${name(th("Every month's income was at least 1× the rent ({rent})", { rent: money(c.rent, cur) }), [th("**Plain:** whether even the weakest month covered the rent."),
      th("**How:** code adds up the counted deposits of each calendar month and compares each monthly total with the amount.")])}${yn(L.range.answer)}</li>`);
  }
  if (L.ratio?.mode === "show") {
    rows.push(`<li class="rc-row">${name(N === 1 ? th("Average monthly income over the 1 month covered ÷ rent") : th("Average monthly income over the {n} months covered ÷ rent", { n: N }), ratioLines)}<b>${num(L.ratio.ratio)}×</b></li>`);
  } else if (L.ratio?.mode === "yesno") {
    rows.push(`<li class="rc-row">${name(th("Average monthly income is at least {x}× the rent", { x: num(c.multiple) }), [ratioLines[0],
      th("**How:** code divides the exact average monthly income by the rent; the answer is Yes when the result is at least {x}.", { x: num(c.multiple) })])}${yn(L.ratio.answer)}</li>`);
  }
  const multLines = [th("**Plain:** how many months on their own reached {x} times the rent.", { x: num(c.multiple) }),
    th("**Detail:** months whose total was at least {x} × {rent} = {amount}.", { x: num(c.multiple), rent: money(c.rent, cur), amount: money(target, cur) }), INFO.monthlyHow()];
  if (L.atMultiple?.mode === "show") {
    rows.push(`<li class="rc-row">${name(th("Months with income of at least {x}× the rent ({amount})", { x: num(c.multiple), amount: money(target, cur) }), multLines)}<b>${th("{a} of {b}", { a: L.atMultiple.count, b: N })}</b></li>`);
  } else if (L.atMultiple?.mode === "yesno") {
    rows.push(`<li class="rc-row">${name(th("At least {need} of {n} months had income of at least {x}× the rent ({amount})", { need: L.atMultiple.need, n: N, x: num(c.multiple), amount: money(target, cur) }), multLines)}${yn(L.atMultiple.answer)}</li>`);
  }
  if (L.client?.mode === "show") {
    rows.push(`<li class="rc-row">${name(th("Share of income from the largest client"), [INFO.clientsPlain(), th("**Detail:** that client's share of all counted deposits, shown as a {band}-point band.", { band: BAND }), INFO.clientsHow()])}<b>${L.client.lo}–${L.client.hi}%</b></li>`);
  } else if (L.client?.mode === "yesno") {
    rows.push(`<li class="rc-row">${name(th("No single client brings in more than half of the income"), [INFO.clientsPlain(), th("**Detail:** Yes means the largest client brought 50% of the counted income or less."), INFO.clientsHow()])}${yn(L.client.answer)}</li>`);
  }
  const evLines = [th("**Plain:** how well each month's income is backed by more than a bank statement."),
    th("**Detail:** __cross-checked__ = an invoice matches the deposit (amount, date, payer); __client-confirmed__ = confirmed through a link the applicant sent to the client; __documented__ = seen in a bank statement only.")
    , ...(L.evidence?.months?.some((r) => r[4] > 0) ? [th("**By the applicant's own choice:** a deposit the app did not count as income (for example it looked like a transfer) that the applicant chose to count; not from an invoice match.")] : [])];
  if (L.evidence?.mode === "show") {
    const cell = ([, cc, conf, doc, own]) => {
      const parts = [cc && (cc === 1 ? t("1 cross-checked") : t("{n} cross-checked", { n: cc })), conf && (conf === 1 ? t("1 client-confirmed") : t("{n} client-confirmed", { n: conf })),
        doc && (doc === 1 ? t("1 documented") : t("{n} documented", { n: doc })),
        own && (own === 1 ? t("1 by the applicant's own choice") : t("{n} by the applicant's own choice", { n: own }))].filter(Boolean);
      return parts.length ? parts.join(currentLang() === "zh" ? "、" : ", ") : t("no deposits");
    };
    rows.push(`<li class="rc-row rc-ev">${name(th("Evidence for each month (deposits counted)"), evLines)}
      <table class="rc-ev-table"><thead><tr><th scope="col">${th("Month")}</th><th scope="col">${th("Deposits counted")}</th></tr></thead><tbody>
      ${L.evidence.months.map((r) => `<tr><th scope="row">${esc(monthName(r[0]))}</th><td>${esc(cell(r))}</td></tr>`).join("")}</tbody></table></li>`);
  } else if (L.evidence?.mode === "yesno") {
    rows.push(`<li class="rc-row">${name(th("Every month has at least one deposit matched to an invoice or confirmed through a client link"), evLines)}${yn(L.evidence.answer)}</li>`);
  }

  const h = `h${level}`, id = `rc-title${idSuffix}`;
  return `<section class="rc-card ${isVoid ? "void" : ""}" aria-labelledby="${id}">
    <${h} id="${id}" class="rc-h">${icon("wallet")} ${th("Rent check")}</${h}>
    ${strict ? `<p class="rc-strict">${icon("shield")}<span>${th("Self-reported items are not included: only deposits backed by bank statements that add up.")}</span></p>` : ""}
    <ul class="rc-rows">${rows.join("")}</ul>
    <p class="rc-not-shared">${th("Not shared: transactions, client names, expenses, balances and account numbers.")}</p>
  </section>`;
}
