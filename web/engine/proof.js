// Income passport claims, computed by code from cross-checked payments (never by AI).
// Reuses the SteadPal engine's monthly series and statistics. Pure module (browser + Node).
import { monthlyIncome, incomeStats } from "./core.js";
import { normName, codeNameMatch } from "../checks/crosscheck.js";

const COUNTED = new Set(["documented", "cross-checked", "client-confirmed"]);
/**
 * Whether a payment counts as income: seen in a bank statement (documented, cross-checked, client-confirmed), or a
 * deposit the user chose to count (self-reported, userChosen: counted in income, never as stronger evidence).
 */
export const countsAsIncome = (p) => COUNTED.has(p?.level) || (p?.level === "self-reported" && p?.userChosen === true);
const CURRENCY_RE = /^[A-Z]{3}$/;
export const MAX_RATE = 1e7;       // the viewer page refuses rates at or above this (and more than MAX_CURRENCIES rates)
export const MAX_CURRENCIES = 10;
/** Amount of one payment in the passport's currency, using a computeClaims result's `fx` (unchanged when no conversion). */
export function amountIn(p, res) {
  const c = p.currency || "USD";
  if (!res?.fx || c === res.fx.base) return p.amount;
  const r = res.fx.rates.find((x) => x.currency === c);
  return r ? p.amount * r.rate : 0;
}
const cents = (n) => Math.round(Number(n) * 100);
const pct = (x) => Math.round(x * 100);

/** Months "YYYY-MM" from a to b inclusive. */
export function monthRange(a, b) {
  const out = [];
  let [y, m] = a.split("-").map(Number);
  const [y2, m2] = b.split("-").map(Number);
  while (y < y2 || (y === y2 && m <= m2)) { out.push(`${y}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}

/**
 * Months covered by the statements. Statement periods often run from the first to the last transaction (CSV exports),
 * so a month counts when the statements cover at least 15 of its days. Months with less coverage (or none) would
 * understate income, so they are left out; the list may have gaps.
 */
export const MIN_DAYS = 15;
export function coveredMonths(statements) {
  const perMonth = new Map();
  const seen = new Set();
  for (const s of statements) {
    const { from, to } = s.data.period || {};
    if (!from || !to) continue;
    for (let d = new Date(from + "T00:00:00Z"); d <= new Date(to + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
      const iso = d.toISOString().slice(0, 10);
      if (seen.has(iso)) continue;
      seen.add(iso);
      perMonth.set(iso.slice(0, 7), (perMonth.get(iso.slice(0, 7)) || 0) + 1);
    }
  }
  return [...perMonth.entries()].filter(([, n]) => n >= MIN_DAYS).map(([m]) => m).sort();
}

/**
 * One name per client: a cross-checked deposit carries the invoice's client name, a statement-only deposit its bank text
 * ("BLOOM STUDIO LLC ACH 4471"). Both are reduced to the same key; bank texts that contain a known client name count
 * as that client. Bank texts that only abbreviate a client name (e.g. "JUNIPER LN") stay separate unless the
 * deposit was matched to that client's invoice.
 */
export function clientKeys(payments, knownClients = []) {
  const known = [...new Set(knownClients.filter(Boolean))];
  return payments.map((p) => {
    if (p.client) return normName(p.client);
    const hit = known.find((c) => codeNameMatch(p.description || p.payer, c) === "same");
    return normName(hit || p.payer || p.description) || "(unknown)";
  });
}

/**
 * Compute every claim. Only deposits seen in a bank statement count (documented, cross-checked, client-confirmed, and
 * deposits the user chose to count, which stay self-reported: evidence.userChosen); invoices without a deposit
 * (self-reported) are listed but never counted.
 * @param {object} p
 * @param {object[]} p.payments   from crossCheck()
 * @param {object[]} p.statements statement documents (for the covered months)
 * @param {number}  [p.months=6]  most recent covered months to use (max)
 * @param {number}  [p.threshold] monthly amount for "months above" (default: average rounded down to 1,000)
 * @param {number}  [p.rent]      monthly rent typed by the user (optional)
 * @param {number}  [p.rentMultiple=3]
 * @param {{ base: string, rates: Record<string, { rate: number, date?: string, source?: string }> }} [p.fx]
 *   conversion table typed by the user: 1 unit of a currency = `rate` units of `base`. Used only when deposits are in
 *   more than one currency; the original amounts are kept and listed.
 */
/**
 * Strict passport: whether a payment is strong evidence. Cross-checked, client-confirmed or documented, never self-reported
 * (chosen by the user, an invoice without a deposit, a repaired line not confirmed), and its statement must add up
 * (arithmetic status "ok": opening + money in − money out = closing).
 */
export function isStrong(p, statementStatus = {}) {
  if (!COUNTED.has(p?.level) || p.userChosen || p.repairPending) return false;
  return !p.statementId || statementStatus[p.statementId] === "ok";
}
/** What a strict passport leaves out, in the given months: counts only (no amounts, no names). */
export function strictExcluded(payments, months, statementStatus = {}) {
  const inside = (p) => months.includes(String(p.date).slice(0, 7));
  const out = { selfReported: 0, unconfirmedRepair: 0, uncheckedStatement: 0 };
  for (const p of payments.filter(inside)) {
    if (p.repairPending) out.unconfirmedRepair++;
    else if (p.level === "self-reported") out.selfReported++;
    else if (COUNTED.has(p.level) && p.statementId && statementStatus[p.statementId] !== "ok") out.uncheckedStatement++;
  }
  return out;
}

/**
 * @param {boolean} [p.strict]  strict passport: count only strong deposits (isStrong) and only months covered by
 *   statements that add up; `statementStatus` = { statementId: "ok" | "mismatch" | "unknown" } (crossCheck().arithmetic).
 */
export function computeClaims({ payments, statements, months = 6, threshold, rent, rentMultiple = 3, fx = null, strict = false, statementStatus = {} }) {
  const all = coveredMonths(statements).slice(-months);
  const covered = strict ? coveredMonths(statements.filter((s) => statementStatus[s.id] === "ok")).slice(-months) : all;
  if (covered.length < 1) return { ok: false, reason: strict && all.length
    ? "A strict passport needs at least one bank statement that adds up (opening balance + money in − money out = closing balance)."
    : `Add bank statements that cover at least ${MIN_DAYS} days of a month.` };
  const counted = payments.filter((p) => (strict ? isStrong(p, statementStatus) : countsAsIncome(p)) && covered.includes(p.date.slice(0, 7)));
  const excluded = strict ? strictExcluded(payments, all, statementStatus) : null;
  const currencies = [...new Set(counted.map((p) => p.currency || "USD"))].sort();
  let currency = currencies[0] || "USD", conv = null;
  if (currencies.length > 1) {
    const base = CURRENCY_RE.test(fx?.base || "") ? fx.base : null;
    const good = (c) => { const r = Number(fx?.rates?.[c]?.rate); return r > 0 && r < MAX_RATE; };
    const missing = currencies.filter((c) => c !== base && !good(c));
    if (currencies.length > MAX_CURRENCIES + 1) return { ok: false, needsRates: true, currencies, reason: `Your deposits in this period are in ${currencies.length} currencies. A passport can convert at most ${MAX_CURRENCIES} of them.` };
    if (!base || missing.length) {
      return { ok: false, needsRates: true, currencies, reason: `Your deposits in this period are in ${currencies.join(", ")}. ${base ? `Add a conversion rate to ${base} for ${missing.join(", ")}` : "Choose the passport currency and add a rate for each other currency"} under “Currencies”.` };
    }
    currency = base;
    conv = currencies.filter((c) => c !== base).map((c) => ({ currency: c, rate: Number(fx.rates[c].rate), date: fx.rates[c].date || null, source: String(fx.rates[c].source || "").slice(0, 60) || null }));
  }
  /** Amount in the passport's currency (cents), converted with the user's table when needed. */
  const inBase = (p) => cents((p.currency || "USD") === currency ? p.amount : p.amount * conv.find((r) => r.currency === p.currency).rate);
  const tx = counted.map((p) => ({ date: p.date, amount: inBase(p) }));
  const series = monthlyIncome(tx, covered).map((s) => ({ month: s.month, amount: s.amount / 100 }));
  const st = incomeStats(series.map((s) => ({ ...s, amount: Math.round(s.amount) })));
  const avg = Math.round(series.reduce((a, s) => a + s.amount, 0) / series.length);
  // Default amount: a round $1,000 step below the average (the label then reveals little); the user can type another.
  const thr = threshold > 0 ? threshold : Math.max(1000, Math.floor(avg / 1000) * 1000);
  const above = series.filter((s) => s.amount >= thr).length;

  const keys = clientKeys(counted, payments.map((p) => p.client));
  const byClient = new Map();
  counted.forEach((p, i) => byClient.set(keys[i], (byClient.get(keys[i]) || 0) + inBase(p)));
  const totals = [...byClient.values()].sort((a, b) => b - a);
  const total = totals.reduce((a, b) => a + b, 0);
  const top1 = total ? totals[0] / total : 0, top2 = total ? (totals[0] + (totals[1] || 0)) / total : 0;

  // Deposits counted by the user's own choice are counted apart (userChosen), never as documented or stronger.
  const levels = { documented: 0, "cross-checked": 0, "client-confirmed": 0, userChosen: 0 };
  counted.forEach((p) => levels[p.userChosen ? "userChosen" : p.level]++);
  const selfReported = payments.filter((p) => p.level === "self-reported" && !p.userChosen && !p.repairPending && covered.includes(p.date.slice(0, 7))).length;
  // Lines whose direction code corrected into money in, not yet confirmed by the person: not counted.
  const repairPending = payments.filter((p) => p.repairPending && covered.includes(p.date.slice(0, 7))).length;

  // Evidence per covered month (counts by level; no amounts, no names): used by the rent check card.
  const evidenceByMonth = covered.map((month) => {
    const e = { month, "cross-checked": 0, "client-confirmed": 0, documented: 0, userChosen: 0 };
    counted.forEach((p) => { if (p.date.slice(0, 7) === month) e[p.userChosen ? "userChosen" : p.level]++; });
    return e;
  });

  const claims = {
    average: { value: avg, currency, months: covered.length },
    monthsAbove: { above, of: covered.length, threshold: thr, currency },
    clients: { count: totals.length, top1: pct(top1), top2: pct(top2), top1Raw: top1 },
    // How steady: the coefficient of variation of the monthly totals (standard deviation ÷ average; 0 = every month equal).
    stability: { cv: cvOf(series.map((s) => s.amount)), mean: avg, months: covered.length },
  };
  if (rent > 0) claims.rent = { rent: Math.round(rent), ratio: Math.round((avg / rent) * 10) / 10, ratioRaw: avg / rent, multiple: rentMultiple, currency };
  return {
    ok: true, strict: !!strict, ...(excluded ? { excluded } : {}),
    period: { from: covered[0], to: covered.at(-1), months: covered.length }, series, stats: { ...st, mean: avg }, claims, evidenceByMonth,
    // How amounts in other currencies were converted (null when all deposits are in one currency), and the originals.
    fx: conv ? { base: currency, rates: conv } : null,
    currencies,
    originals: Object.fromEntries(currencies.map((c) => [c, counted.filter((p) => (p.currency || "USD") === c).reduce((a, p) => a + cents(p.amount), 0) / 100])),
    evidence: { payments: counted.length, ...levels, selfReportedNotCounted: selfReported, repairPending, statements: statements.length,
      clientsConfirmed: new Set(counted.map((p, i) => (p.level === "client-confirmed" ? keys[i] : null)).filter(Boolean)).size },
  };
}

// ---------- selective disclosure ----------
// The passport carries STRUCTURED values only (numbers, yes/no, the mode). Every word a viewer reads is written by
// claimText() below, so a link cannot carry made-up wording.
export const DISCLOSURE = {
  average: ["hide", "yesno", "range", "exact"],
  monthsAbove: ["hide", "yesno", "exact"],
  rent: ["hide", "yesno", "range", "exact"],
  clients: ["hide", "yesno", "range", "exact"],
  stability: ["hide", "yesno", "range"],
  work: ["hide", "exact"],
};
/** Coefficient of variation of monthly totals (population sd ÷ mean), unrounded; null when the mean is not above 0. */
export function cvOf(xs) {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  if (!(m > 0)) return null;
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length) / m;
}
export const STEADY_MIN_MONTHS = 3;
/** Steadiness bands for the coefficient of variation (sd ÷ mean of monthly income). */
export const STEADY_LIMIT = 0.3; // yes/no: "a typical month is within 30% of the average"
export const stabilityBand = (cv) => (cv < 0.2 ? "steady" : cv < 0.4 ? "moderate" : "variable");
const CURRENCIES = { USD: "$", EUR: "€", GBP: "£" };
const money = (n, cur) => (CURRENCIES[cur] || cur + " ") + Math.round(n).toLocaleString("en-US");
const bucket = (v, step, max = Infinity) => { let lo = Math.floor(v / step) * step; if (lo + step > max) lo = max - step; return [lo, lo + step]; };

/**
 * What is shared for one claim at one mode. Returns a small structured object (or null when hidden).
 * yesno options: { at } = the amount asked about (average), defaults to the average rounded down to 1,000.
 * range options: { step } = width of the average-income range (100 or 500; default 500).
 */
export const RANGE_STEPS = [100, 500];
export function discloseClaim(key, c, mode, { at, step = 500 } = {}) {
  if (!c || mode === "hide" || !DISCLOSURE[key]?.includes(mode)) return null;
  if (key === "average") {
    if (mode === "exact") return { k: key, mode, value: c.value, currency: c.currency, months: c.months };
    if (mode === "range") { const [lo, hi] = bucket(c.value, RANGE_STEPS.includes(step) ? step : 500); return { k: key, mode, lo, hi, currency: c.currency, months: c.months }; }
    const a = at > 0 ? Math.round(at) : Math.max(1000, Math.floor(c.value / 1000) * 1000);
    return { k: key, mode, at: a, answer: c.value >= a, currency: c.currency, months: c.months };
  }
  if (key === "monthsAbove") {
    if (mode === "exact") return { k: key, mode, above: c.above, of: c.of, threshold: c.threshold, currency: c.currency };
    const need = Math.ceil(c.of / 2);
    return { k: key, mode, need, of: c.of, threshold: c.threshold, answer: c.above >= need, currency: c.currency };
  }
  if (key === "rent") {
    if (mode === "exact") return { k: key, mode, ratio: c.ratio, rent: c.rent, currency: c.currency };
    if (mode === "range") { const lo = Math.floor(c.ratioRaw * 2) / 2; return { k: key, mode, lo, hi: lo + 0.5, rent: c.rent, currency: c.currency }; }
    return { k: key, mode, multiple: c.multiple, rent: c.rent, answer: c.ratioRaw >= c.multiple, currency: c.currency };
  }
  if (key === "stability") {
    // Fewer than 3 months, or no income at all: nothing honest to say about steadiness.
    if (!(c.months >= STEADY_MIN_MONTHS) || c.cv == null || !(c.mean > 0)) return null;
    if (mode === "range") return { k: key, mode, band: stabilityBand(c.cv), months: c.months };
    return { k: key, mode, limit: Math.round(STEADY_LIMIT * 100), answer: c.cv <= STEADY_LIMIT, months: c.months };
  }
  if (key === "work") {
    // Count only: work samples in the portfolio, and how many are linked to a confirmation the client answered "yes".
    if (!(c.pieces > 0)) return null;
    return { k: key, mode, confirmed: c.confirmed, pieces: c.pieces };
  }
  if (key === "clients") {
    if (mode === "exact") return { k: key, mode, top1: c.top1, top2: c.top2, count: c.count };
    if (mode === "range") { const [lo, hi] = bucket(c.top1, 10, 100); return { k: key, mode, lo, hi, count: c.count }; }
    return { k: key, mode, limit: 50, answer: c.top1Raw <= 0.5 };
  }
  return null;
}

// ---------- wording (used by the builder preview AND the viewer page) ----------
const num = (x) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x < 1e9;
const int = (x) => num(x) && Number.isInteger(x);
const cur = (x) => typeof x === "string" && /^[A-Z]{3}$/.test(x);
const bool = (x) => typeof x === "boolean";
/**
 * The words for one shared claim. Validates every field; returns null for anything malformed or unknown.
 * opts.t translates the English wording (i18n/i18n.js t); opts.locale formats money for that language.
 * @returns {{ label: string, value: string, answer?: boolean } | null}
 */
export function claimText(d, { t = (k, v) => k.replace(/\{(\w+)\}/g, (m, x) => (v && x in v ? String(v[x]) : m)), locale = null } = {}) {
  if (!d || typeof d !== "object") return null;
  const { k, mode } = d;
  const m = (n, c) => (locale && locale !== "en-US" ? new Intl.NumberFormat(locale, { style: "currency", currency: c, maximumFractionDigits: 0 }).format(Math.round(n)) : money(n, c));
  const yn = (b) => (b ? t("Yes") : t("No"));
  const nf = (x) => (locale && locale !== "en-US" ? new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(x) : String(x));
  const of = (a, b) => t("{a} of {b}", { a, b });
  if (k === "average" && int(d.months)) {
    const label = d.months === 1 ? t("Average monthly income (1 month)") : t("Average monthly income ({n} months)", { n: d.months });
    if (mode === "exact" && num(d.value) && cur(d.currency)) return { label, value: m(d.value, d.currency) };
    if (mode === "range" && num(d.lo) && num(d.hi) && d.hi > d.lo && cur(d.currency)) return { label, value: `${m(d.lo, d.currency)} – ${m(d.hi, d.currency)}` };
    if (mode === "yesno" && num(d.at) && bool(d.answer) && cur(d.currency)) return { label: t("Average monthly income is at least {amount}", { amount: m(d.at, d.currency) }), value: yn(d.answer), answer: d.answer };
  }
  if (k === "monthsAbove" && int(d.of) && num(d.threshold) && cur(d.currency)) {
    if (mode === "exact" && int(d.above) && d.above <= d.of) return { label: t("Months with income of at least {amount}", { amount: m(d.threshold, d.currency) }), value: of(d.above, d.of) };
    if (mode === "yesno" && int(d.need) && bool(d.answer)) return { label: t("At least {need} of {of} months had income of at least {amount}", { need: d.need, of: d.of, amount: m(d.threshold, d.currency) }), value: yn(d.answer), answer: d.answer };
  }
  if (k === "rent" && num(d.rent) && cur(d.currency)) {
    const label = t("Average monthly income compared with a rent of {rent}", { rent: m(d.rent, d.currency) });
    if (mode === "exact" && num(d.ratio)) return { label, value: `${nf(d.ratio)}×` };
    if (mode === "range" && num(d.lo) && num(d.hi) && d.hi > d.lo) return { label, value: `${nf(d.lo)}× – ${nf(d.hi)}×` };
    if (mode === "yesno" && num(d.multiple) && bool(d.answer)) return { label: t("Income is at least {x}× a rent of {rent}", { x: nf(d.multiple), rent: m(d.rent, d.currency) }), value: yn(d.answer), answer: d.answer };
  }
  if (k === "stability" && int(d.months) && d.months >= 3) {
    const BANDS = { steady: t("Steady (a typical month is within 20% of the average)"), moderate: t("Moderate (a typical month is 20–40% away from the average)"), variable: t("Variable (a typical month is more than 40% away from the average)") };
    if (mode === "range" && BANDS[d.band]) return { label: t("How steady the monthly income is ({n} months)", { n: d.months }), value: BANDS[d.band] };
    if (mode === "yesno" && d.limit === 30 && bool(d.answer)) return { label: t("A typical month is within 30% of the average ({n} months)", { n: d.months }), value: yn(d.answer), answer: d.answer };
  }
  if (k === "work" && mode === "exact" && int(d.pieces) && int(d.confirmed) && d.pieces > 0 && d.confirmed <= d.pieces) {
    return { label: t("Work samples whose client confirmed the work through a link the applicant sent (Quiet Proof cannot see who opened it)"), value: of(d.confirmed, d.pieces) };
  }
  if (k === "clients") {
    if (mode === "exact" && num(d.top1) && num(d.top2) && int(d.count) && d.top1 <= 100 && d.top2 <= 100) return { label: t("Share of income from the largest client / largest 2 ({n} clients)", { n: d.count }), value: `${d.top1}% / ${d.top2}%` };
    if (mode === "range" && num(d.lo) && num(d.hi) && int(d.count) && d.hi <= 100) return { label: t("Share of income from the largest client ({n} clients)", { n: d.count }), value: `${d.lo}% – ${d.hi}%` };
    if (mode === "yesno" && d.limit === 50 && bool(d.answer)) return { label: t("No single client brings in more than half of the income"), value: yn(d.answer), answer: d.answer };
  }
  return null;
}
