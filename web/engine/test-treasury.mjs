// Checks for the Treasury rate request (node web/engine/test-treasury.mjs).
import assert from "node:assert/strict";
import { treasuryRequest, readTreasury, proofData, supported, SAMPLE, API } from "./treasury.js";
import { matchRate } from "./rateproof.js";

const q = treasuryRequest("EUR", "2026-10-31");
assert.ok(q.url.startsWith(API + "?"));
const u = new URL(q.url);
assert.equal(u.searchParams.get("filter"), "country_currency_desc:in:(Euro Zone-Euro),record_date:lte:2026-10-31");
assert.equal(u.searchParams.get("sort"), "-record_date,-effective_date");
assert.equal(u.searchParams.get("page[size]"), "1");
assert.ok(q.url.includes("Euro%20Zone-Euro") && !q.url.includes("+"), "spaces as %20");
assert.deepEqual(q.sent, { to: "api.fiscaldata.treasury.gov", currency: "Euro Zone-Euro", onOrBefore: "2026-10-31" });
assert.equal(treasuryRequest("XYZ", "2026-10-31"), null);
assert.equal(treasuryRequest("EUR", "31/10/2026"), null);
assert.ok(supported("MZN") && !supported("USD"));
// reading the answer: the code divides, 6 significant digits
let r = readTreasury({ data: [SAMPLE.MZN] }, "MZN", "2026-10-31");
assert.equal(r.ok, true); assert.equal(r.rate, 0.0156544); assert.equal(r.recordDate, "2026-09-30");
assert.equal(readTreasury({ data: [] }, "MZN", "2026-10-31").ok, false);
assert.equal(readTreasury({ data: [{ ...SAMPLE.MZN, exchange_rate: "abc" }] }, "MZN", "2026-10-31").ok, false);
assert.equal(readTreasury({ data: [SAMPLE.EUR] }, "MZN", "2026-10-31").ok, false, "another currency");
assert.equal(readTreasury({ data: [SAMPLE.MZN] }, "MZN", "2026-09-01").ok, false, "a rate after the asked date");
assert.equal(readTreasury(null, "MZN", "2026-10-31").ok, false);
// the saved answer proves the filled rate with the same matcher as screenshots
const fx = readTreasury({ data: [SAMPLE.EUR] }, "EUR", "2026-10-31");
assert.equal(matchRate({ currency: "EUR", base: "USD", rate: fx.rate, date: "2026-10-31" }, proofData(fx)).status, "found");
console.log("treasury rate checks passed");
