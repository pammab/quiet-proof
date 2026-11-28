// HTML for the landlord's rent check card. Used by the viewer page (verify.html) and by the passport builder's preview,
// so the applicant sees exactly what the landlord will see. Input: a claim already cleaned by checkRentCard().
import { icon } from "../icons.js";
import { stepFor, BAND } from "../engine/rentcard.js";
import { th, t, locale, currentLang, num, monthName as monthOf } from "../i18n/i18n.js";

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
export function rentCardHTML(c, { period, void: isVoid = false, level = 2, idSuffix = "" } = {}) {
  const L = c.lines, cur = c.currency, target = c.rent * c.multiple, N = c.months;
  const rows = [];
  rows.push(`<li class="rc-row"><span>${th("Months covered by bank statements")}</span><b>${N}${period ? ` <small>(${esc(monthName(period.from))} – ${esc(monthName(period.to))})</small>` : ""}</b></li>`);
  rows.push(`<li class="rc-row"><span>${th("Monthly rent entered by the applicant")}</span><b>${money(c.rent, cur)}</b></li>`);
  if (L.range?.mode === "show") {
    rows.push(`<li class="rc-row rc-range"><div class="rc-range-text">
        <span>${th("Monthly income, rounded to the nearest {step}", { step: money(stepFor(cur), cur) })}</span>
        <dl><div><dt>${th("Lowest month")}</dt><dd>${money(L.range.low, cur)}</dd></div><div><dt>${th("Average")}</dt><dd>${money(L.range.avg, cur)}</dd></div><div><dt>${th("Highest month")}</dt><dd>${money(L.range.high, cur)}</dd></div></dl>
      </div>${rangeBar(L.range, c.rent, c.multiple)}</li>`);
  } else if (L.range?.mode === "yesno") {
    rows.push(`<li class="rc-row"><span>${th("Every month's income was at least 1× the rent ({rent})", { rent: money(c.rent, cur) })}</span>${yn(L.range.answer)}</li>`);
  }
  if (L.ratio?.mode === "show") {
    rows.push(`<li class="rc-row"><span>${N === 1 ? th("Average monthly income over the 1 month covered ÷ rent") : th("Average monthly income over the {n} months covered ÷ rent", { n: N })}</span><b>${num(L.ratio.ratio)}×</b></li>`);
  } else if (L.ratio?.mode === "yesno") {
    rows.push(`<li class="rc-row"><span>${th("Average monthly income is at least {x}× the rent", { x: num(c.multiple) })}</span>${yn(L.ratio.answer)}</li>`);
  }
  if (L.atMultiple?.mode === "show") {
    rows.push(`<li class="rc-row"><span>${th("Months with income of at least {x}× the rent ({amount})", { x: num(c.multiple), amount: money(target, cur) })}</span><b>${th("{a} of {b}", { a: L.atMultiple.count, b: N })}</b></li>`);
  } else if (L.atMultiple?.mode === "yesno") {
    rows.push(`<li class="rc-row"><span>${th("At least {need} of {n} months had income of at least {x}× the rent ({amount})", { need: L.atMultiple.need, n: N, x: num(c.multiple), amount: money(target, cur) })}</span>${yn(L.atMultiple.answer)}</li>`);
  }
  if (L.client?.mode === "show") {
    rows.push(`<li class="rc-row"><span>${th("Share of income from the largest client")}</span><b>${L.client.lo}–${L.client.hi}%</b></li>`);
  } else if (L.client?.mode === "yesno") {
    rows.push(`<li class="rc-row"><span>${th("No single client brings in more than half of the income")}</span>${yn(L.client.answer)}</li>`);
  }
  if (L.evidence?.mode === "show") {
    const cell = ([, cc, conf, doc]) => {
      const parts = [cc && (cc === 1 ? t("1 cross-checked") : t("{n} cross-checked", { n: cc })), conf && (conf === 1 ? t("1 client-confirmed") : t("{n} client-confirmed", { n: conf })),
        doc && (doc === 1 ? t("1 documented") : t("{n} documented", { n: doc }))].filter(Boolean);
      return parts.length ? parts.join(currentLang() === "zh" ? "、" : ", ") : t("no deposits");
    };
    rows.push(`<li class="rc-row rc-ev"><span>${th("Evidence for each month (deposits counted)")}</span>
      <table class="rc-ev-table"><thead><tr><th scope="col">${th("Month")}</th><th scope="col">${th("Deposits counted")}</th></tr></thead><tbody>
      ${L.evidence.months.map((r) => `<tr><th scope="row">${esc(monthName(r[0]))}</th><td>${esc(cell(r))}</td></tr>`).join("")}</tbody></table></li>`);
  } else if (L.evidence?.mode === "yesno") {
    rows.push(`<li class="rc-row"><span>${th("Every month has at least one deposit matched to an invoice or confirmed through a client link")}</span>${yn(L.evidence.answer)}</li>`);
  }

  const how = [
    `<li>${th("**Months covered**: calendar months with at least 15 days of bank statements ({months}, the most recent ones; a month without statements is left out, not counted as zero).", { months: N === 1 ? t("1 month") : t("{n} months", { n: N }) })}</li>`,
    `<li>${th("**Monthly income**: the deposits counted in each month, added up by code. Invoices without a matching deposit are not counted.")}</li>`,
    L.range?.mode === "show" ? `<li>${th("**Lowest, average and highest month**: the smallest, the mean and the largest monthly total, each rounded to the nearest {step} so exact figures are not revealed.", { step: money(stepFor(cur), cur) })}</li>` : "",
    L.ratio?.mode === "show" ? `<li>${th("**Ratio**: the exact average monthly income divided by the rent, rounded __down__ to one decimal, so it is never higher than the real value. It can differ slightly from the rounded average shown above.")}</li>` : "",
    L.atMultiple ? `<li>${th("**Months at {x}× the rent**: months whose total was at least {x} × {rent} = {amount}.", { x: num(c.multiple), rent: money(c.rent, cur), amount: money(target, cur) })}</li>` : "",
    L.client?.mode === "show" ? `<li>${th("**Largest client**: that client's share of all counted deposits, shown as a {band}-point band; client names are never shared.", { band: BAND })}</li>` : "",
    L.evidence ? `<li>${th("**Evidence**: __cross-checked__ = an invoice matches the deposit (amount, date, payer); __client-confirmed__ = confirmed through a link the applicant sent to the client; __documented__ = seen in a bank statement only.")}</li>` : "",
    `<li>${th("Not shared: transactions, client names, expenses, balances and account numbers.")}</li>`,
  ].join("");

  const h = `h${level}`, id = `rc-title${idSuffix}`;
  return `<section class="rc-card ${isVoid ? "void" : ""}" aria-labelledby="${id}">
    <${h} id="${id}" class="rc-h">${icon("wallet")} ${th("Rent check")}</${h}>
    <ul class="rc-rows">${rows.join("")}</ul>
    <details class="rc-how"><summary>${th("How this was calculated")}</summary><ul>${how}</ul></details>
  </section>`;
}
