// Checks for the client book (node web/clients/test-clients.mjs).
import assert from "node:assert/strict";
import { clientBook, clientIndex, saveClient, mergeClients, removeClient } from "./clients.js";

const clients = [{ name: "Bloom Studio LLC", aliases: ["BLOOM STUDIO"] }, { name: "Juniper Lane Co.", aliases: [] }];
const inv = (id, client, date, dueDate, total, currency = "USD") => ({ id, name: `${id}.pdf`, data: { number: id, client, date, dueDate, total, currency } });
const invoices = [
  inv("INV-1", "Bloom Studio LLC", "2026-06-01", "2026-06-15", 2000),
  inv("INV-2", "Bloom Studio", "2026-07-01", "2026-07-15", 1000), // same words as the alias
  inv("INV-3", "Juniper Lane Co.", "2026-08-01", null, 500),
  inv("INV-4", "Sam Patel", "2026-08-03", "2026-08-17", 450), // not listed
];
const check = {
  matches: [{ invoiceId: "INV-1", days: 10, name: "same" }, { invoiceId: "INV-2", days: 30, name: "same" }],
  payments: [
    { key: "s:1", date: "2026-06-11", amount: 2000, currency: "USD", client: "Bloom Studio LLC", payer: "Bloom Studio LLC" },
    { key: "s:2", date: "2026-07-31", amount: 1000, currency: "USD", client: "Bloom Studio LLC", payer: "Bloom Studio LLC" },
    { key: "s:3", date: "2026-09-02", amount: 1000, currency: "USD", client: null, payer: "ACH CREDIT JUNIPER LANE CO" },
    { key: "s:4", date: "2026-09-05", amount: 999, currency: "USD", client: null, payer: "ZELLE FROM M OKAFOR" },
    { key: "inv:INV-3", date: "2026-08-01", amount: 500, currency: "USD", client: "Juniper Lane Co.", unpaid: true },
  ],
};
const requests = [{ status: "confirmed", invoiceId: "INV-1", workTitle: "Spring labels" }, { status: "pending", paymentKey: "s:3", workTitle: "Menu design" }];
const b = clientBook({ invoices, check, requests, clients, today: "2026-11-23" });
const bloom = b.rows.find((r) => r.name === "Bloom Studio LLC"), jun = b.rows.find((r) => r.name === "Juniper Lane Co.");
assert.equal(bloom.invoices.length, 2); assert.equal(bloom.received.USD, 3000); assert.equal(bloom.payments, 2);
assert.equal(bloom.onTime, 1); assert.equal(bloom.late, 1, "paid 30 days after a 14-day invoice is late");
assert.equal(jun.late, 1, "an overdue open invoice counts as not on time"); assert.equal(bloom.avgPaidDays, 20);
assert.equal(bloom.confirmed, 1); assert.deepEqual(bloom.work, ["Spring labels"]);
assert.equal(jun.received.USD, 1000, "a bank line that fits exactly one listed client counts for it"); assert.equal(jun.pending, 1);
assert.equal(jun.overdue.length, 1, "no due date: 30 days"); assert.equal(jun.overdue[0].due, "2026-08-31");
assert.equal(b.totalReceived, 4999); assert.deepEqual(b.unassigned, { USD: 999 }); assert.equal(bloom.share, 60); assert.equal(jun.share, 20);
assert.deepEqual(b.unlisted, [{ name: "Sam Patel", invoices: 1 }]);
assert.equal(b.rows[0].name, "Bloom Studio LLC", "biggest first");
assert.equal(clientIndex("bloom studio", clients), 0); assert.equal(clientIndex("", clients), -1);
// editing
let r = saveClient(clients, -1, { name: "Sam Patel", aliases: "S PATEL, Sam Patel, , S PATEL" });
assert.deepEqual(r.list[2], { name: "Sam Patel", aliases: ["S PATEL"] });
assert.match(saveClient(clients, -1, { name: "bloom studio" }).error, /already in your list/);
assert.match(saveClient(clients, 1, { name: "Juniper Lane Co.", aliases: "Bloom Studio LLC" }).error, /another client/);
assert.ok(!saveClient(clients, 0, { name: "Bloom Studio LLC", aliases: "BLOOM STUDIO" }).error, "editing a client keeps its own names");
assert.match(saveClient(clients, -1, { name: " " }).error, /Type/);
const m = mergeClients(clients, 0, 1);
assert.equal(m.list.length, 1); assert.deepEqual(m.list[0].aliases, ["Juniper Lane Co."], "an alias with the same words as the name is not kept twice");
const full = [{ name: "Alpha Ltd", aliases: ["A1 x", "A2 x", "A3 x", "A4 x", "A5 x", "A6 x", "A7 x", "A8 x"] }, { name: "Beta Corp", aliases: [] }];
assert.equal(mergeClients(full, 0, 1).list[0].aliases[0], "Beta Corp", "the merged client's own name is kept first");
// duplicates, other currencies, confirmations
{
  const dupInv = [...invoices, inv("INV-1b", "Bloom Studio LLC", "2026-06-01", "2026-06-15", 2000)];
  const b2 = clientBook({ invoices: dupInv, check: { ...check, duplicates: [{ kind: "invoice", docId: "INV-1b" }] }, requests: [...requests, { status: "payment-only", invoiceId: "INV-2", workTitle: "Not confirmed work" }, { status: "declined", invoiceId: "INV-1", workTitle: "Declined work" }], clients, today: "2026-11-23" });
  const bl = b2.rows.find((r) => r.name === "Bloom Studio LLC");
  assert.equal(bl.invoices.length, 2, "a duplicate copy is not counted"); assert.equal(bl.overdue.length, 0);
  assert.equal(bl.paymentOnly, 1); assert.deepEqual(bl.work, ["Spring labels"], "only confirmed work is listed");
  const eur = clientBook({ invoices: [], check: { matches: [], payments: [...check.payments, { key: "e1", amount: 500, currency: "EUR", client: null, payer: "JUNIPER LANE CO" }] }, clients, today: "2026-11-23" });
  assert.equal(eur.rows.find((r) => r.name === "Juniper Lane Co.").shares.EUR, 100); assert.deepEqual(eur.totals, { USD: 4999, EUR: 500 });
  // a deposit matched to an unlisted client's invoice is not linked to a listed client with similar words
  const paris = clientBook({ invoices: [inv("P1", "Bloom Studio Paris", "2026-10-01", null, 800)], check: { matches: [{ invoiceId: "P1", days: 5, name: "same" }], payments: [{ key: "p", amount: 800, currency: "USD", client: "Bloom Studio Paris", payer: "Bloom Studio Paris" }] }, clients, today: "2026-11-23" });
  assert.equal(paris.rows.find((r) => r.name === "Bloom Studio LLC").received.USD, undefined); assert.deepEqual(paris.unassigned, { USD: 800 });
  // a deposit found but the payer name not checked yet: not overdue, not late
  const un = clientBook({ invoices: [inv("U1", "Juniper Lane Co.", "2026-06-01", null, 700)], check: { matches: [{ invoiceId: "U1", days: 11, name: "unknown" }], payments: [] }, clients, today: "2026-11-23" });
  const ju = un.rows.find((r) => r.name === "Juniper Lane Co.");
  assert.equal(ju.overdue.length, 0); assert.equal(ju.late, 0); assert.equal(ju.unsure.length, 1);
  // an app-made invoice marked fully paid by hand: not open, not overdue, not late (and no money counted)
  const hp = { ...inv("H1", "Juniper Lane Co.", "2026-06-01", "2026-06-15", 300), source: "made", made: { totalCents: 30000, payments: [{ amountCents: 30000 }] } };
  const hb = clientBook({ invoices: [hp], check: { matches: [], payments: [] }, clients, today: "2026-11-23" });
  const hj = hb.rows.find((r) => r.name === "Juniper Lane Co.");
  assert.equal(hj.open.length, 0); assert.equal(hj.overdue.length, 0); assert.equal(hj.late, 0); assert.equal(hj.handPaid, 1); assert.deepEqual(hj.received, {});
  assert.equal(hj.invoices[0].handPaid, true);
  const hpLate = { ...hp, made: { totalCents: 30000, payments: [{ amountCents: 30000, date: "2026-08-01" }] } };
  assert.equal(clientBook({ invoices: [hpLate], check: { matches: [], payments: [] }, clients, today: "2026-11-23" }).rows.find((r) => r.name === "Juniper Lane Co.").late, 1, "paid by hand after the terms still counts as late");
  const part = { ...hp, made: { totalCents: 30000, payments: [{ amountCents: 10000, date: "2026-06-10" }] } };
  assert.equal(clientBook({ invoices: [part], check: { matches: [], payments: [] }, clients, today: "2026-11-23" }).rows.find((r) => r.name === "Juniper Lane Co.").invoices[0].stillDue, 200);
  assert.equal(b2.rows[0].index, 0); assert.ok(b2.rows.every((r) => clients[r.index].name === r.name));
}
assert.match(mergeClients(clients, 0, 0).error, /two different/);
assert.equal(removeClient(clients, 0).length, 1);
console.log("client book checks passed");
