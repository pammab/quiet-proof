// Checks for rate proofs (node web/engine/test-rateproof.mjs).
import assert from "node:assert/strict";
import { matchRate, matchText, checkRows, namesCurrency, sameRate, PROMPT, REFERENCES } from "./rateproof.js";

const rows = [
  { currency: "Euro Zone-Euro", value: 0.926, date: "2026-09-30" },
  { currency: "Mozambique-Metical", value: 63.88, date: "2026-09-30" },
  { currency: "China-Renminbi", value: 7.12, date: "2026-09-30" },
  { currency: "China-Hong Kong Dollar", value: 7.78, date: "2026-09-30" },
  { currency: "Egypt-Pound", value: 48.6, date: "2026-09-30" },
  { currency: "Pakistan-Rupee", value: 281, date: "2026-09-30" },
];
const proof = { against: "U.S. dollar", direction: "per-against", rows };
// names: whole words, country-qualified, never another country's currency
assert.ok(namesCurrency("Mozambique-Metical", "MZN"));
assert.ok(namesCurrency("EUR", "EUR"));
assert.ok(!namesCurrency("Europe", "EUR"));
assert.ok(!namesCurrency("Egypt-Pound", "GBP"));
assert.ok(!namesCurrency("Pakistan-Rupee", "INR"));
assert.ok(!namesCurrency("China-Hong Kong Dollar", "CNY"));
assert.ok(namesCurrency("United Kingdom-Pound", "GBP"));
assert.ok(namesCurrency("U.S. dollar", "USD"));
// digits: within 0.1%, or the expected value rounded to the typed decimals (3+ significant digits)
assert.ok(sameRate(1.08, 1 / 0.926));      // 1.07991 → 1.08
assert.ok(sameRate(0.01565, 1 / 63.88));   // 0.0156544 → 0.01565
assert.ok(!sameRate(1.1, 1 / 0.926), "two digits are too loose");
assert.ok(!sameRate(1.085, 1 / 0.926), "0.47% off");
// found (the table is units per 1 USD: the rate is 1 ÷ value)
let m = matchRate({ currency: "MZN", base: "USD", rate: 0.01565, date: "2026-10-01" }, proof);
assert.equal(m.status, "found"); assert.equal(m.row.value, 63.88);
m = matchRate({ currency: "EUR", base: "USD", rate: 1.08 }, proof);
assert.equal(m.status, "found");
assert.match(matchText(m, { currency: "EUR", base: "USD" }), /0\.926 EUR per 1 USD, 2026-09-30/);
// the base must be the table's currency: a USD table never proves a EUR-based rate
m = matchRate({ currency: "MZN", base: "EUR", rate: 1 / 63.88 }, proof);
assert.equal(m.status, "other-base");
assert.match(matchText(m, { currency: "MZN", base: "EUR" }), /does not show rates against EUR \(it is quoted against U\.S\. dollar\)/);
assert.equal(matchRate({ currency: "EUR", base: "USD", rate: 1.08 }, { against: null, rows }).status, "other-base");
// the table's number typed as the rate
m = matchRate({ currency: "MZN", base: "USD", rate: 63.88 }, proof);
assert.equal(m.status, "typed-as-printed"); assert.equal(m.suggested, 0.0156544);
assert.match(matchText(m, { currency: "MZN", base: "USD" }), /1 ÷ 63\.88 = 0\.0156544 USD/);
// rate date far from the row date
m = matchRate({ currency: "EUR", base: "USD", rate: 1.08, date: "2026-03-31" }, proof);
assert.equal(m.status, "date-mismatch");
assert.equal(matchRate({ currency: "EUR", base: "USD", rate: 1.08, date: "2026-11-15" }, proof).status, "found");
// wrong rate / other currency / nothing to read
m = matchRate({ currency: "EUR", base: "USD", rate: 1.2 }, proof);
assert.equal(m.status, "not-found");
assert.match(matchText(m, { currency: "EUR", base: "USD" }), /not found.*0\.926/);
assert.equal(matchRate({ currency: "CNY", base: "USD", rate: 1 / 7.78 }, proof).status, "not-found", "Hong Kong dollar is not CNY");
assert.equal(matchRate({ currency: "GBP", base: "USD", rate: 1 / 48.6 }, proof).status, "not-found", "Egypt pound is not GBP");
assert.equal(matchRate({ currency: "EUR", base: "USD", rate: 1.08 }, { against: "U.S. dollar", rows: [] }).status, "no-rows");
// a bank page "1 EUR = 1.08 USD": read as printed, the correct 1.08 is found and nothing offers 1 ÷ it
const bank = { against: "USD", direction: "per-row", rows: [{ currency: "EUR", value: 1.08, date: "2026-09-30" }] };
m = matchRate({ currency: "EUR", base: "USD", rate: 1.08 }, bank);
assert.equal(m.status, "found"); assert.equal(m.direction, "same");
assert.match(matchText(m, { currency: "EUR", base: "USD" }), /1 EUR = 1\.08 USD/);
assert.equal(matchRate({ currency: "EUR", base: "USD", rate: 0.925926 }, bank).status, "not-found");
// direction not printed: never "found", never a "Use" offer
m = matchRate({ currency: "EUR", base: "USD", rate: 1.08 }, { ...bank, direction: null });
assert.equal(m.status, "direction-unclear"); assert.equal(m.suggested, undefined);
assert.match(matchText(m, { currency: "EUR", base: "USD" }), /not whether that is per 1 EUR or per 1 USD/);
assert.ok(checkRows({ against: "USD", direction: "sideways", rows: [] }).length);
// transcription checks
assert.deepEqual(checkRows({ against: "U.S. dollar", rows, source: "Example" }), []);
assert.deepEqual(checkRows({ against: null, rows: [], source: null }), []);
assert.ok(checkRows({ rows: [{ currency: "EUR", value: "1.08" }] }).length);
assert.ok(checkRows({ rows: [{ currency: "EUR", value: -1 }] }).length);
assert.ok(checkRows({}).length);
assert.match(PROMPT, /Do not convert or calculate/);
assert.match(PROMPT, /quoted against/);
assert.ok(REFERENCES.every((r) => r.url.startsWith("https://")));
console.log("rate proof checks passed");
