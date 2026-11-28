// Checks for inbox triage (node web/triage/test-triage.mjs).
import assert from "node:assert/strict";
import { splitMessages, codeLabel, triage, counts, triagePrompt, LABELS } from "./triage.js";

export const SAMPLE = [
  "Hi Ana, I found your portfolio and love your packaging work. Are you available for a new project in March? What are your rates?",
  "Hello! Just to let you know the payment for invoice INV-1056 was sent this morning.",
  "Hi Ana! Could you add a fifth label for our new tea? Also, can we tweak the colours on label 2?",
  "Congratulations, you are hired! Easy design job. Pay a small registration fee of $50 to start and contact us on Telegram.",
  "Thanks for the call yesterday, it was lovely to chat.",
].join("\n---\n");

const { messages, extra } = splitMessages(SAMPLE);
assert.equal(messages.length, 5); assert.equal(extra, 0);
assert.deepEqual(messages.map((m) => codeLabel(m)?.label ?? null), ["lead", "payment", "change", "scam", null]);
// negations do not count
assert.equal(codeLabel("We still haven't paid invoice 1042, sorry about that.")?.label, "payment", "not paid yet is still about payment");
assert.equal(codeLabel("We will not ask you to pay any fee. Are you available next week?")?.label, "lead");
for (const [m, k] of [
  ["Did you get my payment?", "payment"], ["Has the payment gone through yet?", "payment"], ["Your invoice is overdue?", "payment"],
  ["Ok no worries, could you add a footer?", "change"], ["I was not sure, but could you add a second page?", "change"],
  ["Can you also add a contact form?", "change"],
  ["Can you make it to the call at 3?", null], ["Could we move the call to Thursday?", null], ["We'd love a quick update.", null],
  ["Instead of a call, let's email.", null],
  ["Your portfolio is lovely, but we went with someone else.", null], ["I need some help with the files you sent.", null],
  ["Do you have availability next month?", "lead"],
  ["Can you send me the code for the website?", null], ["Could you share the login for the WordPress site?", null],
  ["Here is the brief: https://bit.ly/abc123", null], ["Log in here to claim your payment: https://bit.ly/abc123", "scam"],
  ["Please send us the 6-digit verification code we just texted you.", "scam"],
  ["We hired someone else for the logo. But are you available for the website?", "lead"],
  ["Can you send us your invoice?", "payment"], ["Here's the remittance.", "payment"],
  ["Are you available for a new project? Before we start, verify your account here: http://bit.ly/x", "scam"],
]) assert.equal(codeLabel(m)?.label ?? null, k, m);
assert.equal(codeLabel("We never ask you to pay a fee. Are you available next week?")?.label, "lead");
// the AI: kept only with a quote from that message; code's label (above all a scam sign) wins
// a checked AI scam label beats code's other labels; an AI quote needs the label's words
const lure = "Are you available for a new project in May? Please reply with your full bank details today.";
assert.equal(triage([lure], [{ index: 1, label: "scam", quote: "reply with your full bank details" }]).results[0].label, "scam");
assert.equal(triage(["Thanks for the call yesterday, it was lovely to chat."], [{ index: 1, label: "lead", quote: "it was lovely to chat" }]).results[0].label, "other");
assert.equal(triage(["Message one is here."], [{ index: 1, label: "weird", quote: "x" }]).dropped, 1);
assert.equal(splitMessages("First message is here.\n—\nSecond message is here.").messages.length, 2);
assert.equal(splitMessages("Thanks for the files, all good.\n-- \nSam, Bloom Studio").messages.length, 1, "a -- signature line is not a split");
const r = triage(messages, [
  { index: 1, label: "other", quote: "" },
  { index: 4, label: "lead", quote: "Easy design job" },
  { index: 5, label: "lead", quote: "Thanks for the call yesterday" },
  { index: 9, label: "payment", quote: "nothing" },
]);
assert.equal(r.results[3].label, "scam"); assert.equal(r.results[3].aiDisagrees, true);
assert.equal(r.results[4].label, "other", "a quote without the label's words is not used");
assert.equal(r.results[0].label, "lead"); assert.equal(r.results[0].by, "code");
assert.equal(r.dropped, 2, "only labels that could have changed the result count");
const r2 = triage(messages, [{ index: 5, label: "payment", quote: "the invoice was paid in full" }]);
assert.match(codeLabel(messages[3]).quote, /Telegram\.$/, "the scam quote is the whole sentence");
assert.equal(r2.results[4].label, "other", "a quote not in the message is not used"); assert.equal(r2.dropped, 1);
const r3 = triage(messages, [{ index: 5, label: "lead", quote: "Thanks for the call. yesterday it was" }]);
assert.equal(r3.results[4].label, "other", "a quote across two sentences is not used");
// reasons and next steps are code's
for (const x of r.results) { assert.ok(x.why && x.next); assert.equal(x.next, LABELS[x.label].next); }
assert.match(r.results[3].why, /scam/i);
assert.deepEqual(counts(r.results), [["scam", 1], ["payment", 1], ["change", 1], ["lead", 1], ["other", 1]]);
assert.match(triagePrompt(messages), /MESSAGE 5:/);
// limits
const many = splitMessages(Array.from({ length: 10 }, (_, i) => `Message number ${i} about the project.`).join("\n---\n"));
assert.equal(many.messages.length, 8); assert.equal(many.extra, 2);
console.log("triage checks passed");
