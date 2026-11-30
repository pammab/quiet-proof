// Proof strength: a 0–100 score with transparent parts, and the next best actions with their exact gain.
// Everything here is code. The AI may only re-phrase a tip's wording (checked: same numbers, same names).
// Pure module (browser + Node).
import { monthRange, clientKeys, amountIn, countsAsIncome } from "./proof.js";

export const WINDOW = 6; // the last 6 completed calendar months
// Each English text also gets a twin { k, v } (howK, detailK; k/v on an action) so the view can show it in other
// languages (i18n/i18n.js msg()).
const say = (k, v) => (v ? { k, v } : { k });
export const PARTS = [
  { key: "months", label: "Months covered by bank statements", max: 30, how: `5 points for each of the last ${WINDOW} completed calendar months with at least 15 days of statements.`,
    howK: say("5 points for each of the last {n} completed calendar months with at least 15 days of statements.", { n: WINDOW }) },
  { key: "checked", label: "Deposits matched to an invoice or confirmed", max: 30, how: "Share of counted deposits that are cross-checked or client-confirmed, times 30.", howK: say("Share of counted deposits that are cross-checked or client-confirmed, times 30.") },
  { key: "confirmed", label: "Clients who confirmed through a link", max: 20, how: "10 points for one client, 20 for two or more.", howK: say("10 points for one client, 20 for two or more.") },
  { key: "diversity", label: "Income spread over clients", max: 20, how: "20 points when no client brings in more than half; fewer as the largest client's share grows; 0 at 100%.", howK: say("20 points when no client brings in more than half; fewer as the largest client's share grows; 0 at 100%.") },
];
export const band = (total) => (total >= 75 ? "Strong" : total >= 50 ? "Good" : "Building");

/** Points for each part from plain numbers (so a "what if" is the same function with one number changed). */
export function points({ covered, payments, matched, clientsConfirmed, top1 }) {
  const p = {
    months: 5 * Math.min(WINDOW, covered),
    checked: payments > 0 ? Math.round((30 * matched) / payments) : 0,
    confirmed: clientsConfirmed >= 2 ? 20 : clientsConfirmed === 1 ? 10 : 0,
    diversity: payments > 0 ? Math.round(20 * Math.min(1, Math.max(0, (1 - top1) / 0.5))) : 0,
  };
  return { ...p, total: p.months + p.checked + p.confirmed + p.diversity };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const money = (n, cur) => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur || "USD", maximumFractionDigits: 0 }).format(n); } catch { return `${cur} ${Math.round(n)}`; } };
const minusMonths = (ym, n) => { let [y, m] = ym.split("-").map(Number); m -= n; while (m < 1) { m += 12; y--; } return `${y}-${String(m).padStart(2, "0")}`; };
/** The last 6 completed calendar months before `today` ("YYYY-MM-DD"), oldest first. */
export const scoreWindow = (today) => monthRange(minusMonths(today.slice(0, 7), WINDOW), minusMonths(today.slice(0, 7), 1));

/**
 * @param {object} res      computeClaims({ months: WINDOW, … }) result
 * @param {object[]} payments  crossCheck().payments (to name a deposit that still needs its invoice; shown only to the owner)
 * @param {{ today: string }} opt  "YYYY-MM-DD"
 * @returns {null | { total, band, window: [from, to], parts: [{key,label,max,points,how,detail}], actions: [{key,text,gain,tab,facts,must}] }}
 */
export function proofStrength(res, payments = [], { today } = {}) {
  if (!res?.ok || !/^\d{4}-\d{2}-\d{2}$/.test(today || "")) return null;
  const window = scoreWindow(today);
  // Every part is counted over the same months: covered months inside the score window.
  const covered = new Set(res.series.map((s) => s.month).filter((m) => window.includes(m)));
  const coveredSet = covered;
  const inWindow = covered.size;
  // Deposits the user chose to count (self-reported, userChosen) are income, but they never raise the score: in
  // "checked" they are counted deposits that are not matched (they can only lower the share), they are never
  // "confirmed", and "diversity" takes the lower of the spread with and without them. "months" comes from the
  // statements alone.
  const counted = payments.filter((x) => countsAsIncome(x) && covered.has(String(x.date).slice(0, 7)));
  const keys = clientKeys(counted, payments.map((x) => x.client));
  const shareOfTop = (skipChosen) => {
    const byClient = new Map();
    counted.forEach((x, i) => { if (!(skipChosen && x.userChosen)) byClient.set(keys[i], (byClient.get(keys[i]) || 0) + Math.round(amountIn(x, res) * 100)); });
    const total = [...byClient.values()].reduce((a, b) => a + b, 0);
    return total ? Math.max(...byClient.values()) / total : 0;
  };
  const chosenN = counted.filter((x) => x.userChosen).length;
  const withoutChosen = counted.length - chosenN;
  const now = {
    covered: inWindow, payments: counted.length,
    matched: counted.filter((x) => !x.userChosen && (x.level === "cross-checked" || x.level === "client-confirmed")).length,
    clientsConfirmed: new Set(counted.map((x, i) => (!x.userChosen && x.level === "client-confirmed" ? keys[i] : null)).filter(Boolean)).size,
    // The largest client's share that gives the fewer points (a higher share); without other deposits, the share with them.
    top1: chosenN && withoutChosen ? Math.max(shareOfTop(false), shareOfTop(true)) : shareOfTop(false),
  };
  // With only chosen deposits there is no independent spread to score: "diversity" gives no points.
  const score = (x) => points(chosenN && !withoutChosen ? { ...x, top1: 1 } : x);
  const p = score(now);
  const details = {
    months: `${inWindow} of ${WINDOW} (${monthName(window[0])} – ${monthName(window.at(-1))})`,
    checked: `${now.matched} of ${now.payments} deposits`,
    confirmed: `${now.clientsConfirmed} client${now.clientsConfirmed === 1 ? "" : "s"}`,
    diversity: now.payments ? `largest client ${Math.round(now.top1 * 100)}%` : "no deposits yet",
  };
  const detailsK = {
    months: say("{n} of {max} ({from} – {to})", { n: inWindow, max: WINDOW, from: { ym: window[0] }, to: { ym: window.at(-1) } }),
    checked: say("{n} of {total} deposits", { n: now.matched, total: now.payments }),
    confirmed: now.clientsConfirmed === 1 ? say("1 client") : say("{n} clients", { n: now.clientsConfirmed }),
    diversity: now.payments ? say("largest client {pct}%", { pct: Math.round(now.top1 * 100) }) : say("no deposits yet"),
  };
  const gain = (change) => score({ ...now, ...change }).total - p.total;
  const actions = [];

  // 1. The most recent missing month of the scoring window (one step; the rest are counted in the same sentence).
  const missing = window.filter((m) => !coveredSet.has(m)).reverse();
  if (missing.length) {
    const g = gain({ covered: inWindow + 1 });
    const m = monthName(missing[0]);
    const more = missing.length - 1;
    if (g > 0) actions.push({ key: `month:${missing[0]}`, gain: g, tab: "passport", facts: more ? [m, String(more)] : [m], must: ["add|upload", "statement"],
      text: `Add the bank statement for ${m}${more ? ` (${more} more month${more === 1 ? "" : "s"} missing)` : ""}`,
      ...(!more ? say("Add the bank statement for {month}", { month: { ym: missing[0] } }) : more === 1 ? say("Add the bank statement for {month} (1 more month missing)", { month: { ym: missing[0] } })
        : say("Add the bank statement for {month} ({n} more months missing)", { month: { ym: missing[0] }, n: more })) });
  }
  // 2. The largest deposit seen only in a statement, in a month the passport counts: its invoice would cross-check it.
  const docOnly = payments.filter((x) => x.level === "documented" && coveredSet.has(String(x.date).slice(0, 7))).sort((a, b) => b.amount - a.amount)[0];
  if (docOnly) {
    const g = gain({ matched: now.matched + 1 });
    const amount = money(docOnly.amount, docOnly.currency), payer = String(docOnly.payer || "a client").slice(0, 40);
    if (g > 0) actions.push({ key: `invoice:${docOnly.key || docOnly.date}`, gain: g, tab: "passport", facts: [amount, payer, docOnly.date], must: ["add|upload", "invoice"],
      text: `Add the invoice for the ${amount} deposit from ${payer} on ${docOnly.date}`, ...say("Add the invoice for the {amount} deposit from {payer} on {date}", { amount, payer: docOnly.payer ? payer : say("a client"), date: docOnly.date }) });
  }
  // 3. A client confirmation link.
  if (now.clientsConfirmed < 2 && now.payments > 0) {
    const g = gain({ clientsConfirmed: now.clientsConfirmed + 1 });
    if (g > 0) actions.push({ key: "confirm", gain: g, tab: "confirmations", facts: [], must: ["ask", "client", "confirm", "link"],
      text: `Ask ${now.clientsConfirmed ? "another" : "a"} client to confirm a payment with a link`,
      ...(now.clientsConfirmed ? say("Ask another client to confirm a payment with a link") : say("Ask a client to confirm a payment with a link")) });
  }
  actions.sort((a, b) => b.gain - a.gain);
  return {
    total: p.total, band: band(p.total), window: [window[0], window.at(-1)],
    parts: PARTS.map((x) => ({ ...x, points: p[x.key], detail: details[x.key], detailK: detailsK[x.key] })),
    actions: actions.slice(0, 3),
  };
}

// ---------- AI wording for a tip (optional; on device only) ----------
export const tipPrompt = (text) => `Rewrite this tip as one short, friendly sentence for a freelancer. Keep every number, amount, date, month and name exactly as written. Do not add advice or new facts. Reply with the sentence only.
TIP: ${text}`;
// Words that would change the meaning or add a claim; the code's sentence never uses them.
const DENY = /\b(not|no|never|don'?t|doesn'?t|avoid|instead|without|delete\w*|remov\w*|skip\w*|stop\w*|ignor\w*|cancel\w*|send\w*|pay|paid|prove\w*|proof|landlord\w*|lender\w*|approv\w*|verif\w*|guarantee\w*|credit|loan\w*|certif\w*|official\w*|legal\w*|tax\w*)\b/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * The AI's sentence for one action, or null. Kept only when every fact (month, amount with its currency, date, payer
 * name) appears exactly, the key words are there, and nothing was added: no other digits, currency signs or
 * capitalised names, and none of the deny-listed words.
 */
export function checkTip(ai, action) {
  const out = String(ai || "").replace(/\s+/g, " ").trim().replace(/^["“]|["”]$/g, "");
  if (!out || !action || out.length > Math.min(180, String(action.text).length + 25)) return null; // re-wording, not new content
  if (DENY.test(out) && !DENY.test(action.text)) return null;
  for (const f of action.facts || []) if (!out.includes(f)) return null;
  // Each required word (or one of its alternatives, "add|upload") must be there: the verb keeps the step's direction.
  for (const w of action.must || []) if (!new RegExp(`\\b(${w.split("|").map(esc).join("|")})`, "i").test(out)) return null;
  let rest = out;
  for (const f of [...(action.facts || [])].sort((x, y) => y.length - x.length)) rest = rest.split(f).join(" "); // longest first ("$2,120" before "2")
  if (/[\d$€£¥]/.test(rest)) return null; // a number or amount that is not one of the facts
  // Capitalised words that are not the first word of a sentence must come from the code's own sentence.
  const allowed = new Set(String(action.text).match(/\b[A-Z][\w&'-]*/g) || []);
  // Including a sentence's first word: only the code's own words or a few plain openers may be capitalised.
  const caps = [...rest.matchAll(/\b[A-Z][\w&'-]*/g)].map((m) => m[0]).filter((w) => !allowed.has(w) && !/^(Quick|Tip|Next|Upload|Please)$/.test(w));
  if (caps.length) return null;
  return out;
}
