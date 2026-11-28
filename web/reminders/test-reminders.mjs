// Checks for late invoices and reminder drafts. Run: node web/reminders/test-reminders.mjs
import assert from "node:assert/strict";
import { lateInvoices, greeting, reminderPrompt, templateReminder, checkDraft, mailtoLink } from "./late.js";

const inv = (id, number, date, dueDate, total = 450) => ({ id, kind: "invoice", status: "green", data: { number, client: "Sam Patel", date, dueDate, total, currency: "USD" } });
const st = (to) => ({ id: "s" + to, kind: "statement", status: "green", data: { period: { from: "2026-10-01", to } } });
const docs = [inv("a", "INV-1", "2026-10-05", "2026-10-19"), inv("b", "INV-2", "2026-11-10", "2026-11-24"), inv("c", "INV-3", "2026-09-01", null),
  inv("d", "INV-4", "2026-11-01", "2026-11-15"), st("2026-10-31")];
const pays = [{ unpaid: true, invoiceId: "a" }, { unpaid: true, invoiceId: "b" }, { unpaid: true, invoiceId: "c" }, { unpaid: true, invoiceId: "d" }, { invoiceId: "x" }];
const l = lateInvoices(docs, pays, "2026-11-23");
assert.deepEqual(l.map((x) => [x.number, x.status, x.daysLate]), [["INV-3", "late", 53], ["INV-1", "late", 35], ["INV-4", "unknown", 8], ["INV-2", "not-due", 0]]);
assert.equal(l[0].assumedDue, true); assert.equal(l[0].due, "2026-10-01");

assert.equal(greeting("Sam Patel"), "Sam");
assert.equal(greeting("Juniper Lane Co."), "Juniper Lane Co. team");
assert.equal(greeting(""), "there");

const f = { number: "INV-1057", amount: "$450", dueText: "October 19, 2026", daysLate: 35, greeting: "Sam" };
assert.match(reminderPrompt(f, "firm"), /INVOICE: INV-1057\nAMOUNT: \$450/);
assert.match(templateReminder(f, "friendly"), /^Hi Sam,[\s\S]*INV-1057 for \$450 was due on October 19, 2026/);
assert.match(templateReminder(f, "firm"), /35 days ago/);

assert.deepEqual(checkDraft("Hi Sam, invoice INV-1057 for $450 was due October 19, 2026. Thank you,", f), []);
const bad = checkDraft("Hi Sam, please pay $500 plus a 5% fee.", f);
assert.ok(/500, 5/.test(bad[0]) && bad.some((p) => /amount/.test(p)) && bad.some((p) => /due date/.test(p)));
assert.ok(checkDraft("Hi Sam, invoice INV-1057 for $450 was due November 19, 2026.", f).some((p) => /due date/.test(p)), "a wrong month is caught");
assert.ok(checkDraft("Hi Sam, invoice INV-1057 for $450 was due October 19, 2026. A late fee will be added.", f).some((p) => /fees/.test(p)), "penalties in words are caught");
assert.deepEqual(checkDraft("Hi Studio 54 team, invoice INV-1057 for $450 was due October 19, 2026.", { ...f, greeting: "Studio 54 team" }), [], "a number in the client name is allowed");
assert.match(mailtoLink("sam@mail.example", f, "Hi & bye\nThanks"), /^mailto:sam@mail\.example\?subject=Invoice%20INV-1057%3A%20payment%20reminder&body=Hi%20%26%20bye%0D%0AThanks$/);

// red statements do not count as coverage; client-confirmed payments are not late
const red = [inv("a", "INV-1", "2026-10-05", "2026-10-19"), { ...st("2026-10-31"), status: "red" }];
assert.equal(lateInvoices(red, [{ unpaid: true, invoiceId: "a" }], "2026-11-23")[0].status, "unknown");
assert.equal(lateInvoices(docs, [{ unpaid: true, invoiceId: "a", level: "client-confirmed" }], "2026-11-23").length, 0);
assert.equal(l[1].lastCovered, "2026-10-31", "the UI says up to when no payment was seen");
console.log("reminder checks passed");
// a partly paid made invoice: the reminder names the remaining balance
{
  const t = templateReminder({ number: "2026-007", amount: "$320.15", dueText: "December 4, 2026", daysLate: 3, greeting: "Sam", partlyPaid: true }, "friendly");
  assert.match(t, /remaining balance of \$320\.15 on invoice 2026-007/);
  const docs = [{ id: "m", kind: "invoice", status: "green", source: "made", data: { number: "2026-007", client: "Sam", date: "2026-11-01", dueDate: "2026-11-15", total: 1320.15, currency: "USD" }, made: { sentAt: "2026-11-01", totalCents: 132015, payments: [{ amountCents: 100000 }] } }];
  const late = lateInvoices(docs, [{ unpaid: true, invoiceId: "m", level: "self-reported" }], "2026-11-30");
  assert.equal(late[0].total, 320.15); assert.equal(late[0].partlyPaid, true);
  console.log("partly paid reminder checks passed");
}
