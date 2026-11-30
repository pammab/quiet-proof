// Checks for document intake: CSV parsing, field validation, traffic lights, reading with the mock AI layer.
import assert from "node:assert";
import { parseAmount, parseDate, parseRows, parseStatementCSV } from "./csv.js";
import { check, light, isISODate, PROMPTS, balanceCheck, repairDirection, statementPeriod } from "./schemas.js";
import { DEMO } from "../data/demo/truth.js";
import { readPages } from "./reader.js";
import * as M from "../ai-mock.js";

// ---------- amounts and dates ----------
assert.strictEqual(parseAmount("$1,234.56"), 1234.56);
assert.strictEqual(parseAmount("(12.00)"), -12);
assert.strictEqual(parseAmount("-45.10"), -45.1);
assert.strictEqual(parseAmount("1.234,56"), 1234.56);
assert.strictEqual(parseAmount("12,50"), 12.5);
assert.strictEqual(parseAmount("1,500"), 1500);
assert.strictEqual(parseAmount("abc"), null);
assert.strictEqual(parseAmount(""), null);
assert.strictEqual(parseDate("2026-01-31"), "2026-01-31");
assert.strictEqual(parseDate("01/31/2026"), "2026-01-31");
assert.strictEqual(parseDate("31/01/2026"), "2026-01-31");
assert.strictEqual(parseDate("Jan 5, 2026"), "2026-01-05");
assert.strictEqual(parseDate("2026-02-30"), null, "impossible dates are rejected");
assert.ok(isISODate("2024-02-29") && !isISODate("2026-02-29"));

// ---------- CSV ----------
assert.deepStrictEqual(parseRows('a,"b, c",d\r\n1,"say ""hi""",3\n'), [["a", "b, c", "d"], ["1", 'say "hi"', "3"]]);
const csv1 = `Date,Description,Amount,Balance
2026-01-02,Opening deposit BLOOM STUDIO LLC ACH 4471,"2,400.00",3600.00
2026-01-05,RENT PAYMENT,-1500.00,2100.00
2026-01-20,NORTHWIND LTD WIRE,1000.00,3100.00
,,,
`;
let r = parseStatementCSV(csv1);
assert.ok(r.ok);
assert.strictEqual(r.data.lines.length, 3);
assert.deepStrictEqual(r.data.lines[1], { date: "2026-01-05", description: "RENT PAYMENT", amount: 1500, direction: "debit" });
assert.deepStrictEqual([r.data.openingBalance, r.data.closingBalance], [1200, 3100]);
assert.deepStrictEqual(r.data.period, { from: "2026-01-02", to: "2026-01-20" });
// Debit/credit columns, semicolons, newest first, US dates
const csv2 = `Posted Date;Payee;Debit;Credit;Balance
01/20/2026;NORTHWIND LTD WIRE;;1000,00;3100,00
01/05/2026;RENT;1500,00;;2100,00
01/02/2026;BLOOM STUDIO;;2400,00;3600,00`;
r = parseStatementCSV(csv2);
assert.ok(r.ok, r.problems.join());
assert.deepStrictEqual([r.data.openingBalance, r.data.closingBalance], [1200, 3100]);
assert.strictEqual(r.data.lines.filter((l) => l.direction === "credit").length, 2);
// No balance column → warning (yellow); no amount column → problem
r = parseStatementCSV("Date,Description,Amount\n2026-01-02,X,10");
assert.ok(r.ok && r.data.openingBalance === undefined && r.warnings.some((n) => n.includes("balance")));

// Header variants seen in real exports
r = parseStatementCSV(`Booking Date;Value Date;Text;Amount;Balance
02.01.2026;02.01.2026;BLOOM STUDIO;2.400,00;3.600,00
05.01.2026;05.01.2026;RENT;-1.500,00;2.100,00
13.01.2026;13.01.2026;NORTHWIND;1.000,00;3.100,00`);
assert.ok(r.ok, r.problems.join());
assert.deepStrictEqual(r.data.lines.map((l) => [l.date, l.description, l.amount]), [["2026-01-02", "BLOOM STUDIO", 2400], ["2026-01-05", "RENT", 1500], ["2026-01-13", "NORTHWIND", 1000]], "DMY decided per file, decimal comma, Text = description");
assert.deepStrictEqual([r.data.openingBalance, r.data.closingBalance], [1200, 3100]);
r = parseStatementCSV(`Transaction Date,Account Name,Description,Details,Amount
2026-01-02,Checking,BLOOM STUDIO,ACH,2400`);
assert.strictEqual(r.data.lines[0].description, "BLOOM STUDIO");
// Preamble lines before the header; DD Mon YYYY dates; DR/CR suffixes; Unicode minus; euro symbol
r = parseStatementCSV(`Statement date,2026-02-01
Account,****1234
Date,Description,Amount,Balance
31 Jan 2026,BLOOM,€2400.00 CR,3600.00
01-Feb-2026,RENT,1500.00 DR,2100.00
02 Feb 2026,FEE,−10.00,2090.00`);
assert.ok(r.ok, r.problems.join());
assert.deepStrictEqual(r.data.lines.map((l) => [l.date, l.direction, l.amount]), [["2026-01-31", "credit", 2400], ["2026-02-01", "debit", 1500], ["2026-02-02", "debit", 10]]);
assert.strictEqual(r.data.currency, "EUR");
// Indicator column
r = parseStatementCSV(`Date,Description,Amount,CR/DR
2026-01-02,BLOOM,2400,CR
2026-01-05,RENT,1500,DR`);
assert.deepStrictEqual(r.data.lines.map((l) => l.direction), ["credit", "debit"]);
// A wrong column choice is caught by the running balance check → red
r = parseStatementCSV(`Date,Description,Amount,Balance
2026-01-02,A,100,500
2026-01-03,B,100,900
2026-01-04,C,100,50`);
assert.ok(!r.ok && r.problems[0].includes("do not add up"));
// One bad row → yellow
r = parseStatementCSV(`Date,Description,Amount,Balance
2026-01-02,A,100,500
2026-01-03,B,100,600
2026-01-04,C,100,700
2026-01-05,D,100,999`);
assert.ok(r.ok && r.warnings.some((w) => w.includes("1 row")));
assert.strictEqual(parseAmount("1.500", ","), 1500);
assert.strictEqual(parseAmount("−12.5"), -12.5);
assert.strictEqual(parseDate("05/01/2026", "DMY"), "2026-01-05");
assert.strictEqual(parseDate("31-Jan-26"), "2026-01-31");
assert.strictEqual(parseAmount("12.00DR"), -12);
assert.strictEqual(parseAmount("(5.00) DR"), -5);
assert.strictEqual(parseAmount("5.00 CR"), 5);
r = parseStatementCSV("Value Date,Entry Date,Description,Amount\n2026-01-03,2026-01-02,X,10");
assert.strictEqual(r.data.lines[0].date, "2026-01-02", "Entry Date wins over Value Date");
r = parseStatementCSV("Date;Description;Amount\n2026-01-02;X;10,50");
assert.ok(r.warnings.some((w) => w.includes("currency")), "decimal comma without currency → yellow");

// ---------- intake flow (Node: in-memory store, CSV path needs no AI) ----------
const intake = await import("./intake.js");
const csvFile = () => new File(["Date,Description,Amount,Balance\n2026-01-02,A,100,600\n2026-01-03,B,-50,550\n"], "s.csv", { type: "text/csv" });
let out = await intake.addFiles([csvFile()], M);
assert.strictEqual(out.added.length, 1);
assert.strictEqual((await intake.listDocs())[0].status, "green");
out = await intake.addFiles([csvFile()], M);
assert.strictEqual(out.skipped[0].why, "This exact file is already added.");
await intake.removeDoc(out.added[0]?.id || (await intake.listDocs())[0].id);
assert.strictEqual((await intake.listDocs()).length, 0);
// Remove while the read is running: the document must not come back
const stop = intake.onDocsChange(async () => {
  const docs = await intake.listDocs();
  const d = docs.find((x) => x.status === "reading");
  if (d) { stop(); await intake.removeDoc(d.id); }
});
await intake.addFiles([csvFile()], M);
await new Promise((r) => setTimeout(r, 50));
assert.strictEqual((await intake.listDocs()).length, 0, "a document removed during a read stays removed");
// Adding the same file again after removing it works
out = await intake.addFiles([csvFile()], M);
assert.strictEqual(out.added.length, 1);
assert.ok(!parseStatementCSV("Date,Description\n2026-01-02,X").ok);
assert.ok(!parseStatementCSV("Name,Thing\nA,B").ok);

// ---------- validation ----------
const inv = { kind: "invoice", number: "1", client: "Bloom", date: "2026-01-08", dueDate: "2026-02-07", total: 2400, currency: "USD" };
assert.deepStrictEqual(check("invoice", inv, { today: "2026-05-01" }), { problems: [], warnings: [] });
assert.ok(check("invoice", { ...inv, total: -5 }).problems.length);
assert.ok(check("invoice", { ...inv, total: "2,400" }).problems.length, "amounts must be numbers");
assert.ok(check("invoice", { ...inv, currency: "$" }).problems.length);
assert.ok(check("invoice", { ...inv, date: "08/01/2026" }).problems.length);
assert.ok(check("invoice", { ...inv, client: null }).warnings.length);
assert.ok(check("invoice", { ...inv, date: "2027-01-01", dueDate: null }, { today: "2026-05-01" }).warnings.some((w) => w.includes("future")));
assert.ok(check("statement", { kind: "statement", currency: "USD", lines: [] }).problems.length);
assert.strictEqual(light({ problems: ["x"] }), "red");
assert.strictEqual(light({ warnings: ["x"] }), "yellow");
assert.strictEqual(light({}), "green");
assert.ok(PROMPTS.invoice("a.png").includes("Never guess or calculate numbers"));

// ---------- reading with the mock layer ----------
M._configureMock({ delay: 0, unavailable: false, fail: {} });
const page = [{ mimeType: "image/jpeg", data: "AAAA" }];
let res = await readPages({ ai: M, fileName: "invoice-INV-1043.png", pages: page });
assert.strictEqual(res.light, "waiting", "nothing is read before the private model is ready");
assert.strictEqual(M.callLog().length, 0);
await M.prepareDeviceModel();
res = await readPages({ ai: M, fileName: "invoice-INV-1043.png", pages: page, today: "2026-05-01" });
assert.deepStrictEqual([res.light, res.kind, res.data.total, res.source], ["green", "invoice", 950, "ON_DEVICE"]);
res = await readPages({ ai: M, fileName: "bank-statement-jan.png", pages: [page[0], page[0]], today: "2026-05-01" });
assert.strictEqual(res.kind, "statement");
assert.strictEqual(res.data.lines.length, 6, "lines from both pages are merged");
res = await readPages({ ai: M, fileName: "holiday-photo.jpg", pages: page });
assert.strictEqual(res.light, "red");
M._configureMock({ delay: 0, fail: { receipt: "all" } });
await M.prepareDeviceModel();
res = await readPages({ ai: M, fileName: "receipt-paper.png", pages: page });
assert.strictEqual(res.light, "red", "invalid answers twice → red");
assert.ok(M.callLog().every((c) => c.source === "ON_DEVICE" && c.sentToCloud === null), "documents never leave the device");

// ---------- statement balances: the check, the one-flip repair and the period (code only) ----------
const oct = DEMO.statements["statement-2026-10.png"];
assert.strictEqual(balanceCheck(oct).status, "ok", "the October sample adds up");
const flipped = { ...oct, lines: oct.lines.map((l) => (/BLOOM/.test(l.description) ? { ...l, direction: "debit" } : l)) };
assert.deepStrictEqual(balanceCheck(flipped), { status: "mismatch", diff: 480000 });
let fix = repairDirection(flipped);
assert.ok(fix && fix.line === "BLOOM STUDIO LLC ACH 4471" && fix.index === 2, "exactly one flip makes it add up");
assert.strictEqual(fix.data.lines[2].direction, "credit");
assert.strictEqual(fix.data.lines[2].repaired, true, "the flipped line is marked");
assert.ok(fix.data.lines.filter((l) => l.repaired).length === 1);
assert.strictEqual(balanceCheck(fix.data).status, "ok");
assert.strictEqual(flipped.lines[2].direction, "debit", "the input is not changed");
assert.strictEqual(repairDirection(oct), null, "nothing to repair when it adds up");
// Two lines that would both fit: not repaired (code does not pick one).
const twin = { openingBalance: 100, closingBalance: 300, lines: [{ date: "2026-01-02", description: "A", amount: 100, direction: "debit" }, { date: "2026-01-03", description: "B", amount: 100, direction: "debit" }, { date: "2026-01-04", description: "C", amount: 200, direction: "credit" }] };
assert.strictEqual(balanceCheck(twin).status, "mismatch");
assert.strictEqual(repairDirection(twin), null, "two possible flips: no repair");
// No flip fits (an amount misread): no repair.
assert.strictEqual(repairDirection({ ...oct, closingBalance: 10000 }), null);
// Within 1 cent counts as adding up.
assert.strictEqual(balanceCheck({ ...oct, closingBalance: 10211.86 }).status, "ok");
assert.strictEqual(balanceCheck({ ...oct, closingBalance: null }).status, "missing");
// The period: the header wins when it fits the lines; otherwise the line dates (never wider than what was read).
assert.deepStrictEqual(statementPeriod({ from: "2026-10-01", to: "2026-10-31" }, oct.lines), { period: { from: "2026-10-01", to: "2026-10-31" }, headerIgnored: false });
assert.deepStrictEqual(statementPeriod({ from: null, to: null }, oct.lines).period, { from: "2026-10-01", to: "2026-10-23" });
assert.deepStrictEqual(statementPeriod({ from: "2026-10-01", to: "2026-10-20" }, oct.lines), { period: { from: "2026-10-01", to: "2026-10-23" }, headerIgnored: true }, "an end before the last line is not used");
assert.deepStrictEqual(statementPeriod({ from: "2026-10-01", to: "2027-10-31" }, oct.lines).period.to, "2026-10-23", "a far-away end is not used");
assert.ok(PROMPTS.statement("s.png").includes("HEADER") && PROMPTS.statement("s.png").includes("Money in"), "the prompt asks for the header and the columns");

// Reading the October picture with the mock: one line read the wrong way (as Gemini Nano did).
const octPage = [{ mimeType: "image/png", data: "OCT" }];
M._configureMock({ delay: 0, fail: {} });
await M.prepareDeviceModel();
res = await readPages({ ai: M, fileName: "statement-2026-10.png", pages: octPage, today: "2026-11-29" });
assert.deepStrictEqual([res.light, res.data.period.to, res.warnings], ["green", "2026-10-31", []], "the sample reads green with the header's period");
M._configureMock({ delay: 0, fail: { direction: "all" } });
await M.prepareDeviceModel();
res = await readPages({ ai: M, fileName: "statement-2026-10.png", pages: octPage, today: "2026-11-29" });
assert.strictEqual(res.light, "yellow", "a statement repaired by code is yellow (check this)");
assert.deepStrictEqual(res.warnings, ["The direction of “BLOOM STUDIO LLC ACH 4471” was corrected by code so the statement adds up with its opening and closing balances."]);
assert.strictEqual(res.data.lines.find((l) => /BLOOM/.test(l.description)).direction, "credit");
assert.strictEqual(M.callLog().filter((c) => c.task === "statement").length, 2, "asked once more with the hint before repairing");
M._configureMock({ delay: 0, fail: { direction: "retry" } });
await M.prepareDeviceModel();
res = await readPages({ ai: M, fileName: "statement-2026-10.png", pages: octPage, today: "2026-11-29" });
assert.deepStrictEqual([res.light, res.warnings], ["green", []], "the retry with the hint fixed it");
// Missing balances: never green.
M._configureMock({ delay: 0, fail: { balances: "all" } });
await M.prepareDeviceModel();
res = await readPages({ ai: M, fileName: "statement-2026-10.png", pages: octPage, today: "2026-11-29" });
assert.strictEqual(res.light, "yellow");
assert.deepStrictEqual(res.warnings, ["Opening and closing balances could not be read, so this statement could not be checked."]);
assert.deepStrictEqual(res.data.period, { from: "2026-10-01", to: "2026-10-23" }, "no header period: the line dates, not more");
assert.strictEqual(M.callLog().filter((c) => c.task === "statement").length, 1, "nothing to retry without balances");
// Both wrong: two lines that do not add up and no single flip fits.
M._configureMock({ delay: 0, fail: { direction: "all", balances: "" } });
await M.prepareDeviceModel();
res = await readPages({ ai: M, fileName: "bank-statement-jan.png", pages: [page[0], page[0]], today: "2026-05-01" });
assert.strictEqual(res.light, "yellow");
assert.ok(res.warnings.includes("Money in and money out do not add up to the closing balance. Check this statement."));

console.log("intake checks passed");
