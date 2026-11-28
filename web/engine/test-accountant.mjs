// Checks for the accountant pack (node web/engine/test-accountant.mjs).
import assert from "node:assert/strict";
import { buildPack, categoryOf, cell, csv } from "./accountant.js";
import { makeZip, readZip, crc32, safeName } from "../lib/zip.js";

// categories (code, from what was read on the device)
assert.equal(categoryOf({ merchant: "Adobe Systems", category: null }), "Software & subscriptions");
assert.equal(categoryOf({ merchant: "Bolt", category: "transport" }), "Travel");
assert.equal(categoryOf({ merchant: "Corner Shop", category: null }), "Other");
// CSV cells: quotes, commas, and no formulas
assert.equal(cell('Bloom "Studio", LLC'), '"Bloom ""Studio"", LLC"');
assert.equal(cell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
assert.equal(cell("-5 refund"), "'-5 refund");
assert.equal(cell(-5), "-5");
assert.equal(csv([["a", 1], ["b", 2]]), "a,1\r\nb,2\r\n");

const payments = [
  { date: "2026-05-03", amount: 1000, currency: "USD", payer: "Bloom Studio", level: "cross-checked" },
  { date: "2026-05-20", amount: 500, currency: "USD", payer: "ACH 7731", level: "documented" },
  { date: "2026-06-04", amount: 1500.5, currency: "USD", payer: "Juniper Lane", level: "client-confirmed" },
  { date: "2026-04-30", amount: 999, currency: "USD", payer: "outside", level: "documented" }, // before the months: left out
];
payments.push({ date: "2026-05-25", amount: 4000, currency: "USD", payer: "unpaid", level: "self-reported", unpaid: true },
  { date: "2026-05-26", amount: 700, currency: "USD", payer: "confirmed but unpaid", level: "client-confirmed", unpaid: true },
  { date: "2026-06-20", amount: 300, currency: "EUR", payer: "Lumen", level: "documented" });
const receipts = [
  { name: "adobe.png", data: { merchant: "Adobe", date: "2026-05-10", total: 54.99, currency: "USD", category: "software" } },
  { name: "taxi.jpg", data: { merchant: "Bolt", date: "2026-06-11", total: 12.5, currency: "USD", category: null } },
  { name: "bad.jpg", data: { merchant: "X", date: "June", total: 3, currency: "USD" } }, // no valid date: left out
];
const pack = buildPack({ payments, months: ["2026-05", "2026-06"], receipts, incomeTaxRate: 0.1, today: "2026-11-23", name: "Ana R." });
const f = Object.fromEntries(pack.files.map((x) => [x.name, x.text]));
assert.deepEqual(Object.keys(f), ["income-by-month.csv", "income-deposits.csv", "expenses-by-category.csv", "expenses-receipts.csv", "tax-estimate.csv", "summary.html"]);
assert.match(f["income-by-month.csv"], /2026-05,USD,1500\.00,2,1,0,1/, "unpaid invoices are not income");
assert.match(f["income-by-month.csv"], /2026-06,EUR,300\.00,1,0,0,1/, "other currencies get their own rows");
assert.match(f["tax-estimate.csv"], /Left out of the estimate,,1 deposit\(s\) and 0 receipt\(s\) in other currencies/);
assert.match(f["income-by-month.csv"], /2026-06,USD,1500\.50,1,0,1,0/);
assert.ok(!f["income-deposits.csv"].includes("outside"), "deposits outside the statement months are left out");
assert.match(f["expenses-by-category.csv"], /2026-05,Software & subscriptions,USD,54\.99,1/);
assert.match(f["expenses-receipts.csv"], /2026-06-11,Bolt,Travel,12\.50,USD,receipts\/taxi\.jpg/);
assert.match(f["expenses-receipts.csv"], /,X,,amount or date not read,,receipts\/bad\.jpg/, "a ticked receipt that was not read is still listed");
// tax: average income (1500 + 1500.5) / 2 = 1500.25; costs (54.99 + 12.5) / 2 = 33.75 (rounded to cents)
assert.equal(pack.totals.avg, 1500.25);
assert.equal(pack.totals.avgCosts, 33.75);
assert.match(f["tax-estimate.csv"], /Average monthly income counted,1500\.25/);
assert.match(f["tax-estimate.csv"], /Payment due 2026-04-15,[\d.]+,January to March \(date passed\)/);
assert.match(f["summary.html"], /Education only, not tax advice/);
assert.ok(!/<script/i.test(f["summary.html"]));
const evil = buildPack({ payments: [{ date: "2026-05-01", amount: 1, currency: "USD", payer: "<img src=x onerror=alert(1)>", level: "documented" }], months: ["2026-05"], name: "<b>x</b>", today: "2026-11-23" });
assert.ok(!evil.files.find((x) => x.name === "summary.html").text.includes("<b>x</b>"), "names are escaped in the summary");

// the ZIP: names, contents and CRCs read back
assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
assert.equal(safeName("../../etc/passwd"), "etc/passwd");
assert.equal(safeName("receipts/a\\b.png"), "receipts/a/b.png");
const zip = makeZip([...pack.files.map((x) => ({ name: x.name, data: x.text })), { name: "receipts/adobe.png", data: new Uint8Array([1, 2, 3]) }, { name: "receipts/adobe.png", data: new Uint8Array([4]) }]);
const back = readZip(zip);
assert.deepEqual(back.map((x) => x.name), [...pack.files.map((x) => x.name), "receipts/adobe.png", "receipts/adobe (2).png"]);
const { uniqueNames } = await import("../lib/zip.js");
assert.deepEqual(uniqueNames(["a.csv", "a (2).csv", "A.csv", "x/b:c.png"]), ["a.csv", "a (2).csv", "A (3).csv", "x/b_c.png"], "unique ignoring case, never a (2) (2)");
assert.ok(back.every((x) => x.crcOk));
assert.equal(new TextDecoder().decode(back[0].data), f["income-by-month.csv"]);
console.log("accountant pack checks passed");
