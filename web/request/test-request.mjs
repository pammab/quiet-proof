// Checks for income requests: terms validation, the answer built from code-computed claims, matching a signed answer to
// the request, and that firestore.rules allows exactly the fields the code sends. Run: node web/request/test-request.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { termsRecord, checkTerms, buildAnswer, answerUpdate, declineUpdate, requestStamp, answersRequest, createIncomeRequest, sendAnswer } from "./requests.js";
import { computeClaims, claimText } from "../engine/proof.js";
import { signPassport, verifyFragment, newId } from "../passport/link.js";

// terms
const ok = termsRecord({ role: "landlord", minIncome: "4500", currency: "USD", months: 6, rent: "1500" });
assert.ok(ok.ok);
assert.deepEqual(ok.record, { role: "landlord", minIncome: 4500, currency: "USD", months: 6, rent: 1500, status: "open", answer: null, evidence: null, passport: null });
assert.equal(termsRecord({ role: "landlord", minIncome: 4500, currency: "USD", months: 6, rent: "" }).record.rent, null);
for (const bad of [{ role: "boss" }, { minIncome: 0 }, { minIncome: -5 }, { currency: "JPY" }, { months: 5 }, { rent: -1 }]) {
  assert.equal(termsRecord({ role: "lender", minIncome: 3000, currency: "EUR", months: 3, ...bad }).ok, false, JSON.stringify(bad));
}
assert.equal(checkTerms({ ...ok.record, minIncome: 4500.5 }), null, "terms read back must be whole amounts");
assert.equal(checkTerms({ ...ok.record, status: "hacked" }), null);
assert.equal(checkTerms({ ...ok.record, passport: "x".repeat(7000) }).passport, null);

// answer from code-computed claims (fictional deposits)
const st = (from, to) => ({ data: { period: { from, to } } });
const pay = (date, amount, level, payer) => ({ date, amount, level, payer, currency: "USD" });
const payments = [pay("2026-01-12", 2400, "cross-checked", "Bloom Studio"), pay("2026-02-14", 2400, "cross-checked", "Bloom Studio"),
  pay("2026-02-20", 950, "client-confirmed", "Juniper Lane"), pay("2026-03-03", 3000, "documented", "ORCHID CO")];
const t = ok.record;
const res = computeClaims({ payments, statements: [st("2026-01-01", "2026-03-31")], months: t.months, rent: t.rent });
const a = buildAnswer(res, t);
assert.ok(a.ok);
assert.equal(a.answer, false);                         // average 2,917 < 4,500
assert.equal(a.short, true);                           // 3 months of statements, 6 asked
assert.deepEqual(a.claims.map((c) => [c.k, c.mode]), [["average", "yesno"], ["rent", "yesno"]]);
assert.equal(claimText(a.claims[0]).label, "Average monthly income is at least $4,500");
assert.ok(!JSON.stringify(a.claims).includes("2917") && !JSON.stringify(a).includes("Bloom"), "yes/no answer carries no amount or name");
const ex = buildAnswer(res, t, { mode: "exact" });
assert.equal(ex.claims[0].mode, "exact");
assert.equal(ex.claims[0].value, 2917);
assert.equal(buildAnswer(res, { ...t, currency: "EUR" }).ok, false, "currency mismatch is refused");
assert.equal(buildAnswer({ ok: false, reason: "no statements" }, t).ok, false);
assert.deepEqual(Object.keys(answerUpdate(a, "v1.x")), ["status", "answer", "evidence", "passport"]);
assert.deepEqual(Object.keys(a.evidence), ["statements", "payments", "crossChecked", "clientConfirmed", "documented"]);

// a signed answer matches only its own request
const id = "abcdefghijklmnopqrstuv";
const { fragment } = await signPassport({ v: 1, id: newId(), iat: "2026-11-23", exp: "2026-12-23", name: null, revocable: false,
  period: a.period, claims: a.claims, evidence: a.evidence, request: requestStamp(id, t) });
const v = await verifyFragment(fragment);
assert.ok(v.ok && answersRequest(v.passport, id, t));
assert.equal(answersRequest(v.passport, "zzzzzzzzzzzzzzzzzzzzzz", t), false, "another request id");
assert.equal(answersRequest(v.passport, id, { ...t, minIncome: 3000 }), false, "different terms");
assert.equal(answersRequest({ ...v.passport, request: undefined }, id, t), false);

// cloud calls send exactly what the rules allow (a fake store records the writes)
const writes = [];
const fake = { SERVER_TIME: "__t__", uid: async () => "u1", setMany: async (w) => writes.push(...w), update: async (c, i, d) => writes.push([c, i, d]) };
const made = await createIncomeRequest(fake, { role: "client", minIncome: 3000, currency: "GBP", months: 12, rent: "" });
assert.match(made.id, /^[A-Za-z0-9_-]{20,40}$/);
await sendAnswer(fake, made.id, answerUpdate(a, fragment));
await sendAnswer(fake, made.id, declineUpdate());
const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
const block = rules.slice(rules.indexOf("match /incomeRequests/{id}"), rules.indexOf("match /{document=**}"));
const listIn = (after) => { const m = block.slice(block.indexOf(after)).match(/hasOnly\(\[([^\]]*)\]\)/); return m[1].split(",").map((s) => s.trim().replace(/'/g, "")).sort(); };
assert.deepEqual(Object.keys(writes[0][2]).sort(), listIn("allow create"), "create fields = rules");
assert.deepEqual(Object.keys(writes[1][2]).sort(), listIn("allow update"), "answer fields = rules");
assert.deepEqual(Object.keys(writes[1][2].evidence).sort(), listIn("evidence.keys()"), "evidence fields = rules");
assert.ok(Object.keys(writes[2][2]).every((k) => listIn("allow update").includes(k)), "decline fields within the rules");
console.log("income request checks passed");
