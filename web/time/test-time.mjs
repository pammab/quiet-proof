// Checks for projects and time (node web/time/test-time.mjs).
import assert from "node:assert/strict";
import { parseDuration, showDuration, makeProject, makeEntry, timerMinutes, weekOf, weekView, invoiceLines, markInvoiced, emptyTime } from "./time.js";
import { buildInvoice } from "../invoices/invoices.js";

for (const [s, m] of [["1:30", 90], ["1h 30m", 90], ["90m", 90], ["45m", 45], ["1.5", 90], [".25", 15], ["2h", 120], ["0:05", 5]]) assert.equal(parseDuration(s), m, s);
for (const [s, m] of [["1h30", 90], ["1,5", 90], ["1020m", 1020], ["17:00", 1020]]) assert.equal(parseDuration(s), m, s);
for (const s of ["", "abc", "1:75", "-1", "1e2"]) assert.equal(parseDuration(s), null, s);
assert.equal(showDuration(125), "2:05");
let data = emptyTime();
const p1 = makeProject({ name: "Spring labels", client: "Bloom Studio LLC", kind: "hourly", amount: "62.50", currency: "USD" }, { projects: data.projects, id: "p1" });
assert.ok(p1.ok); assert.equal(p1.project.rateCents, 6250);
const p2 = makeProject({ name: "Menu", client: "Juniper Lane Co.", kind: "fixed", amount: "900", currency: "USD" }, { projects: [p1.project], id: "p2" });
data.projects = [p1.project, p2.project];
assert.match(makeProject({ name: "spring labels", kind: "hourly", amount: "10", currency: "USD" }, { projects: data.projects, id: "p3" }).problems.join(), /already/);
assert.match(makeProject({ name: "X", kind: "hourly", amount: "0", currency: "USD" }, { projects: [], id: "p3" }).problems.join(), /hourly rate/);
const e = (id, projectId, date, duration) => { const r = makeEntry({ projectId, date, duration }, { data, id, today: "2026-11-23" }); assert.ok(r.ok, JSON.stringify(r.problems)); data.entries.push(r.entry); };
e("e1", "p1", "2026-11-16", "1:30"); e("e2", "p1", "2026-11-18", "2:20"); e("e3", "p2", "2026-11-18", "45m"); e("e4", "p1", "2026-11-23", "0:10");
assert.match(makeEntry({ projectId: "p1", date: "2026-11-24", duration: "1" }, { data, id: "x", today: "2026-11-23" }).problems.join(), /future/);
assert.match(makeEntry({ projectId: "p1", date: "2026-11-18", duration: "22" }, { data, id: "x", today: "2026-11-23" }).problems.join(), /more than 24 hours/);
assert.match(makeEntry({ projectId: "nope", date: "2026-11-18", duration: "1" }, { data, id: "x" }).problems.join(), /project/);
// timer
assert.equal(timerMinutes({ startedAt: "2026-11-23T10:00:00Z" }, Date.parse("2026-11-23T10:00:20Z")), 1);
assert.equal(timerMinutes({ startedAt: "2026-11-23T10:00:00Z" }, Date.parse("2026-11-23T11:30:00Z")), 90);
// week (Monday first)
assert.deepEqual(weekOf("2026-11-18"), ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"]);
assert.equal(weekOf("2026-11-22")[0], "2026-11-16", "Sunday belongs to the week that started on Monday");
const w = weekView(data, "2026-11-18");
const r1 = w.rows.find((r) => r.project.id === "p1");
assert.deepEqual(r1.per, [90, 0, 140, 0, 0, 0, 0]); assert.equal(r1.total, 230); assert.equal(r1.valueCents, 23938, "230 min = 3.83 h (as invoiced) × $62.50 = $239.38");
assert.equal(w.perDay[2], 185); assert.equal(w.total, 275);
// invoice lines → a real invoice
const lines = invoiceLines(data, "p1");
assert.deepEqual(lines.items, [{ description: "Spring labels: 4 hours (2026-11-16 to 2026-11-23)", qty: "4", price: "62.50" }]);
assert.deepEqual(lines.entryIds, ["e1", "e2", "e4"]);
const inv = buildInvoice({ sellerName: "Ana (sample)", clientName: lines.client, issueDate: "2026-11-23", terms: "14", currency: lines.currency, items: lines.items });
assert.ok(inv.ok, JSON.stringify(inv.problems)); assert.equal(inv.invoice.totalCents, 25000);
const fixed = invoiceLines(data, "p2"); assert.equal(fixed.items[0].qty, "1"); assert.equal(fixed.items[0].price, "900.00"); assert.match(fixed.items[0].description, /fixed price/);
data = markInvoiced(data, lines.entryIds, "2026-001");
assert.equal(invoiceLines(data, "p1"), null, "nothing left to invoice");
assert.equal(markInvoiced(data, lines.entryIds, "2026-009").entries.find((x) => x.id === "e1").invoicedIn, "2026-001", "billed hours are not re-marked");
data = markInvoiced(data, fixed.entryIds, "2026-002", "p2");
assert.equal(invoiceLines(data, "p2"), null, "a fixed price is billed once");
// the page's value equals the invoice's amount, for awkward minutes
const { billedValueCents, splitTimer } = await import("./time.js");
for (const [min, rate] of [[10, 10000], [1, 12000], [230, 6250], [7, 3333], [599, 9999]]) {
  const q = (Math.round((min * 100) / 60) / 100).toFixed(2);
  const inv2 = buildInvoice({ sellerName: "A", clientName: "B", issueDate: "2026-11-23", terms: "14", currency: "USD", items: [{ description: "h", qty: q, price: (rate / 100).toFixed(2) }] });
  assert.equal(inv2.invoice.totalCents, billedValueCents(min, rate), `${min} min at ${rate}`);
}
// a long timer is saved, split at midnight (local)
const start = new Date(2026, 10, 22, 20, 0).toISOString(), now = new Date(2026, 10, 23, 13, 0).getTime();
assert.deepEqual(splitTimer(start, now), [{ date: "2026-11-22", minutes: 240 }, { date: "2026-11-23", minutes: 780 }]);
console.log("time checks passed");
