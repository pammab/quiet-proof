// Checks for the job post check (pure code). Run: node web/jobs/test-jobs.mjs
import assert from "node:assert/strict";
import { splitPosts, codeFlags, matchedSkills, screenPrompt, validateScreen, mergeScreen, bestPost, stripContacts, proposalPayload, fitWord } from "./screen.js";

const good = "Packaging designer wanted for a small tea brand. Four labels, two revision rounds, print-ready files. Budget agreed after a call.";
const scam = "Easy design job! Pay a small registration fee of $50 to start. Contact us on Telegram. Send a photo of your ID.";
const other = "Senior React developer for a fintech dashboard. 6 months, full time.";
assert.deepEqual(splitPosts(`${good}\n---\n${scam}\n\n\n${other}`).posts, [good, scam, other]);
const sp = splitPosts("hi\n---\nLogo for cafe, $50\n---\n" + Array(8).fill(good).join("\n---\n"));
assert.equal(sp.skipped, 1); assert.equal(sp.extra, 3); assert.equal(sp.posts[0], "Logo for cafe, $50", "short real posts are kept");

// common scams are flagged
const scams = [
  "Pay $75 for the training materials before you start.", "A refundable deposit of $100 is needed.", "Buy the laptop from our approved vendor first.",
  "There is a one-time onboarding charge.", "Send $25 to unlock your account.", "We will mail you a check, deposit it and send the rest to our supplier.",
  "Keep $300 and transfer the remainder.", "Buy iTunes cards and send photos of the backs.", "Salary is paid in BTC or ETH.", "We pay via USDC on Binance.",
  "Contact us on Signal for details.", "Message me on Skype.", "Add our manager on Discord.", "Email me directly so we can work outside the platform.",
  "Send a scan of your passport.", "We need a copy of your driver's license.", "Please share your account and routing number.", "Upload your ID and a selfie.",
  "Earn $5,000 per week from home!", "Reply right now, limited spots!",
  "We pay you weekly, but first pay a $50 registration fee.", "Starter fee: $45.", "Pay $30 for the test task review.", "Make $3000 weekly, no experience needed!",
  "Hiring urgently, start today!", "Send a photo of your driving licence.", "We need your PayPal password.", "DM me on Instagram.", "Cash it and wire the extra to our agent.",
];
// lines from earlier reviews (by meaning: payer, negation scope, fee + amount, urgency, moving off the platform, private data)
scams.push("The client will send you a check, cash it and send the rest back.", "We will pay you after you pay $50 to register.",
  "Clients pay us, and you send $99 for training.", "No CV needed, pay $30 to start.", "Not much work: send $25 to unlock your account.",
  "No interview, simply send $25 to unlock.", "a $40 equipment fee is required", "small fee of $20", "admin fee of $60 applies",
  "purchase our toolkit for $120", "Offer expires in 1 hour", "Only 3 spots left, apply immediately", "Let's continue on Telegram",
  "Cash App outside Upwork", "Please confirm your bank details", "Send us your login", "You'll need to cover a $30 processing cost first.",
  "Registration is $25, payable today.", "Get paid $400/day, no skills required.", "Interview happens over Telegram chat.",
  "Your first step: Venmo us $40.", "Zelle us $40 to hold your spot.", "Hurry, position closes in 30 minutes.", "Install our app and enter your Apple ID password.");
for (const line of scams) assert.ok(codeFlags(line).length, `should flag: ${line}`);
const f = codeFlags(scam);
assert.deepEqual(f.map((x) => x.kind).sort(), ["fee", "off-platform", "personal-data"]);
assert.ok(f.every((x) => scam.includes(x.quote)), "flags quote the post");

// normal posts are not flagged
const normal = [good, "Start immediately. Paid through the platform.", "We build a bitcoin app and need a logo.", "Design a crypto wallet UI.",
  "Design gift card templates for our bakery.", "WhatsApp-style chat app mockup needed.", "We pay a deposit of 30% upfront to the freelancer.",
  "Date of birth fields in the signup form design.", "Online banking app login flow redesign.", "An onboarding kit for new employees.", "Training kit cover design.",
  "$120 per hour for senior designers. No experience with Figma is fine.", "We never ask for any fee.", "We pay invoices within 14 days via the platform.",
  "We'll pay the deposit to you after the first call.", "Must deliver within 24 hours of approval.", "Our customers pay a deposit for bookings.",
  "Design a password reset screen.", "The client will pay $500 per logo.", "Budget is $800 for the whole project.",
  "We charge nothing to apply.", "Our clients pay a monthly retainer.", "Budget: $2,000. Paid in milestones.", "We'll send you the brief and logo files.",
  "Help our customers pay by bank transfer: design the checkout.", "Our fees to clients start at $500.", "The cost of fonts is on us.",
  "We reimburse travel up to $200.", "Send an invoice for $300 after each milestone.", "Our signal processing team needs diagrams.",
  "Pay is $30/hour, paid weekly.", "We pay via PayPal: $500 on delivery.", "Paid by Zelle, $300 per milestone.", "Please do not send any fees or personal documents."];
for (const line of normal) assert.deepEqual(codeFlags(line), [], `should not flag: ${line}`);

assert.match(screenPrompt([good, scam], "packaging, labels"), /skills: packaging, labels[\s\S]*POST 0:\nPackaging[\s\S]*POST 1:\nEasy/);
assert.deepEqual(validateScreen({ posts: [{ index: 0, fit: 0.9, warnings: [] }, { index: 1, fit: 0.2 }] }, 2), []);
assert.ok(validateScreen({ posts: [{ index: 5, fit: 0.5 }] }, 2).length);
assert.ok(validateScreen({ posts: [{ index: 0, fit: 3 }] }, 2).length);
assert.ok(validateScreen({ posts: [{ index: 0, fit: 0.5 }, { index: 0, fit: 0.4 }] }, 2).length);
assert.ok(validateScreen(null, 2).length);

const m = mergeScreen([good, scam, other], { posts: [
  { index: 0, fit: 0.9, fitWhy: "Packaging work; a legitimate and safe client.", warnings: [{ quote: "a", why: "Known fraud ring." }] },
  { index: 1, fit: 0.4, warnings: [{ quote: "Easy design job", why: "Vague." }, { quote: "we are a bank", why: "Invented." }] },
  { index: 2, fit: 0.1 },
] });
assert.equal(m[0].fitWhy, undefined, "the AI's own fit sentence is never shown");
const why = (t) => mergeScreen([good], { posts: [{ index: 0, fit: 0.8, warnings: [{ quote: "Budget agreed after a call", why: t }] }] })[0].flags[0].why;
for (const t of ["No red flags; good fit.", "Nothing suspicious, apply.", "This is not a scam.", "Looks like an honest, real company.", "Low risk client.", "Seems fine.", "Everything checks out.", "no concerns"]) assert.equal(why(t), "", t);
assert.equal(why("Common scam: the price comes later."), "Common scam: the price comes later.", "real warning reasons are kept");
assert.deepEqual(matchedSkills(good, "brand identity, packaging, labels, logo design"), ["packaging", "labels"]);
assert.deepEqual(matchedSkills("We need one Label.", "labels, UX"), ["labels"]);
assert.deepEqual(matchedSkills(other, "packaging"), []);
assert.equal(m[0].flags.length, 0); assert.equal(m[0].dropped, 1, "a one-word quote is not evidence");
assert.equal(m[1].dropped, 1, "an AI warning not in the post is dropped");
assert.ok(m[1].flags.some((x) => x.by === "code") && m[1].flags.some((x) => x.quote === "Easy design job"));
assert.equal(bestPost(m).index, 0, "best fit with no warning sign");
assert.equal(bestPost(mergeScreen([scam], { posts: [{ index: 0, fit: 1 }] })), null, "never suggest a post with warnings");
assert.equal(bestPost(mergeScreen([other], { posts: [{ index: 0, fit: 0.1 }] })), null, "never suggest a poor fit");
assert.equal(bestPost(mergeScreen([good], { posts: [{ index: 0, fit: 0.9, warnings: [{ quote: "Budget agreed after a call", why: "No budget." }] }] })), null, "AI warnings count too");
assert.deepEqual([fitWord(0.9), fitWord(0.5), fitWord(0.1), fitWord(null)], ["high", "medium", "low", null]);

// contact details
const cases = [
  ["Mail jo@acme.example or call +1 555 014 2290", "Mail [contact removed] or call [phone removed]"],
  ["See www.acme.example/job or https://acme.example", "See [link removed] or [link removed]"],
  ["Apply at acme.example/careers, t.me/acmehr or bit.ly/3abcde", "Apply at [link removed], [link removed] or [link removed]"],
  ["Ping (@acme_hr) or @jo", "Ping ([handle removed]) or [handle removed]"],
  ["Discord: acmehr#1234, Skype: live:acme.hr", "Discord: [handle removed], Skype: [handle removed]"],
  ["Write jo [at] acme [dot] example or jo(at)acme.example", "Write [contact removed] or [contact removed]"],
  ["Call 555-0142 now. Text +447700900123.", "Call [phone removed] now. Text [phone removed]."],
  ["Four labels, 2 rounds, 14 days, e.g. foil.", "Four labels, 2 rounds, 14 days, e.g. foil."],
  ["Telegram: hr_jane, discord: acmehr", "Telegram: [handle removed], discord: [handle removed]"],
  ["jo {at} acme {dot} com or jo dot smith at acme dot example", "[contact removed] or [contact removed]"],
  ["Node.js and Vue.js, deadline 2026-12-01, Acme Inc. pays.", "Node.js and Vue.js, deadline 2026-12-01, Acme Inc. pays."],
  ["Write jane_doe on telegram or skype id hr.jane", "Write [handle removed] on telegram or skype id: [handle removed]"],
  ["Mail jo @ acme . example today", "Mail [contact removed] today"],
  ["Long-term work, 2026-2027. Contact us on Telegram.", "Long-term work, 2026-2027. Contact us on Telegram."],
];
for (const [i, o] of cases) assert.equal(stripContacts(i), o);
const pl = proposalPayload({ post: "Need labels. Contact jo@acme.example", skills: "packaging", note: "" });
assert.equal(pl.jobPost, "Need labels. Contact [contact removed]"); assert.equal(pl.note, null);
console.log("job post checks passed");
