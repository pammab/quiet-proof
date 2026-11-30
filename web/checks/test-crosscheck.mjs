// Checks for cross-checks: statement arithmetic, duplicates, date sanity, invoice ↔ deposit matching, evidence levels.
import assert from "node:assert";
import { crossCheck, statementArithmetic, codeNameMatch, normName, matchCandidates, makeAskName, daysBetween, collectLines, invoiceDuplicates, notIncome, maxMatching } from "./crosscheck.js";
import * as M from "../ai-mock.js";

const st = (id, lines, opening = 1000, closing, name = id + ".csv", currency = "USD") => ({
  id, name, kind: "statement", status: "green",
  data: { kind: "statement", currency, period: { from: lines[0].date, to: lines.at(-1).date }, openingBalance: opening, closingBalance: closing, lines },
});
const inv = (id, number, client, date, total, currency = "USD") => ({ id, name: id + ".png", kind: "invoice", status: "green", data: { kind: "invoice", number, client, date, total, currency } });
const L = (date, description, amount, direction = "credit") => ({ date, description, amount, direction });

// 1) Arithmetic: opening + credits − debits = closing
const jan = st("jan", [L("2026-01-12", "BLOOM STUDIO LLC ACH 4471", 2400), L("2026-01-15", "RENT", 1500, "debit"), L("2026-01-28", "NORTHWIND LTD WIRE", 1000)], 1200, 3100);
assert.strictEqual(statementArithmetic(jan).status, "ok");
const bad = st("bad", jan.data.lines, 1200, 3000);
const a = statementArithmetic(bad);
assert.deepStrictEqual([a.status, a.diff], ["mismatch", -100]);
assert.strictEqual(statementArithmetic(st("nob", jan.data.lines, null, null)).status, "unknown");
// Floating point: 0.1 + 0.2 style sums still add up
assert.strictEqual(statementArithmetic(st("fp", [L("2026-01-01", "A", 0.1), L("2026-01-02", "B", 0.2)], 0, 0.3)).status, "ok");

// 2) Names: code decides obvious cases; others go to the model
assert.strictEqual(codeNameMatch("BLOOM STUDIO LLC ACH 4471", "Bloom Studio"), "same");
assert.strictEqual(codeNameMatch("NORTHWIND LTD WIRE", "Northwind Ltd"), "same");
assert.strictEqual(codeNameMatch("JLANE DESIGN PMT", "Juniper Lane"), "unknown");
assert.strictEqual(normName("ACH Deposit from BLOOM STUDIO, LLC #4471"), "bloom studio");

// 3) Matching rules: amount within $1, 0–45 days after the invoice
const i1 = inv("i1", "INV-1041", "Bloom Studio", "2026-01-08", 2400);
const credits = [{ ...L("2026-01-12", "X", 2400.5), currency: "USD", docId: "s", index: 0 }, { ...L("2026-01-05", "X", 2400), currency: "USD", docId: "s", index: 1 },
  { ...L("2026-03-01", "X", 2400), currency: "USD", docId: "s", index: 2 }, { ...L("2026-01-12", "X", 2402), currency: "USD", docId: "s", index: 3 },
  { ...L("2026-01-12", "X", 2400), currency: "EUR", docId: "s", index: 4 }];
const c = matchCandidates([i1], credits);
assert.deepStrictEqual(c.map((p) => p.line.index), [0], "before the invoice, > 45 days, > $1 and other currencies are excluded");
assert.strictEqual(daysBetween("2026-01-08", "2026-02-22"), 45);

// 4) Full run with the mock model
M._configureMock({ delay: 0, unavailable: false, fail: {} });
await M.prepareDeviceModel();
const askName = makeAskName(M);
const feb = st("feb", [L("2026-02-20", "JUNIPER LANE PMT", 950), L("2026-02-21", "ACME HOLDINGS", 300)], 3100, 4350);
const janPdf = st("jan-pdf", jan.data.lines, 1200, 3100, "jan.pdf"); // same month twice → duplicates
const docs = [jan, janPdf, feb,
  inv("i1", "INV-1041", "Bloom Studio", "2026-01-08", 2400),
  inv("i2", "INV-1042", "Northwind Ltd", "2026-01-20", 1000),
  inv("i3", "INV-1043", "Juniper Lane", "2026-02-11", 950),
  inv("i4", "INV-1044", "Orchid Co", "2026-02-15", 700),          // no deposit → self-reported
  inv("i5", "INV-1044", "Orchid Co", "2026-02-15", 700),          // duplicate invoice
  inv("i6", "INV-1045", "Bloom Studio", "2026-02-15", 300),       // amount matches ACME line but the name differs
  { id: "r", kind: "invoice", status: "red", data: null, name: "broken.png" },
];
const res = await crossCheck(docs, { today: "2026-05-01", askName });
assert.strictEqual(res.duplicates.filter((d) => d.kind === "line").length, 3, "the same statement added twice is not counted twice");
assert.strictEqual(res.duplicates.filter((d) => d.kind === "invoice").length, 1);
const lv = Object.fromEntries(res.payments.map((p) => [p.description + "|" + p.amount, p.level]));
assert.strictEqual(lv["BLOOM STUDIO LLC ACH 4471|2400"], "cross-checked");
assert.strictEqual(lv["NORTHWIND LTD WIRE|1000"], "cross-checked");
assert.strictEqual(lv["JUNIPER LANE PMT|950"], "cross-checked");
assert.strictEqual(lv["ACME HOLDINGS|300"], "documented", "a different payer name blocks the match");
assert.strictEqual(lv["Invoice INV-1044|700"], "self-reported");
assert.strictEqual(lv["Invoice INV-1045|300"], "self-reported");
assert.strictEqual(res.nameMismatches.length, 1);
assert.deepStrictEqual(res.counts, { "self-reported": 2, documented: 1, "cross-checked": 3, "client-confirmed": 0 });
assert.ok(M.callLog().every((x) => x.task === "payer-match" && x.source === "ON_DEVICE" && !x.sentToCloud), "only name questions, on device");
assert.strictEqual(res.arithmetic.length, 3);

// 5) Without the model: names code cannot decide stay unchecked (documented, with a note); nothing is sent anywhere
M._configureMock({ delay: 0, unavailable: true, fail: {} });
await M.prepareDeviceModel();
const res2 = await crossCheck(docs, { today: "2026-05-01", askName: makeAskName(M) });
const jl = res2.payments.find((p) => p.description === "JUNIPER LANE PMT");
assert.strictEqual(jl.level, "cross-checked", "code alone can match 'JUNIPER LANE PMT' to 'Juniper Lane'");
const unsure = await crossCheck([st("x", [L("2026-02-20", "JLANE DSGN 0042", 950)], null, null), inv("i3", "INV-1043", "Juniper Lane", "2026-02-11", 950)], { today: "2026-05-01", askName: makeAskName(M) });
assert.strictEqual(unsure.payments[0].level, "documented");
assert.ok(unsure.payments[0].how.includes("could not be checked"));
assert.strictEqual(unsure.payments.length, 1, "a pending match does not list the invoice again as self-reported");

// 6) Client confirmations raise the level; date sanity
const res3 = await crossCheck(docs, { today: "2026-05-01", askName, confirmations: [{ invoiceId: "i4" }] });
assert.strictEqual(res3.payments.find((p) => p.description === "Invoice INV-1044").level, "client-confirmed");
const future = await crossCheck([inv("f", "INV-9", "A", "2026-09-01", 10)], { today: "2026-05-01" });
assert.ok(future.dateIssues[0].text.includes("after today"));

// 7) Edge cases
// Names: whole words only; code never says "same" for a different company that starts the same way
assert.strictEqual(codeNameMatch("BLOOMBERG LP", "Bloom"), "unknown");
assert.strictEqual(codeNameMatch("JOANNA SMITH", "Ann"), "unknown");
assert.strictEqual(codeNameMatch("REFUND AMAZON", "Amazon"), "same", "names match; the refund is excluded as not income instead");
assert.strictEqual(codeNameMatch("BLOOMSTUDIO ACH", "Bloom Studio"), "same");
// Not income: refunds, interest, own transfers (by wording or mirrored debit in another statement)
const chk = st("chk", [L("2026-03-01", "TRANSFER FROM SAVINGS", 500), L("2026-03-02", "INTEREST PAID", 1.2), L("2026-03-03", "REFUND AMAZON", 40), L("2026-03-05", "MOVE MONEY", 800), L("2026-03-06", "BLOOM STUDIO", 300)], null, null);
const sav = st("sav", [L("2026-03-04", "TO CHECKING", 800, "debit")], null, null);
const ni = notIncome(collectLines([chk, sav]).lines);
assert.strictEqual(ni.size, 4);
const r7 = await crossCheck([chk, sav], { today: "2026-05-01" });
assert.deepStrictEqual(r7.payments.map((p) => p.description), ["BLOOM STUDIO"]);
assert.strictEqual(r7.notCounted.length, 4);
// The same deposit in two DIFFERENT accounts is kept twice; a copy of the same statement is not
const acctA = st("a", [L("2026-03-01", "CLIENT X", 200), L("2026-03-02", "RENT", 900, "debit"), L("2026-03-09", "SHOP", 30, "debit")], null, null);
const acctB = st("b", [L("2026-03-01", "CLIENT X", 200), L("2026-03-05", "OTHER", 10), L("2026-03-07", "FEE", 2, "debit")], null, null);
assert.strictEqual(collectLines([acctA, acctB]).lines.length, 6);
assert.strictEqual(collectLines([acctA, { ...acctA, id: "a2", name: "a.pdf" }]).duplicates.length, 3);
// Invoice numbers repeat across clients: not duplicates
assert.strictEqual(invoiceDuplicates([inv("n1", "001", "Alpha Co", "2026-01-01", 100), inv("n2", "001", "Beta Co", "2026-02-01", 250)]).length, 0);
assert.strictEqual(invoiceDuplicates([inv("n1", "001", "Alpha Co", "2026-01-01", 100), inv("n2", "001", "Alpha Co", "2026-01-01", 100)]).length, 1);
// Retainer: two invoices and two deposits of the same amount → both cross-checked (maximum matching)
const ret = st("ret", [L("2026-02-03", "ORCHID CO", 500), L("2026-03-03", "ORCHID CO", 500)], null, null);
const r8 = await crossCheck([ret, inv("o1", "R-1", "Orchid Co", "2026-02-01", 500), inv("o2", "R-2", "Orchid Co", "2026-03-01", 500)], { today: "2026-05-01" });
assert.deepStrictEqual(r8.counts, { "self-reported": 0, documented: 0, "cross-checked": 2, "client-confirmed": 0 });
const pairs = [{ inv: { id: "A" }, line: { docId: "s", index: 1 } }, { inv: { id: "A" }, line: { docId: "s", index: 2 } }, { inv: { id: "B" }, line: { docId: "s", index: 1 } }];
assert.strictEqual(maxMatching(pairs).length, 2, "augmenting path frees line 1 for B");
// An unchecked name never takes the invoice from a deposit whose name is confirmed; the unchecked line shows its own payer
const mix = st("mix", [L("2026-01-10", "ZQX HOLDINGS 9911", 2400), L("2026-01-12", "BLOOM STUDIO LLC", 2399.6)], null, null);
const r9 = await crossCheck([mix, inv("b1", "INV-1", "Bloom Studio", "2026-01-08", 2400)], { today: "2026-05-01" });
const zqx = r9.payments.find((p) => p.description.startsWith("ZQX"));
const bl = r9.payments.find((p) => p.description.startsWith("BLOOM"));
assert.deepStrictEqual([zqx.level, zqx.payer, bl.level], ["documented", "ZQX HOLDINGS 9911", "cross-checked"]);
// Impossible dates are flagged; a failing name check counts as "not checked"
assert.ok((await crossCheck([inv("x", "1", "A", "2026-13-45", 10)], { today: "2026-05-01" })).dateIssues[0].text.includes("impossible"));
const r10 = await crossCheck([st("y", [L("2026-02-20", "JLANE 01", 950)], null, null), inv("i3", "INV-1043", "Juniper Lane", "2026-02-11", 950)], { today: "2026-05-01", askName: async () => { throw new Error("model crashed"); } });
assert.strictEqual(r10.payments[0].level, "documented");
// Cents: no floating point drift
assert.strictEqual(statementArithmetic(st("c", [L("2026-01-01", "A", 0.07), L("2026-01-02", "B", 0.07), L("2026-01-03", "C", 0.07)], 0.01, 0.22)).status, "ok");

// 8) Income that only looks like "not income"
const am = st("am", [L("2026-03-05", "ADVANCE MEDIA GROUP ACH", 1200), L("2026-03-06", "PUBLIC INTEREST MEDIA", 800)], null, null);
const r11 = await crossCheck([am, inv("am1", "A-1", "Advance Media Group", "2026-03-01", 1200)], { today: "2026-05-01" });
assert.strictEqual(r11.payments.find((p) => p.description.startsWith("ADVANCE")).level, "cross-checked");
assert.ok(r11.payments.some((p) => p.description === "PUBLIC INTEREST MEDIA"), "an 'interest' word inside a company name is not interest");
// Consecutive months of one account: a debit on Jan 31 and a client deposit on Feb 1 are not a transfer
const m1 = st("m1", [L("2026-01-02", "CLIENT A", 100), L("2026-01-31", "CARD PAYMENT", 2400, "debit")], null, null);
const m2 = st("m2", [L("2026-02-01", "NORTHWIND LTD WIRE", 2400), L("2026-02-10", "SHOP", 5, "debit")], null, null);
assert.ok((await crossCheck([m1, m2], { today: "2026-05-01" })).payments.some((p) => p.description === "NORTHWIND LTD WIRE"));
// "Count as income" override
const r12 = await crossCheck([chk, sav], { today: "2026-05-01", countAsIncome: ["chk:0"] });
{
  const chosen = r12.payments.find((p) => p.description === "TRANSFER FROM SAVINGS");
  assert.ok(chosen, "counted");
  assert.strictEqual(chosen.level, "self-reported", "a deposit counted by choice is self-reported, not documented");
  assert.strictEqual(chosen.userChosen, true);
  assert.match(chosen.how, /You chose to count it as income, so it is self-reported/);
  assert.strictEqual(r12.counts.documented, r12.payments.filter((p) => p.level === "documented").length);
  // undone: back under "not counted"; and a key that was never excluded changes nothing
  const r12b = await crossCheck([chk, sav], { today: "2026-05-01" });
  assert.ok(!r12b.payments.some((p) => p.description === "TRANSFER FROM SAVINGS") && r12b.notCounted.some((n) => n.key === "chk:0"));
  const other = r12b.payments.find((p) => p.key.includes(":") && !p.key.startsWith("inv:"));
  if (other) {
    const r12c = await crossCheck([chk, sav], { today: "2026-05-01", countAsIncome: [other.key] });
    const same = r12c.payments.find((p) => p.key === other.key);
    assert.strictEqual(same.level, other.level); assert.ok(!same.userChosen);
  }
}
assert.ok(r12.notCounted.every((n) => n.key));
// A line whose direction code corrected into money in: self-reported and not counted until confirmed, then documented
{
  const { computeClaims } = await import("../engine/proof.js");
  const fixd = st("fx", [L("2026-03-02", "CLIENT ONE", 1000), { ...L("2026-03-10", "MYSTERY CREDIT", 900), repaired: true }, { ...L("2026-03-12", "RENT", 500, "debit"), repaired: true }], null, null);
  fixd.data.period = { from: "2026-03-01", to: "2026-03-31" };
  const a = await crossCheck([fixd], { today: "2026-05-01" });
  const p = a.payments.find((x) => x.description === "MYSTERY CREDIT");
  assert.ok(p.level === "self-reported" && p.repaired && p.repairPending && !p.userChosen);
  assert.match(p.how, /corrected by code .* not counted as income until you confirm it/);
  assert.ok(!a.payments.some((x) => x.description === "RENT"), "a line flipped into a debit has no income effect");
  const ca = computeClaims({ payments: a.payments, statements: [fixd] });
  assert.ok(ca.claims.average.value === 1000 && ca.evidence.repairPending === 1 && ca.evidence.selfReportedNotCounted === 0 && ca.evidence.userChosen === 0, "not counted until confirmed");
  const b = await crossCheck([fixd], { today: "2026-05-01", confirmedRepairs: [p.key] });
  const q = b.payments.find((x) => x.key === p.key);
  assert.ok(q.level === "documented" && q.repaired && !q.repairPending);
  assert.match(q.how, /confirmed by you/);
  assert.equal(computeClaims({ payments: b.payments, statements: [fixd] }).claims.average.value, 1900);
  // counting it "as income" by choice does not get round the confirmation
  const c = await crossCheck([fixd], { today: "2026-05-01", countAsIncome: [p.key] });
  assert.ok(c.payments.find((x) => x.key === p.key).repairPending);
}
// Short statements from two accounts sharing one same-day line are not copies
assert.strictEqual(collectLines([st("p", [L("2026-03-01", "CLIENT X", 200), L("2026-03-02", "A", 5, "debit")], null, null), st("q", [L("2026-03-01", "CLIENT X", 200), L("2026-03-03", "B", 7)], null, null)]).lines.length, 4);
// Name questions are capped per run
let n = 0;
await crossCheck([st("z", Array.from({ length: 30 }, (_, i) => L("2026-03-02", "PAYER " + i, 100)), null, null), inv("zz", "Z", "Quokka", "2026-03-01", 100)], { today: "2026-05-01", askName: async () => (n++, "unknown"), maxAsk: 5 });
assert.strictEqual(n, 5);

console.log("cross-check checks passed");

// ---------- your client list (Profile & settings): bank names for a client ----------
{
  const { aliasMatch } = await import("./crosscheck.js");
  const clients = [{ name: "Bloom Studio", aliases: ["BLM STD"] }, { name: "Juniper Lane", aliases: [] }];
  assert.strictEqual(aliasMatch("ACH BLM STD 4471", "Bloom Studio", clients), "same");
  assert.strictEqual(aliasMatch("ACH BLM STD 4471", "Juniper Lane", clients), "unknown", "another client's alias does not count");
  assert.strictEqual(aliasMatch("ACH BLM STD 4471", "Northwind", clients), "unknown", "a client not in the list");
  assert.strictEqual(aliasMatch("ACH BLM 4471", "Bloom Studio", clients), "unknown", "the whole alias must be there");
  assert.strictEqual(aliasMatch("ACH BLM STD", "Bloom Studio", []), "unknown");
  assert.strictEqual(aliasMatch("X", "", clients), "unknown");
  // never from a payment service, a common word, a too-short alias, or a line that fits another listed client
  assert.strictEqual(aliasMatch("ZELLE FROM PAT DOE", "Bloom Studio", [{ name: "Bloom Studio", aliases: ["ZELLE"] }]), "unknown");
  assert.strictEqual(aliasMatch("ACH STUDIO PAYMENT", "Bloom Studio", [{ name: "Bloom Studio", aliases: ["STUDIO"] }]), "unknown");
  assert.strictEqual(aliasMatch("ACH BLM 1", "Bloom Studio", [{ name: "Bloom Studio", aliases: ["BLM"] }]), "unknown");
  const two = [{ name: "Bloom Studio", aliases: ["BLOOM"] }, { name: "Bloom Water Co", aliases: [] }];
  assert.strictEqual(aliasMatch("ACH BLOOM WATER CO", "Bloom Studio", two), "unknown", "the line is another listed client's");
  assert.strictEqual(aliasMatch("JUNIPER LANE ACH", "Bloom Studio", [{ name: "Bloom Studio", aliases: ["Juniper Lane"] }, { name: "Juniper Lane", aliases: [] }]), "unknown");
  const { usableAlias } = await import("./crosscheck.js");
  assert.ok(usableAlias("BLM STD") && usableAlias("Bloom Studio") && !usableAlias("PayPal") && !usableAlias("Studio LLC") && !usableAlias("ABC"));
  for (const a of ["STRIPE PAYOUT", "PAYPAL INST XFER", "VENMO CASHOUT", "UPWORK", "FIVERR", "PAYONEER", "DEEL", "WESTERN UNION"]) assert.ok(!usableAlias(a), a);
  assert.strictEqual(aliasMatch("UPWORK ESCROW 123", "Bloom Studio", [{ name: "Bloom Studio", aliases: ["UPWORK"] }]), "unknown");
  // crossCheck uses it before asking private AI
  const st = { id: "s1", name: "s.csv", kind: "statement", status: "green", data: { currency: "USD", openingBalance: 0, closingBalance: 950, period: { from: "2026-03-01", to: "2026-03-31" },
    lines: [{ date: "2026-03-10", description: "ACH BLM STD 4471", amount: 950, direction: "credit" }] } };
  const inv = { id: "i1", name: "i.png", kind: "invoice", status: "green", data: { number: "7", date: "2026-03-01", client: "Bloom Studio", total: 950, currency: "USD" } };
  let asked = 0;
  const askName = async () => { asked++; return "unknown"; };
  const r = await crossCheck([st, inv], { today: "2026-04-01", askName, clients });
  assert.strictEqual(asked, 0, "no AI question when the client list answers");
  assert.ok(r.payments.some((p) => p.level === "cross-checked" && /your client list/.test(p.how || "")), "matched by the client list");
  // a payment-service alias leaves the same deposit "documented"
  const z = { ...st, data: { ...st.data, lines: [{ date: "2026-03-10", description: "ZELLE FROM PAT DOE", amount: 950, direction: "credit" }] } };
  const r2 = await crossCheck([z, inv], { today: "2026-04-01", clients: [{ name: "Bloom Studio", aliases: ["ZELLE"] }] });
  assert.ok(!r2.payments.some((p) => p.level === "cross-checked"), "a Zelle alias never cross-checks");
}
console.log("client list checks passed");
