// Checks for invoices made in the app (node web/invoices/test-invoices.mjs).
import assert from "node:assert/strict";
import { buildInvoice, nextNumber, invoiceDoc, invoiceState, mailtoLink, invoicePdf, pdfSafe, addDays } from "./invoices.js";

const form = { sellerName: "Ana Reyes (sample)", sellerBusiness: "", sellerEmail: "ana@example.com", clientName: "Bloom Studio LLC", issueDate: "2026-11-20", terms: "14", currency: "USD",
  items: [{ description: "Label design (4 labels)", qty: "4", price: "300" }, { description: "Extra revision round", qty: "1.5", price: "80.10" }, { description: "", qty: "", price: "" }],
  taxRate: "", paymentInstructions: "Bank transfer to account ending 1234", notes: "" };
const r = buildInvoice(form, { made: [{ number: "2026-001" }, { number: "2026-007" }, { number: "2025-030" }] });
assert.ok(r.ok, JSON.stringify(r.problems));
const inv = r.invoice;
assert.equal(inv.number, "2026-008"); assert.equal(inv.dueDate, "2026-12-04");
assert.equal(inv.items.length, 2); assert.equal(inv.items[1].amountCents, 12015, "1.5 × 80.10 = 120.15");
assert.equal(inv.subtotalCents, 132015); assert.equal(inv.totalCents, 132015);
const taxed = buildInvoice({ ...form, taxRate: "8.875" }).invoice;
assert.equal(taxed.taxCents, 11716); assert.equal(taxed.totalCents, 143731);
assert.equal(nextNumber([], "2027-01-02"), "2027-001");
// problems
const bad = buildInvoice({ ...form, clientName: "", issueDate: "2026-02-30", terms: "10", items: [{ description: "x", qty: "-1", price: "12.345" }], taxRate: "40" });
assert.equal(bad.ok, false);
for (const re of [/client's name/, /invoice date/, /terms/, /quantity/, /price/, /Sales tax/]) assert.ok(bad.problems.some((p) => re.test(p)), re);
assert.match(buildInvoice({ ...form, items: [] }).problems.join(), /at least one line/);
// the stored document: an invoice, self-issued
const doc = invoiceDoc(inv, { size: 10 }, { id: "made-1", now: "2026-11-20T10:00:00Z" });
assert.equal(doc.kind, "invoice"); assert.equal(doc.status, "green"); assert.equal(doc.data.total, 1320.15); assert.equal(doc.data.client, "Bloom Studio LLC");
assert.match(doc.notes[0], /self-issued/);
// states
assert.equal(invoiceState(doc, { today: "2026-12-10" }).state, "ready");
const sent = { ...doc, made: { ...doc.made, sentAt: "2026-11-20" } };
assert.equal(invoiceState(sent, { today: "2026-12-01" }).state, "sent");
assert.deepEqual(invoiceState(sent, { today: "2026-12-10" }), { state: "overdue", text: "Overdue by 6 days" });
assert.equal(invoiceState(sent, { today: "2026-12-10", matchedIds: new Set(["made-1"]) }).state, "paid");
// email: encoded, no injected recipients
const m = mailtoLink(inv, "client@example.com");
assert.ok(m.startsWith("mailto:client%40example.com?subject=Invoice%202026-008"));
assert.ok(mailtoLink(inv, "a@b.com?bcc=x@y.com").startsWith("mailto:?subject="));
assert.match(decodeURIComponent(m), /\$1,320\.15, due on 2026-12-04/);
// PDF: valid structure (xref offsets point at the objects), text escaped, non-Latin characters reported
const { bytes, replaced } = invoicePdf({ ...inv, notes: "Thanks (really) \\ 谢谢" });
const s = Buffer.from(bytes).toString("latin1");
assert.ok(s.startsWith("%PDF-1.4")); assert.ok(s.trimEnd().endsWith("%%EOF"));
const startxref = Number(s.match(/startxref\n(\d+)/)[1]);
assert.ok(s.slice(startxref).startsWith("xref"));
const offs = [...s.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((x) => Number(x[1]));
offs.forEach((o, i) => assert.ok(s.slice(o).startsWith(`${i + 1} 0 obj`), `object ${i + 1}`));
const len = Number(s.match(/<< \/Length (\d+) >>\nstream\n/)[1]); const st = s.indexOf("stream\n") + 7;
assert.equal(s.slice(st + len, st + len + 10), "\nendstream");
assert.ok(s.includes("Thanks \\(really\\) \\\\ ??")); assert.equal(replaced, true);
assert.equal(pdfSafe("Café – “ok”").text, 'Café - "ok"');
assert.equal(addDays("2026-02-27", 2), "2026-03-01");
console.log("invoice checks passed");
{
  const okQ = (q) => buildInvoice({ ...form, items: [{ description: "Hours", qty: q, price: "50" }] });
  for (const q of ["1.10", "2.20", "2.30", "4.35", "0.01"]) assert.ok(okQ(q).ok, q);
  assert.equal(okQ("4.35").invoice.totalCents, 21750);
  for (const q of ["1e2", "0x10", "1.234", "0", "-2"]) assert.equal(okQ(q).ok, false, q);
  assert.equal(buildInvoice({ ...form, items: [{ description: "Fee", qty: "1", price: "30" }], taxRate: "1.15" }).invoice.taxCents, 35, "1.15% of $30 = $0.345 → $0.35");
  assert.match(buildInvoice({ ...form, items: [{ description: "Fee", qty: "1", price: "0" }] }).problems.join(), /total is 0/);
  assert.match(buildInvoice({ ...form, items: [{ description: "Fee", qty: "999999", price: "999999999" }] }).problems.join(), /too large/);
  assert.equal(nextNumber([{ number: "2026-002" }], "2026-05-01", { 2026: 5 }), "2026-006", "a deleted number is never given again");
  // many long lines: more pages, and the total is still in the file
  const many = buildInvoice({ ...form, sellerAddress: "x".repeat(150), items: Array.from({ length: 20 }, (_, k) => ({ description: `Line ${k} ` + "word ".repeat(10) + "Averyveryverylongwordwithoutanyspacesatallthatgoesonandonandon", qty: "1", price: "10" })) }).invoice;
  const pdf = invoicePdf(many), text = Buffer.from(pdf.bytes).toString("latin1");
  assert.ok(pdf.pages >= 2, "continues on a second page"); assert.ok(text.includes("(Total due)")); assert.ok(text.includes("Page 2 of"));
  assert.ok(text.includes("andonandon"), "a long word is split, not cut");
  const st = Number(text.match(/startxref\n(\d+)/)[1]);
  [...text.slice(st).matchAll(/^(\d{10}) 00000 n $/gm)].forEach((x, i) => assert.ok(text.slice(Number(x[1])).startsWith(`${i + 1} 0 obj`)));
  console.log("invoice edge checks passed");
}
{
  const { recordPayment, receiptPdf, nextReceiptNumber, balanceCents } = await import("./invoices.js");
  assert.ok(buildInvoice({ ...form, items: [{ description: "Half hour", qty: ".5", price: "100" }] }).ok, '".5" is a quantity');
  const made = { ...inv, sentAt: "2026-11-20" }; // total $1,320.15
  const a = recordPayment(made, { date: "2026-11-25", amount: "1,000", method: "Bank transfer" }, { today: "2026-11-30" });
  assert.ok(a.ok, JSON.stringify(a.problems)); assert.equal(a.payment.receiptNumber, "R-2026-001"); assert.equal(a.balanceAfterCents, 32015);
  const doc2 = { ...doc, made: a.made };
  assert.deepEqual(invoiceState(doc2, { today: "2026-12-01" }), { state: "partly", text: "Partly paid: $320.15 still due" });
  assert.deepEqual(invoiceState(doc2, { today: "2026-12-30" }), { state: "overdue", text: "Partly paid: $320.15 still due, overdue by 26 days" });
  const { removePayment } = await import("./invoices.js");
  assert.equal(removePayment(a.made, 0).payments.length, 0);
  assert.match(recordPayment(made, { date: "2026-11-25", amount: "1,50", method: "Cash" }, { today: "2026-11-30" }).problems.join(), /amount/, '"1,50" is refused, not read as 150');
  assert.equal(recordPayment(made, { date: "2026-11-25", amount: "1,300.25", method: "Cash" }, { today: "2026-11-30" }).payment.amountCents, 130025);
  assert.equal(recordPayment(made, { date: "2026-11-25", amount: ".5", method: "Cash" }, { today: "2026-11-30" }).payment.amountCents, 50);
  const b = recordPayment(a.made, { date: "2026-11-28", amount: "320.15", method: "PayPal" }, { allMade: [a.made], today: "2026-11-30" });
  assert.equal(b.payment.receiptNumber, "R-2026-002"); assert.equal(balanceCents(b.made), 0);
  assert.equal(invoiceState({ ...doc, made: b.made }, { today: "2026-12-30" }).text, "Marked paid by you");
  // receipts: the balance after a payment counts the payments received on or before its date
  const early = recordPayment(b.made.payments ? { ...made, payments: [] } : made, { date: "2026-11-28", amount: "100", method: "Cash" }, { today: "2026-11-30" });
  const late2 = recordPayment(early.made, { date: "2026-11-21", amount: "200", method: "Cash" }, { today: "2026-11-30" });
  const r2 = Buffer.from(receiptPdf(late2.made, late2.made.payments[1]).bytes).toString("latin1");
  assert.ok(r2.includes("($1,120.15)"), "the earlier-dated payment's receipt does not subtract the later one");
  for (const [f, re] of [[{ date: "2026-11-01", amount: "10", method: "Cash" }, /before the invoice/], [{ date: "2026-12-31", amount: "10", method: "Cash" }, /future/],
    [{ date: "2026-11-25", amount: "2000", method: "Cash" }, /more than the balance/], [{ date: "2026-11-25", amount: "0", method: "Cash" }, /amount/], [{ date: "2026-11-25", amount: "5", method: "Gold" }, /how it was paid/]])
    assert.match(recordPayment(made, f, { today: "2026-11-30" }).problems.join(), re);
  assert.equal(nextReceiptNumber([], "2027-01-01", { 2027: 4 }), "R-2027-005");
  const rp = Buffer.from(receiptPdf(b.made, b.made.payments[0]).bytes).toString("latin1");
  assert.ok(rp.includes("(PAYMENT RECEIPT)") && rp.includes("($1,000.00)") && rp.includes("($320.15)"), "the receipt shows the amount and the balance after it");
  const st = Number(rp.match(/startxref\n(\d+)/)[1]);
  [...rp.slice(st).matchAll(/^(\d{10}) 00000 n $/gm)].forEach((x, i) => assert.ok(rp.slice(Number(x[1])).startsWith(`${i + 1} 0 obj`)));
  console.log("payment receipt checks passed");
}
{
  const { depositPayment } = await import("./invoices.js");
  const m0 = { ...inv, payments: [] }; // total $1,320.15
  assert.deepEqual(depositPayment(m0, { amount: 1320.9, date: "2026-11-25" }), { ok: true, form: { date: "2026-11-25", amount: "1320.15", method: "Bank transfer" }, short: 0 }, "above: capped at the total");
  assert.equal(depositPayment(m0, { amount: 1319.5, date: "2026-11-25" }).short, 65, "below: the receipt leaves 0.65 due");
  assert.equal(depositPayment({ ...m0, payments: [{ amountCents: 100 }] }, { amount: 1, date: "2026-11-25" }).ok, false);
  assert.equal(depositPayment(m0, null).ok, false);
  const shortMade = { ...m0, payments: [{ amountCents: 131950 }] };
  assert.equal(invoiceState({ ...doc, made: shortMade }, { matchedIds: new Set([doc.id]) }).text, "Paid: a deposit in your statements matches it; $0.65 still due");
  console.log("deposit receipt checks passed");
}

// ---------- a plain text PDF (the passport viewer's "Save as PDF" on phones) ----------
{
  const { textPdf } = await import("./invoices.js");
  const blocks = [{ text: "Income passport", size: 18, bold: true }, { text: "Não foi alterado desde que foi assinado (café, año) €3,200" },
    ...Array.from({ length: 80 }, (_, i) => ({ text: `Line ${i + 1}: ${"word ".repeat(30)}` }))];
  const pdf = textPdf("Income passport", blocks, { footer: "Quiet Proof" });
  const raw = Buffer.from(pdf.bytes).toString("latin1");
  assert.ok(raw.startsWith("%PDF-1.4") && raw.trimEnd().endsWith("%%EOF"));
  assert.equal(pdf.replaced, false);
  assert.ok(pdf.pages > 1, "long text adds pages");
  assert.ok(raw.includes("(Não foi alterado desde que foi assinado \\(café, año\\) EUR 3,200) Tj"), "Latin-1 text kept, euro written out");
  assert.ok(raw.includes(`(Quiet Proof   1 / ${pdf.pages}) Tj`));
  assert.equal(textPdf("x", [{ text: "签名后未被更改" }]).replaced, true, "non-Latin text is reported");
  // the xref offsets point at the objects
  const xref = Number(raw.match(/startxref\n(\d+)/)[1]);
  assert.ok(raw.slice(xref).startsWith("xref"));
  // when pdftotext is installed: the text reads back
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync("pdftotext", ["-", "-"], { input: Buffer.from(pdf.bytes) });
  if (r.status === 0) {
    const t = r.stdout.toString("utf8");
    assert.ok(t.includes("Não foi alterado desde que foi assinado (café, año) EUR 3,200") && t.includes("Line 80:"), "pdftotext reads the text back");
  }
  console.log("text PDF checks passed");
}
