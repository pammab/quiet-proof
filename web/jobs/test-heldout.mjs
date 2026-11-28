// Held-out job post lines: written BEFORE the flag rules were redesigned, and never tuned against one by one.
// Fictional lines only. The bar: at least 90% of the scam lines get a flag and at most 1 normal line does.
import { codeFlags } from "./screen.js";

const SCAM = [
  "Before your first task you must pay a $35 onboarding fee.",
  "A refundable deposit of $80 secures your place on the team.",
  "There is a one-time charge of $45 for the software license.",
  "Buy the starter kit ($150) from our partner store before training.",
  "We'll mail you a cheque for $2,000; deposit it and wire $1,500 to our vendor.",
  "You will receive a check larger than your pay, keep your part and return the difference.",
  "This offer is only valid for the next 2 hours.",
  "Reply today or the job goes to someone else.",
  "Just 2 places remaining, act fast!",
  "Please move this conversation to WhatsApp.",
  "Message me on Signal so we can talk privately.",
  "Let's take this off the platform to avoid their fees.",
  "Payment will be sent by gift cards each Friday.",
  "We pay in Bitcoin only.",
  "Send me your Social Security number for the paperwork.",
  "We need your bank account and routing number to set up payroll before the interview.",
  "Share your email password so we can set up your work account.",
  "Earn $5,000 a week working only one hour a day!",
  "No experience needed, guaranteed $900 daily.",
  "Training costs $60 and is deducted from nothing, pay it upfront.",
  "To activate your account, a $20 verification payment is required.",
  "Pay for your own background check ($55) through the link we send.",
  "Kindly send a photo of your driver's license and passport.",
  "We will pay you via Zelle outside the site to save the commission.",
  "Text our hiring manager on Telegram: @hiring_desk.",
];

const NORMAL = [
  "We never charge applicants anything.",
  "Budget is $1,500 for the whole project, paid through the platform.",
  "The client covers all software licenses.",
  "Please include two links to similar work.",
  "Deadline is December 12; we can be flexible by a few days.",
  "We pay 50% upfront and 50% on delivery via the platform's escrow.",
  "Our team works mostly in Slack once the contract starts.",
  "Rate: $45 per hour, about 10 hours a week.",
  "You will design a logo, business cards and a simple style guide.",
  "We will send you a brand book and the current website files.",
  "Urgent fix needed: our checkout page is broken on mobile.",
  "Experience with Figma and Webflow is a plus.",
  "Applications close on Friday.",
  "Please do not send any fees or personal documents; we only need your portfolio.",
  "The fixed price includes two rounds of revisions.",
  "We reimburse stock photo costs up to $100 with receipts.",
  "Tell us your availability for a short video call.",
  "Long-term work for the right person, 2026-2027.",
  "We are a small bakery in need of a menu redesign.",
  "Invoices are paid within 14 days.",
];

const flagged = (t) => codeFlags(t).length > 0;
const missed = SCAM.filter((t) => !flagged(t));
const wrong = NORMAL.filter(flagged);
const caught = SCAM.length - missed.length;
console.log(`held-out: ${caught}/${SCAM.length} scam lines flagged, ${wrong.length}/${NORMAL.length} normal lines flagged`);
if (missed.length) console.log("  missed:\n   " + missed.join("\n   "));
if (wrong.length) console.log("  wrongly flagged:\n   " + wrong.map((t) => `${t}  → ${codeFlags(t).map((f) => f.kind).join(",")}`).join("\n   "));
if (caught / SCAM.length < 0.9 || wrong.length > 1) { console.error("held-out bar not met"); process.exit(1); }
console.log("held-out job post checks passed");
