// "Your month in a few lines": the latest finished month with bank statements, in up to three sentences
// computed by code (income, largest client's share, change against earlier months). Private AI may re-word the lines on
// device; each is checked with checkLine (same facts in order, only the line's own words plus a few neutral ones).
// Pure module (browser + Node).
import { clientKeys, amountIn } from "./proof.js";
import { longMonth } from "./timeline.js";

const COUNTED = new Set(["documented", "cross-checked", "client-confirmed"]);
const money = (n, cur) => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur || "USD", maximumFractionDigits: 0 }).format(n); } catch { return `${cur} ${Math.round(n)}`; } };
// Each line's English text also gets a twin { k, v } so the view can show it in other languages (i18n/i18n.js msg()).
const say = (k, v) => (v ? { k, v } : { k });
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

/**
 * @param {object} res       computeClaims() result (series = covered months)
 * @param {object[]} payments  crossCheck().payments
 * @param {{ today?: string, statements?: object[] }} [opt]  "YYYY-MM-DD": the current calendar month is not finished, so it
 *   is never summarised; with statements, a newest month covered only up to some day is marked `partialTo` (no comparison)
 * @returns {null | { month, lines: [{ key, text, facts, must, avoid }] }}
 */
export function monthSummary(res, payments = [], { today, statements } = {}) {
  if (!res?.ok || !res.series?.length) return null;
  const cur = res.claims.average.currency;
  let series = today ? res.series.filter((s) => s.month < today.slice(0, 7)) : res.series;
  // Statement cycles often stop before a month's last day: then the month is summarised "up to" that day, and it is not
  // compared with full months.
  let partialTo = null;
  if (statements && series.length) {
    const ym = series.at(-1).month;
    const [y, mo] = ym.split("-").map(Number);
    const end = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
    const until = coveredUntil(statements, ym);
    if (until && until < end) partialTo = until;
  }
  const last = series.at(-1);
  const m = last.month, name = longMonth(m);
  const deposits = payments.filter((p) => COUNTED.has(p.level) && String(p.date).slice(0, 7) === m);
  const lines = [];
  // 1. Income this month.
  const total = money(last.amount, cur);
  lines.push(deposits.length
    ? { key: "income", text: `In ${name} you received ${total} in ${plural(deposits.length, "deposit")}.`, facts: [name, total, String(deposits.length)], must: ["received|got|earned|made|came"],
      ...(deposits.length === 1 ? say("In {month} you received {total} in 1 deposit.", { month: { ym: m }, total }) : say("In {month} you received {total} in {n} deposits.", { month: { ym: m }, total, n: deposits.length })) }
    : { key: "income", text: `In ${name} no income was counted.`, facts: [name], must: ["no", "counted"], ...say("In {month} no income was counted.", { month: { ym: m } }) });
  // 2. The largest client's share of this month.
  if (deposits.length) {
    const keys = clientKeys(deposits, payments.map((p) => p.client));
    const by = new Map();
    deposits.forEach((p, i) => by.set(keys[i], (by.get(keys[i]) || 0) + Math.round(amountIn(p, res) * 100)));
    const sum = [...by.values()].reduce((a, b) => a + b, 0);
    // With two or more clients the share is never shown as 100% (it would read as "one client").
    const share = Math.min(99, Math.round((Math.max(...by.values()) / sum) * 100));
    lines.push(by.size === 1
      ? { key: "client", text: "All of it came from one client.", facts: [], must: ["all", "one|single"], ...say("All of it came from one client.") }
      : { key: "client", text: `Your largest client brought in ${share}% of it.`, facts: [`${share}%`], must: ["largest|biggest|top|main"], ...say("Your largest client brought in {pct}% of it.", { pct: share }) });
  }
  // 3. Change against the average of up to 5 earlier months with statements (not for a month covered only in part).
  const before = series.slice(-6, -1);
  if (partialTo) {
    // no comparison: the month is not fully covered
  } else if (before.length) {
    const avg = before.reduce((a, s) => a + s.amount, 0) / before.length;
    const diff = last.amount - avg;
    const avgText = money(avg, cur), n = plural(before.length, "earlier month");
    const pctN = avg >= 1 ? Math.round((Math.abs(diff) / avg) * 100) : null;
    if (Math.abs(diff) < 0.5 || pctN === 0) {
      lines.push({ key: "change", text: `That is close to your average of ${avgText} for your ${n} with statements.`, facts: [avgText, String(before.length)], must: ["close|near|similar|same"],
        ...(before.length === 1 ? say("That is close to your average of {avg} for your 1 earlier month with statements.", { avg: avgText })
          : say("That is close to your average of {avg} for your {n} earlier months with statements.", { avg: avgText, n: before.length })) });
    } else {
      const dir = diff > 0 ? "above" : "below";
      const pct = pctN != null && pctN <= 999 ? ` (${pctN}%)` : "";
      const d = money(Math.abs(diff), cur);
      lines.push({ key: "change", text: `That is ${d}${pct} ${dir} your average of ${avgText} for your ${n} with statements.`,
        facts: [d, ...(pct ? [`${pctN}%`] : []), avgText, String(before.length)],
        must: [diff > 0 ? "above|more|higher" : "below|less|lower"],
        // {pct} is " (12%)" or empty, written right after the amount
        ...(diff > 0
          ? (before.length === 1 ? say("That is {diff}{pct} above your average of {avg} for your 1 earlier month with statements.", { diff: d, pct, avg: avgText })
            : say("That is {diff}{pct} above your average of {avg} for your {n} earlier months with statements.", { diff: d, pct, avg: avgText, n: before.length }))
          : (before.length === 1 ? say("That is {diff}{pct} below your average of {avg} for your 1 earlier month with statements.", { diff: d, pct, avg: avgText })
            : say("That is {diff}{pct} below your average of {avg} for your {n} earlier months with statements.", { diff: d, pct, avg: avgText, n: before.length }))) });
    }
  } else {
    lines.push({ key: "change", text: "It is your first month with bank statements, so there is nothing to compare it with yet.", facts: [], must: ["first", "nothing"], ...say("It is your first month with bank statements, so there is nothing to compare it with yet.") });
  }
  return { month: m, lines, partialTo };
}

/**
 * The last day of month `ym` covered without a gap from statements that reach into it (consecutive statements are
 * joined; a chain may start at any statement that covers part of the month). null when none reaches it.
 */
export function coveredUntil(statements, ym) {
  const first = `${ym}-01`;
  const ps = statements.map((s) => s.data?.period).filter((p) => p?.from && p?.to && p.to >= first).sort((a, b) => (a.from < b.from ? -1 : 1));
  const dayAfter = (d) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
  let best = null;
  for (let i = 0; i < ps.length; i++) {
    let reach = ps[i].to;
    for (let j = i + 1; j < ps.length; j++) if (ps[j].from <= dayAfter(reach) && ps[j].to > reach) reach = ps[j].to;
    if (!best || reach > best) best = reach;
  }
  return best;
}

export const summaryPrompt = (lines) => `Rewrite each of these ${lines.length} lines about a freelancer's month in plain, friendly words. Keep every number, amount, percentage and month exactly as written, keep the meaning, and do not add advice or new facts. Reply with exactly ${lines.length} lines, one per line, in the same order, with no labels, numbers or bullets in front, nothing else.
${lines.map((l, i) => `LINE ${i + 1}: ${l.text}`).join("\n")}`;

// ---------- checking a re-worded line ----------
// Neutral words a re-wording may use besides the code's own words and the facts. Anything else (each, only, at least,
// less, almost, verified, stop, year, after, best, plus, except …) is refused, so the meaning cannot drift.
// Words that carry meaning (client, deposit, month, average, income, paid, received …) are allowed only when the line's
// own text or its required words contain them.
const NEUTRAL = new Set("a an the you your you've you're it it's its that that's this these there there's here here's so and in on for of with to was were is are has had have than as by altogether overall".split(" "));
const words = (s) => (String(s).toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) || []);
/** Strips what a model often adds around a line: "LINE 2:", "2.", "- ", "* ", markdown emphasis, quotes. */
export function cleanLine(s) {
  let t = String(s || "").replace(/\*\*|__|`/g, "").trim();
  for (let i = 0; i < 3; i++) t = t.replace(/^(?:line\s*\d+\s*[:.)-]|\d+\s*[.)]|[-*•])\s*/i, "");
  return t.replace(/^["“]|["”]$/g, "").trim();
}
/** Each fact in order as a whole token; every other word from the code's line, the required words or the neutral list. */
export function checkLine(ai, line) {
  const out = cleanLine(ai);
  if (!out || out.length > line.text.length + 40) return null;
  let rest = out, from = 0;
  for (const f of line.facts) {
    const re = new RegExp(`(?<![\\d.,$€£])${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\d|,\\d|\\.\\d)`, "g");
    re.lastIndex = from;
    const m = re.exec(out);
    if (!m) return null;
    from = m.index + m[0].length;
  }
  for (const f of [...line.facts].sort((a, b) => b.length - a.length)) rest = rest.split(f).join(" ");
  if (/[\d$€£¥%]/.test(rest)) return null; // a number that is not one of the facts
  const allowed = new Set([...words(line.text), ...NEUTRAL, ...line.must.flatMap((m) => m.split("|"))]);
  if (words(rest).some((w) => !allowed.has(w))) return null;
  for (const m of line.must) if (!new RegExp(`\\b(${m})\\b`, "i").test(out)) return null;
  return out;
}
