// Checks for the proof strength score, its parts, the next best actions and their exact gains, and the AI-wording check.
// Run: node web/engine/test-strength.mjs
import assert from "node:assert/strict";
import { computeClaims } from "./proof.js";
import { points, proofStrength, band, checkTip, scoreWindow, WINDOW } from "./strength.js";

// parts
assert.deepEqual(points({ covered: 6, payments: 10, matched: 10, clientsConfirmed: 2, top1: 0.4 }), { months: 30, checked: 30, confirmed: 20, diversity: 20, total: 100 });
assert.deepEqual(points({ covered: 0, payments: 0, matched: 0, clientsConfirmed: 0, top1: 0 }), { months: 0, checked: 0, confirmed: 0, diversity: 0, total: 0 });
assert.equal(points({ covered: 9, payments: 1, matched: 0, clientsConfirmed: 0, top1: 1 }).months, 30, "capped at the window");
assert.equal(points({ covered: 3, payments: 3, matched: 1, clientsConfirmed: 1, top1: 0.75 }).diversity, 10);
assert.equal(points({ covered: 3, payments: 3, matched: 1, clientsConfirmed: 1, top1: 1 }).diversity, 0);
assert.deepEqual([band(75), band(74), band(50), band(49)], ["Strong", "Good", "Good", "Building"]);
// the window = the last 6 COMPLETED calendar months
assert.deepEqual(scoreWindow("2026-05-03"), ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04"]);

// a fictional freelancer, today 2026-05-10: Jan–Feb and Apr covered (March missing), one deposit only documented
const st = (from, to) => ({ data: { period: { from, to } } });
const pay = (date, amount, level, payer, extra = {}) => ({ date, amount, level, payer, currency: "USD", ...extra });
const payments = [
  pay("2026-01-12", 2400, "cross-checked", "Bloom Studio", { client: "Bloom Studio" }), pay("2026-01-20", 1000, "documented", "NORTHWIND LTD WIRE"),
  pay("2026-02-14", 2400, "cross-checked", "Bloom Studio", { client: "Bloom Studio" }), pay("2026-04-03", 950, "client-confirmed", "Juniper Lane", { client: "Juniper Lane" }),
  pay("2026-04-09", 5000, "self-reported", "Big Invoice"),
  pay("2026-03-05", 7000, "documented", "IN A MONTH WITHOUT STATEMENTS"), // not counted, so never offered
];
const res = computeClaims({ payments, statements: [st("2026-01-01", "2026-02-28"), st("2026-04-01", "2026-04-30")], months: WINDOW });
const s = proofStrength(res, payments, { today: "2026-05-10" });
// months 3×5 = 15; matched 3 of 4 → 23; 1 client confirmed → 10; largest client 4800/6750 = 71% → round(20 × 0.29/0.5) = 12
assert.deepEqual(s.parts.map((p) => p.points), [15, 23, 10, 12]);
assert.equal(s.total, 60);
assert.equal(s.band, "Good");
assert.equal(s.parts[0].detail, "3 of 6 (November 2025 – April 2026)");
assert.deepEqual(s.actions.map((a) => `${a.text} +${a.gain}`), [
  "Ask another client to confirm a payment with a link +10",
  "Add the invoice for the $1,000 deposit from NORTHWIND LTD WIRE on 2026-01-20 +7",
  "Add the bank statement for March 2026 (2 more months missing) +5",   // most recent missing month first; one step only
]);
// the code's own sentence and the sample wording pass for every step, including a month step with a count
for (const a of s.actions) {
  assert.ok(checkTip(a.text + ".", a), a.text);
  assert.ok(checkTip(`Quick win: ${a.text[0].toLowerCase()}${a.text.slice(1)}.`, a), a.text);
}
// every part uses the same months: deposits outside the score window are not counted
const wide = computeClaims({ payments: [...payments, pay("2025-09-10", 9000, "cross-checked", "Old Client", { client: "Old Client" })],
  statements: [st("2025-09-01", "2025-09-30"), st("2026-01-01", "2026-02-28"), st("2026-04-01", "2026-04-30")], months: 24 });
const ws = proofStrength(wide, [...payments, pay("2025-09-10", 9000, "cross-checked", "Old Client", { client: "Old Client" })], { today: "2026-05-10" });
assert.deepEqual(ws.parts.map((p) => p.points), [15, 23, 10, 12], "September 2025 is outside the window: same score as before");
// statements that ended long ago score few months and the step asks for the most recent month
const old = proofStrength(res, payments, { today: "2026-11-23" });
assert.equal(old.parts[0].points, 0);
assert.match(old.actions.find((a) => a.key.startsWith("month:")).text, /^Add the bank statement for October 2026 \(5 more months missing\)$/);
assert.equal(proofStrength({ ok: false }, [], { today: "2026-05-10" }), null);
assert.equal(proofStrength(res, payments, {}), null, "today is required");

// AI wording: kept only when every fact survives and nothing is added
const inv = s.actions[1], month = s.actions[2], ask = s.actions[0];
assert.ok(checkTip("Quick win: add the invoice for the $1,000 deposit from NORTHWIND LTD WIRE on 2026-01-20.", inv));
assert.ok(checkTip("Add your invoice for the $1,000 NORTHWIND LTD WIRE deposit from 2026-01-20.", inv), "a valid reword");
assert.ok(checkTip("Quick win: upload your bank statement for March 2026.", month));
assert.ok(checkTip("Ask another client to confirm one payment through a link.", ask));
for (const [bad, act, why] of [
  ["Add the invoice for the $1,500 deposit from NORTHWIND LTD WIRE on 2026-01-20.", inv, "changed amount"],
  ["Add the invoice for the €1,000 deposit from NORTHWIND LTD WIRE on 2026-01-20.", inv, "changed currency"],
  ["Add the invoice for the deposit from NORTHWIND LTD WIRE on 2026-01-20.", inv, "dropped amount"],
  ["Add the invoice for the $1,000 deposit on 2026-01-20.", inv, "dropped name"],
  ["Add the invoice for the $1,000 deposit from NORTHWIND LTD WIRE on 2026-20-01.", inv, "scrambled date"],
  ["Add the invoice for the $1,000 deposit from NORTHWIND LTD WIRE on 2026-01-20 and gain 7 points.", inv, "added number"],
  ["Add the invoice for the $1,000 deposit from Bloom Studio, not NORTHWIND LTD WIRE, on 2026-01-20.", inv, "added name / negation"],
  ["Add the bank statement for May 2026.", month, "changed month"],
  ["Add the bank statement for March 2026 to get verified by the bank.", month, "verification claim"],
  ["Don't ask clients to confirm anything with a link.", ask, "negation"],
  ["", inv, "empty"],
  ["Delete the bank statement for March 2026 (2 more months missing).", month, "reversed verb"],
  ["Skip the bank statement for March 2026 (2 more months missing).", month, "skip"],
  ["Remove the invoice for the $1,000 deposit from NORTHWIND LTD WIRE on 2026-01-20.", inv, "remove"],
  ["Stop asking a client to confirm a payment with a link.", ask, "stop"],
  ["Ask a client to send a payment link to confirm.", ask, "send"],
  ["Add the invoice for the $1,000 deposit from NORTHWIND LTD WIRE on 2026-01-20 to prove your income to landlords.", inv, "prove/landlord"],
  ["Bloom: add the invoice for the $1,000 deposit from NORTHWIND LTD WIRE on 2026-01-20.", inv, "added name as first word"],
]) assert.equal(checkTip(bad, act), null, why);
// Deposits counted by the user's own choice never raise the score: not matched, not confirmed, and the client spread
// is the lower of with and without them
{
  const chosen = (date, amount, payer) => pay(date, amount, "self-reported", payer, { userChosen: true });
  const statements = [st("2026-01-01", "2026-02-28"), st("2026-04-01", "2026-04-30")];
  const base = proofStrength(res, payments, { today: "2026-05-10" });
  for (const extra of [[chosen("2026-02-20", 3000, "NEW PAYER A")], [chosen("2026-04-20", 400, "TRANSFER FROM SAVINGS"), chosen("2026-01-25", 800, "REFUND X")]]) {
    const all = [...payments, ...extra];
    const r2 = computeClaims({ payments: all, statements, months: WINDOW });
    assert.ok(r2.evidence.userChosen === extra.length && r2.claims.average.value > res.claims.average.value, "counted in income");
    const s2 = proofStrength(r2, all, { today: "2026-05-10" });
    s2.parts.forEach((p, i) => assert.ok(p.points <= base.parts[i].points, `${p.key} not raised`));
    assert.ok(s2.total <= base.total);
    assert.equal(s2.parts[1].detail, `3 of ${4 + extra.length} deposits`, "counted, not matched");
    assert.ok(!s2.actions.some((a) => /NEW PAYER|SAVINGS|REFUND/.test(a.text)), "no invoice step for a chosen deposit");
  }
  // only chosen deposits: no spread to score, nothing matched
  const only = [chosen("2026-01-10", 2000, "A"), chosen("2026-02-10", 2000, "B")];
  const s3 = proofStrength(computeClaims({ payments: only, statements, months: WINDOW }), only, { today: "2026-05-10" });
  assert.deepEqual(s3.parts.map((p) => p.points), [15, 0, 0, 0]);
}
console.log("proof strength checks passed");
