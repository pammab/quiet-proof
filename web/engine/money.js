// "Safe to spend" and quarterly tax estimates for a US freelancer. Pure code (all amounts computed here, never by AI);
// tested in test-money.mjs. Education only, not tax advice.
//
// Rules used (checked 2026-11-23):
// - Self-employment tax: 15.3% (12.4% Social Security + 2.9% Medicare) on 92.35% of net earnings; only when net
//   earnings are $400 or more; the 12.4% part stops at the 2026 wage base of $184,500.
//   https://www.irs.gov/businesses/small-businesses-self-employed/self-employment-tax-social-security-and-medicare-taxes
//   https://www.irs.gov/taxtopics/tc554 · https://www.ssa.gov/oact/cola/cbb.html
// - Estimated tax due dates for 2026 (Form 1040-ES): Apr 15, Jun 15, Sep 15 2026 and Jan 15 2027, for income earned
//   Jan–Mar, Apr–May, Jun–Aug and Sep–Dec. https://www.irs.gov/pub/irs-pdf/f1040es.pdf · https://www.irs.gov/faqs/estimated-tax
// - Income tax: a flat rate the user chooses (a simplification; real income tax depends on deductions and brackets).

export const SE = { rate: 0.153, ss: 0.124, medicare: 0.029, factor: 0.9235, threshold: 400, wageBase2026: 184500 };
export const SOURCES = {
  se: "https://www.irs.gov/businesses/small-businesses-self-employed/self-employment-tax-social-security-and-medicare-taxes",
  topic554: "https://www.irs.gov/taxtopics/tc554",
  wageBase: "https://www.ssa.gov/oact/cola/cbb.html",
  dueDates: "https://www.irs.gov/pub/irs-pdf/f1040es.pdf",
};
// Payment periods and due dates (tax year 2026).
export const PERIODS_2026 = [
  { from: "2026-01-01", to: "2026-03-31", due: "2026-04-15", label: "January to March" },
  { from: "2026-04-01", to: "2026-05-31", due: "2026-06-15", label: "April and May" },
  { from: "2026-06-01", to: "2026-08-31", due: "2026-09-15", label: "June to August" },
  { from: "2026-09-01", to: "2026-12-31", due: "2027-01-15", label: "September to December" },
];

const cents = (n) => Math.round(n * 100) / 100;
const ym = (d) => String(d).slice(0, 7);

/** Months (YYYY-MM) a statement covers for at least 15 days (same rule as the passport). */
export function coveredMonths(statements) {
  const days = new Map();
  for (const s of statements || []) {
    const from = s.data?.period?.from, to = s.data?.period?.to;
    if (!from || !to) continue;
    for (let d = new Date(from + "T00:00:00Z"); d <= new Date(to + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
      const k = d.toISOString().slice(0, 7);
      days.set(k, (days.get(k) || new Set()).add(d.toISOString().slice(0, 10)));
    }
  }
  return [...days].filter(([, set]) => set.size >= 15).map(([k]) => k).sort();
}

/**
 * Income per covered month from counted payments (deposits; unpaid invoices are not income), in USD only.
 * Returns [{ month, income }] oldest first, and the count of payments left out for another currency.
 */
export function monthlyIncome(payments, months) {
  const per = new Map(months.map((m) => [m, 0]));
  let otherCurrency = 0;
  for (const p of payments || []) {
    if (p.unpaid || p.level === "self-reported") continue;
    if ((p.currency || "USD") !== "USD") { otherCurrency++; continue; }
    if (per.has(ym(p.date))) per.set(ym(p.date), cents(per.get(ym(p.date)) + p.amount));
  }
  return { months: [...per].map(([month, income]) => ({ month, income })), otherCurrency };
}

/** Self-employment tax on a year's net profit (2026 rules). */
export function seTax(annualNet) {
  if (!(annualNet > 0)) return 0;
  const base = annualNet * SE.factor;
  if (base < SE.threshold) return 0;
  return cents(Math.min(base, SE.wageBase2026) * SE.ss + base * SE.medicare);
}

/**
 * Yearly and quarterly estimate from an average month. incomeTaxRate (0–0.5) is the user's own estimate.
 * Equal quarterly payments (the regular installment method).
 */
export function taxEstimate({ avgMonthlyIncome, monthlyBusinessCosts = 0, incomeTaxRate = 0 }) {
  const annualNet = Math.max(0, (avgMonthlyIncome - monthlyBusinessCosts) * 12);
  const se = seTax(annualNet);
  const income = cents(annualNet * Math.min(Math.max(incomeTaxRate, 0), 0.5));
  const year = cents(se + income);
  return { annualNet: cents(annualNet), seTax: se, incomeTax: income, year, quarter: cents(year / 4), month: cents(year / 12) };
}

/** The next payment due on or after `today` (2026 tax year), or null after Jan 15 2027. */
export function nextDue(today) {
  const p = PERIODS_2026.find((x) => x.due >= today);
  if (!p) return null;
  const days = Math.round((Date.parse(p.due + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400000);
  return { ...p, days };
}

/**
 * Safe to spend this month = average income − tax to set aside − bills − savings.
 * Uses the last (up to) 3 covered months. Cautious base: the lower of the average and the weakest month, but not below
 * 75% of the average, so one big month does not inflate it.
 */
export function safeToSpend({ months, monthlyBills = 0, monthlyBusinessCosts = 0, incomeTaxRate = 0, savePct = 0, rentThisMonth = 0, taxThisMonth = null }) {
  const recent = (months || []).slice(-3);
  if (!recent.length) return null;
  const avg = cents(recent.reduce((a, m) => a + m.income, 0) / recent.length);
  const low = Math.min(...recent.map((m) => m.income));
  const base = cents(Math.min(avg, Math.max(low, avg * 0.75))); // cautious: lean towards the weakest month
  // Tax is set aside on the AVERAGE (what you will really earn and owe), so it matches the quarterly estimate.
  // With pots, the Taxes pot says what to put aside THIS month (it catches up before a due date); otherwise 1/12 of the year.
  const tax = taxThisMonth == null ? taxEstimate({ avgMonthlyIncome: avg, monthlyBusinessCosts, incomeTaxRate }).month : cents(Math.max(0, taxThisMonth));
  const rent = cents(Math.max(0, rentThisMonth));
  const savings = cents(base * Math.min(Math.max(savePct, 0), 0.9));
  const safe = cents(base - tax - rent - monthlyBills - monthlyBusinessCosts - savings);
  return { months: recent.map((m) => m.month), avg, base, tax, rent, bills: cents(monthlyBills), costs: cents(monthlyBusinessCosts), savings, safe };
}

/**
 * Set-aside pots for this month.
 * `rentSaved` / `taxSaved` are what was in each pot at the START of this month (so putting the advised amount in during
 * the month does not change the advice). Rent pot: the rent minus that. Taxes pot: the next quarterly payment minus that,
 * spread over the months left before it is due (at least 1), so a late start catches up before the due date.
 * @param {{ rent?: number, rentSaved?: number, taxQuarter: number, taxSaved?: number, today: string, due?: string }} p
 */
export function pots({ rent = 0, rentSaved = 0, taxQuarter = 0, taxSaved = 0, today, due }) {
  const ok = (x) => (Number.isFinite(Number(x)) ? Math.max(0, cents(Number(x))) : 0);
  const r = ok(rent), rsRaw = ok(rentSaved), rs = Math.min(rsRaw, r);
  const t = ok(taxQuarter), tsRaw = ok(taxSaved), ts = Math.min(tsRaw, t);
  // Months left including this one: this month, plus each month-end before the due date.
  let monthsLeft = 1;
  if (due && today && due > today) {
    const [y1, m1] = today.split("-").map(Number), [y2, m2] = due.split("-").map(Number);
    monthsLeft = Math.max(1, (y2 - y1) * 12 + (m2 - m1));
  }
  return {
    rent: { target: r, saved: rs, extra: cents(rsRaw - rs), thisMonth: cents(r - rs) },
    tax: { target: t, saved: ts, extra: cents(tsRaw - ts), thisMonth: cents((t - ts) / monthsLeft), monthsLeft, due: due || null },
  };
}

/** Average monthly money out on the statements (a starting suggestion for "bills"; the user edits it). */
export function averageMonthlyOut(statements, months) {
  const set = new Set(months);
  let total = 0;
  for (const s of statements || []) for (const l of s.data?.lines || []) if (l.direction === "debit" && set.has(ym(l.date))) total += l.amount;
  return months.length ? cents(total / months.length) : 0;
}
