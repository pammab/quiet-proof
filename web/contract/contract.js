// Contract check: which clauses of a client contract are risky for a freelancer? Private AI on this device QUOTES clauses
// and picks a kind from a fixed list; code checks every quote really appears in the contract (findQuote, never the
// model's words) and writes the explanation. Code also finds some risks on its own (e.g. "net 60", no late fee at all).
// Not legal advice. Pure (browser + Node).
import { findQuote } from "../scope/scope.js";

export const MAX_CHARS = 6000;
export const KINDS = {
  "late-payment": { label: "Payment more than 30 days after the invoice", why: "You wait a long time for your money, and the client keeps it in the meantime. Many freelancers ask for 14 or 30 days." },
  "no-late-fee": { label: "No fee or interest for late payment", why: "Nothing encourages the client to pay on time. A small late fee or interest after the due date is common." },
  "ip-before-payment": { label: "Rights pass to the client before you are paid", why: "If the client never pays, they may still own your work. Ask for rights to pass when the final invoice is paid." },
  "unlimited-revisions": { label: "Unlimited revisions", why: "The work can grow without end for the same price. A fixed number of rounds, with extra rounds paid, protects your time." },
  "non-compete": { label: "Non-compete", why: "It may stop you working for other clients in the same field. Check how long it lasts and how wide it is." },
  "termination-no-pay": { label: "The client can end the contract without paying for work done", why: "You could lose payment for work already finished. Ask to be paid for work done up to the end date." },
};
export const NOT_ADVICE = "Not legal advice: a quick check to help you ask the right questions. For anything important, ask a lawyer.";

export function contractPrompt(text) {
  return `A freelancer received this contract from a client. Find clauses that are risky for the freelancer.
Only use these kinds: ${Object.keys(KINDS).join(", ")}.
Return JSON only: {"flags":[{"kind": one of the kinds, "quote": "the clause's words, copied exactly"}]}
Copy the words exactly. Do not invent clauses. If nothing is risky, return {"flags":[]}.
CONTRACT:
${String(text).slice(0, MAX_CHARS)}`;
}
export function validateFlags(d) {
  if (!d || typeof d !== "object" || !Array.isArray(d.flags)) return ['"flags" must be a list'];
  return [];
}

const WORDNUM = { thirty: 30, "thirty-five": 35, forty: 40, "forty-five": 45, fifty: 50, sixty: 60, "seventy-five": 75, ninety: 90, "one hundred twenty": 120, "one hundred and twenty": 120 };
const DAY = String.raw`(?:calendar\s+|business\s+|working\s+)?days?`;
/**
 * Days to pay in one clause ("net 60", "within 45 days", "forty-five (45) days", "sixty days", "3 months", "end of the month
 * following"), or null. Infinity = paid only when someone else pays ("pay-when-paid") or "upon completion of the whole project".
 */
export function paymentDays(text) {
  const x = String(text);
  if (/\b(when|after|once)\s+(?:the\s+)?(?:agency|client|company)\s+(?:receives|has\s+received|is\s+paid)|\breceives?\s+payment\s+from\s+(?:its|their|the)\s+(?:end\s+)?(?:client|customer)|\bpay[\s-]+(?:when|if)[\s-]+paid\b/i.test(x)) return Infinity;
  if (/\bupon\s+completion\s+of\s+the\s+(?:whole|entire)\s+project\b/i.test(x)) return Infinity;
  let m = x.match(/\bnet[\s-]?(\d{2,3})\b/i) || x.match(new RegExp(String.raw`\((\d{1,3})\)\s+` + DAY, "i"))
    || x.match(new RegExp(String.raw`\b(?:within|in)\s+(\d{1,3})\s+` + DAY + String.raw`\b`, "i"))
    || x.match(new RegExp(String.raw`\b(\d{1,3})\s+` + DAY + String.raw`\s+(?:after|from|of|following)\b`, "i"));
  if (m) return Number(m[1]);
  m = x.match(new RegExp(String.raw`\b(${Object.keys(WORDNUM).join("|")})\s+` + DAY + String.raw`\b`, "i"));
  if (m) return WORDNUM[m[1].toLowerCase()];
  m = x.match(/\b(?:within|in)\s+(\d|one|two|three|four|six)\s+months?\b/i) || x.match(/\b(\d|one|two|three|four|six)\s+months?\s+(?:after|from|of|following)\b/i);
  if (m) return 30 * ({ one: 1, two: 2, three: 3, four: 4, six: 6 }[m[1].toLowerCase()] || Number(m[1]));
  if (/\bend\s+of\s+(?:the\s+)?month\s+following\b|\bfollowing\s+month\b/i.test(x)) return 45;
  m = x.match(new RegExp(String.raw`\b(\d{2,3})\s+` + DAY + String.raw`\b`, "i")); // "60 days end of month", "Net: 60 days"
  if (m) return Number(m[1]);
  return null;
}
/** Sentences with their position (a heading line without a full stop counts as its own sentence). */
const ABBR = /\b(?:sec|secs|no|nos|art|para|cl|e\.g|i\.e|etc|inc|ltd|co|corp|llc|approx|vs|mr|mrs|ms|dr|st|p|pp|u\.s)\.$/i;
export const sentences = (text) => {
  const t = String(text), out = [];
  let start = 0;
  const push = (end) => { const raw = t.slice(start, end), x = raw.trim(); if (x.length > 3 && /[a-z]/i.test(x)) out.push({ text: x, start: start + raw.indexOf(x) }); start = end; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "\n") { push(i); start = i + 1; continue; }
    if (!".!?".includes(c)) continue;
    if (c === "." && /\d/.test(t[i - 1] || "") && /\d/.test(t[i + 1] || "")) continue; // 1.5
    if (c === "." && ABBR.test(t.slice(Math.max(0, i - 6), i + 1))) continue; // Sec. 4, e.g.
    if (c === "." && /^[a-z]\./i.test(t.slice(i + 1, i + 3))) continue; // the first dot of "e.g." / "i.e."
    push(i + 1);
  }
  push(t.length);
  return out;
};
const PAYWORD = /\b(pay|pays|paid|paying|payment|payments|payable|invoice|invoices|invoiced|net|fee|fees|remuneration|compensation)\b/i;
/** Clauses of a sentence (commas, semicolons, " and "/" but "), for "the days belong to the payment, not the delivery". */
const clauses = (s) => s.split(/;|,(?!\d{3}\b)|\s+(?:and|but)\s+/i);
/** A negation shortly before the key term: "no non-compete", "does not include unlimited revisions". */
const negatedBefore = (s, term) => new RegExp(String.raw`\b(?:no|not|never|without|nor|neither|does\s+not\s+include|shall\s+not\s+(?:include|request|contain))\b(?:\s+\S+){0,3}\s+` + term, "i").test(s);
const PAID_FIRST = /\b(?:has|have)\s+(?:been\s+paid|received\s+(?:the\s+)?(?:full|final)\s+(?:fee|payment))|\b(?:upon|on|after|following|subject\s+to)\s+(?:receipt\s+of\s+)?(?:full|final|complete)?\s*(?:payment|paid)\b|\bpayment\s+in\s+full\b|\bonce\b[^.]*\bpaid\b|\bwhen\b[^.]*\b(?:invoice|payment)\b[^.]*\bpaid\b|\buntil\b[^.]*\bpaid\b/i;
const TEST = {
  "late-payment": (s) => clauses(s).some((c) => PAYWORD.test(c) && (paymentDays(c) || 0) > 30) || (PAYWORD.test(s) && paymentDays(s) === Infinity),
  "unlimited-revisions": (s) => ((/\b(unlimited|endless|as\s+many)\s+(?:\w+\s+)?(revisions|changes|rounds|amendments)\b/i.test(s) && !negatedBefore(s, String.raw`(?:unlimited|endless|as\s+many)`))
    || /\bno\s+(?:limit|cap|maximum)\s+(?:on|to)\s+(?:the\s+)?(?:number\s+of\s+)?(revisions|changes|rounds|amendments)\b/i.test(s)
    || /\b(revisions|changes|amendments)\b[^.]*\buntil\b[^.]*\b(?:fully\s+|completely\s+|entirely\s+)?satisfied\b/i.test(s)),
  "non-compete": (s) => (/\bnon-?compet/i.test(s) && !negatedBefore(s, "non-?compet")) || /\bnot\s+(?:to\s+)?(?:provide|perform|offer)\s+(?:any\s+)?(?:similar|competing)\s+services\b/i.test(s)
    || (/\bwork\s+exclusively\s+for\b/i.test(s) && !/\b(?:not|no|never)\b(?:\s+\S+){0,3}\s+work\s+exclusively\b/i.test(s))
    || /\bnot\s+(?:to\s+)?(?:work|provide\s+services)\s+for\s+(?:any|a)\s+(?:direct\s+)?competitor/i.test(s),
  "termination-no-pay": (s) => /\b(terminat\w*|cancel\w*|ends?\s+(?:this|the)\s+(?:agreement|contract|project))\b/i.test(s)
    && /\bwithout\s+(?:any\s+)?(?:payment|paying|compensation|fee)\b|\bowes?\s+nothing\b|\bno\s+(?:further\s+)?(?:payment|fee|compensation)\s+(?:is\s+|shall\s+be\s+)?(?:due|owed|payable)\b|\bnot\s+(?:be\s+)?(?:liable|obliged|required)\s+to\s+pay\b|\bno\s+obligation\s+to\s+pay\b/i.test(s)
    && !/\b(?:provided\s+that|except\s+that|but)\b[^.]*\b(?:pa(?:y|ys|id)|compensates?)\s+(?:the\s+\w+\s+)?(?:for\s+)?(?:all\s+)?(?:work|hours)\b|\b(?:shall|will)\s+(?:pay|compensate)\b[^.]*\bfor\s+(?:all\s+)?(?:work|hours)\b/i.test(s),
  "ip-before-payment": (s) => (/\b(?:all|full|entire)\s+(?:right|title|ownership|intellectual|copyright)/i.test(s) || /\bhereby\s+assigns?\b|\bwork\s+(?:made\s+)?for\s+hire\b/i.test(s)
      || /\b(?:client|company|customer)\s+(?:shall|will)\s+own\b|\b(?:copyright|ownership|title|rights?)\b[^.]*\b(?:vests?|vest|passes|pass|transfers?)\s+(?:in|to)\b/i.test(s))
    && (/\b(?:upon|on|at|from)\s+(?:the\s+(?:moment|time|date)\s+of\s+)?(?:signing|signature|creation|delivery|receipt)\b|\bhereby\b|\bwork\s+(?:made\s+)?for\s+hire\b|\bwhether\s+or\s+not\b[^.]*\b(?:payment|paid)\b/i.test(s))
    && (!PAID_FIRST.test(s) || /\bwhether\s+or\s+not\b[^.]*\b(?:payment|paid)\b|\bbefore\s+(?:payment|being\s+paid)\b/i.test(s)),
};
/** Loose words each kind needs before an AI flag is kept (the AI may find wordings code does not know). */
const KEYWORDS = {
  "late-payment": PAYWORD,
  "unlimited-revisions": /\b(revision|revisions|changes|rounds|amendments)\b/i,
  "non-compete": /\b(compet\w*|exclusiv\w*|solicit\w*|similar\s+services)\b/i,
  "termination-no-pay": /\b(terminat\w*|cancel\w*|ends?\s+(?:this|the)\s+(?:agreement|contract|project))\b/i,
  "ip-before-payment": /\b(rights?|title|ownership|assign\w*|copyright|intellectual|hire)\b/i,
};
/** A late fee or interest for the CLIENT's late payment, not waived (one sentence). */
const lateFee = (s) => /\b(late\s+(?:payments?\s+)?(?:fees?|charges?|interest)|interest|overdue|past\s+due|after\s+the\s+due\s+date)\b/i.test(s)
  && /\b(fees?|interest|charges?|percent)\b|%/i.test(s) && /\b(invoices?|payments?|paid|pays|overdue|past\s+due|due\s+date)\b/i.test(s)
  && !/\bwaive|\bno\s+(?:late\s+)?(?:fee|interest|charge)|\bnot\s+(?:be\s+)?(?:charge|appl|accru)|\b(?:designer|freelancer|contractor|consultant)\s+(?:shall|will|must)\s+pay\b|\bif\s+the\s+(?:designer|freelancer|contractor|consultant)\b/i.test(s);

/** Risks code finds on its own. Each has the full sentence from the contract, or no quote for an absence. */
export function codeFlags(text) {
  const t = String(text).slice(0, MAX_CHARS), out = [];
  const ss = sentences(t);
  for (const s of ss) for (const k of Object.keys(TEST)) if (TEST[k](s.text)) out.push({ kind: k, quote: s.text, by: "code" });
  if (ss.some((s) => PAYWORD.test(s.text)) && !ss.some((s) => lateFee(s.text))) out.push({ kind: "no-late-fee", quote: null, by: "code" });
  return out;
}

/**
 * Merge the AI's flags with code's own. An AI flag is kept only when its quote is in ONE sentence of the contract, that
 * sentence has the kind's key words and is not one code knows is fair (negated, "upon payment in full", ...). The full
 * sentence is shown, so nothing after the quote is hidden.
 */
export function checkFlags(aiFlags, text) {
  const t = String(text).slice(0, MAX_CHARS);
  const ss = sentences(t);
  const out = [], seen = new Set();
  let dropped = 0;
  const add = (f) => { const k = `${f.kind}|${f.quote || ""}`; if (!seen.has(k)) { seen.add(k); out.push(f); } };
  for (const f of codeFlags(t)) add(f);
  for (const f of aiFlags || []) {
    if (!f || !KINDS[f.kind] || typeof f.quote !== "string") { dropped++; continue; }
    if (f.kind === "no-late-fee") continue; // an absence: decided by code above
    if (/[.!?]\s/.test(f.quote.trim())) { dropped++; continue; } // more than one sentence
    const q = findQuote(f.quote, t, { maxGap: 1 });
    if (!q || q.words < 4) { dropped++; continue; }
    const s = ss.find((x) => x.start <= q.start && q.end <= x.start + x.text.length);
    if (!s || !KEYWORDS[f.kind].test(s.text)) { dropped++; continue; }
    if (f.kind === "late-payment" && !TEST["late-payment"](s.text)) { dropped++; continue; }
    if (f.kind === "unlimited-revisions" && negatedBefore(s.text, String.raw`(?:unlimited|endless|as\s+many)`)) { dropped++; continue; }
    if (f.kind === "non-compete" && negatedBefore(s.text, "non-?compet")) { dropped++; continue; }
    if (f.kind === "ip-before-payment" && PAID_FIRST.test(s.text) && !TEST["ip-before-payment"](s.text)) { dropped++; continue; }
    if (f.kind === "termination-no-pay" && /\b(?:provided\s+that|except\s+that|but)\b[^.]*\b(?:pa(?:y|ys|id)|compensates?)\s+(?:the\s+\w+\s+)?(?:for\s+)?(?:all\s+)?(?:work|hours)\b|\b(?:shall|will)\s+(?:pay|compensate)\b[^.]*\bfor\s+(?:all\s+)?(?:work|hours)\b/i.test(s.text)) { dropped++; continue; }
    add({ kind: f.kind, quote: s.text, by: "ai" });
  }
  const order = Object.keys(KINDS);
  out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return { flags: out.map((f) => ({ ...f, label: KINDS[f.kind].label, why: KINDS[f.kind].why })), dropped };
}

/** A polite counter-proposal written by code (used when AI is not used, or as the base the AI may re-word). */
const ASK = {
  "late-payment": "payment within 30 days of each invoice",
  "no-late-fee": "a late fee of 1.5% per month on invoices paid after the due date",
  "ip-before-payment": "rights in the final work passing to you once the final invoice is paid",
  "unlimited-revisions": "two rounds of revisions included, with further rounds billed at my usual rate",
  "non-compete": "removing the non-compete, or limiting it to your direct competitors for a shorter time",
  "termination-no-pay": "payment for work completed up to the date the contract ends",
};
export function templateCounter(flags) {
  const kinds = [...new Set(flags.map((f) => f.kind))].filter((k) => ASK[k]);
  if (!kinds.length) return "";
  return `Hi,\n\nThank you for sending the contract. Before I sign, could we adjust a few points?\n\n${kinds.map((k) => `- ${ASK[k][0].toUpperCase()}${ASK[k].slice(1)}.`).join("\n")}\n\nI'm happy to talk them through. Looking forward to working together.\n\nBest,`;
}
/** What may leave the device for an AI re-wording (after the privacy receipt): the risk kinds and the asks, no clauses. */
export const counterPayload = (flags) => ({ asks: [...new Set(flags.map((f) => f.kind))].filter((k) => ASK[k]).map((k) => ASK[k]) });

/**
 * Instructions for an AI re-wording. The AI writes ONLY a friendly opening and closing; the app puts the asks (written by
 * code) between them, so the AI cannot change, drop or add a term. DATA = counterPayload (the asks only, for context).
 */
export const COUNTER_INSTRUCTIONS = `A freelancer will ask a client to change some points of a contract before signing. The points are in DATA.asks.
Write ONLY two short parts: a friendly opening (one or two short sentences) and a friendly closing (one short sentence), separated by a line with three dashes (---).
No greeting (the app writes "Hi,"). Do not list or repeat the points: the app adds them between your two parts. Use simple, warm, everyday words.
Do not write any number, date, term, fee, deadline, name or signature. Do not threaten, refuse or agree to sign. Plain text, no markdown.`;
/**
 * Every word of the AI's opening and closing must be on this list of plain, polite words, so it cannot add a term, a date,
 * a name, a threat, or agree to the contract as it is. Anything else: the app's own template is kept.
 */
const POLITE = new Set(`sign a about again ahead all also am an and any appreciate appreciated are as at be before being best both but by can chance chat clear contract
could courtesy dear delighted do excited few for forward from glad go good great grateful happy have hear help helpful here hope hoping i
i'd i'll i'm i've if in is it it's its just keen know let let's like look looking lot made me might more much my note of on one open
opportunity or our out over pleased point points possible project questions quick quickly read really reply review said see send sending
sent share short shared should signing small so some soon sounds suggest suggestions sure take talk team terms thank thanks that the them
there these they things this those through time to together touch thoughts up us very was we we're welcome well were what whenever which
while will wish with work working would you you're your yours call discuss discussing adjust adjustments adjusting couple tweak tweaks
change changes changed clarify everything feel free kind kindly mind ok okay please glad sounds simple below listed following points sent
along shape happily suits suit works convenient`.split(/\s+/));
/** The AI's opening and closing, or { problems } when they must not be used. */
export function checkCounter(text) {
  const t = String(text || "").trim();
  const parts = t.split(/\n\s*-{3,}\s*\n/);
  if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) return { problems: ["it did not give an opening and a closing"] };
  let [opening, closing] = parts.map((x) => x.trim().replace(/\s+/g, " "));
  opening = opening.replace(/^(?:hi|hello|hey|dear)\b[^,!.]{0,20}[,!.]\s*/i, "").trim(); // the app writes the greeting
  const problems = [];
  const all = `${opening} ${closing}`;
  if (!opening) problems.push("it did not give an opening");
  if (/[^A-Za-z'’ ,.!?—-]/.test(all)) problems.push("it used numbers or symbols");
  const words = all.toLowerCase().replace(/’/g, "'").match(/[a-z']+/g) || [];
  const odd = [...new Set(words.filter((w) => !POLITE.has(w)))];
  if (odd.length) problems.push(`it used words the app does not allow here: ${odd.slice(0, 6).join(", ")}`);
  if (/\b(?:happy|glad|ready|pleased|delighted|keen)\s+to\s+sign\b|\b(?:i'll|i\s+will|i'd|we'll|we\s+will)\s+sign\b|\bsign\s+(?:it|this|now|soon|today)\b|\b(as it stands|as it is|won't|will not|cannot|can't|don't|do not|refuse|accept)\b/i.test(all)) problems.push("it refuses or agrees to the contract");
  const sentencesN = (x) => (x.match(/[.!?]+(\s|$)/g) || []).length || 1;
  if (sentencesN(opening) > 2 || sentencesN(closing) > 1 || words.length > 45) problems.push("it is too long");
  return problems.length ? { problems } : { opening, closing };
}
/** The reply: the AI's opening and closing (checked) around the asks written by code. */
export function composeCounter(flags, { opening, closing }) {
  const asks = counterPayload(flags).asks;
  const cap = (x) => x[0].toUpperCase() + x.slice(1);
  return `Hi,\n\n${cap(opening)}\n\n${asks.map((a) => `- ${a[0].toUpperCase()}${a.slice(1)}.`).join("\n")}\n\n${cap(closing)}\n\nBest,`;
}
