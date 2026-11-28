// Checks for passport claims and selective disclosure.
import assert from "node:assert";
import { computeClaims, coveredMonths, discloseClaim, claimText, clientKeys, monthRange, DISCLOSURE } from "./proof.js";

const st = (from, to) => ({ data: { period: { from, to } } });
assert.deepStrictEqual(monthRange("2025-11", "2026-02"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
// Months with fewer than 15 covered days are left out; months spanning two statements count; gaps between covered months count
assert.deepStrictEqual(coveredMonths([st("2026-01-01", "2026-01-31"), st("2026-02-20", "2026-02-28")]), ["2026-01"]);
assert.deepStrictEqual(coveredMonths([st("2026-01-02", "2026-01-20")]), ["2026-01"]);
assert.deepStrictEqual(coveredMonths([st("2026-01-02", "2026-01-20"), st("2026-03-01", "2026-03-30")]), ["2026-01", "2026-03"], "a month without statements is not counted as $0");
assert.deepStrictEqual(coveredMonths([st("2026-01-01", "2026-01-15"), st("2026-01-16", "2026-02-28")]), ["2026-01", "2026-02"]);

const pay = (date, amount, level, payer) => ({ date, amount, level, payer, currency: "USD" });
const statements = [st("2026-01-01", "2026-03-31")];
const payments = [
  pay("2026-01-12", 2400, "cross-checked", "Bloom Studio"), pay("2026-01-28", 1000, "documented", "NORTHWIND LTD WIRE"),
  pay("2026-02-14", 2400, "cross-checked", "Bloom Studio"), pay("2026-02-20", 950.5, "client-confirmed", "Juniper Lane"),
  pay("2026-03-03", 3000, "documented", "ORCHID CO"),
  pay("2026-03-09", 5000, "self-reported", "Big Invoice"),          // never counted
  pay("2026-04-02", 9999, "documented", "Outside the period"),       // not a covered month
];
const r = computeClaims({ payments, statements, rent: 1200 });
assert.ok(r.ok);
assert.deepStrictEqual(r.series.map((s) => s.amount), [3400, 3350.5, 3000]);
assert.strictEqual(r.claims.average.value, 3250);           // (3400 + 3350.5 + 3000) / 3 = 3250.17 → 3250
assert.deepStrictEqual(r.claims.monthsAbove, { above: 3, of: 3, threshold: 3000, currency: "USD" });
const { top1Raw, ...cl } = r.claims.clients;
assert.deepStrictEqual(cl, { count: 4, top1: 49, top2: 80 });  // Bloom 4800 / 9750.5 = 49%; + Orchid 3000 = 80%
assert.deepStrictEqual({ ...r.claims.rent, ratioRaw: undefined }, { rent: 1200, ratio: 2.7, ratioRaw: undefined, multiple: 3, currency: "USD" });
assert.deepStrictEqual([r.evidence.payments, r.evidence["cross-checked"], r.evidence.selfReportedNotCounted, r.evidence.clientsConfirmed], [5, 2, 1, 1]);
assert.strictEqual(computeClaims({ payments, statements: [st("2026-01-05", "2026-01-15")] }).ok, false, "11 days is too little");
assert.strictEqual(computeClaims({ payments: [...payments, { ...payments[0], currency: "EUR" }], statements }).ok, false, "mixed currencies are refused");
assert.strictEqual(computeClaims({ payments, statements, threshold: 3200 }).claims.monthsAbove.above, 2);

// Disclosure: structured values, wording by claimText()
const c = r.claims;
const T = (k, m, o) => claimText(discloseClaim(k, c[k], m, o));
assert.strictEqual(discloseClaim("average", c.average, "hide"), null);
assert.strictEqual(T("average", "exact").value, "$3,250");
assert.strictEqual(T("average", "range").value, "$3,000 – $3,500");
assert.deepStrictEqual([T("average", "yesno", { at: 3000 }).value, T("average", "yesno", { at: 3500 }).answer], ["Yes", false]);
assert.strictEqual(discloseClaim("average", c.average, "yesno").at, 3000, "default amount rounds down to 1,000");
assert.strictEqual(T("rent", "yesno").value, "No", "2.7× is below 3×");
assert.strictEqual(T("rent", "range").value, "2.5× – 3×");
assert.strictEqual(T("clients", "yesno").value, "Yes");
assert.strictEqual(T("clients", "range").value, "40% – 50%");
assert.strictEqual(T("monthsAbove", "exact").value, "3 of 3");
assert.deepStrictEqual(Object.keys(discloseClaim("average", c.average, "yesno")).sort(), ["answer", "at", "currency", "k", "mode", "months"], "yes/no never carries the exact value");
for (const [k, v] of Object.entries(c)) for (const m of ["yesno", "exact"].filter((x) => DISCLOSURE[k].includes(x))) assert.ok(!/verified/i.test(claimText(discloseClaim(k, v, m)).label), "never claims verification");
// Malformed or unknown claims produce no wording
for (const bad of [null, {}, { k: "average", mode: "exact", value: "a lot", currency: "USD", months: 3 }, { k: "average", mode: "exact", value: 5, currency: "verified by bank", months: 3 },
  { k: "x", mode: "exact" }, { k: "clients", mode: "yesno", limit: 10, answer: true }, { k: "clients", mode: "range", lo: 90, hi: 110, count: 2 }]) assert.strictEqual(claimText(bad), null);
// 50.4% from one client is "more than half"
assert.strictEqual(discloseClaim("clients", { count: 2, top1: 50, top2: 100, top1Raw: 0.504 }, "yesno").answer, false);
assert.deepStrictEqual(discloseClaim("clients", { count: 1, top1: 100, top2: 100, top1Raw: 1 }, "range").lo, 90);

// One client, two spellings: invoice client name and bank text count as ONE client
const bloom = [
  { date: "2026-01-02", amount: 2400, level: "documented", payer: "BLOOM STUDIO LLC ACH 4471", description: "BLOOM STUDIO LLC ACH 4471", currency: "USD" },
  { date: "2026-01-20", amount: 1000, level: "documented", payer: "NORTHWIND LTD WIRE", description: "NORTHWIND LTD WIRE", currency: "USD" },
  { date: "2026-02-14", amount: 2400, level: "cross-checked", payer: "Bloom Studio", client: "Bloom Studio", description: "BLOOM STUDIO LLC ACH 4471", currency: "USD" },
  { date: "2026-02-20", amount: 950, level: "cross-checked", payer: "Juniper Lane", client: "Juniper Lane", description: "JUNIPER LN DESIGN 0042", currency: "USD" },
];
const rb = computeClaims({ payments: bloom, statements: [st("2026-01-02", "2026-01-20"), st("2026-02-03", "2026-02-25")] });
assert.deepStrictEqual([rb.claims.clients.count, rb.claims.clients.top1], [3, 71]);
assert.deepStrictEqual(clientKeys([{ description: "ACH BLOOM STUDIO 0042" }], ["Bloom Studio"]), ["bloom studio"]);

console.log("passport claim checks passed");
