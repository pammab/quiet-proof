// Checks for client confirmation requests (pure parts + the flow against an in-memory cloud).
import assert from "node:assert";
import { emailType, requestRecord, answerRecord, confirmationsForChecks, createRequest, answerRequest, emailDraft, QUOTE_MAX } from "./requests.js";
import { crossCheck } from "../checks/crosscheck.js";

assert.strictEqual(emailType("cfo@bloomstudio.co"), "company");
assert.strictEqual(emailType("Someone@Gmail.com"), "personal");
assert.strictEqual(emailType("not an email"), null);
for (const e of ["a@yahoo.co.uk", "a@outlook.de", "a@gmx.de", "a@web.de", "a@pm.me", "a@fastmail.com", "a@qq.com", "a@mail.ru"]) assert.strictEqual(emailType(e), "personal", e);
assert.strictEqual(emailType("ops@mailchimp-agency.com"), "company");

let r = requestRecord({ amount: "2400", month: "2026-02", workTitle: "  Brand identity  ", clientEmailType: "company", fromName: "Ana R." });
assert.deepStrictEqual(Object.keys(r.record).sort(), ["amount", "clientEmailType", "currency", "fromName", "month", "paid", "quote", "status", "work", "workTitle"], "only these fields, no email address, no documents");
assert.strictEqual(r.record.workTitle, "Brand identity");
assert.ok(!requestRecord({ amount: 0, month: "2026-02", workTitle: "x", clientEmailType: "company" }).ok);
assert.ok(!requestRecord({ amount: 10, month: "2026-13", workTitle: "x", clientEmailType: "company" }).ok);
assert.ok(!requestRecord({ amount: 10, month: "2026-02", workTitle: "", clientEmailType: "company" }).ok);
assert.ok(!requestRecord({ amount: 10, month: "2026-02", workTitle: "x", clientEmailType: "x@y.com" }).ok);
assert.ok(!requestRecord({ amount: 10, currency: "dollars", month: "2026-02", workTitle: "x", clientEmailType: "company" }).ok);
assert.strictEqual(requestRecord({ amount: 10, currency: "EUR", month: "2026-02", workTitle: "x", clientEmailType: "company" }).record.currency, "EUR");

assert.strictEqual(answerRecord({ paid: true, work: true }).update.status, "confirmed");
assert.strictEqual(answerRecord({ paid: true, work: false }).update.status, "payment-only");
assert.strictEqual(answerRecord({ paid: false, work: true }).update.status, "declined");
assert.ok(!answerRecord({ paid: true }).ok);
assert.ok(!answerRecord({ paid: true, work: true, quote: "x".repeat(QUOTE_MAX + 1) }).ok);
assert.strictEqual(answerRecord({ paid: true, work: true, quote: "  Great   work!  " }).update.quote, "Great work!");

// Flow against an in-memory cloud
const db = new Map();
const cloud = { SERVER_TIME: "__t__", uid: async () => "u1", get: async (c, i) => db.get(`${c}/${i}`) || null,
  setMany: async (w) => w.forEach(([c, i, d]) => db.set(`${c}/${i}`, { ...d })), update: async (c, i, d) => Object.assign(db.get(`${c}/${i}`), d) };
const { id, sent } = await createRequest(cloud, { amount: 950, month: "2026-02", workTitle: "Packaging", clientEmailType: "company", fromName: "Ana R." });
assert.strictEqual(sent[`confirmations/${id}`].owner, "u1");
await assert.rejects(answerRequest(cloud, "nope", { paid: true, work: true }));
assert.strictEqual((await answerRequest(cloud, id, { paid: true, work: true, quote: "On time." })).status, "confirmed");
await assert.rejects(answerRequest(cloud, id, { paid: false, work: false }), /already answered/, "a request can be answered once");

// Confirmed answers raise the evidence level in cross-checks
const st = { id: "s", name: "s.csv", kind: "statement", status: "green", data: { currency: "USD", period: { from: "2026-02-01", to: "2026-02-28" }, lines: [{ date: "2026-02-20", description: "JUNIPER LANE", amount: 950, direction: "credit" }] } };
const conf = confirmationsForChecks([{ status: "confirmed", paymentKey: "s:0" }, { status: "payment-only", paymentKey: "x:1" }, { status: "confirmed", paymentKey: "inv:abc", invoiceId: "abc" }]);
assert.deepStrictEqual(conf, [{ lineKey: "s:0", invoiceId: undefined }, { invoiceId: "abc" }]);
const res = await crossCheck([st], { today: "2026-05-01", confirmations: conf });
assert.strictEqual(res.payments[0].level, "client-confirmed");

const d = emailDraft({ link: "https://x/confirm.html#abc", amount: "$950", monthLabel: "February 2026", workTitle: "Packaging", fromName: "Ana R." });
assert.ok(d.mailto.startsWith("mailto:?subject=") && d.body.includes("https://x/confirm.html#abc"));

console.log("client confirmation checks passed");
