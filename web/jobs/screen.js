// Job post check: warning signs found by CODE (quoted from the post), fit and extra warnings from private AI on this
// device (every AI warning must quote the post, or it is dropped), and a proposal for one post written in the cloud only
// after the user approves the exact data (contact details removed first). Quiet Proof never says a post is safe.
// Pure functions, tested in test-jobs.mjs.
import { findQuote } from "../scope/scope.js";

export const MAX_POSTS = 6, MAX_POST_CHARS = 2500;

/**
 * Posts separated by a line of dashes (---) or by two or more blank lines.
 * Returns { posts, skipped: pieces too short to be a post, extra: posts beyond the limit }.
 */
export function splitPosts(text) {
  const pieces = String(text || "").split(/\n\s*-{3,}\s*\n|\n\s*\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
  const long = pieces.filter((p) => p.length >= 12);
  return { posts: long.slice(0, MAX_POSTS), skipped: pieces.length - long.length, extra: Math.max(0, long.length - MAX_POSTS) };
}

// Warning signs code can see for sure. Checked by MEANING inside one clause, not by fixed phrases:
// - money going FROM the freelancer: a pay/send/buy verb whose payer is "you" (or nobody: "Pay $50 to start"), followed by
//   an amount or a fee word; or a fee/deposit/charge word next to an amount ("a $40 equipment fee", "fee of $60 applies");
// - a negation only counts when it is right before the words it negates, in the same part of the sentence
//   ("No CV needed, pay $30" is still flagged; "we never ask you to pay a fee" is not);
// - "someone else pays" only skips the one verb whose subject is that someone ("We pay you after you pay $50" is flagged).
const MONEY = String.raw`\$\s?\d[\d,.]*|\b\d[\d,.]*\s?(usd|dollars?)\b`;
const MONEY_RE = new RegExp(MONEY, "i");
const NUM = String.raw`(\d+|one|two|three|four|five|a few)`;
const FEE_WORD = String.raw`fees?|deposits?|charges?|(verification|activation|registration|processing|onboarding|membership|application|unlock|training|admin|setup|security)\s+payments?|(training|course|kit|equipment|software|license|licence|registration|materials|membership|starter|background check|processing|verification|activation|onboarding|setup|admin|application)\s+costs?|costs?\s+of\s+(the\s+)?(training|course|kit|equipment|software|license|licence|registration|materials|membership)`;
const FEE_RE = new RegExp(String.raw`\b(${FEE_WORD})\b`, "i");
const PAY_VERB = /\b(pay|send|transfer|wire|buy|purchase|spend|cover|venmo|zelle|cash ?app|paypal)\b/gi;
// a rate paid TO the freelancer, or something they send that is not money
const RATE_AFTER = new RegExp(String.raw`^(${MONEY})\s*(\/\s*|per\s+|an?\s+|each\s+)(hour|hr|h|day|week|month|project|word|page|logo|piece)\b`, "i");
const NOT_MONEY_OBJECT = /^\s+(us\s+|me\s+)?(an?\s+|the\s+|your\s+)?(invoices?|bills?|quotes?|estimates?|proposals?|portfolio|samples?|rates?|cv|resume|links?|files?)\b/i;
const OTHER_SUBJECT = /\b(we|we'?ll|we will|they|the client|clients?|customers?|buyers?|the company|employers?|our (client|company|team|customers?)s?)\s+(will\s+|would\s+|can\s+|always\s+|then\s+|also\s+|usually\s+)*$/i;
const NEGATION = /\b(never|not|no|don'?t|won'?t|doesn'?t|didn'?t|do not|will not|without|nor)\b(\s+[\w'$,]+){0,3}\s*$/i;
const COVERED = /\b(reimburs\w*|refund(ed)?\s+(to\s+)?you|we('ll| will)?\s+cover|covers?\s+(all|the|any)|covered by|on us|paid to you|we pay)\b/i;

// A part of a sentence: a negation or a subject does not reach across . ! ? ; : or a comma.
const parts = (clause) => clause.split(/\s*[,:]\s*|\s+-\s+|\s*\(\s*|\s*\)\s*/).filter(Boolean);

function freelancerPays(clause) {
  for (const part of parts(clause)) {
    for (const m of part.matchAll(PAY_VERB)) {
      const before = part.slice(0, m.index), after = part.slice(m.index + m[0].length);
      if (/^\s+(to\s+)?you\b/i.test(after)) continue; // "pay you", "send you" — money to the freelancer
      if (/^\s*(is|rate|range|will be|of|:)/i.test(after) && /^pay$/i.test(m[0])) continue; // "Pay is $30/hour" (a noun)
      if (NOT_MONEY_OBJECT.test(after)) continue;
      if (/^(venmo|zelle|cash ?app|paypal)$/i.test(m[0]) && (!/^\s+(us|me|\$|\d)/i.test(after) || /\b(via|by|with|through|using|on)\s*$/i.test(before))) continue; // "paid via PayPal" // "send an invoice for $300"
      if (OTHER_SUBJECT.test(before)) continue; // "customers pay a deposit"
      if (NEGATION.test(before)) continue;
      const rest = clause.slice(clause.indexOf(part) + m.index, clause.indexOf(part) + m.index + m[0].length + 60);
      const amount = rest.split(/[.!?;]/)[0].match(MONEY_RE);
      if ((amount && !RATE_AFTER.test(rest.split(/[.!?;]/)[0].slice(amount.index))) || FEE_RE.test(rest.split(/[.!?;,]/)[0]) || /^\s+for\s+your\s+own\b/i.test(after) || (/^(buy|purchase)$/i.test(m[0]) && /\bfrom\s+(us|our|an?\s+approved|the\s+approved|a\s+partner|our\s+partner)\b/i.test(rest))) {
        return rest.split(/[.!?;]/)[0].trim();
      }
    }
  }
  // a fee word right next to an amount, in the same part of the sentence
  if (COVERED.test(clause)) return null;
  for (const part of parts(clause)) {
    const fee = part.match(FEE_RE), money = part.match(MONEY_RE);
    if (!fee || !money) continue;
    const gap = part.slice(Math.min(fee.index, money.index), Math.max(fee.index + fee[0].length, money.index + money[0].length));
    if (gap.split(/\s+/).length > 8) continue;
    if (/\b(our|their|my|platform|agency|service|studio)'?s?\s*$/i.test(part.slice(0, fee.index))) continue; // the poster's own fees to clients
    if (RATE_AFTER.test(part.slice(money.index))) continue;
    if (NEGATION.test(part.slice(0, Math.min(fee.index, money.index)))) continue;
    if (OTHER_SUBJECT.test(part.slice(0, Math.min(fee.index, money.index)).replace(/\b(pay|send)\s+(a|an|the)?\s*$/i, ""))) continue;
    return gap.trim();
  }
  // a fee or deposit asked for without an amount ("pay a small registration fee", "a one-time onboarding charge")
  for (const part of parts(clause)) {
    const m = part.match(/\b(one[- ]time|small|refundable|security|registration|application|training|onboarding|starter|processing|activation|membership|unlock|verification|admin)\s+(fee|deposit|charge)s?\b/i);
    if (m && !NEGATION.test(part.slice(0, m.index)) && !COVERED.test(part)) return m[0];
    const is = part.match(new RegExp(String.raw`\b(registration|membership|onboarding|training|enrol?ment|access|activation|verification|the (kit|course|training|toolkit|starter pack))\s+(is|costs?|will be|comes to)\s+(${MONEY})`, "i"));
    if (is && !NEGATION.test(part.slice(0, is.index)) && !COVERED.test(part)) return is[0];
  }
  return null;
}

const MESSENGER = String.raw`telegram|whatsapp|skype|discord|kik|wechat|snapchat|instagram|viber|messenger`;
const RULES = [
  ["cheque", "Check or overpayment trick", [
    /\b(mail|send|give|post|courier)\s+(you\s+)?a\s+(check|cheque)\b/i,
    /\b(receive|get)\s+a\s+(check|cheque)\b/i,
    /\b(check|cheque)\s+(larger|bigger|more)\s+than\b/i,
    /\b(cash|deposit)\s+(it|the\s+(check|cheque))\b/i,
    /\b(send|forward|transfer|return|wire|pass)\s+(back\s+)?(the\s+|your\s+)?(rest|balance|remainder|difference|extra|excess|change|leftover)\b/i,
    /\boverpa(y|id|yment)\b/i,
    /\bkeep\s+(\$\s?\d[\d,.]*|your\s+(part|share|cut|pay))\s+and\b/i,
  ]],
  ["odd-payment", "Odd way to pay", [
    /\b(pay|paid|payments?|salary|wages?|sent|send|purchase|buy)\b[^.!?;]{0,40}\b(gift ?cards?|itunes cards?|google play cards?|steam cards?|prepaid cards?)\b/i,
    /\b(gift ?cards?|prepaid cards?)\b[^.!?;]{0,30}\b(as|for)\s+(pay|payment|salary)\b/i,
    /\bphotos? of the backs?\b/i,
    /\b(pay|paid|payments?|salary|wages?|send|transfer)\b[^.!?;]{0,30}\b(in|via|with|by|using)\s+(bitcoin|btc|eth|ethereum|usdt|usdc|crypto(currency)?|binance)\b/i,
    /\b(bitcoin|btc|crypto(currency)?|usdt)\s+only\b/i,
    /\bwallet address\b/i,
    /\b(western union|money ?gram)\b/i,
  ]],
  ["off-platform", "Wants to move off the platform", [
    new RegExp(String.raw`\b(contact|message|text|reach|add|chat|talk|write|dm|find|move|continue|switch|go|call|ping|join|speak)\b[^.!?;]{0,40}\b(on|via|at|through|over|to|in|using)\s+(${MESSENGER})\b`, "i"),
    /\b(on|via|over|through|to|using)\s+Signal\b/,
    /\b(on|via|over|through|using)\s+(telegram|whatsapp|skype|kik|wechat|viber|google hangouts)\b/i,
    new RegExp(String.raw`\b(${MESSENGER})\s*(:|@|id\b|handle\b|number\b|username\b)`, "i"),
    /\b(dm|pm)\s+(me|us)\b/i,
    /\b(outside|off)\s+(of\s+)?(the\s+|this\s+)?(platform|site|website|app|upwork|fiverr|freelancer(\.com)?)\b/i,
    /\boff[- ]platform\b/i,
    /\b(avoid|save|skip|bypass|dodge)\s+(on\s+)?(the\s+|their\s+|its\s+|the platform'?s\s+)?(platform\s+)?(fees?|commission|cut)\b/i,
    /\b(email|text|call)\s+me\s+directly\b/i,
  ]],
  ["personal-data", "Asks for private data", [
    /\b(ssn|social (security|insurance) number|national insurance number|routing number|bank (login|password|account|details|info(rmation)?|card)|account and routing|credit card|debit card|card (number|details)|mother'?s maiden name|tax id number)\b/i,
    /\b(scan|copy|photo|picture|image|selfie)\s+(of|with|holding)\s+your\s+(\w+\s+)?(id|passport|driv(er'?s|ing)\s+licen[cs]e|licen[cs]e|id card)\b/i,
    /\byour\s+(\w+\s+){0,2}(password|passcode|login( details)?|log-?in|credentials|pin( code)?|one-time code|2fa code|verification code)\b/i,
    /\b(send|provide|share|give|upload|submit|email|text)\b[^.!?;]{0,40}\b(your\s+id|a\s+selfie|passport|driv(er'?s|ing)\s+licen[cs]e|id card|date of birth|home address)\b/i,
  ]],
  ["too-good", "Pay that sounds too good", [
    new RegExp(String.raw`\b(no (experience|skills|qualifications?) (needed|required|necessary)|guaranteed|only ${NUM} hours?|easy money|from home)\b[^.!?;]*(${MONEY})\s*\+?\s*(\/\s*|per\s+|an?\s+|each\s+)?(hour|hr|day|daily|week|weekly)\b`, "i"),
    new RegExp(String.raw`(${MONEY})\s*\+?\s*(\/\s*|per\s+|an?\s+|each\s+)?(hour|hr|day|daily|week|weekly)\b[^.!?;]*\b(no (experience|skills|qualifications?) (needed|required|necessary)|guaranteed|only ${NUM} hours?|easy money|from home)\b`, "i"),
    /\b(make|earn)\s+\$\s?\d[\d,]{2,}\s*\+?\s*(a\s+|per\s+|\/\s*|each\s+)?(week|weekly|day|daily)\b/i,
    /\bguaranteed\s+\$\s?\d/i,
  ]],
  ["urgent", "Pressure to act now", [
    /\b(act (fast|now|quickly)|hurry( up)?|today only|limited (time|spots|places|seats)|don'?t miss (out|this)|urgent(ly)? hiring|hiring urgently|start today|reply (right )?now|apply (right )?now before)\b/i,
    new RegExp(String.raw`\b(expires?|valid|open|available|closes?)\b[^.!?;]{0,25}\b(in|for|within)\s+(the\s+next\s+)?${NUM}\s+(minutes?|mins?|hours?|hrs?)\b`, "i"),
    new RegExp(String.raw`\b(only|just)\s+${NUM}\s+(spots?|places?|positions?|seats?|openings?|slots?)\s+(left|remaining|available)\b`, "i"),
    /\b(reply|respond|answer|apply|confirm|decide|accept)\b[^.!?;]{0,30}\b(today|now|immediately|right away|tonight)\b[^.!?;]{0,10}\bor\b/i,
    /\bgoes?\s+to\s+(someone|somebody|another (person|candidate))\s+else\b/i,
  ]],
];
const clauses = (post) => String(post).split(/(?<=[.!?])\s+|\n+|;\s*/).map((x) => x.trim()).filter(Boolean);

/** Code's warning signs for one post: [{ kind, label, quote, by }] (the quote is the post's own words). */
export function codeFlags(post) {
  const out = [];
  const add = (kind, label, quote) => { if (!out.some((f) => f.kind === kind)) out.push({ kind, label, quote: quote.slice(0, 120), by: "code" }); };
  for (const clause of clauses(post)) {
    const fee = freelancerPays(clause);
    if (fee) add("fee", "Asks you to pay", fee);
    for (const [kind, label, patterns] of RULES) {
      if (out.some((f) => f.kind === kind)) continue;
      for (const re of patterns) {
        const m = clause.match(re);
        if (!m) continue;
        const part = clause.slice(0, m.index).split(/[,:]/).pop(); // a negation only reaches inside its own part
        if (NEGATION.test(part)) continue;
        add(kind, label, m[0]);
        break;
      }
    }
  }
  return out;
}

export function screenPrompt(posts, skills) {
  return `A freelancer is checking job posts. Their skills: ${String(skills || "").slice(0, 300)}
For each post, give how well it fits the skills (0 to 1) and list warning signs of a scam or a bad client
(asks for fees, payment off the platform, private data, vague work, pressure). Quote the post's exact words for each sign.
Return JSON only: {"posts":[{"index": number, "fit": number,
"warnings":[{"quote":"exact words from the post","why":"one short sentence"}]}]}
Never say a post is safe.
${posts.map((p, i) => `POST ${i}:\n${p.slice(0, MAX_POST_CHARS)}`).join("\n\n")}`;
}

export function validateScreen(data, n) {
  if (!data || typeof data !== "object" || !Array.isArray(data.posts)) return ["\"posts\" must be a list"];
  const problems = [];
  const seen = new Set();
  for (const p of data.posts) {
    if (!Number.isInteger(p?.index) || p.index < 0 || p.index >= n) { problems.push("a post index is out of range"); continue; }
    if (seen.has(p.index)) problems.push(`post ${p.index} appears twice`);
    seen.add(p.index);
    if (typeof p.fit !== "number" || !(p.fit >= 0 && p.fit <= 1)) problems.push(`post ${p.index}: fit must be between 0 and 1`);
    if (p.warnings != null && !Array.isArray(p.warnings)) problems.push(`post ${p.index}: warnings must be a list`);
  }
  return problems;
}

// AI reasons that would call a post safe are never shown ("seems fine", "no concerns", "not a scam", "checks out"…).
const CLAIMS_SAFE = /\b(safe|legit(imate)?|trust(worthy|ed)?|genuine|honest|reliable|verified|reputable|fine|ok(ay)?|good to go|checks? out|low[- ]risk|no risk|nothing suspicious|no (red flags?|concerns?|issues?|problems?|warning signs?)|not (a )?scam|real (company|client|business)|apply now)\b/i;

/** The user's skills that appear in the post (code, not AI): "packaging" also matches "Packaging", "labels" matches "label". */
export function matchedSkills(post, skills) {
  const text = String(post).toLowerCase();
  return String(skills || "").split(/[,;\n]+/).map((x) => x.trim()).filter((x) => x.length >= 2).filter((skill) => {
    const stem = skill.toLowerCase().replace(/(ies|es|s)$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    return new RegExp(`(^|[^a-z0-9])${stem}`, "i").test(text);
  });
}

/**
 * Merges code flags and AI answers. AI warnings are kept only when their quote (≥ 2 words, ≥ 8 characters) really is in
 * the post (shown in the post's own words); AI text that calls a post safe or trustworthy is never shown. The AI's own
 * fit sentence is not kept: the screen explains fit with the skills code finds in the post.
 * Returns [{ index, text, fit, flags, dropped }].
 */
export function mergeScreen(posts, ai) {
  const byIndex = new Map((ai?.posts || []).map((p) => [p.index, p]));
  return posts.map((text, index) => {
    const a = byIndex.get(index) || {};
    const flags = codeFlags(text);
    let dropped = 0;
    for (const w of Array.isArray(a.warnings) ? a.warnings : []) {
      const raw = typeof w?.quote === "string" ? w.quote.trim() : "";
      const q = raw.length >= 8 && raw.split(/\s+/).length >= 2 ? findQuote(raw, text) : null;
      if (!q) { dropped++; continue; }
      if (flags.some((f) => f.quote.toLowerCase() === q.text.toLowerCase())) continue;
      const why = String(w.why || "").slice(0, 160);
      flags.push({ kind: "ai", label: "Private AI noticed", quote: q.text, why: CLAIMS_SAFE.test(why) ? "" : why, by: "ai" });
    }
    const fit = typeof a.fit === "number" ? Math.min(Math.max(a.fit, 0), 1) : null;
    return { index, text, fit, flags, dropped };
  });
}

/** Private AI's fit guess in words (never a precise percentage: it is a guess, not a measurement). */
export const fitWord = (fit) => (fit == null ? null : fit >= 0.7 ? "high" : fit >= 0.4 ? "medium" : "low");

/** The post to suggest for a proposal: a good fit (≥ 0.5) with NO warning sign from either check. */
export function bestPost(results) {
  const ok = results.filter((r) => r.fit != null && r.fit >= 0.5 && !r.flags.length);
  return ok.sort((a, b) => b.fit - a.fit)[0] || null;
}

/** A post with contact details removed as far as code can see them (emails, links, domains, handles, phone numbers). */
export function stripContacts(text) {
  return String(text)
    .replace(/\b(telegram|whatsapp|signal|skype|discord|instagram|insta|tiktok|twitter|wechat|kik|snapchat|line)\s*:\s*@?[^\s,;)]+/gi, "$1: [handle removed]")
    .replace(/\b(telegram|whatsapp|signal|skype|discord|instagram|insta|tiktok|twitter|wechat|kik|snapchat|viber)\s+(id|handle|username|user ?name|name|number|account)\s*(is\s+)?:?\s*@?(?!removed\b)[^\s,;)]+/gi, "$1 $2: [handle removed]")
    .replace(/(?<![\w.@])(?=[\w.]*[_\d.])[a-z][\w.]{2,}(?=\s+(on|via|at)\s+(telegram|whatsapp|signal|skype|discord|instagram|wechat|kik|snapchat|viber)\b)/gi, "[handle removed]")
    .replace(/\blive:[^\s,;)]+/gi, "[handle removed]")
    .replace(/[\w.+-]+\s+@\s+[\w-]+(\s*\.\s*[\w-]+)*\s*\.\s*[a-z]{2,}\b/gi, "[contact removed]")
    .replace(/\b[\w.]+#\d{4}\b/g, "[handle removed]")
    .replace(/[^\s@()[\]<>]+@[\w-]+(\.[\w-]+)+/g, "[contact removed]")
    .replace(/[^\s()[\]{}<>]+\s*[[({]\s*at\s*[\])}]\s*[\w-]+(\s*([[({]\s*dot\s*[\])}]|\.)\s*[a-z]{2,})+/gi, "[contact removed]")
    .replace(/\b[\w-]+(\s+dot\s+[\w-]+)*\s+at\s+[\w-]+(\s+dot\s+[a-z]{2,})+\b/gi, "[contact removed]")
    .replace(/(^|[\s(\[,:])@[\w.]{2,}/g, "$1[handle removed]")
    .replace(/\b(https?:\/\/|www\.)[^\s,;)]*[^\s,;).]/gi, "[link removed]")
    .replace(/\b[\w-]+(\.[\w-]+)*\.(com|net|org|io|me|co|ly|gg|app|dev|example|link|page|site|xyz|(?!js\b|ts\b|py\b|rb\b|md\b|go\b|sh\b|rs\b|cs\b|vb\b)[a-z]{2})(\/[^\s,;)]*[^\s,;).])?(?=[\s,.;:)]|$)/gi, (m) => (/\.(e\.g|i\.e)$/i.test(m) ? m : "[link removed]"))
    .replace(/\+?\(?\d[\d\s().-]{5,}\d/g, (m) => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(m.trim())) return m; // a date, not a phone number
      if (/^(19|20)\d{2}\s*[-–]\s*(19|20)\d{2}$/.test(m.trim())) return m; // a year range
      const digits = m.replace(/\D/g, "").length;
      return digits >= 7 ? "[phone removed]" : m;
    });
}

export const PROPOSAL_INSTRUCTIONS = `Write a short, friendly proposal (under 140 words) from a freelancer replying to this job post.
Use only the post and the freelancer's skills and note in DATA. Do not invent past clients, numbers, prices or dates.
Plain text, no markdown, no subject line. End with "Best," and nothing after it.`;

export function proposalPayload({ post, skills, note }) {
  return { purpose: "proposal for a job post", jobPost: stripContacts(post).slice(0, MAX_POST_CHARS), freelancerSkills: String(skills || "").slice(0, 300), note: note ? String(note).slice(0, 300) : null };
}
