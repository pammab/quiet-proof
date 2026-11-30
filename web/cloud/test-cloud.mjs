// Checks for cloud payloads (pure code). Run: node web/cloud/test-cloud.mjs
import assert from "node:assert/strict";
import { coverLetterPayload, redactedText, caseStudyPayload, unexpectedNumbers, HIDDEN, buildCloudPrompt, evidenceSentence, INSTRUCTIONS, claimsBlock } from "./payloads.js";

{
  const p = coverLetterPayload({ name: "Ana R.", period: { from: "2026-01", to: "2026-06", months: 6 },
    shown: [{ label: "Average monthly income is at least $3,000", value: "Yes" }, null], evidence: { statements: 2, payments: 5, crossChecked: 3, clientConfirmed: 1, documented: 1, secret: "x" } });
  assert.deepEqual(p.claims, [{ claim: "Average monthly income is at least $3,000", value: "Yes" }]);
  assert.equal(p.evidence.crossChecked, 3);
  assert.doesNotMatch(JSON.stringify(p), /secret|payer|BLOOM/);
  assert.equal(coverLetterPayload({ shown: [] }).applicant, null);
  assert.equal(coverLetterPayload({ period: { months: -2 } }).period.months, 0);
}
{
  const w = (text, x, y) => ({ text, x, y, w: 40, h: 20 });
  const words = [w("Studio", 60, 10), w("Bloom", 10, 10), w("refresh", 110, 10), w("maya@x.example", 10, 60), w("(555)", 70, 60), w("Logo", 10, 110)];
  assert.equal(redactedText(words, [0, 1, 3, 4]), `${HIDDEN} refresh\n${HIDDEN}\nLogo`);
  assert.equal(redactedText(words, []), "Bloom Studio refresh\nmaya@x.example (555)\nLogo");
}
{
  const p = caseStudyPayload({ role: "Freelance brand designer", workTitle: "x".repeat(200), clientConfirmed: 1, visibleText: "a", note: "" });
  assert.equal(p.workTitle.length, 80); assert.equal(p.clientConfirmed, true); assert.equal(p.note, null);
}
{
  const payload = { claims: [{ claim: "Average monthly income is at least $3,000", value: "Yes" }], period: { from: "2026-01" } };
  assert.deepEqual(unexpectedNumbers("I earn at least $3,000 a month since 2026-01.", payload), []);
  assert.deepEqual(unexpectedNumbers("I earn $4,500 a month for 6 months.", payload), ["4500", "6"]);
  assert.deepEqual(unexpectedNumbers("About 60% from one client, 3.2× the rent.", { claims: [{ value: "45% – 70%" }, { value: "3×" }] }), ["60", "3.2"]);
}
{
  assert.equal(buildCloudPrompt("Do it.", { a: 1 }), 'Do it.\n\nDATA (approved by the user):\n{"a":1}');
  assert.doesNotMatch(evidenceSentence({ crossChecked: 0, documentedOnly: 2 }), /cross-checked/);
  assert.match(evidenceSentence({ crossChecked: 1 }), /1 deposit was cross-checked/);
  assert.match(evidenceSentence({ crossChecked: 1, userChosen: 2 }), /2 were counted by the applicant's own choice \(not from an invoice match\)/);
  assert.doesNotMatch(evidenceSentence({ crossChecked: 1 }), /own choice/);
  assert.equal(coverLetterPayload({ shown: [], evidence: { userChosen: 1 } }).evidence.userChosen, 1);
  assert.equal(coverLetterPayload({ shown: [], evidence: {} }).evidence.userChosen, 0);
  assert.doesNotMatch(INSTRUCTIONS["cover-letter"]({ evidence: {} }), /cross-checked/);
  assert.equal(claimsBlock({ claims: [{ claim: "Average", value: "Yes" }], period: { from: "2026-01", to: "2026-06" } }), "From my income passport (2026-01 to 2026-06):\n- Average: Yes");
}
console.log("cloud payload checks passed");
