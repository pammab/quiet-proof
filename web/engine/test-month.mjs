// Checks for "Your month in 3 lines": the code's lines, their facts, and the re-wording check. Run: node web/engine/test-month.mjs
import assert from "node:assert/strict";
import { computeClaims } from "./proof.js";
import { monthSummary, summaryPrompt, checkLine, cleanLine } from "./month.js";

const st = (from, to) => ({ data: { period: { from, to } } });
const pay = (date, amount, payer, level = "cross-checked") => ({ date, amount, level, payer, client: payer, currency: "USD" });
const payments = [pay("2026-07-10", 3000, "Bloom"), pay("2026-08-10", 2000, "Bloom"), pay("2026-09-10", 2500, "Bloom"),
  pay("2026-10-05", 2400, "Bloom"), pay("2026-10-20", 1200, "Juniper"), pay("2026-10-25", 999, "Self", "self-reported"),
  pay("2026-11-05", 900, "Bloom")];
const res = computeClaims({ payments, statements: [st("2026-07-01", "2026-11-16")], months: 7 });
const s = monthSummary(res, payments, { today: "2026-11-23" });
assert.equal(s.month, "2026-10", "November is not finished yet");
assert.deepEqual(s.lines.map((l) => l.text), [
  "In October 2026 you received $3,600 in 2 deposits.",
  "Your largest client brought in 67% of it.",
  "That is $1,100 (44%) above your average of $2,500 for your 3 earlier months with statements.",
]);
for (const l of s.lines) assert.ok(checkLine(l.text, l), `the code's own line passes: ${l.text}`);
const [inc, cli, chg] = s.lines;
// valid friendly wordings pass
for (const [t, l] of [
  ["In October 2026 you got $3,600 in 2 deposits.", inc], ["You earned $3,600 in October 2026 from 2 deposits.", null],
  ["That's $1,100 (44%) more than your $2,500 average for your 3 earlier months with statements.", chg],
  ["LINE 3: That is $1,100 (44%) above your average of $2,500 for your 3 earlier months with statements.", chg],
  ["**Your largest client brought in 67% of it.**", cli],
]) if (l) assert.ok(checkLine(t, l), t);
// meaning changes are refused
for (const [t, l] of [
  ["In October 2026 you received $3,600 each in 2 deposits.", inc], ["In October 2026 you received at least $3,600 in 2 deposits.", inc],
  ["In October 2026 you received only $3,600 in 2 deposits.", inc], ["In October 2026 you received $3,600 in 3 deposits.", inc],
  ["Your largest client brought in less than 67% of it.", cli], ["Your largest client brought in 67% of the year.", cli],
  ["Your smallest client brought in 67% of it.", cli],
  ["That is $1,100 (44%) below your average of $2,500 for your 3 earlier months with statements.", chg],
  ["That is $1,100 (44%) short of your average of $2,500 for your 3 earlier months with statements.", chg],
  ["That is $1,100 (44%) above your best of $2,500 for your 3 earlier months with statements.", chg],
  ["That is $1,100 (44%) above your average of $2,500 for your 4 earlier months with statements.", chg],
]) assert.equal(checkLine(t, l), null, t);
const one = monthSummary(computeClaims({ payments: [pay("2026-10-05", 2400, "Bloom")], statements: [st("2026-10-01", "2026-10-31")] }), [pay("2026-10-05", 2400, "Bloom")], { today: "2026-11-23" });
assert.deepEqual(one.lines.map((l) => l.text), ["In October 2026 you received $2,400 in 1 deposit.", "All of it came from one client.", "It is your first month with bank statements, so there is nothing to compare it with yet."]);
assert.ok(checkLine("All of it came from a single client.", one.lines[1]));
for (const t of ["All of it came from more than one client.", "All of it came from one client, except a bit.", "All of it came from one client plus others."]) assert.equal(checkLine(t, one.lines[1]), null, t);
assert.equal(checkLine("It is your first month above average.", one.lines[2]), null);
// no income, deny words
const empty = monthSummary(computeClaims({ payments: [pay("2026-09-05", 2000, "Bloom")], statements: [st("2026-09-01", "2026-10-31")] }), [pay("2026-09-05", 2000, "Bloom")], { today: "2026-11-23" });
assert.equal(empty.lines[0].text, "In October 2026 no income was counted.");
assert.equal(checkLine("In October 2026 no income was verified by your bank.", empty.lines[0]), null);
// two clients never shown as 100%; tiny differences are "close"; odd percentages omitted
const two = [pay("2026-10-05", 5000, "Bloom"), pay("2026-10-06", 20, "Juniper")];
assert.equal(monthSummary(computeClaims({ payments: two, statements: [st("2026-10-01", "2026-10-31")] }), two).lines[1].text, "Your largest client brought in 99% of it.");
const near = [pay("2026-09-05", 2500, "A"), pay("2026-10-05", 2503, "A")];
assert.match(monthSummary(computeClaims({ payments: near, statements: [st("2026-09-01", "2026-10-31")] }), near).lines[2].text, /^That is close to your average of \$2,500/);
const tiny = [pay("2026-09-05", 0.4, "A"), pay("2026-10-05", 2000, "A")];
assert.equal(monthSummary(computeClaims({ payments: tiny, statements: [st("2026-09-01", "2026-10-31")] }), tiny).lines[2].text, "That is $2,000 above your average of $0 for your 1 earlier month with statements.");
assert.equal(cleanLine("2. - **Hello**"), "Hello");
assert.equal(cleanLine("LINE 1: In October"), "In October");
assert.equal(monthSummary({ ok: false }), null);
assert.match(summaryPrompt(s.lines), /LINE 3: That is/);
// a finished month only partly covered by statements is not summarised; joined cycles are fine
const cyc = [pay("2026-09-05", 3000, "A"), pay("2026-10-05", 900, "A")];
const partial = monthSummary(computeClaims({ payments: cyc, statements: [st("2026-09-01", "2026-10-20")] }), cyc, { today: "2026-11-23", statements: [st("2026-09-01", "2026-10-20")] });
assert.equal(partial.month, "2026-10");
assert.equal(partial.partialTo, "2026-10-20");
assert.ok(!partial.lines.some((l) => l.key === "change"), "a part-covered month is not compared");
const joined = [st("2026-09-01", "2026-10-20"), st("2026-10-21", "2026-11-20")];
const j = monthSummary(computeClaims({ payments: cyc, statements: joined }), cyc, { today: "2026-11-23", statements: joined });
assert.equal(j.month, "2026-10"); assert.equal(j.partialTo, null);
const withOld = [st("2026-01-01", "2026-01-31"), st("2026-07-01", "2026-10-20"), st("2026-10-21", "2026-11-20")];
const o = monthSummary(computeClaims({ payments: cyc, statements: withOld }), cyc, { today: "2026-11-23", statements: withOld });
assert.equal(o.month, "2026-10"); assert.equal(o.partialTo, null, "an older statement does not break the chain");
// words that change meaning, found in review, are refused
for (const [t, l] of [
  ["In October 2026 you received $3,600 from 2 clients.", inc], ["In October 2026 you received $3,600 in 2 months.", inc],
  ["In October 2026 you received $3,600 in 2 deposits, which is your average.", inc], ["In October 2026 you received $3,600 and paid 2 deposits.", inc],
  ["Your largest client brought in 67% of your average income.", cli], ["Your largest clients brought in 67% of it.", cli],
  ["You paid your largest client 67% of it.", cli], ["You paid all of it to one client.", one.lines[1]],
  ["It is your first month with no income, so there is nothing to compare it with yet.", one.lines[2]],
  ["In October 2026 you received no income.", empty.lines[0]],
]) assert.equal(checkLine(t, l), null, t);
assert.ok(checkLine("It is your first month with bank statements, so there's nothing to compare it with yet.", one.lines[2]));
// a comma after a fact is fine; a longer number is not
assert.ok(checkLine("In October 2026, no income was counted.", empty.lines[0]));
assert.ok(checkLine("In October 2026 you received $3,600, in 2 deposits.", inc));
assert.equal(checkLine("In October 2026 you received $3,600,000 in 2 deposits.", inc), null);
console.log("month summary checks passed");
