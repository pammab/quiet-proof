// Inbox triage: paste client emails or chat messages; each gets ONE label (new lead, payment, change request, scam risk,
// other), the words that show it, and a next step. Code finds clear signs itself (scam signs come from the job-post
// checker); private AI on this device may label the rest, but only with a quote that code finds in that message. The
// reason and the next step are always written by code. Code's scam signs can never be overruled by the AI. Pure.
import { codeFlags as scamFlags } from "../jobs/screen.js";
import { findQuote } from "../scope/scope.js";

export const MAX_MESSAGES = 8, MAX_MESSAGE_CHARS = 2000;
export const LABELS = {
  scam: { label: "Scam risk", why: "It has a common sign of a scam", next: "Do not pay, share private data or move to another app. Check it with the job post check.", action: "jobs" },
  payment: { label: "Payment", why: "It is about money paid or owed", next: "Match it to your invoice, then mark the invoice paid or send a reminder.", action: "reminders" },
  change: { label: "Change request", why: "The client asks for something new or different", next: "Check it against what you agreed with the scope guard.", action: "scope" },
  lead: { label: "New lead", why: "Someone asks about new work", next: "Reply soon. Check the post or the person first if you don't know them.", action: "jobs" },
  other: { label: "Other", why: "No clear sign of a lead, a payment or a change", next: "Read it yourself.", action: null },
};
const ORDER = ["scam", "payment", "change", "lead", "other"];

export function splitMessages(text) {
  const pieces = String(text || "").split(/\n\s*(?:-{3,}|—+|_{3,})\s*\n|\n\s*\n\s*\n+/).map((p) => p.trim()).filter(Boolean); // a line with --- or two blank lines
  const all = pieces.filter((p) => p.length >= 12);
  return { messages: all.slice(0, MAX_MESSAGES).map((m) => m.slice(0, MAX_MESSAGE_CHARS)), extra: Math.max(0, all.length - MAX_MESSAGES), skipped: pieces.length - all.length, cut: all.slice(0, MAX_MESSAGES).some((m) => m.length > MAX_MESSAGE_CHARS) };
}

const parts = (m) => String(m).split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
const NEG = /\b(no|not|never|don't|doesn't|didn't|won't|haven't|hasn't)\b(?:\s+\S+){0,3}\s*$/i;
const MEETING = /\b(call|meeting|chat|zoom|catch-?up|appointment|lunch|coffee|email|e-mail)\b/i;
/** Patterns per label, inside one sentence. A negation only counts in the same part of the sentence (up to a comma). */
const RULES = {
  payment: [ // about money paid or owed, also when it is not paid yet ("we still haven't paid invoice 1042")
    /\b(paid|sent|transferred|wired)\b[^.!?]{0,40}\b(invoice|payment|the\s+(?:fee|balance|deposit))\b/i,
    /\bpaid\s+you\b/i,
    /\b(payment|transfer|remittance|deposit)\b[^.!?]{0,30}\b(sent|made|done|processed|scheduled|on (?:its|the) way|went through|gone through|is coming|arrived|cleared|land(?:ed)?)\b/i,
    /\b(remittance|proof of payment|payment confirmation)\b/i,
    /\b(send|resend|forward)\b[^.!?]{0,15}\b(your|the|an?)\s+invoice\b/i,
    /\b(get|got|receive|received)\b[^.!?]{0,15}\b(my|the|our)\s+(payment|transfer|deposit)\b/i,
    /\binvoice\s*#?\s*[A-Z]*-?\d+/i,
    /\b(overdue|outstanding|unpaid|past due)\b[^.!?]{0,30}\b(invoice|payment|balance|amount)\b|\b(invoice|payment)\b[^.!?]{0,30}\b(overdue|outstanding|unpaid|past due)\b/i,
    /\b(haven't|have not|not yet|still)\b[^.!?]{0,20}\b(paid|been paid|received (?:the |your |my )?payment)\b/i,
  ],
  change: [
    /\b(could|can|would)\s+(?:you|we)\s+(?:please\s+)?(?:also\s+)?(add|change|tweak|adjust|swap|include|redo|revise|replace|remove|make\s+(?:the|it|them|this|that)\b[^.!?]{0,20}\b(?:bigger|smaller|darker|lighter|brighter|shorter|longer|bolder))\b/i,
    /\b(one more|another|an extra|an additional|a fifth|a sixth|a new)\s+(version|label|page|logo|design|round|revision|screen|feature|item|post|draft|colou?r|section)\b/i,
    /\b(instead of|rather than)\b[^.!?]{0,40}\b(colou?r|font|logo|design|label|page|layout|image|photo|text|version)\b/i,
    /\b(we'd|we would|i'd|i would)\s+(also\s+)?(love|like)\s+to\s+(add|change|swap|include)\b/i,
  ],
  lead: [
    /\b(are you|would you be|is your)\b[^.!?]{0,25}\b(available|free|open to|taking on|interested)\b/i,
    /\b(your|any|have)\s+(rates?|prices?|quote|quotation|availability)\b/i,
    /\b(looking for|we need|searching for|hire|hiring)\s+(?:a|an)\s+[^.!?]{0,30}\b(designer|developer|writer|freelancer|photographer|illustrator|editor|consultant)\b/i,
    /\b(new project|work together|collaborate|referred (?:by|to you)|found your (?:work|portfolio|profile))\b/i,
  ],
};
const NOT_LEAD = /\b(went with|chose|picked|hired)\s+(someone|somebody|another)\b|\bnot\s+(moving|going)\s+forward\b|\bdecided\s+(not|to go with)\b|\bposition (?:has been|is) filled\b/i;
// Scam signs the job-post checker does not look for (messages, not posts).
const MORE_SCAM = [
  ["Asks you to verify an account through a link", /\b(verify|confirm|unlock|reactivate)\s+(your\s+)?(account|identity|details|payment)\b[^.!?]{0,40}\b(link|here|https?:)/i],
  ["Short link with a request to verify, pay or log in", /^(?=.*\b(?:https?:\/\/)?(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|rb\.gy|cutt\.ly)\/\S+)(?=.*\b(?:verify|confirm|pay|payment|log\s?in|sign\s?in|password|claim|unlock)\b)/i],
  ["Asks for your login or a one-time code", /\b(send|share|give|tell)\b[^.!?]{0,20}\b(your\s+(?:bank\s+)?(?:password|login|pin)|(?:the\s+|your\s+)?(?:verification|one-time|6-digit|six-digit|security|2fa)\s+code|otp)\b/i],
];
const sentenceOf = (msg, quote) => parts(msg).find((s) => s.includes(quote)) || quote;
/** Code's label for one message, with the words that show it: { label, quote, by: "code" } or null. */
export function codeLabel(msg) {
  const scam = scamFlags(msg);
  if (scam.length) return { label: "scam", quote: sentenceOf(msg, scam[0].quote), sign: scam[0].label, by: "code" };
  for (const s of parts(msg)) for (const [sign, re] of MORE_SCAM) if (re.test(s)) return { label: "scam", quote: s, sign, by: "code" };
  for (const k of ["payment", "change", "lead"]) {
    for (const s of parts(msg)) {
      if (k === "change" && MEETING.test(s)) continue; // "could we move the call", "instead of a call"
      if (k === "lead" && NOT_LEAD.test(s)) continue;
      for (const re of RULES[k]) {
        const m = s.match(re);
        if (!m) continue;
        if (k !== "payment" && NEG.test(s.slice(0, m.index).split(/[,:;]/).pop())) continue;
        return { label: k, quote: s, by: "code" };
      }
    }
  }
  return null;
}
/** Words an AI quote must have for each label (any 4 words of the message are not enough). */
const KEYWORDS = {
  scam: /\b(pay|fee|send|verify|link|code|password|card|crypto|bitcoin|gift|whatsapp|telegram|urgent|account|bank|check|cheque|click|wire|deposit)\b|https?:|\$/i,
  payment: /\b(pay|paid|payment|invoice|transfer|deposit|owed?|balance|remittance|wired?)\b/i,
  change: /\b(add|change|tweak|adjust|swap|replace|remove|instead|another|extra|more|different|update|revise|redo|new)\b/i,
  lead: /\b(project|work|hire|hiring|available|availability|rates?|quote|price|budget|help|need|looking|interested|collaborate)\b/i,
};

export function triagePrompt(messages) {
  return `A freelancer pasted messages from clients. Label each message with ONE of: ${ORDER.join(", ")}.
scam = signs of a scam; payment = money paid or owed; change = a client asks for something new or different in current work;
lead = someone asks about new work; other = anything else.
Return JSON only: {"messages":[{"index": number, "label": one of the labels, "quote": "the message's words that show it, copied exactly"}]}
Copy the words exactly. For "other", quote may be "".
${messages.map((m, i) => `MESSAGE ${i + 1}:\n${m}`).join("\n\n")}`;
}
export function validateTriage(d) {
  if (!d || typeof d !== "object" || !Array.isArray(d.messages)) return ['"messages" must be a list'];
  return [];
}

/**
 * One result per message. Code's label wins when it has one (a scam sign always wins). Otherwise the AI's label is used
 * only when its quote is in that message (4+ words, one sentence) — or "other". The reason and next step are code's.
 */
export function triage(messages, ai = []) {
  let dropped = 0;
  const byIndex = new Map();
  for (const a of ai || []) {
    const i = Number(a?.index) - 1;
    if (!Number.isInteger(i) || i < 0 || i >= messages.length || byIndex.has(i) || !LABELS[a?.label]) { dropped++; continue; }
    byIndex.set(i, a);
  }
  const results = messages.map((msg, i) => {
    const code = codeLabel(msg);
    const a = byIndex.get(i);
    let aiPick = null;
    if (a && a.label !== "other") {
      const q = typeof a.quote === "string" && !/[.!?]\s/.test(a.quote.trim()) ? findQuote(a.quote, msg, { maxGap: 1 }) : null;
      const quote = q ? sentenceOf(msg, msg.slice(q.start, q.end)) : null;
      if (q && q.words >= 4 && KEYWORDS[a.label].test(msg.slice(q.start, q.end))) aiPick = { label: a.label, quote, by: "ai" };
      else if (!code || (a.label === "scam" && code.label !== "scam")) dropped++; // only when it could have changed the result
    }
    // A warning only gets stronger: code's scam sign always stays; a checked AI scam label beats code's other labels.
    let pick = code;
    if (aiPick && (!code || (aiPick.label === "scam" && code.label !== "scam"))) pick = aiPick;
    const aiDisagrees = !!(code?.label === "scam" && a && a.label !== "scam");
    if (!pick) pick = { label: "other", quote: null, by: a ? "ai" : "code" };
    const L = LABELS[pick.label];
    return { index: i, text: msg, ...pick, name: L.label, why: pick.sign ? `${L.why}: ${pick.sign.toLowerCase()}.` : `${L.why}.`, next: L.next, action: L.action, aiDisagrees, alsoCode: pick.by === "ai" && code ? LABELS[code.label].label : null };
  });
  return { results, dropped };
}
/** How many of each label (for the summary line), in a fixed order. */
export const counts = (results) => ORDER.map((k) => [k, results.filter((r) => r.label === k).length]).filter(([, n]) => n);
