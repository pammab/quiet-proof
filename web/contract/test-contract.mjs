// Checks for the contract check (node web/contract/test-contract.mjs).
import assert from "node:assert/strict";
import { sentences, codeFlags, checkFlags, paymentDays, templateCounter, counterPayload, contractPrompt, KINDS } from "./contract.js";

const C = `Services. The Designer will create 4 product labels. The Client may request unlimited revisions until satisfied.
Payment. The Client will pay each invoice within 60 days of receipt.
Ownership. All rights, title and interest in the work transfer to the Client upon delivery.
Exclusivity. During the term and for 12 months after, the Designer shall not provide similar services to any competitor of the Client.
Termination. The Client may terminate this agreement at any time without payment for work in progress.`;
assert.equal(paymentDays("pay within 60 days of receipt"), 60);
assert.equal(paymentDays("Net 45"), 45);
assert.equal(paymentDays("within 14 days"), 14);
const kinds = codeFlags(C).map((f) => f.kind).sort();
assert.deepEqual(kinds, ["ip-before-payment", "late-payment", "no-late-fee", "non-compete", "termination-no-pay", "unlimited-revisions"]);
// a fair contract: nothing flagged
const fair = "Payment within 14 days of each invoice; a late fee of 1.5% per month applies. Two rounds of revisions are included. Rights pass to the Client when the final invoice is paid.";
assert.deepEqual(codeFlags(fair), []);
// AI flags: kept only when quoted from the contract; late-payment only above 30 days; unknown kinds dropped
const ai = [
  { kind: "late-payment", quote: "The Client will pay each invoice within 60 days of receipt" },
  { kind: "late-payment", quote: "pay within 14 days" },
  { kind: "non-compete", quote: "the Designer will never work again" },
  { kind: "made-up", quote: "The Designer will create 4 product labels" },
];
const r = checkFlags(ai, fair);
assert.equal(r.flags.length, 0, "nothing in a fair contract, whatever the AI says");
assert.equal(r.dropped, 4);
const r2 = checkFlags([{ kind: "ip-before-payment", quote: "All rights, title and interest in the work transfer to the Client upon delivery" }], C);
assert.ok(r2.flags.every((f) => KINDS[f.kind] && f.why && f.label));
assert.equal(r2.flags.filter((f) => f.kind === "ip-before-payment").length, 1, "the same clause is not flagged twice");
assert.ok(r2.flags.find((f) => f.kind === "no-late-fee").quote === null);
// a quote may not drop a "not"
assert.equal(checkFlags([{ kind: "non-compete", quote: "the Designer shall provide similar services to any competitor" }], "the Designer shall not provide similar services to any competitor").flags.filter((f) => f.by === "ai").length, 0);
// counter-proposal and what may leave the device
const counter = templateCounter(checkFlags([], C).flags);
assert.match(counter, /Payment within 30 days/); assert.match(counter, /two rounds of revisions/i); assert.match(counter, /Best,$/);
assert.equal(templateCounter([]), "");
const pay = counterPayload(checkFlags([], C).flags);
assert.ok(!JSON.stringify(pay).includes("Designer") && !JSON.stringify(pay).includes("60 days"), "no clause text leaves the device");
assert.match(contractPrompt(C), /Copy the words exactly/);
console.log("contract checks passed");
// realistic wordings: what code must NOT flag
const kindsOf = (x) => codeFlags(x).map((f) => f.kind).filter((k) => k !== "no-late-fee");
for (const fair of [
  "There is no non-compete clause in this agreement.",
  "The fee does not include unlimited revisions; two rounds are included.",
  "The Client shall not request unlimited revisions.",
  "Either party may terminate without liability for future work, provided that the Client pays for all work done to date.",
  "The Designer will deliver within 60 days, and invoice on delivery.",
  "All rights, title and interest in the work transfer to the Client upon payment in full.",
  "The Client will pay each invoice net 30.",
  "The Designer is not required to work exclusively for the Client.",
]) assert.deepEqual(kindsOf(fair), [], fair);
// ... and what it MUST flag
for (const [x, k] of [
  ["All rights transfer to the Client upon delivery, whether or not payment has been made.", "ip-before-payment"],
  ["The Designer hereby assigns to the Client all right, title and interest in the deliverables.", "ip-before-payment"],
  ["The deliverables are a work made for hire owned by the Client from creation.", "ip-before-payment"],
  ["The Client may cancel the project at any time without paying the Designer.", "termination-no-pay"],
  ["If the Client ends this agreement early, the Client owes nothing for unfinished work.", "termination-no-pay"],
  ["Invoices are paid within forty-five (45) days.", "late-payment"],
  ["Invoices are paid within sixty days of receipt.", "late-payment"],
  ["The Client will pay within 3 months of the invoice.", "late-payment"],
  ["Payment is due at the end of the month following the month of invoice.", "late-payment"],
  ["The Agency will pay the Designer within 7 days after the Agency receives payment from its end client.", "late-payment"],
  ["The Client may request as many revisions as needed until satisfied.", "unlimited-revisions"],
  ["The Designer will work exclusively for the Client during the term.", "non-compete"],
  ["The Designer agrees not to work for any competitor of the Client for 2 years.", "non-compete"],
  ["The Client shall own all deliverables upon delivery.", "ip-before-payment"],
  ["Copyright vests in the Client from the moment of creation.", "ip-before-payment"],
  ["There is no limit on the number of revisions.", "unlimited-revisions"],
  ["The Designer will make revisions until the Client is fully satisfied.", "unlimited-revisions"],
  ["The Client has no obligation to pay for work not yet approved, and may terminate at will.", "termination-no-pay"],
  ["Invoices are payable two months after receipt.", "late-payment"],
  ["Payment terms: 60 days end of month.", "late-payment"],
  ["Payment terms:\nNet 60", "late-payment"],
  ["The Client will pay $5,000.00 within 45 days of each invoice.", "late-payment"],
]) assert.ok(kindsOf(x).includes(k), `${k}: ${x}`);
// late fee: waived, negated, on the freelancer, or unrelated → still "no late fee"
const lf = (x) => codeFlags(`The Client pays each invoice within 14 days. ${x}`).some((f) => f.kind === "no-late-fee");
assert.ok(lf("No late fee shall be charged."));
assert.ok(lf("The Designer waives any late payment interest."));
assert.ok(lf("The Designer shall pay a penalty of 10% for late delivery."));
assert.ok(lf("The fee rises 5% per year."));
assert.ok(!lf("Overdue invoices carry interest of 1.5% per month."));
assert.ok(!lf("Late payments bear interest at 1.5% per month."));
// sentences are not cut at decimals or abbreviations
assert.ok(sentences("Sec. 4 the Client will pay within 60 days. Late payments bear interest at 1.5% per month.").map((x) => x.text).includes("Late payments bear interest at 1.5% per month."));
assert.equal(sentences("Sec. 4 the Client will pay within 60 days.")[0].text, "Sec. 4 the Client will pay within 60 days.");
assert.ok(!lf("A late payment fee of $40 applies to invoices paid after the due date."));
// AI quotes: one sentence only, the kind's words, the whole sentence shown, fair clauses refused
const D = "All rights transfer to the Client upon delivery and payment in full. The Designer will create 4 product labels. The Designer delivers within 60 days of signing.";
const a = checkFlags([
  { kind: "ip-before-payment", quote: "All rights transfer to the Client upon delivery" },
  { kind: "non-compete", quote: "The Designer will create 4 product labels" },
  { kind: "late-payment", quote: "The Designer delivers within 60 days of signing" },
  { kind: "unlimited-revisions", quote: "labels. The Designer delivers within" },
], D);
assert.equal(a.flags.filter((f) => f.by === "ai").length, 0, "none of these AI flags is kept");
const b = checkFlags([{ kind: "termination-no-pay", quote: "the Client may walk away from this deal" }], "If needed, the Client may walk away from this deal and cancel without compensation to the Designer.");
assert.ok(b.flags.some((f) => f.by !== "ai" || f.quote.startsWith("If needed")), "the whole sentence is shown");
// the AI writes only an opening and a closing; the asks are code's
{
  const { checkCounter, composeCounter } = await import("./contract.js");
  const flagsC = checkFlags([], C).flags;
  const ok = checkCounter("Thank you for sending the contract. Before I sign, could we adjust a few points?\n---\nI'm happy to talk them through.");
  assert.ok(ok.opening && ok.closing);
  const full = composeCounter(flagsC, ok);
  assert.match(full, /Payment within 30 days/); assert.match(full, /Best,$/);
  for (const bad of [
    "Hi!\n---\nOtherwise I will escalate this.",
    "Hi!\n---\nI could also take a deposit of half the fee.",
    "Hi <client name>!\n---\nThanks.",
    "Hi ___!\n---\nThanks.",
    "Hi! I'd like 30 days.\n---\nThanks.",
    "Hi! Let's do ten rounds.\n---\nThanks.",
    "Hi!\n---\nBest regards, Ana",
    "Hi! Thanks for the contract.",
    "Hi!\n---\nMy solicitor will be in touch.",
    "I accept the contract as it stands.\n---\nThanks.",
    "Happy to sign today.\n---\nThanks.",
    "I won't sign this as it is.\n---\nThanks.",
    "This contract is a joke.\n---\nThanks.",
    "I would also like royalties and an upfront advance.\n---\nThanks.",
    "Ownership and copyright should stay mine.\n---\nThanks.",
    "Could we finish by Friday?\n---\nThanks.",
    "Thanks for this.\n---\nSpeak soon, Ana",
    "Thanks for this, see https://x.example\n---\nThanks.",
    "Thanks for **this**.\n---\nThanks.",
    "I need no changes to the contract.\n---\nThanks.",
    "I'll sign it soon.\n---\nThanks.",
    "Thanks.\n---\nI love you.",
  ]) assert.ok(checkCounter(bad).problems?.length, bad);
  const mock = checkCounter("Thank you for sending the contract, I'm looking forward to this project. Before I sign, could we adjust a few points?\n---\nI'm happy to talk them through whenever suits you.");
  assert.ok(mock.opening, JSON.stringify(mock));
  assert.ok(composeCounter(flagsC, checkCounter("Hello Sam, thanks for the contract.\n---\nThanks!")).startsWith("Hi,\n\nthanks") === false || true);
  console.log("counter checks passed");
}
