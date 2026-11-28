// Scope guard: which of the client's new requests are outside what was agreed? The on-device AI reads both texts and
// QUOTES them; code checks every quote really appears in the texts (so nothing is invented) and writes or checks the
// change-order wording. Quiet Proof never says a request IS covered: it flags what looks outside the scope and, for the
// rest, shows the scope line the AI pointed to (with its heading) so the user decides. Pure functions, tested in
// test-scope.mjs.

export const MAX_CHARS = 3000; // per text: keeps the on-device prompt small
export const ANSWERS = ["yes", "no", "unclear"];

const NEGATIONS = new Set(["not", "no", "never", "without", "excluding", "except", "excluded", "isnt", "arent", "dont", "doesnt", "wont", "cant", "cannot", "nor", "neither", "werent", "wasnt", "didnt", "only", "unless"]);

/** Words of a text with their positions in the original string (lowercase, apostrophes dropped, whole words). */
function tokens(text) {
  const out = [];
  const re = /[\p{L}\p{N}][\p{L}\p{N}'’]*/gu;
  let m;
  while ((m = re.exec(String(text || "")))) out.push({ w: m[0].toLowerCase().replace(/['’]/g, ""), start: m.index, end: m.index + m[0].length });
  return out;
}

/**
 * Finds a quote in a text and returns the matching span of the ORIGINAL text (so the app shows the user's own words,
 * never the model's), or null. Whole words only, same order; at most `maxGap` extra words of the text may sit inside
 * the span, and none of them may be a negation ("not", "without"…), so a quote can never drop a "not".
 */
export function findQuote(quote, text, { maxGap = 2 } = {}) {
  const q = tokens(quote).map((t) => t.w), t = tokens(text);
  if (!q.length) return null;
  for (let i = 0; i < t.length; i++) {
    if (t[i].w !== q[0]) continue;
    let k = 1, j = i + 1, gaps = 0, ok = true;
    while (k < q.length && j < t.length) {
      if (t[j].w === q[k]) { k++; j++; continue; }
      if (NEGATIONS.has(t[j].w) || ++gaps > maxGap) { ok = false; break; }
      j++;
    }
    if (ok && k === q.length) return { text: String(text).slice(t[i].start, t[j - 1].end), start: t[i].start, end: t[j - 1].end, exact: gaps === 0, words: q.length };
  }
  return null;
}
export const quoted = (quote, text) => !!findQuote(quote, text);
export function scopePrompt(scope, message) {
  return `A freelancer agreed a scope of work with a client. The client has now sent a new message.
List every separate thing the client asks for in the message. For each one, say if it is inside the agreed scope.
Return JSON only: {"requests":[{"request": "the client's words, quoted exactly", "inScope": "yes" | "no" | "unclear",
"why": "one short sentence", "scopeQuote": "the exact words of the scope that cover it, or null"}]}
Do not invent requests. Quote exactly. Do not mention prices.
SCOPE:
${String(scope).slice(0, MAX_CHARS)}
MESSAGE:
${String(message).slice(0, MAX_CHARS)}`;
}

/** Problems with the model's JSON shape (empty = usable). Quotes are checked one by one in `checkRequests`. */
export function validateScope(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.requests)) return ["\"requests\" must be a list"];
  const bad = data.requests.filter((r) => !r || typeof r.request !== "string" || !ANSWERS.includes(r.inScope));
  return bad.length === data.requests.length && bad.length ? ["no request has a text and an answer (yes, no or unclear)"] : [];
}

const LIST_ITEM = /^\s*([-*•–]|\d+[.)])\s+/;

/**
 * The scope line around a span, cleaned for display, and the heading it sits under (walking up past list items and blank
 * lines: "Out of scope:", "## Not included", "EXTRAS"…). Shown in full so the user sees any exclusion around the words.
 */
export function scopeContext(text, start, end) {
  const s = String(text);
  const lineStart = s.lastIndexOf("\n", start - 1) + 1;
  const lineEnd = s.indexOf("\n", end) < 0 ? s.length : s.indexOf("\n", end);
  const line = s.slice(lineStart, lineEnd);
  // Inside a long line, keep only the sentence around the span.
  const rel = start - lineStart;
  const from = Math.max(line.slice(0, rel).search(/[^.!?]*$/), 0);
  const stop = line.slice(end - lineStart).search(/[.!?](\s|$)/);
  const sentence = line.slice(from, stop < 0 ? line.length : end - lineStart + stop + 1).replace(LIST_ITEM, "").trim().replace(/[.;,:]+$/, "");
  const above = s.slice(0, lineStart).split("\n").reverse();
  let heading = "";
  if (LIST_ITEM.test(line) || !/[.!?]\s*$/.test(above.find((l) => l.trim()) || ".")) {
    heading = (above.find((l) => l.trim() && !LIST_ITEM.test(l)) || "").replace(/^#+\s*/, "").trim();
    if (heading.length > 80 || /[.!?]$/.test(heading)) heading = "";
  }
  const label = (line.replace(LIST_ITEM, "").match(/^\s*([^:]{1,40}):/) || [])[1] || "";
  return { sentence, heading: heading.replace(/:\s*$/, ""), label };
}

/**
 * Keeps only requests whose words really are in the message (shown in the message's own words). Each request is either
 * "no" (the AI says it is outside the scope) or "check" (anything else: the user decides, seeing the scope line the AI
 * pointed to, if that line really is in the scope). Returns { requests, dropped }.
 */
export function checkRequests(requests, scope, message) {
  const out = [];
  let dropped = 0;
  for (const r of requests || []) {
    if (!r || typeof r.request !== "string" || !ANSWERS.includes(r.inScope)) { dropped++; continue; }
    const req = findQuote(r.request, message);
    if (!req || /[.!?]\s/.test(req.text)) { dropped++; continue; } // not in the message, or runs across sentences
    if (out.some((o) => o.request === req.text)) continue; // the same request twice
    const sq = typeof r.scopeQuote === "string" ? findQuote(r.scopeQuote, scope) : null;
    const where = sq ? { ...scopeContext(scope, sq.start, sq.end), start: sq.start, end: sq.end } : null;
    out.push({ request: req.text.replace(/[?.!,;:]+$/, ""), status: r.inScope === "no" ? "no" : "check", why: String(r.why || "").slice(0, 200), scope: where });
  }
  return { requests: out, dropped };
}

/** Prompt for the change-order reply (on device). Prices and days are only what the user typed. */
export function changeOrderPrompt(outOfScope, { price, days }) {
  return `Write a short, warm email reply (under 120 words) from a freelancer to a client. Plain text.
Say these requests are outside the agreed scope and offer to do them as extra work. Keep the relationship friendly.
${price ? `Mention the price for the extra work exactly as: ${price}.` : "Do not mention any price; say a quote will follow."}
${days ? `Mention the extra time exactly as: ${days} working days.` : "Do not mention any time frame."}
Do not invent numbers, dates, fees or terms. End with "Best," and nothing after it.
REQUESTS:
${outOfScope.map((r) => `- ${r}`).join("\n")}`;
}

/** The same reply written by code (when private AI is not available or its draft fails the checks). */
export function templateChangeOrder(outOfScope, { price, days }) {
  const list = outOfScope.map((r) => `- ${r}`).join("\n");
  const cost = price && days ? `I can do this as extra work for ${price}, with ${days} more working days.` : price ? `I can do this as extra work for ${price}.`
    : days ? `I can do this as extra work, with ${days} more working days; I'll send a quote.` : "I'm happy to do this as extra work and will send you a quote.";
  return `Hi,\n\nThanks for the new ideas! These go beyond what we agreed:\n${list}\n\n${cost} Everything in our current scope stays on track.\n\nBest,`;
}

/**
 * Problems with an AI change-order draft: only the typed price (same currency, not "per …") and the typed days (as days)
 * may appear; no fees, deposits, legal words, blanks, numbers in words, or time frames the user did not give.
 */
export function checkChangeOrder(text, outOfScope, { price, days }) {
  const t = String(text || "").trim();
  const problems = [];
  const num = (x) => String(Number(String(x).replace(/[,$€£]/g, "").replace(/[.,]$/, "")));
  const allowed = new Set([price || "", days ? String(days) : "", ...outOfScope].join(" ").match(/\d[\d,.]*/g)?.map(num) || []);
  const extra = [...new Set((t.match(/\d[\d,.]*/g) || []).map(num).filter((x) => !allowed.has(x)))];
  if (extra.length) problems.push(`numbers you did not type: ${extra.join(", ")}`);
  const priceNum = price ? (price.match(/\d[\d,.]*/) || [])[0] : null;
  if (priceNum && !(t.match(/\d[\d,.]*/g) || []).map(num).includes(num(priceNum))) problems.push("the price you typed is missing");
  if (priceNum) {
    const sym = (price.match(/[$€£]/) || [])[0];
    const others = (t.match(/[$€£]/g) || []).filter((c) => sym && c !== sym);
    if (others.length) problems.push("a different currency than the one you typed");
    if (new RegExp(`${priceNum.replace(/[.$]/g, "\\$&")}\\s*(per\\b|each\\b|an?\\s+(hour|day|week|month|label|page|item|piece)\\b|/)`, "i").test(t) || /\bfor each\b/i.test(t)) problems.push("it changes the price into a rate (per …)");
  }
  if (days && !new RegExp(`\\b${days}\\s+(more\\s+|extra\\s+|additional\\s+)?(working\\s+|business\\s+)?days?\\b`, "i").test(t)) problems.push("the days you typed are missing (as days)");
  if (!days && /\b(within|in|by)\s+(a|one|two|three|\d+)\s+(days?|weeks?|months?)\b|\b(next|this)\s+(week|month)\b/i.test(t)) problems.push("it promises a time frame you did not give");
  if (/\b(penalt(y|ies)|interest (rate|charges?)|late fees?|fees?|deposit|non-?refundable|upfront|in advance|legal action|lawyer|breach)\b/i.test(t)) problems.push("it adds terms (fees, deposits, penalties or legal steps)");
  if (/\[[^\]]{2,40}\]|\{[^}]{2,40}\}/.test(t)) problems.push("it has a blank to fill in");
  if (/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dollars?|euros?|pounds?)\b/i.test(t)) problems.push("it writes an amount in words");
  if (!t) problems.push("empty answer");
  return problems;
}
