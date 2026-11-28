// Checks for the accountant marketplace preview (node web/views/test-marketplace.mjs).
import assert from "node:assert/strict";
import { PROFILES, filterProfiles, priceSummary, FEE_PCT } from "./marketplace.js";

assert.ok(PROFILES.every((p) => /\(sample\)$/.test(p.name)), "every profile says it is a sample");
assert.equal(filterProfiles(PROFILES).length, PROFILES.length);
assert.deepEqual(filterProfiles(PROFILES, { language: "Chinese" }).map((p) => p.id), ["p4"]);
assert.deepEqual(filterProfiles(PROFILES, { maxRate: 90, credential: "EA" }).map((p) => p.id), ["p2"]);
assert.deepEqual(filterProfiles(PROFILES, { minRating: 4.8, specialty: "Foreign income" }).map((p) => p.id), ["p3", "p5"]);
assert.equal(filterProfiles(PROFILES, { maxRate: 10 }).length, 0);
assert.equal(filterProfiles(PROFILES, { maxRate: Infinity }).length, PROFILES.length, "an empty rate box means no limit");
assert.equal(FEE_PCT, 10);
assert.deepEqual(priceSummary(160), { price: 160, fee: 16, toAccountant: 144 });
assert.deepEqual(priceSummary(65), { price: 65, fee: 6.5, toAccountant: 58.5 });
console.log("marketplace preview checks passed");
