// Checks for the job post helper (node web/engine/test-jobpost.mjs).
import assert from "node:assert/strict";
import { draftPost, checkPost, cleanNeeds, postPrompt } from "./jobpost.js";

const p = draftPost({ service: "annual", year: 2026, docs: 42, budget: 400, language: "Portuguese", deadline: "2027-03-01" });
assert.equal(cleanNeeds({ budget: 99999.6 }).budget, null, "rounded first, then over the cap");
assert.equal(cleanNeeds({ budget: 0.4 }).budget, null);
assert.equal(cleanNeeds({ deadline: "2027-02-30" }, "2026-11-23").deadline, null, "no impossible dates");
assert.equal(cleanNeeds({ deadline: "2026-01-01" }, "2026-11-23").deadline, null, "no past dates");
assert.equal(cleanNeeds({ deadline: "2027-03-01" }, "2026-11-23").deadline, "2027-03-01");
assert.match(p.title, /Accountant needed: preparing my annual tax return/);
assert.match(p.body, /tax year 2026/); assert.match(p.body, /About 42 documents/); assert.match(p.body, /up to \$400/);
assert.match(p.body, /Needed by March 1, 2027/); assert.match(p.body, /prefer to work in Portuguese/); assert.match(p.body, /PTIN/);
assert.deepEqual(cleanNeeds({ service: "x", year: 1900, docs: -1, budget: "abc", language: "Klingon", deadline: "soon" }), { service: "review", year: null, docs: null, budget: null, language: "English", deadline: null });
const plain = draftPost({});
assert.ok(!/\d/.test(plain.body.replace("CPA", "")), "no numbers unless the person typed them");
assert.ok(!/undefined|null/.test(plain.body));
// AI wording: kept only with the same numbers, nothing added
const ok = "Freelancer seeking a CPA or enrolled agent for preparing my annual tax return (tax year 2026). About 42 documents, organised by month, shared in a private review room. Budget: up to $400. Needed by March 1, 2027. Portuguese preferred. Please include your credential and PTIN.";
assert.equal(checkPost(ok, p), ok);
assert.equal(checkPost(ok.replace("$400", "$450"), p), null, "a changed budget is refused");
assert.equal(checkPost(ok + " Email me at ana@example.com", p), null, "no contact details");
assert.equal(checkPost(ok.replace("PTIN", "ID"), p), null);
assert.equal(checkPost("", p), null);
for (const bad of [ok.replace("March 1", "April 1"), ok.replace("tax year 2026", "tax year 2027").replace("2027.", "2026."), ok.replace("Portuguese", "Spanish"),
  ok.replace("preparing my annual tax return", "a review of my income and expense records"), ok.replace("up to $400", "$400 per hour"), ok.replace("$400", "400 euros"),
  ok + " Must have ten years of experience.", ok + " Message me on WhatsApp.", ok + " No EAs.", ok + " Ask for Ana.", ok.replace("Needed by March 1, 2027. ", ""),
  ok.split(". ").join(".\n") + "\nA\nB", ok.replace("up to $400", "$400 a month"), ok.replace("Portuguese preferred", "I would prefer English (Portuguese is fine too)"),
  ok.replace("a CPA or enrolled agent", "a CPA")]) assert.equal(checkPost(bad, p), null, bad);
assert.match(postPrompt(p), /add nothing/);
console.log("job post checks passed");
