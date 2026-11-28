// Checks for passports with deposits in several currencies: a user-typed rate table, originals kept, the rule recorded.
// Run: node web/engine/test-fx.mjs
import assert from "node:assert/strict";
import { computeClaims, amountIn } from "./proof.js";

const st = (from, to) => ({ data: { period: { from, to } } });
const pay = (date, amount, currency, payer) => ({ date, amount, currency, payer, client: payer, level: "cross-checked" });
const payments = [pay("2026-01-10", 2000, "USD", "Bloom"), pay("2026-01-20", 1000, "EUR", "Lumen"), pay("2026-02-10", 30000, "MZN", "Kanimambo")];
const statements = [st("2026-01-01", "2026-02-28")];

// without rates: a clear reason, nothing mixed
const none = computeClaims({ payments, statements });
assert.equal(none.ok, false);
assert.equal(none.needsRates, true);
assert.deepEqual(none.currencies, ["EUR", "MZN", "USD"]);
assert.match(none.reason, /EUR, MZN, USD/);
const part = computeClaims({ payments, statements, fx: { base: "USD", rates: { EUR: { rate: 1.08 } } } });
assert.equal(part.ok, false);
assert.match(part.reason, /rate to USD for MZN/);

// with rates: converted to the chosen currency, originals kept, the rule recorded
const fx = { base: "USD", rates: { EUR: { rate: 1.08, date: "2026-11-01", source: "my bank's rate" }, MZN: { rate: 0.0157, date: "2026-11-01", source: "central bank" } } };
const r = computeClaims({ payments, statements, fx });
assert.ok(r.ok);
assert.equal(r.claims.average.currency, "USD");
assert.deepEqual(r.series.map((s) => s.amount), [3080, 471]);           // 2000 + 1000 × 1.08; 30000 × 0.0157
assert.deepEqual(r.fx, { base: "USD", rates: [{ currency: "EUR", rate: 1.08, date: "2026-11-01", source: "my bank's rate" }, { currency: "MZN", rate: 0.0157, date: "2026-11-01", source: "central bank" }] });
assert.deepEqual(r.originals, { EUR: 1000, MZN: 30000, USD: 2000 });
assert.equal(amountIn(payments[1], r), 1080);
assert.equal(amountIn(payments[0], r), 2000);
// a base that is not among the deposits needs every rate
const eurBase = computeClaims({ payments: payments.slice(0, 2), statements, fx: { base: "EUR", rates: { USD: { rate: 0.92 } } } });
assert.ok(eurBase.ok);
assert.equal(eurBase.claims.average.currency, "EUR");
// one currency: no conversion, no rule
const one = computeClaims({ payments: [payments[0]], statements, fx });
assert.equal(one.fx, null);
assert.equal(one.claims.average.currency, "USD");
// bad rates are refused
assert.equal(computeClaims({ payments, statements, fx: { base: "USD", rates: { EUR: { rate: -1 }, MZN: { rate: 0.0157 } } } }).ok, false);
console.log("currency checks passed");
