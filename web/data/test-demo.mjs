// Checks the fictional demo data set (web/data/demo, made by tools/make-demo-data.py) tells the story the demo needs:
// 12 months of statements add up, Bloom invoices match by code, Juniper and Sam need the name check, one invoice is
// unpaid, savings transfers are not income, December 2025 and February 2026 are low months, and nothing in it names a
// real brand.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parseStatementCSV } from "../intake/csv.js";
import { crossCheck, statementArithmetic } from "../checks/crosscheck.js";
import { computeClaims } from "../engine/proof.js";
import { timeline } from "../engine/timeline.js";
import { proofStrength } from "../engine/strength.js";
import { DEMO } from "./demo/truth.js";

const dir = new URL("./demo/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", dir), "utf8"));
for (const f of [...manifest.documents, ...manifest.work]) readFileSync(new URL(f.file, dir)); // every listed file exists
assert.equal(manifest.documents.filter((f) => f.kind === "invoice").length, 18);
assert.equal(manifest.documents.filter((f) => f.kind === "statement").length, 12);
assert.equal(manifest.work.length, 2);

const statements = readdirSync(dir).filter((f) => /^statement-.*\.csv$/.test(f)).sort().map((f) => {
  const r = parseStatementCSV(readFileSync(new URL(f, dir), "utf8"));
  assert.ok(r.ok, `${f}: ${r.problems}`);
  return { id: f, name: f, kind: "statement", status: "green", data: r.data };
});
assert.equal(statements.length, 11);
assert.deepEqual(statements.map((s) => s.data.period.from.slice(0, 7)), ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]);
// October 2026 is a picture: what is printed on it (the on-device model reads the same facts).
const oct = DEMO.statements["statement-2026-10.png"];
assert.deepEqual(oct.period, { from: "2026-10-01", to: "2026-10-31" });
assert.equal(oct.openingBalance, Number(statements.at(-1).data.lines.at(-1).balance ?? statements.at(-1).data.closingBalance), "October opens where September closed");
statements.push({ id: "statement-2026-10.png", name: "statement-2026-10.png", kind: "statement", status: "green", data: oct });
for (const s of statements) assert.notEqual(statementArithmetic(s).status, "mismatch", s.name);

// Invoices as the on-device model would read them (the same facts printed on the pictures and PDFs).
const inv = (number, client, date, total) => ({ id: number, name: number, kind: "invoice", status: "green", data: { kind: "invoice", number, client, date, total, currency: "USD" } });
const invoices = [
  inv("INV-1038", "Bloom Studio LLC", "2025-11-03", 2400), inv("INV-1039", "Juniper Lane Co.", "2025-11-07", 1250),
  inv("INV-1040", "Bloom Studio LLC", "2025-12-01", 2400), inv("INV-1042", "Sam Patel", "2025-12-04", 300),
  inv("INV-1044", "Bloom Studio LLC", "2026-01-05", 2400), inv("INV-1045", "Bloom Studio LLC", "2026-02-02", 1200),
  inv("INV-1046", "Bloom Studio LLC", "2026-03-02", 2400), inv("INV-1047", "Juniper Lane Co.", "2026-03-04", 1600),
  inv("INV-1048", "Bloom Studio LLC", "2026-04-01", 2400), inv("INV-1049", "Sam Patel", "2026-04-08", 400),
  inv("INV-1050", "Bloom Studio LLC", "2026-05-04", 2400), inv("INV-1051", "Juniper Lane Co.", "2026-05-20", 950),
  inv("INV-1052", "Bloom Studio LLC", "2026-06-03", 2400), inv("INV-1053", "Sam Patel", "2026-06-25", 600),
  inv("INV-1054", "Bloom Studio LLC", "2026-07-02", 2400), inv("INV-1055", "Juniper Lane Co.", "2026-08-10", 1800),
  inv("INV-1056", "Bloom Studio LLC", "2026-09-01", 2400), inv("INV-1057", "Sam Patel", "2026-10-05", 450),
];
// The generator's record of the printed facts (sample mode reads it) says the same.
assert.deepEqual(DEMO.invoices.map((d) => [d.number, d.client, d.date, d.total]), invoices.map((i) => [i.data.number, i.data.client, i.data.date, i.data.total]));
// The developer samples (web/dev/sample-files.js) use INV-1041 and INV-1043: the demo must not reuse them.
assert.ok(!invoices.some((i) => ["INV-1041", "INV-1043"].includes(i.data.number)));
// A stand-in for the on-device name check: same when the bank line contains a word of the client name.
const askName = async (line, client) => (client.toLowerCase().split(/\W+/).filter((w) => w.length >= 3).some((w) => line.toLowerCase().includes(w.slice(0, 3)) && line.toLowerCase().includes(w)) || (/JUNIPER LN/.test(line) && /Juniper/.test(client)) ? "same" : "different");
const res = await crossCheck([...statements, ...invoices], { today: "2026-11-23", askName });
assert.ok(res.arithmetic.every((a) => a.status !== "mismatch"));
const byInv = Object.fromEntries(res.payments.filter((p) => p.invoiceId).map((p) => [p.invoiceId, p]));
for (const n of ["INV-1038", "INV-1040", "INV-1044", "INV-1045", "INV-1046", "INV-1048", "INV-1050"]) assert.equal(byInv[n].level, "cross-checked", n);
assert.equal(byInv["INV-1039"].level, "cross-checked", "JUNIPER LANE CO PAYMENT = Juniper Lane Co.");
assert.equal(byInv["INV-1047"].level, "cross-checked", "JUNIPER LN DESIGN 0042 = Juniper Lane Co.");
assert.equal(byInv["INV-1042"].level, "cross-checked"); assert.equal(byInv["INV-1049"].level, "cross-checked");
assert.equal(byInv["INV-1040"].date, "2026-01-06", "December's retainer was paid in January");
assert.equal(byInv["INV-1044"].date, "2026-01-15");
assert.equal(byInv["INV-1051"].level, "cross-checked", "JUNIPER LN DESIGN 0042 = Juniper Lane Co.");
assert.equal(byInv["INV-1053"].level, "cross-checked", "MOBILE TRANSFER FROM SAM PATEL = Sam Patel");
assert.equal(byInv["INV-1055"].level, "cross-checked");
assert.ok(byInv["INV-1057"].unpaid, "INV-1057 has no deposit yet (October is in the picture statement)");
assert.equal(byInv["INV-1057"].level, "self-reported");
assert.equal(res.payments.filter((p) => p.invoiceId).length, 18, "every invoice is listed once");
assert.deepEqual(res.notCounted.map((n) => n.date), ["2025-12-19", "2026-05-28", "2026-09-29"], "transfers from savings and a refund are not income");
assert.deepEqual(res.payments.filter((p) => p.level === "documented").map((p) => [p.date, p.amount]), [["2026-08-12", 2400], ["2026-10-13", 2400]], "the August and October retainers without an invoice are documented only");

// What the passport shows: income by month over the year, the 6-month average, and proof strength.
const year = computeClaims({ payments: res.payments, statements, months: 12 });
assert.deepEqual(year.period, { from: "2025-11", to: "2026-10", months: 12 });
assert.deepEqual(year.series.map((s) => s.amount), [3650, 300, 4800, 1200, 4000, 2800, 2400, 3350, 3000, 4200, 2400, 2400]);
assert.equal(year.claims.average.value, 2875); // 34,500 / 12
const t = timeline(year);
assert.deepEqual(t.months.filter((m) => m.low).map((m) => m.month), ["2025-12", "2026-02"], "two low months (below 75% of $2,875)");
assert.equal(t.insight.text, "2 of 12 months were below 75% of your $2,875 average; the lowest was December 2025 at $300.");
const six = computeClaims({ payments: res.payments, statements, months: 6 });
assert.deepEqual(six.period, { from: "2026-05", to: "2026-10", months: 6 });
assert.equal(six.claims.average.value, 2958); // 17,750 / 6 = 2,958.33
assert.deepEqual([six.claims.clients.count, six.claims.clients.top1], [3, 81]);
const ps = proofStrength(computeClaims({ payments: res.payments, statements, months: 120 }), res.payments, { today: "2026-11-24" });
assert.deepEqual(ps.window, ["2026-05", "2026-10"]);
assert.deepEqual(Object.fromEntries(ps.parts.map((p) => [p.key, p.points])), { months: 30, checked: 23, confirmed: 0, diversity: 8 }, "all 6 scored months covered; 7 of 9 deposits matched");
assert.equal(ps.total, 61); assert.equal(ps.band, "Good");

// Fictional only: no real brands or real-looking domains in the text files.
const text = readdirSync(dir).filter((f) => /\.(csv|json)$/.test(f)).map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n");
assert.doesNotMatch(text, /adobe|trader joe|pg&e|paypal|upwork|gmail|zelle|venmo|cash ?app|stripe|\bwise\b|chase|wells fargo|bank of america|citi\b|harbor community|\.com\b/i);
console.log("demo data checks passed");
