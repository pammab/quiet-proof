// Checks for the twins of messages written by the checking code (node web/i18n/test-messages.mjs): every English message
// the engines return equals its twin filled in (fillEn), every twin's template is a key the translation check knows, and
// msg() shows the translation in other languages and the English text otherwise (also when there is no twin).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fillEn, msg, setDict, monthName } from "./i18n.js";
import { usedKeys } from "./test-i18n.mjs";
import { crossCheck, statementArithmetic, dateIssues } from "../checks/crosscheck.js";
import { codeSignals, lookSignals } from "../checks/tamper.js";
import { computeClaims } from "../engine/proof.js";
import { monthSummary } from "../engine/month.js";
import { proofStrength, WINDOW } from "../engine/strength.js";
import { timeline } from "../engine/timeline.js";
import { twinOf, SENTENCES } from "../intake/messages.js";

const keys = new Set(usedKeys());
const seen = new Map(); // family → number of messages checked
const templates = (m, out = []) => {
  if (Array.isArray(m)) { m.forEach((x) => templates(x, out)); return out; }
  out.push(m.k);
  for (const v of Object.values(m.v || {})) if (v && typeof v === "object" && "k" in v) templates(v, out);
  return out;
};
const checkTwin = (family, text, twin, where) => {
  assert.ok(twin, `${family}: no twin for "${text}" (${where})`);
  assert.equal(fillEn(twin), text, `${family}: the twin does not give the English back (${where})`);
  for (const k of templates(twin)) assert.ok(keys.has(k), `${family}: "${k}" is not a key the translation check knows`);
  seen.set(family, (seen.get(family) || 0) + 1);
};
/** Every { text, k } and every field x with a twin xK, anywhere in a result. */
function walk(family, x, path = "") {
  if (!x || typeof x !== "object") return;
  if (Array.isArray(x)) { x.forEach((y, i) => walk(family, y, `${path}[${i}]`)); return; }
  if (typeof x.text === "string" && typeof x.k === "string") checkTwin(family, x.text, x, path);
  for (const [f, v] of Object.entries(x)) {
    if (/^[a-z]+K$/.test(f) && typeof x[f.slice(0, -1)] === "string") checkTwin(family, x[f.slice(0, -1)], v, `${path}.${f}`);
    if (f !== "v") walk(family, v, `${path}.${f}`);
  }
}

// ---------- (b) cross-checks ----------
const line = (date, amount, description, direction = "credit") => ({ date, amount, direction, description });
const stmt = (id, name, period, opening, closing, lines) => ({ id, name, type: "csv", kind: "statement", status: "green", data: { period, currency: "USD", openingBalance: opening, closingBalance: closing, lines } });
const inv = (id, number, date, total, client, extra = {}) => ({ id, name: `${id}.pdf`, type: "pdf", kind: "invoice", status: "green", data: { number, date, total, client, currency: "USD", ...extra } });
const docs = [
  stmt("s1", "march.csv", { from: "2026-03-01", to: "2026-03-31" }, 100, 5000, [
    line("2026-03-05", 1200, "BLOOM STUDIO ACH"), line("2026-03-09", 800.4, "JUNIPER LANE"), line("2026-03-12", 300, "ACME WIRE"),
    line("2026-03-15", 50, "INTEREST PAID"), line("2026-03-18", 70, "REFUND STORE"), line("2026-03-20", 400, "LOAN DISBURSEMENT"),
    line("2026-03-22", 200, "TRANSFER FROM SAVINGS"), line("2026-03-25", 650, "X"), line("2026-03-26", 99, "Y"), line("2027-02-01", 5, "LATE"),
    line("1999-01-01", 5, "OLD"), line("2026-03-27", 777, "ZZTOP 555"), line("2026-03-28", 333, "DLT PAYMENTS"), line("2026-03-29", 444, "MADE LATER CO")]),
  stmt("s2", "savings.csv", { from: "2026-03-01", to: "2026-03-31" }, null, null, [line("2026-03-24", 650, "OUT", "debit")]),
  inv("i1", "INV-1", "2026-03-01", 1200, "Bloom Studio"),
  inv("i2", "INV-2", "2026-03-02", 800, "Juniper Lane"),
  inv("i3", "INV-3", "2026-03-03", 300, "Acme"),
  inv("i4", null, "2026-03-01", 99, "Zed"),
  inv("i5", "INV-5", "2026-02-01", 4000, null),
  inv("i6", "INV-6", "2026-02-01", 4100, "Nobody"),
  inv("i7", "INV-7", "2027-02-01", 10, "Late", { dueDate: "2027-01-01" }),
  inv("i8", "INV-8", "2026-03-10", 777, "Orion Partners"),
  inv("i9", "INV-9", "2026-03-10", 333, "Delta Corp"),
  { ...inv("i10", "INV-10", "2026-03-10", 444, "Made Later Co"), source: "made", addedAt: "2026-04-02T10:00:00Z" },
];
const res = await crossCheck(docs, { today: "2026-11-23", confirmations: [{ invoiceId: "i6" }, { lineKey: "s1:2" }], clients: [{ name: "Delta Corp", aliases: ["DLT PAYMENTS"] }], countAsIncome: ["s1:9"], askName: async (b) => (b === "Y" ? "same" : "unknown") });
walk("crosscheck", res);
for (const a of res.arithmetic) checkTwin("crosscheck", a.text, a, a.name);
assert.ok(res.payments.some((p) => p.level === "cross-checked") && res.payments.some((p) => p.level === "self-reported") && res.notCounted.length >= 4 && res.dateIssues.length >= 3);
walk("crosscheck", statementArithmetic(stmt("x", "x", {}, 0, 10, [line("2026-01-01", 10, "A")])));
walk("crosscheck", dateIssues([{ id: "d", name: "d", kind: "invoice", data: { date: "2026-13-01" } }, { id: "e", name: "e", kind: "receipt", data: { date: "1999-01-01" } },
  stmt("f", "f", { from: "2024-01-01", to: "2026-01-01" }, 0, 0, [line("2026-02-31", 1, "A")])], "2026-11-23"));

// ---------- (f) signs of editing ----------
const tdocs = [
  { ...stmt("a", "a.pdf", { from: "2026-03-01", to: "2026-03-31" }, 100, 900, [line("2026-03-05", 300, "X"), line("2026-04-20", 100, "X"), line("2026-04-21", 100, "X")]), type: "pdf" },
  { ...stmt("b", "b.pdf", { from: "2026-03-01", to: "2026-03-31" }, 100, 900, [line("2026-03-05", 300, "X")]), type: "pdf" },
  stmt("c", "c.csv", { from: "2026-05-01", to: "2026-05-31" }, 0, 70, [line("2026-05-05", 50, "X"), line("2026-06-20", 10, "X")]),
  stmt("c2", "c2.csv", { from: "2026-05-01", to: "2026-05-31" }, 0, 70, [line("2026-05-05", 60, "X")]),
  inv("i1", "INV-1", "2026-03-01", 500, "A"), inv("i2", "INV-1", "2026-03-02", 600, "B"), inv("i3", "INV-1", "2026-03-01", 700, "A"),
  inv("i4", "INV-4", "2026-03-01", 500, "A"), inv("i5", "INV-4", "2026-03-01", 500, "C"), inv("i6", "INV-9", "2027-01-01", 5, "A"), inv("i7", "INV-7", "2026-03-01", 10, "D"), inv("i8", "INV-7", "2026-03-05", 20, "D"),
];
const signals = codeSignals({ docs: tdocs, today: "2026-11-23", pdfMeta: { a: { producer: "Canva", created: "D:20260401", modified: "D:20260415" } } });
walk("tamper", signals);
walk("tamper", lookSignals({ id: "a", name: "a" }, { edited: true, reasons: [{ where: "top", why: "font" }, { where: " ", why: "spacing" }, { where: "x", why: "looks fake" }] }));
walk("tamper", lookSignals({ id: "a", name: "a" }, { edited: true, reasons: [{ where: "x", why: "forged" }] }));
assert.ok(signals.length >= 7, signals.map((s) => s.text).join("\n"));

// ---------- (c) your month, (d) proof strength, (e) timeline ----------
const st = (from, to) => ({ data: { period: { from, to } } });
const pay = (date, amount, payer, level = "cross-checked") => ({ date, amount, level, payer, client: payer, currency: "USD" });
const runs = [
  [[pay("2026-07-10", 3000, "Bloom"), pay("2026-08-10", 2000, "Bloom"), pay("2026-10-05", 2400, "Bloom"), pay("2026-10-20", 1200, "Juniper", "documented")], [st("2026-07-01", "2026-10-31")]],
  [[pay("2026-09-10", 2500, "Bloom"), pay("2026-10-05", 900, "Bloom")], [st("2026-09-01", "2026-10-31")]],
  [[pay("2026-09-10", 2500, "Bloom"), pay("2026-10-05", 2500, "Bloom")], [st("2026-09-01", "2026-10-31")]],
  [[pay("2026-10-05", 2500, "Bloom")], [st("2026-10-01", "2026-10-31")]],
  [[pay("2026-09-05", 2500, "Bloom")], [st("2026-09-01", "2026-10-31")]],
  [[], [st("2026-10-01", "2026-10-31")]],
  [[], [st("2026-09-01", "2026-10-31")]],
  [[pay("2026-09-10", 900, "Bloom"), pay("2026-10-05", 2500, "Bloom")], [st("2026-09-01", "2026-10-31")]],
  [[pay("2026-08-10", 3000, "Bloom"), pay("2026-09-10", 3000, "Bloom"), pay("2026-10-05", 500, "Bloom")], [st("2026-08-01", "2026-10-31")]],
  [[pay("2026-08-10", 3000, "Bloom"), pay("2026-09-10", 3000, "Bloom"), pay("2026-10-05", 3000, "Bloom")], [st("2026-08-01", "2026-10-31")]],
  [[pay("2026-06-10", 3000, "Bloom"), pay("2026-07-10", 3000, "Bloom"), pay("2026-08-10", 3000, "Bloom"), pay("2026-09-10", 100, "Bloom"), pay("2026-10-05", 100, "Bloom")], [st("2026-06-01", "2026-10-31")]],
  [[pay("2026-05-05", 100, "A", "client-confirmed"), pay("2026-06-05", 3000, "B"), pay("2026-07-05", 3000, "B"), pay("2026-08-05", 3000, "B", "documented")], [st("2026-05-01", "2026-08-31")]],
];
for (const [payments, statements] of runs) {
  for (const months of [7, 12]) {
    const claims = computeClaims({ payments, statements, months });
    walk("month", monthSummary(claims, payments, { today: "2026-11-23", statements }));
    walk("timeline", timeline(claims));
  }
  const sc = computeClaims({ payments, statements, months: WINDOW });
  walk("strength", proofStrength(sc, [...payments, pay("2026-10-06", 10, "", "documented")], { today: "2026-11-23" }));
}
walk("strength", proofStrength(computeClaims({ payments: [], statements: [st("2026-10-01", "2026-10-31")], months: WINDOW }), [], { today: "2026-11-23" }));

// ---------- (a) intake sentences ----------
for (const k of SENTENCES) assert.ok(keys.has(k), `intake: "${k}" is not a key the translation check knows`);
const samples = ["Dates read as day/month/year.", "3 row(s) without a date or amount were skipped.", "Only the first 20 of 31 pages were read.",
  "Could not read page 2 of this statement. The private AI's answer did not pass the checks twice in a row. Try \"Read again\", or use a clearer image.",
  "The direction of “BLOOM STUDIO LLC ACH 4471” was corrected by code so the statement adds up with its opening and closing balances."];
for (const s of samples) checkTwin("intake", s, twinOf(s), s);
assert.equal(twinOf("Detail: total must be a number greater than 0"), null, "technical details keep no twin");
assert.equal(twinOf("Only the first many of 31 pages were read."), null, "holes take whole numbers only");
assert.deepEqual(twinOf("The file has no rows."), { k: "The file has no rows." });
assert.deepEqual(twinOf("The direction of “RENT, OCT” was corrected by code so the statement adds up with its opening and closing balances."),
  { k: "The direction of “{line}” was corrected by code so the statement adds up with its opening and closing balances.", v: { line: "RENT, OCT" } }, "{line} takes the bank line's text");

for (const f of ["crosscheck", "tamper", "month", "strength", "timeline", "intake"]) assert.ok(seen.get(f) >= 3, `few ${f} messages checked: ${seen.get(f) || 0}`);

// ---------- msg() ----------
const pt = JSON.parse(readFileSync(new URL("./pt.json", import.meta.url), "utf8"));
const line1 = monthSummary(computeClaims({ payments: runs[0][0], statements: runs[0][1], months: 7 }), runs[0][0], { today: "2026-11-23", statements: runs[0][1] }).lines[0];
assert.equal(msg(line1.text, line1), line1.text, "English shows the code's own text");
setDict("pt", pt);
assert.equal(msg(line1.text, line1), `Em ${monthName("2026-10")} recebeu $3,600 em 2 depósitos.`);
assert.equal(msg("Stored before twins existed.", undefined), "Stored before twins existed.", "no twin: English as before");
assert.equal(msg("Not a key 2", { k: "Not a key {n}", v: { n: 2 } }), "Not a key 2", "a template without a translation falls back to English");
assert.equal(msg("Something else.", { k: "The file has no rows." }), "Something else.", "a twin that does not give the English back is ignored");
assert.equal(msg("Dates read as day/month/year.", twinOf("Dates read as day/month/year.")), pt["Dates read as day/month/year."], "intake sentences match at paint time");
const tw = signals.find((s) => /same invoice number/.test(s.text) && / and /.test(s.text));
assert.ok(tw && /mas difere em: (valor|data|cliente)(, (valor|data|cliente))? e (valor|data|cliente)\.$/.test(msg(tw.text, tw)), tw && msg(tw.text, tw));
setDict("en", {});
console.log(`code message twin checks passed (${[...seen].map(([f, n]) => `${f} ${n}`).join(", ")})`);
