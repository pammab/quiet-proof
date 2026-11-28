// Checks for safe-to-spend and tax estimates. Run: node web/engine/test-money.mjs
import assert from "node:assert/strict";
import { seTax, taxEstimate, nextDue, safeToSpend, coveredMonths, monthlyIncome, averageMonthlyOut, SE } from "./money.js";

// SE tax: 15.3% of 92.35% of net; nothing under $400 of net earnings; Social Security part capped at the wage base
assert.equal(seTax(40000), Math.round(40000 * 0.9235 * 0.153 * 100) / 100);
assert.equal(seTax(400), 0, "92.35% of $400 is under $400");
assert.equal(seTax(434), Math.round(434 * 0.9235 * 0.153 * 100) / 100);
assert.equal(seTax(-5), 0);
const big = 300000, base = big * 0.9235;
assert.equal(seTax(big), Math.round((SE.wageBase2026 * 0.124 + base * 0.029) * 100) / 100);

// estimate from an average month
const t = taxEstimate({ avgMonthlyIncome: 3000, monthlyBusinessCosts: 200, incomeTaxRate: 0.1 });
assert.equal(t.annualNet, 33600);
assert.equal(t.incomeTax, 3360);
assert.equal(t.quarter, Math.round(t.year / 4 * 100) / 100);
assert.equal(taxEstimate({ avgMonthlyIncome: 1000, incomeTaxRate: 9 }).incomeTax, 6000, "rate capped at 50%");

// due dates
assert.deepEqual([nextDue("2026-11-23").due, nextDue("2026-11-23").days], ["2027-01-15", 53]);
assert.equal(nextDue("2026-06-15").due, "2026-06-15");
assert.equal(nextDue("2027-01-16"), null);

// covered months and income
const st = (from, to, lines = []) => ({ data: { period: { from, to }, lines } });
assert.deepEqual(coveredMonths([st("2026-05-01", "2026-05-28"), st("2026-06-20", "2026-07-31")]), ["2026-05", "2026-07"]);
const m = monthlyIncome([
  { date: "2026-05-14", amount: 2400, level: "cross-checked" }, { date: "2026-05-20", amount: 99, level: "documented" },
  { date: "2026-05-21", amount: 500, level: "self-reported" }, { date: "2026-06-01", amount: 7, level: "cross-checked", unpaid: true },
  { date: "2026-07-02", amount: 100, level: "documented", currency: "EUR" },
], ["2026-05", "2026-07"]);
assert.deepEqual(m.months, [{ month: "2026-05", income: 2499 }, { month: "2026-07", income: 0 }]);
assert.equal(m.otherCurrency, 1);

// safe to spend: cautious base, everything subtracted
const s = safeToSpend({ months: [{ month: "a", income: 3000 }, { month: "b", income: 6000 }, { month: "c", income: 3000 }], monthlyBills: 1700, incomeTaxRate: 0.1, savePct: 0.1 });
assert.equal(s.avg, 4000);
assert.equal(s.base, 3000, "leans towards the weak months");
assert.equal(s.safe, Math.round((3000 - s.tax - 1700 - 300) * 100) / 100);
assert.ok(s.tax > 0);
assert.equal(s.tax, taxEstimate({ avgMonthlyIncome: s.avg, incomeTaxRate: 0.1 }).month, "set-aside matches the quarterly estimate (÷ 3)");
const z = safeToSpend({ months: [{ month: "a", income: 4000 }, { month: "b", income: 0 }, { month: "c", income: 4000 }] });
assert.equal(z.base, 2000, "a month with no income makes the base more careful (75% of the average)");
assert.equal(safeToSpend({ months: [] }), null);
assert.ok(safeToSpend({ months: [{ month: "a", income: 1000 }], monthlyBills: 2000 }).safe < 0);
assert.equal(averageMonthlyOut([st("2026-05-01", "2026-05-31", [{ date: "2026-05-02", amount: 1500, direction: "debit" }, { date: "2026-05-03", amount: 9, direction: "credit" }])], ["2026-05"]), 1500);
console.log("money checks passed");

// ---------- rent and tax pots ----------
import("./money.js").then(({ pots, safeToSpend: sts }) => {
  const p = pots({ rent: 1200, rentSaved: 200, taxQuarter: 2400, taxSaved: 600, today: "2026-11-23", due: "2027-01-15" });
  assert.deepEqual(p.rent, { target: 1200, saved: 200, extra: 0, thisMonth: 1000 });
  assert.deepEqual(p.tax, { target: 2400, saved: 600, extra: 0, thisMonth: 900, monthsLeft: 2, due: "2027-01-15" }); // Nov and Dec
  // following the advice: start of December = 600 + 900 → the December advice is the rest, and the pot is full on time
  const dec = pots({ taxQuarter: 2400, taxSaved: 1500, today: "2026-12-05", due: "2027-01-15" });
  assert.equal(dec.tax.thisMonth, 900);
  assert.equal(pots({ taxQuarter: 2400, taxSaved: 2400, today: "2027-01-05", due: "2027-01-15" }).tax.thisMonth, 0);
  assert.equal(pots({ rent: "x", taxQuarter: NaN, today: "2026-11-23" }).rent.target, 0, "bad input reads as 0");
  const late = pots({ taxQuarter: 2400, today: "2027-01-05", due: "2027-01-15" });
  assert.equal(late.tax.thisMonth, 2400, "due this month: the whole remaining amount");
  const over = pots({ rent: 1000, rentSaved: 5000, taxQuarter: 100, taxSaved: 900, today: "2026-11-23", due: "2027-01-15" });
  assert.deepEqual([over.rent.thisMonth, over.tax.thisMonth, over.rent.saved, over.rent.extra], [0, 0, 1000, 4000], "a full pot needs nothing more; the extra is reported");
  assert.equal(pots({ today: "2026-11-23" }).tax.monthsLeft, 1);
  // the pots feed safe to spend
  const s = sts({ months: [{ month: "a", income: 4000 }], monthlyBills: 500, rentThisMonth: 1000, taxThisMonth: 900 });
  assert.deepEqual([s.rent, s.tax, s.safe], [1000, 900, 1600]);
  const noPots = sts({ months: [{ month: "a", income: 4000 }], monthlyBills: 500 });
  assert.equal(noPots.rent, 0);
  console.log("pot checks passed");
});
