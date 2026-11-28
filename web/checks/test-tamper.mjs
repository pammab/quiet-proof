// Checks for "signs of editing": PDF dates, code signals on the current documents, the AI answer check and its wording.
// Run: node web/checks/test-tamper.mjs
import assert from "node:assert/strict";
import { pdfDate, codeSignals, checkLook, lookSignals, lookTargets, docsKey, TEXT } from "./tamper.js";

assert.equal(pdfDate("D:20260105143000+01'00'"), "2026-01-05");
assert.equal(pdfDate("2026-01-05"), "2026-01-05");
assert.equal(pdfDate("D:2026"), "2026-01-01");
assert.equal(pdfDate("D:20261340"), null);
assert.equal(pdfDate(""), null);

const line = (date, amount, direction = "credit") => ({ date, amount, direction, description: "X" });
const st = (id, name, type, period, opening, closing, lines, extra = {}) => ({ id, name, type, kind: "statement", status: "green", data: { period, currency: "USD", openingBalance: opening, closingBalance: closing, lines }, ...extra });
const P = { from: "2026-03-01", to: "2026-03-31" };
const docs = [
  st("a", "march.pdf", "pdf", P, 100, 900, [line("2026-03-05", 300), line("2026-04-20", 100)]),         // 100+400 ≠ 900; one line 20 days out
  st("b", "march-copy.pdf", "pdf", P, 100, 900, [line("2026-03-05", 300)]),                              // same period/balances, different lines
  st("c", "march.csv", "csv", P, 100, 900, [line("2026-03-05", 300), line("2026-04-20", 100)]),         // same lines as "a": CSV + PDF of the same month
  st("d", "april-partial.pdf", "pdf", { from: "2026-04-01", to: "2026-04-30" }, 0, 999, [line("2026-04-02", 5)], { notes: ["Only the first 3 of 5 pages were read."] }),
  st("e", "may.csv", "csv", { from: "2026-05-01", to: "2026-05-31" }, 0, 50, [line("2026-06-03", 50)]), // 3 days out: within tolerance
  { id: "i1", name: "inv-1.pdf", type: "pdf", kind: "invoice", status: "green", data: { number: "INV-1", date: "2026-03-01", total: 500, client: "A" } },
  { id: "i2", name: "inv-1-photo.png", type: "image", kind: "invoice", status: "green", data: { number: "INV-1", date: "2026-03-01", total: 500, client: "A" } }, // plain second copy
  { id: "i3", name: "inv-2.pdf", type: "pdf", kind: "invoice", status: "green", data: { number: "INV-2", date: "2026-03-02", total: 400, client: "B" } },
  { id: "i4", name: "inv-2-new.pdf", type: "pdf", kind: "invoice", status: "green", data: { number: "INV-2", date: "2026-03-02", total: 900, client: "B" } },
  { id: "i5", name: "future.pdf", type: "pdf", kind: "invoice", status: "green", data: { number: "INV-3", date: "2027-01-01", total: 10, client: "C" } },
];
const meta = {
  a: { producer: "Bank Statements Engine 4.2", created: "D:20260401", modified: "D:20260415" },
  b: { producer: "Some Page Designer (Canva)", created: "D:20260401", modified: "D:20260401" },
  d: { producer: "Foxit PDF SDK", created: "D:20260501", modified: "D:20260501" }, // a server toolkit banks use: no warning
};
const s = codeSignals({ docs, today: "2026-11-23", pdfMeta: meta });
const texts = s.map((x) => `${x.docId}: ${x.text}`);
const has = (re) => texts.some((t) => re.test(t));
assert.ok(has(/^a: The totals do not add up: .* This can also mean one line was not read correctly/), texts.join("\n"));
assert.ok(has(/^c: The totals do not add up: Opening/) && !has(/^c: .*not read correctly/), "CSV: no reading caveat");
assert.ok(!has(/^d: The totals/), "partly read statements are not judged on totals");
assert.ok(has(/^b: Same period and balances as march\.pdf, but different money in or out/));
assert.ok(!has(/^c: Same period/), "a CSV and a PDF of the same month with the same lines are fine");
assert.ok(has(/^a: 1 line is dated more than 5 days outside/));
assert.ok(!has(/^e: .*outside/), "a few days outside the period is tolerated");
assert.ok(has(/^i4: It has the same invoice number \(INV-2\) as inv-2\.pdf, but a different amount\.$/));
assert.ok(!has(/^i2:/), "a plain second copy of an invoice is not a warning");
assert.ok(has(/^i5: Unusual date: The date is after today\.$/));
assert.ok(has(/^a: The file's details say it was changed 14 days after it was created .* Some banks do this/));
assert.ok(has(/^b: The file's details say it was last saved with a program for designing or editing pages/));
assert.ok(!has(/^d: The file's details/), "server PDF toolkits are not flagged");
assert.ok(!s.some((x) => /Canva|Foxit|Bank Statements Engine/.test(x.text)), "program names are never shown");
assert.deepEqual(codeSignals({ docs: [], today: "2026-11-23" }), []);

// AI answer check and wording
assert.deepEqual(checkLook({ edited: false, reasons: [] }), []);
assert.deepEqual(checkLook({ edited: true, reasons: [{ where: "total", why: "digits misaligned" }] }), []);
assert.ok(checkLook({ edited: true, reasons: [] }).length, "edited needs a reason");
assert.ok(checkLook({ edited: "yes", reasons: [] }).length);
assert.ok(checkLook({ edited: true, reasons: [{ where: "x" }] }).length);
assert.ok(checkLook({ edited: true, reasons: [1, 2, 3, 4].map(() => ({ where: "x", why: "y" })) }).length);
const look = lookSignals({ id: "a", name: "march.pdf" }, { edited: true, reasons: [{ where: "closing balance", why: "The digits sit higher than the line." }, { where: "top", why: "This is a forged fake, clear fraud." }] });
assert.equal(look.length, 1, "a reason that accuses is dropped");
assert.equal(look[0].text, "Private AI noticed something unusual (closing balance): “The digits sit higher than the line.”");
assert.deepEqual(lookSignals({ id: "a" }, { edited: false, reasons: [] }), []);
assert.deepEqual(lookTargets(docs).map((d) => d.id), ["a", "b", "d"], "the AI looks at statement pictures and PDFs only");
assert.notEqual(docsKey(docs), docsKey(docs.slice(1)));

for (const t of [...Object.values(TEXT), ...s.map((x) => x.text), ...look.map((x) => x.text)]) {
  assert.ok(!/\bfraud|fake|forged|verified|authentic\b/i.test(t), t);
}
assert.match(TEXT.none, /does not prove/);
assert.match(TEXT.intro, /not proof/);
// partly read + CSV of the same month: no "changed copy"; AI-read copies compared by money in/out
const csv3 = st("x", "june.csv", "csv", { from: "2026-06-01", to: "2026-06-30" }, 0, 30, [line("2026-06-02", 10), line("2026-06-03", 10), line("2026-06-04", 10)]);
const pdfPart = st("y", "june.pdf", "pdf", { from: "2026-06-01", to: "2026-06-30" }, 0, 30, [line("2026-06-02", 10)], { notes: ["Only the first 3 of 4 pages were read."] });
const pdfMisread = st("z", "june-photo.png", "image", { from: "2026-06-01", to: "2026-06-30" }, 0, 30, [line("2026-06-02", 10), line("2026-06-08", 10), line("2026-06-04", 10)]);
assert.deepEqual(codeSignals({ docs: [csv3, pdfPart, pdfMisread], today: "2026-11-23" }).filter((x) => /Same period/.test(x.text)), [], "partly read or one misread date is not a changed copy");
// a copy of an invoice read with a slightly different client name is not a warning
const c1 = { id: "c1", name: "inv.pdf", type: "pdf", kind: "invoice", status: "green", data: { number: "INV-1", date: "2026-03-01", total: 500, client: "Bloom Studio" } };
const c2 = { id: "c2", name: "inv.png", type: "image", kind: "invoice", status: "green", data: { number: "INV-1", date: "2026-03-01", total: 500.0, client: "Bloom Studio LLC" } };
assert.deepEqual(codeSignals({ docs: [c1, c2], today: "2026-11-23" }), []);
// ordinary words are kept; a reason worded as a verdict becomes one neutral line
assert.equal(lookSignals({ id: "a", name: "n" }, { edited: true, reasons: [{ where: "total", why: "The total lies slightly above the line." }] }).length, 1);
assert.deepEqual(lookSignals({ id: "a", name: "n" }, { edited: true, reasons: [{ where: "top", why: "Clearly forged." }] }).map((x) => x.text), ["Private AI noticed something unusual on this page. Look at it yourself before sharing."]);
console.log("signs-of-editing checks passed");
