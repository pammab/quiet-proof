// "Before you share": signs that a document may have been edited. Code checks (totals, same invoice number with different
// details, unusual dates, PDF details) and, for statement pictures and PDF pages, an optional look by private AI on this
// device. Shown to the owner only, as warnings: "may have been edited", never as proof of anything.
// Pure module (browser + Node): it computes from the documents themselves, never from an older on-screen result.
import { statementArithmetic, dateIssues, codeNameMatch, normName } from "./crosscheck.js";

export const TEXT = {
  intro: "These checks look for things that often appear when a page was changed after it was made. A warning is not proof of anything: a genuine document can trigger one, and an edited one can pass.",
  none: "No signs of editing were found by these checks. This does not prove the documents are genuine.",
  advice: "If a document is genuine, you can still share. If you are not sure, download a fresh copy from your bank or invoicing tool and add that instead.",
};
export const OUTSIDE_DAYS = 5; // card statements and pending lines can sit a few days outside the printed period

/** PDF date "D:20260105143000+01'00'" (or "2026-01-05") → "2026-01-05"; null when unreadable. */
export function pdfDate(s) {
  const m = String(s || "").match(/^(?:D:)?(\d{4})(?:-?(\d{2}))?(?:-?(\d{2}))?/);
  if (!m) return null;
  const iso = `${m[1]}-${m[2] || "01"}-${m[3] || "01"}`;
  const t = new Date(iso + "T00:00:00Z");
  return isNaN(t) || t.toISOString().slice(0, 10) !== iso ? null : iso;
}
const days = (a, b) => Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 86400000);
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// Programs made for designing or editing pages (matched in the PDF's "producer"/"creator"; never shown by name). Server
// PDF toolkits that banks also use are deliberately not in this list.
const EDITORS = /photoshop|illustrator|indesign|gimp|inkscape|affinity|canva|figma|pdfescape|sejda|smallpdf|ilovepdf|pdfelement|libreoffice|openoffice|microsoft.*word/i;
// Each signal's English text also gets a twin { k, v } so the view can show it in other languages (i18n/i18n.js msg()).
const say = (k, v) => (v ? { k, v } : { k });
const twinOf = (x) => (x?.k ? { k: x.k, ...(x.v ? { v: x.v } : {}) } : null); // a crosscheck result's own twin
const lineKey = (l) => `${l.date}|${l.direction}|${Math.round(Number(l.amount) * 100)}`;
const readByAI = (d) => d.type === "image" || d.type === "pdf";
const partlyRead = (d) => (d.notes || []).some((n) => /Only the first/.test(n));
const cents = (n) => Math.round(Number(n) * 100);
/** Same client, allowing the usual variants ("Bloom Studio" vs "Bloom Studio LLC"). */
const sameClient = (a, b) => normName(a) === normName(b) || codeNameMatch(String(a || ""), String(b || "")) === "same" || codeNameMatch(String(b || ""), String(a || "")) === "same";

/**
 * Code checks on the current documents.
 * @param {{ docs: object[], today: string, pdfMeta?: Record<string, {producer?, creator?, created?, modified?}> }} p
 * @returns {{ docId, name, by: "code", text }[]}
 */
export function codeSignals({ docs, today, pdfMeta = {} }) {
  const out = [];
  const add = (doc, text, twin) => out.push({ docId: doc.id, name: doc.name, by: "code", text, ...twin });
  const statements = docs.filter((d) => d.kind === "statement" && d.data);
  const invoices = docs.filter((d) => d.kind === "invoice" && d.data);

  // 1. Totals that do not add up. For a statement read from a picture or a PDF this can also be a line that was not read.
  for (const s of statements) {
    const a = statementArithmetic(s);
    if (a.status !== "mismatch") continue;
    if (partlyRead(s)) continue; // only some pages were read: the totals cannot be judged
    const detail = twinOf(a) || a.text;
    add(s, readByAI(s) ? `The totals do not add up: ${a.text} This can also mean one line was not read correctly; check the page.` : `The totals do not add up: ${a.text}`,
      readByAI(s) ? say("The totals do not add up: {detail} This can also mean one line was not read correctly; check the page.", { detail }) : say("The totals do not add up: {detail}", { detail }));
  }
  // 2. The same invoice number with a different amount, date or client (a plain second copy is not a warning).
  const byNumber = new Map();
  for (const d of invoices) {
    const n = String(d.data.number || "").trim().toLowerCase();
    if (!n) continue;
    const prev = byNumber.get(n);
    if (!prev) { byNumber.set(n, d); continue; }
    const diff = [];
    if (cents(prev.data.total) !== cents(d.data.total)) diff.push("total");
    if (String(prev.data.date || "") !== String(d.data.date || "")) diff.push("date");
    if ((prev.data.client || d.data.client) && !sameClient(prev.data.client, d.data.client)) diff.push("client");
    const word = { total: say("amount"), date: say("date"), client: say("client") };
    const what = diff.length === 1 ? word[diff[0]] : diff.length === 2 ? say("{a} and {b}", { a: word[diff[0]], b: word[diff[1]] }) : say("{a} and {b} and {c}", { a: word[diff[0]], b: word[diff[1]], c: word[diff[2]] });
    if (diff.length) add(d, `It has the same invoice number (${d.data.number}) as ${prev.name}, but a different ${diff.map((k) => (k === "total" ? "amount" : k)).join(" and ")}.`,
      say("It has the same invoice number ({number}) as {name}, but a different {what}.", { number: d.data.number, name: prev.name, what }));
  }
  // 3. Unusual dates (impossible, after today, before 2000; due before issued).
  for (const i of dateIssues([...statements, ...invoices], today)) {
    if (/more than a year/.test(i.text)) continue; // a reading question, not a sign of editing
    out.push({ docId: i.docId, name: i.name, by: "code", text: `Unusual date: ${i.text}`, ...say("Unusual date: {detail}", { detail: twinOf(i) || i.text }) });
  }
  // 4. Two statements with the same period and balances but different contents. Partly read statements are skipped; when
  //    either was read from a picture or a PDF, money in and money out are compared (one line may be misread).
  const seen = new Map();
  const totals = (s) => { const L = s.data.lines || []; const sum = (dir) => L.filter((l) => l.direction === dir).reduce((a, l) => a + cents(l.amount), 0); return `${sum("credit")}|${sum("debit")}`; };
  for (const s of statements) {
    const p = s.data.period || {};
    if (partlyRead(s) || !p.from || !p.to || s.data.openingBalance == null || s.data.closingBalance == null) continue;
    const key = `${p.from}|${p.to}|${s.data.openingBalance}|${s.data.closingBalance}`;
    const prev = seen.get(key);
    if (!prev) { seen.set(key, s); continue; }
    const differ = readByAI(s) || readByAI(prev) ? totals(s) !== totals(prev)
      : (s.data.lines || []).map(lineKey).sort().join(";") !== (prev.data.lines || []).map(lineKey).sort().join(";");
    if (differ) add(s, `Same period and balances as ${prev.name}, but different ${readByAI(s) || readByAI(prev) ? "money in or out" : "lines"}: one of the two may be a changed copy.`,
      readByAI(s) || readByAI(prev) ? say("Same period and balances as {name}, but different money in or out: one of the two may be a changed copy.", { name: prev.name })
        : say("Same period and balances as {name}, but different lines: one of the two may be a changed copy.", { name: prev.name }));
  }
  // 5. Lines dated well outside the statement's own period.
  for (const s of statements) {
    const p = s.data.period || {};
    if (!p.from || !p.to) continue;
    const lo = addDays(p.from, -OUTSIDE_DAYS), hi = addDays(p.to, OUTSIDE_DAYS);
    const outside = (s.data.lines || []).filter((l) => l.date && (l.date < lo || l.date > hi)).length;
    if (outside) add(s, `${outside} line${outside === 1 ? " is" : "s are"} dated more than ${OUTSIDE_DAYS} days outside the statement's own period (${p.from} to ${p.to}).`,
      outside === 1 ? say("1 line is dated more than {days} days outside the statement's own period ({from} to {to}).", { days: OUTSIDE_DAYS, from: p.from, to: p.to })
        : say("{n} lines are dated more than {days} days outside the statement's own period ({from} to {to}).", { n: outside, days: OUTSIDE_DAYS, from: p.from, to: p.to }));
  }
  // 6. PDF details (statements only: freelancers often make their own invoices with design programs, which is normal).
  for (const s of statements) {
    const m = pdfMeta[s.id];
    if (!m) continue;
    const created = pdfDate(m.created), modified = pdfDate(m.modified);
    if (created && modified && days(created, modified) > 1) add(s, `The file's details say it was changed ${days(created, modified)} days after it was created (${created} → ${modified}). Some banks do this when you download an older statement; otherwise it can mean the file was edited.`,
      say("The file's details say it was changed {n} days after it was created ({created} → {modified}). Some banks do this when you download an older statement; otherwise it can mean the file was edited.", { n: days(created, modified), created, modified }));
    if (EDITORS.test(`${m.producer || ""} ${m.creator || ""}`)) add(s, "The file's details say it was last saved with a program for designing or editing pages, not by a bank's system.", say("The file's details say it was last saved with a program for designing or editing pages, not by a bank's system."));
  }
  return out;
}

// ---------- private AI look (statement pictures and PDF pages, on this device only) ----------
export const LOOK_PROMPT = `You see one page of a bank statement. Look ONLY for visual signs that the page was edited after
it was made: digits or words misaligned with their line, a different font or size inside a number or a line, smudges or boxes
behind numbers, uneven spacing, or text that looks pasted. Do not judge whether the document is genuine. Return ONLY one JSON
object: {"edited": true | false, "reasons": [{"where": "short place on the page", "why": "what looks unusual"}]}
Use at most 3 reasons. If nothing looks unusual, return {"edited": false, "reasons": []}.`;

/** Validation problems for the AI's answer (empty = usable). */
export function checkLook(d) {
  const p = [];
  if (!d || typeof d !== "object") return ["answer is not an object"];
  if (typeof d.edited !== "boolean") p.push("edited must be true or false");
  if (!Array.isArray(d.reasons)) p.push("reasons must be a list");
  else {
    if (d.reasons.length > 3) p.push("at most 3 reasons");
    d.reasons.forEach((r, i) => {
      if (!r || typeof r.where !== "string" || typeof r.why !== "string" || !r.why.trim()) p.push(`reason ${i + 1} needs "where" and "why"`);
    });
    if (d.edited === true && !d.reasons.length) p.push("give at least one reason when edited is true");
  }
  return p;
}

// Words that would turn a visual observation into an accusation or a verdict: such reasons are not shown.
const VERDICT = /\b(fraud\w*|fake\w*|forg\w*|counterfeit\w*|scam\w*|illegal\w*|crim\w*|liar|fabricat\w*|verified|genuine|authentic\w*|tamper\w*|falsif\w*|doctored)\b/i;
/** AI answer → warnings (wording by code; the AI's own words are quoted, shortened, and never called proof). */
export function lookSignals(doc, d) {
  if (!d?.edited) return [];
  const clip = (s, n) => String(s).replace(/\s+/g, " ").trim().slice(0, n);
  const kept = d.reasons.slice(0, 3).filter((r) => !VERDICT.test(`${r.where} ${r.why}`));
  // Every reason was worded as a verdict: keep one neutral line, so the finding itself is not lost.
  if (!kept.length) return [{ docId: doc.id, name: doc.name, by: "ai", text: "Private AI noticed something unusual on this page. Look at it yourself before sharing.", ...say("Private AI noticed something unusual on this page. Look at it yourself before sharing.") }];
  // The AI's own words (where, why) are quoted as they are, in whatever language it wrote them.
  return kept.map((r) => ({ docId: doc.id, name: doc.name, by: "ai",
    text: `Private AI noticed something unusual${r.where.trim() ? ` (${clip(r.where, 60)})` : ""}: “${clip(r.why, 140)}”`,
    ...(r.where.trim() ? say("Private AI noticed something unusual ({where}): “{why}”", { where: clip(r.where, 60), why: clip(r.why, 140) }) : say("Private AI noticed something unusual: “{why}”", { why: clip(r.why, 140) })) }));
}
/** Documents the private AI looks at: statements read from a picture or a PDF. */
export const lookTargets = (docs) => docs.filter((d) => d.kind === "statement" && readByAI(d));
/** A stable key for the set of documents a result belongs to. */
export const docsKey = (docs) => docs.map((d) => `${d.id}:${d.status}`).sort().join(",");
