// Monthly income timeline: bars per covered month, the average, months below 75% of the average ("low months"),
// and a one-line insight. All numbers are computed here, by code; private AI may only re-word the insight on device.
// Pure module (browser + Node).
export const LOW_SHARE = 0.75; // a month is "low" when its income is below 75% of the average

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const shortMonth = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
export const longMonth = (ym) => `${LONG[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const money = (n, cur) => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur || "USD", maximumFractionDigits: 0 }).format(n); } catch { return `${cur} ${Math.round(n)}`; } };

import { checkTip } from "./strength.js";
// The insight's English text also gets a twin { k, v } so the view can show it in other languages (i18n/i18n.js msg()).
const say = (k, v) => (v ? { k, v } : { k });

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * An on-device re-wording of the insight, or null. On top of checkTip (facts present, nothing added, deny-list):
 * every fact must appear as a whole token and in the same order as in the code's sentence, the direction words must
 * stay, and their opposites must not appear.
 */
export function checkInsight(ai, insight) {
  const ok = checkTip(ai, { text: insight.text, facts: insight.facts, must: insight.must });
  if (!ok) return null;
  let from = 0;
  for (const f of insight.facts) {
    const re = new RegExp(`(?<![\\d.,$€£])${escRe(f)}(?![\\d,]|\\.\\d)`, "g");
    re.lastIndex = from;
    const m = re.exec(ok);
    if (!m) return null;
    from = m.index + m[0].length;
  }
  // Required words as WHOLE words here ("no" must not match the start of "November").
  for (const w of insight.must || []) if (!new RegExp(`\\b(${w})\\b`, "i").test(ok)) return null;
  for (const w of insight.avoid || []) if (new RegExp(`\\b${w}\\b`, "i").test(ok)) return null;
  return ok;
}

/** "Nice" axis maximum and ticks (0, step, 2·step, …) for a value. */
export function niceTicks(max, count = 4) {
  if (!(max > 0)) return { max: 1000, ticks: [0, 250, 500, 750, 1000] };
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const top = Math.ceil(max / step) * step;
  return { max: top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
}

/**
 * @param {object} res  computeClaims() result (series = covered months, amounts in currency units)
 * @returns {null | { currency, months: [{month, amount, low}], average, lowCount, best, worst, insight: {text, facts} }}
 */
export function timeline(res) {
  if (!res?.ok || !res.series?.length) return null;
  const currency = res.claims.average.currency;
  const amounts = res.series.map((s) => s.amount);
  const average = amounts.reduce((a, b) => a + b, 0) / amounts.length;
  const months = res.series.map((s) => ({ month: s.month, amount: s.amount, low: average > 0 && s.amount < LOW_SHARE * average }));
  const best = months.reduce((a, b) => (b.amount > a.amount ? b : a));
  const worst = months.reduce((a, b) => (b.amount < a.amount ? b : a));
  const lowCount = months.filter((m) => m.low).length;
  // The insight: built from the numbers above; the facts list is what any re-wording must keep exactly.
  const avgText = money(average, currency), bestText = money(best.amount, currency), bestMonth = longMonth(best.month);
  // facts: in the order they appear; must: direction words that must stay; avoid: their opposites.
  let text, facts, must = [], avoid = [], twin;
  const n = months.length;
  if (!(average > 0)) {
    text = `No income was counted in ${n === 1 ? "this month" : `these ${n} months`}.`; facts = n === 1 ? [] : [String(n)];
    twin = n === 1 ? say("No income was counted in this month.") : say("No income was counted in these {n} months.", { n });
  } else if (n === 1) {
    text = `Only one month so far: ${bestText} in ${bestMonth}.`; facts = [bestText, bestMonth];
    twin = say("Only one month so far: {amount} in {month}.", { amount: bestText, month: { ym: best.month } });
    avoid = ["best", "worst", "strong", "weak", "great", "good", "bad", "poor", "record", "high", "low"];
  } else if (lowCount === 0) {
    text = `None of the ${n} months was below 75% of your ${avgText} average; the highest was ${bestMonth} at ${bestText}.`;
    twin = say("None of the {n} months was below 75% of your {avg} average; the highest was {month} at {amount}.", { n, avg: avgText, month: { ym: best.month }, amount: bestText });
    facts = [String(n), "75%", avgText, bestMonth, bestText]; must = ["none|no", "below|under", "highest|top|best"];
    avoid = ["above", "over", "lowest", "worst", "every", "all", "most", "some", "one", "both", "two", "each", "many", "several", "few", "well", "barely", "just", "almost", "nearly", "only"];
  } else {
    const worstText = money(worst.amount, currency), worstMonth = longMonth(worst.month);
    text = `${lowCount} of ${n} months ${lowCount === 1 ? "was" : "were"} below 75% of your ${avgText} average; the lowest was ${worstMonth} at ${worstText}.`;
    twin = lowCount === 1 ? say("1 of {n} months was below 75% of your {avg} average; the lowest was {month} at {amount}.", { n, avg: avgText, month: { ym: worst.month }, amount: worstText })
      : say("{low} of {n} months were below 75% of your {avg} average; the lowest was {month} at {amount}.", { low: lowCount, n, avg: avgText, month: { ym: worst.month }, amount: worstText });
    facts = [String(lowCount), String(n), "75%", avgText, worstMonth, worstText]; must = ["below|under", "lowest|smallest|weakest"];
    avoid = ["above", "over", "highest", "best", "top", "every", "all", "most", "none", "no", "many", "several", "few", "well", "barely", "just", "almost", "nearly", "only"];
  }
  return { currency, months, average, lowCount, best, worst, insight: { text, facts, must, avoid, ...twin } };
}
