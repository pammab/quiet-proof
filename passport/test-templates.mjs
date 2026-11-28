// Checks for passport presets and the "how steady" claim. Run: node web/passport/test-templates.mjs
import assert from "node:assert/strict";
import { TEMPLATES, applyTemplate, byId } from "./templates.js";
import { DISCLOSURE, discloseClaim, claimText, computeClaims, stabilityBand } from "../engine/proof.js";
import { LINE_MODES } from "../engine/rentcard.js";

assert.deepEqual(TEMPLATES.map((t) => t.id), ["rent", "loan", "visa", "client"]);
for (const t of TEMPLATES) {
  assert.ok([3, 6, 12].includes(t.months), t.id);
  assert.deepEqual(Object.keys(t.modes).sort(), Object.keys(DISCLOSURE).sort(), `${t.id}: a mode for every claim`);
  for (const [k, m] of Object.entries(t.modes)) assert.ok(DISCLOSURE[k].includes(m), `${t.id}: ${k} ${m}`);
  for (const [l, m] of Object.entries(t.rcModes || {})) assert.ok(LINE_MODES[l].includes(m), `${t.id}: card ${l}`);
  assert.ok(Object.values(t.modes).some((m) => m !== "hide") || t.rentCard, `${t.id} shares something`);
}
assert.equal(byId("loan").months, 12);
assert.equal(byId("nope"), null);
const a = applyTemplate("visa"); a.modes.average = "exact";
assert.equal(byId("visa").modes.average, "yesno", "editing a copy never changes the template");
assert.equal(byId("client").modes.average, "hide", "new client: no income figures");

// how steady (coefficient of variation of monthly totals)
assert.equal(stabilityBand(0.1), "steady");
assert.equal(stabilityBand(0.2), "moderate");
assert.equal(stabilityBand(0.39), "moderate");
assert.equal(stabilityBand(0.4), "variable");
const st = (from, to) => ({ data: { period: { from, to } } });
const pay = (date, amount) => ({ date, amount, level: "cross-checked", payer: "A", currency: "USD" });
const steady = computeClaims({ payments: [pay("2026-01-10", 3000), pay("2026-02-10", 3100), pay("2026-03-10", 2900)], statements: [st("2026-01-01", "2026-03-31")] });
const s1 = discloseClaim("stability", steady.claims.stability, "range");
assert.equal(s1.band, "steady");
assert.match(claimText(s1).value, /^Steady/);
const yn = claimText(discloseClaim("stability", steady.claims.stability, "yesno"));
assert.deepEqual([yn.value, yn.answer], ["Yes", true]);
const bumpy = computeClaims({ payments: [pay("2026-01-10", 500), pay("2026-02-10", 6000), pay("2026-03-10", 900)], statements: [st("2026-01-01", "2026-03-31")] });
assert.equal(discloseClaim("stability", bumpy.claims.stability, "range").band, "variable");
assert.equal(discloseClaim("stability", bumpy.claims.stability, "yesno").answer, false);
const two = computeClaims({ payments: [pay("2026-01-10", 500), pay("2026-02-10", 500)], statements: [st("2026-01-01", "2026-02-28")] });
assert.equal(discloseClaim("stability", two.claims.stability, "range"), null, "fewer than 3 months: nothing to say about steadiness");
const none = computeClaims({ payments: [], statements: [st("2026-01-01", "2026-03-31")] });
assert.equal(discloseClaim("stability", none.claims.stability, "range"), null, "no income is not 'steady'");
assert.equal(discloseClaim("stability", none.claims.stability, "yesno"), null);
// unrounded comparison: 0.304 is NOT within 30%
assert.equal(discloseClaim("stability", { cv: 0.304, mean: 100, months: 6 }, "yesno").answer, false);
// work samples confirmed by a client (count only)
assert.deepEqual(discloseClaim("work", { pieces: 3, confirmed: 2 }, "exact"), { k: "work", mode: "exact", confirmed: 2, pieces: 3 });
assert.equal(discloseClaim("work", { pieces: 0, confirmed: 0 }, "exact"), null);
assert.equal(claimText({ k: "work", mode: "exact", confirmed: 2, pieces: 3 }).value, "2 of 3");
assert.equal(claimText({ k: "work", mode: "exact", confirmed: 4, pieces: 3 }), null, "more confirmed than samples is refused");
assert.equal(claimText({ k: "stability", mode: "range", band: "great", months: 3 }), null, "unknown band is not shown");
assert.equal(claimText({ k: "stability", mode: "yesno", limit: 10, answer: true, months: 3 }), null, "only the 30% wording exists");
console.log("passport template checks passed");
