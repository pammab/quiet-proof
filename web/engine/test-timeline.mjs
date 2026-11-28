// Checks for the monthly income timeline (low months, average, insight sentence and its facts) and the axis ticks.
// Run: node web/engine/test-timeline.mjs
import assert from "node:assert/strict";
import { computeClaims } from "./proof.js";
import { timeline, niceTicks, shortMonth } from "./timeline.js";
import { checkInsight } from "./timeline.js";

assert.deepEqual(niceTicks(3449), { max: 4000, ticks: [0, 1000, 2000, 3000, 4000] });
assert.deepEqual(niceTicks(950), { max: 1000, ticks: [0, 250, 500, 750, 1000] });
assert.deepEqual(niceTicks(0).ticks.length, 5);
assert.equal(shortMonth("2026-05"), "May 26");

const st = (from, to) => ({ data: { period: { from, to } } });
const pay = (date, amount) => ({ date, amount, level: "cross-checked", payer: "A", currency: "USD" });
const res = computeClaims({ payments: [pay("2026-01-10", 3000), pay("2026-02-10", 3200), pay("2026-04-10", 1000), pay("2026-05-10", 3400)],
  statements: [st("2026-01-01", "2026-05-31")], months: 12 });
const t = timeline(res);
assert.deepEqual(t.months.map((m) => [m.month, m.amount, m.low]), [["2026-01", 3000, false], ["2026-02", 3200, false], ["2026-03", 0, true], ["2026-04", 1000, true], ["2026-05", 3400, false]]);
assert.equal(t.average, 2120);
assert.equal(t.lowCount, 2);
assert.equal(t.insight.text, "2 of 5 months were below 75% of your $2,120 average; the lowest was March 2026 at $0.");
assert.deepEqual(t.insight.facts, ["2", "5", "75%", "$2,120", "March 2026", "$0"]);
const steady = timeline(computeClaims({ payments: [pay("2026-01-10", 3000), pay("2026-02-10", 3100)], statements: [st("2026-01-01", "2026-02-28")] }));
assert.equal(steady.insight.text, "None of the 2 months was below 75% of your $3,050 average; the highest was February 2026 at $3,100.");
// one big month above the average is not described as "within" anything
const outlier = timeline(computeClaims({ payments: [...Array(10)].map((_, i) => pay(`2025-${String(i + 1).padStart(2, "0")}-10`, 1000)).concat([pay("2025-11-10", 2000)]),
  statements: [st("2025-01-01", "2025-11-30")], months: 12 }));
assert.equal(outlier.insight.text, "None of the 11 months was below 75% of your $1,091 average; the highest was November 2025 at $2,000.");
const one = timeline(computeClaims({ payments: [pay("2026-01-10", 3000)], statements: [st("2026-01-01", "2026-01-31")] }));
assert.equal(one.insight.text, "Only one month so far: $3,000 in January 2026.");
const oneLow = timeline(computeClaims({ payments: [pay("2026-01-10", 3000), pay("2026-02-10", 1000)], statements: [st("2026-01-01", "2026-02-28")] }));
assert.match(oneLow.insight.text, /^1 of 2 months was below/);
const none = timeline(computeClaims({ payments: [], statements: [st("2026-01-01", "2026-02-28")] }));
assert.equal(none.insight.text, "No income was counted in these 2 months.");
assert.ok(none.months.every((m) => !m.low), "no average, no 'low' months");
assert.equal(timeline({ ok: false }), null);

// the on-device re-wording must keep every fact and add nothing
const ins = t.insight;
assert.ok(checkInsight("Quick look: 2 of 5 months were below 75% of your $2,120 average; the lowest was March 2026 at $0.", ins));
assert.ok(checkInsight(t.insight.text, ins), "the code's own sentence passes");
assert.ok(checkInsight(steady.insight.text, steady.insight));
for (const [bad, why] of [
  ["2 of 5 months were below 75% of your $2,120 average; the lowest was April 2026 at $0.", "changed month"],
  ["3 of 5 months were below 75% of your $2,120 average; the lowest was March 2026 at $0.", "changed count"],
  ["2 of 5 months were below 75% of your $2,120 average; the lowest was March 2026 at $0, so apply for a loan.", "added advice"],
  ["5 of 2 months were below 75% of your $2,120 average; the lowest was March 2026 at $0.", "swapped numbers"],
  ["2 of 5 months were above 75% of your $2,120 average; the highest was March 2026 at $0.", "reversed direction"],
  ["Some of 5 months were below 75% of your $2,120 average; the lowest was March 2026 at $0.", "dropped count (2 inside $2,120)"],
]) assert.equal(checkInsight(bad, ins), null, why);
// the "no low month" sentence keeps its meaning too
for (const bad of ["every month was below 75% of your $3,050 average; the highest was February 2026 at $3,100.",
  "Most of the 2 months were below 75% of your $3,050 average; the highest was February 2026 at $3,100.",
  "One of the 2 months was below 75% of your $3,050 average; the highest was February 2026 at $3,100.",
  "None of the 2 months was well below 75% of your $3,050 average; the highest was February 2026 at $3,100."]) assert.equal(checkInsight(bad, steady.insight), null, bad);
assert.ok(checkInsight("Quick look: none of the 2 months was below 75% of your $3,050 average; the highest was February 2026 at $3,100.", steady.insight));
assert.equal(checkInsight("2 of 5 months were well below 75% of your $2,120 average; the lowest was March 2026 at $0.", ins), null, "soft words");
assert.equal(checkInsight("Only 2 of 5 months were below 75% of your $2,120 average; the lowest was March 2026 at $0.", ins), null, "only");
assert.equal(checkInsight("A strong first month: $3,000 in January 2026.", one.insight), null, "praise added to one month");
assert.ok(checkInsight(one.insight.text, one.insight));
const nov = timeline(computeClaims({ payments: [pay("2026-10-10", 3000), pay("2026-11-10", 3100)], statements: [st("2026-10-01", "2026-11-30")] }));
assert.equal(checkInsight("both of the 2 months were below 75% of your $3,050 average; the highest was November 2026 at $3,100.", nov.insight), null, "'no' must not match 'November'");
assert.equal(checkInsight("two of the 2 months were below 75% of your $3,050 average; the highest was November 2026 at $3,100.", nov.insight), null);
assert.ok(checkInsight(nov.insight.text, nov.insight));
console.log("timeline checks passed");
