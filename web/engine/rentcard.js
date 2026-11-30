// The landlord's "rent check" card: enough to understand the calculation (lowest, highest and average month, the rent,
// the ratio and its formula, months at the rent multiple, largest-client share as a band, evidence per month) without
// transactions, client names, expenses, balances or account numbers. Computed by code from computeClaims(); never by AI.
// Pure module (browser + Node). The signed link carries only the structured values below; all wording is written by
// the viewer page from them.

export const ROUND = 100;          // amounts shown to the landlord are rounded to the nearest $100 (or a similar step)
/** Rounding step per currency, so rounded figures are about as coarse as $100 everywhere (100 yen would be almost exact). */
const STEPS = { JPY: 10000, KRW: 100000, CNY: 500, INR: 5000, MXN: 1000, BRL: 500, ZAR: 1000, MZN: 5000, PHP: 5000, NGN: 100000, KES: 10000 };
export const stepFor = (currency) => STEPS[currency] || ROUND;
export const BAND = 20;            // largest-client share is shown as a 20-point band (e.g. 40–60%)
export const LINES = ["range", "ratio", "atMultiple", "client", "evidence"];
export const LINE_MODES = { range: ["show", "yesno", "hide"], ratio: ["show", "yesno", "hide"], atMultiple: ["show", "yesno", "hide"],
  client: ["show", "yesno", "hide"], evidence: ["show", "yesno", "hide"] };

/** Nearest multiple of `step`, halves up (2,450 → 2,500; 2,449 → 2,400). Never negative. */
export const roundTo = (x, step = ROUND) => Math.max(0, Math.floor(x / step + 0.5) * step);
/** Ratio rounded DOWN to one decimal, so the card never overstates (3.27 → 3.2). */
export const ratioDown = (x) => Math.floor(x * 10 + 1e-9) / 10;
/** 0–20, 20–40, …, 80–100 (a share of exactly 100% is in 80–100). */
export function band(pct) {
  const lo = Math.min(100 - BAND, Math.max(0, Math.floor(pct / BAND) * BAND));
  return [lo, lo + BAND];
}

/**
 * Everything the card can show, from a computeClaims() result and the rent. Exact values stay on this device.
 * @returns {null | { months, from, to, currency, rent, multiple, low, exactLow, high, avg, exactAvg, ratio, ratioRaw, atMultiple,
 *   needMonths, clientBand: [lo, hi], top1, evidence: [{month, crossChecked, clientConfirmed, documented}] }}
 */
export function rentCard(result, { rent, multiple = 3 } = {}) {
  rent = Math.round(Number(rent) || 0); // the card shows whole units, so every figure uses the same rounded rent
  if (!result?.ok || !(rent > 0) || !result.series?.length) return null;
  const amounts = result.series.map((s) => s.amount);
  const exactAvg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
  const target = multiple * rent;
  const currency = result.claims.average.currency, step = stepFor(currency);
  const total = amounts.reduce((a, b) => a + b, 0);
  return {
    months: result.series.length, from: result.period.from, to: result.period.to, currency, step,
    rent, multiple,
    low: roundTo(Math.min(...amounts), step), exactLow: Math.min(...amounts), high: roundTo(Math.max(...amounts), step), avg: roundTo(exactAvg, step), exactAvg,
    ratio: ratioDown(exactAvg / rent), ratioRaw: exactAvg / rent,
    atMultiple: amounts.filter((a) => a >= target).length, needMonths: Math.ceil(amounts.length / 2),
    // No income at all: there is no largest client to describe, so the line is left out.
    clientBand: total > 0 ? band(result.claims.clients.top1Raw * 100) : null, top1: total > 0 ? result.claims.clients.top1Raw * 100 : null,
    evidence: (result.evidenceByMonth || []).map((e) => ({ month: e.month, crossChecked: e["cross-checked"], clientConfirmed: e["client-confirmed"], documented: e.documented, userChosen: e.userChosen || 0 })),
  };
}

/** The structured claim that goes into the signed link, with each line at the mode the user chose. */
export function discloseRentCard(c, modes = {}) {
  if (!c) return null;
  const mode = (line) => (LINE_MODES[line].includes(modes[line]) ? modes[line] : "show");
  const lines = {};
  const m = mode("range");
  if (m === "show") lines.range = { mode: m, low: c.low, high: c.high, avg: c.avg };
  if (m === "yesno") lines.range = { mode: m, answer: c.exactLow >= c.rent }; // every month covered the rent
  const r = mode("ratio");
  if (r === "show") lines.ratio = { mode: r, ratio: c.ratio };
  if (r === "yesno") lines.ratio = { mode: r, answer: c.ratioRaw >= c.multiple };
  const a = mode("atMultiple");
  if (a === "show") lines.atMultiple = { mode: a, count: c.atMultiple };
  if (a === "yesno") lines.atMultiple = { mode: a, need: c.needMonths, answer: c.atMultiple >= c.needMonths };
  const cl = c.clientBand ? mode("client") : "hide";
  if (cl === "show") lines.client = { mode: cl, lo: c.clientBand[0], hi: c.clientBand[1] };
  if (cl === "yesno") lines.client = { mode: cl, answer: c.top1 <= 50 };
  const e = mode("evidence");
  // A 5th number per month only when some deposit was counted by the applicant's own choice (older cards have 4).
  const chosen = c.evidence.some((x) => x.userChosen > 0);
  if (e === "show") lines.evidence = { mode: e, months: c.evidence.map((x) => [x.month, x.crossChecked, x.clientConfirmed, x.documented, ...(chosen ? [x.userChosen] : [])]) };
  if (e === "yesno") lines.evidence = { mode: e, answer: c.evidence.length > 0 && c.evidence.every((x) => x.crossChecked + x.clientConfirmed > 0) };
  return { k: "rentCard", months: c.months, rent: c.rent, multiple: c.multiple, currency: c.currency, lines };
}

// ---------- validation for the viewer: anything malformed is dropped, never shown ----------
const num = (x) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x < 1e9;
const int = (x) => num(x) && Number.isInteger(x);
const bool = (x) => typeof x === "boolean";
const ym = (x) => typeof x === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(x);

/**
 * Returns a clean copy of a rentCard claim, or null if any part is malformed or inconsistent.
 * @param {object} d
 * @param {{ months?: number, from?: string, to?: string }} [period]  the passport's period (the card must agree with it)
 */
export function checkRentCard(d, period = null) {
  if (!d || d.k !== "rentCard" || !int(d.months) || d.months < 1 || d.months > 24 || !num(d.rent) || d.rent <= 0
    || !num(d.multiple) || d.multiple <= 0 || d.multiple > 10 || typeof d.currency !== "string" || !/^[A-Z]{3}$/.test(d.currency)
    || !d.lines || typeof d.lines !== "object") return null;
  if (period && (period.months !== d.months)) return null;
  const step = stepFor(d.currency);
  const out = { k: "rentCard", months: d.months, rent: d.rent, multiple: d.multiple, currency: d.currency, lines: {} };
  for (const [key, v] of Object.entries(d.lines)) {
    if (!LINES.includes(key) || !v || !LINE_MODES[key].includes(v.mode) || v.mode === "hide") return null;
    if (v.mode === "yesno") {
      if (!bool(v.answer)) return null;
      if (key === "atMultiple" && !(int(v.need) && v.need <= d.months)) return null;
      out.lines[key] = { mode: "yesno", answer: v.answer, ...(key === "atMultiple" ? { need: v.need } : {}) };
      continue;
    }
    if (key === "range") {
      if (![v.low, v.high, v.avg].every((x) => num(x) && x % step === 0) || !(v.low <= v.avg && v.avg <= v.high)) return null;
      out.lines.range = { mode: "show", low: v.low, high: v.high, avg: v.avg };
    } else if (key === "ratio") {
      if (!num(v.ratio) || Math.abs(Math.round(v.ratio * 10) - v.ratio * 10) > 1e-9) return null;
      out.lines.ratio = { mode: "show", ratio: v.ratio };
    } else if (key === "atMultiple") {
      if (!int(v.count) || v.count > d.months) return null;
      out.lines.atMultiple = { mode: "show", count: v.count };
    } else if (key === "client") {
      if (!int(v.lo) || v.hi !== v.lo + BAND || v.lo % BAND !== 0 || v.hi > 100) return null;
      out.lines.client = { mode: "show", lo: v.lo, hi: v.hi };
    } else if (key === "evidence") {
      if (!Array.isArray(v.months) || v.months.length !== d.months) return null;
      // [month, cross-checked, client-confirmed, documented] or, with deposits counted by the applicant's own choice,
      // [..., userChosen]: every row the same length.
      const len = v.months[0]?.length;
      if (![4, 5].includes(len) || !v.months.every((r) => Array.isArray(r) && r.length === len && ym(r[0]) && r.slice(1).every(int))) return null;
      // months unique, in order, and inside the passport's period
      if (!v.months.every((r, i) => i === 0 || r[0] > v.months[i - 1][0])) return null;
      if (period && ym(period.from) && ym(period.to) && !v.months.every((r) => r[0] >= period.from && r[0] <= period.to)) return null;
      out.lines.evidence = { mode: "show", months: v.months.map((r) => [...r]) };
    }
  }
  // The ratio must agree with the rounded average (within its rounding) when both are shown.
  const { range, ratio } = out.lines;
  if (range?.mode === "show" && ratio?.mode === "show") {
    const lo = (range.avg - step / 2) / d.rent - 0.1, hi = (range.avg + step / 2) / d.rent;
    if (ratio.ratio < lo - 1e-9 || ratio.ratio > hi + 1e-9) return null;
  }
  return out;
}
