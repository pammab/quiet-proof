// Invoices page: make an invoice (code computes every amount and the number), get its PDF made on this device, and send it
// from your own email. Made invoices are stored with your documents, so reminders, taxes and the passport use them — as
// self-issued evidence until a bank deposit matches them or the client confirms. Nothing is sent by Quiet Proof.
import { esc, icon, snackbar } from "../ui.js";
import { crossCheck, localToday } from "../checks/crosscheck.js";
import { listDocs } from "../intake/intake.js";
import { putDoc } from "../intake/store.js";
import { confirmationsForChecks } from "../confirm/requests.js";
import { getSettings, setSetting } from "../settings.js";
import { clientsOf } from "./settings.js";
import { buildInvoice, invoiceDoc, invoiceState, invoicePdf, mailtoLink, nextNumber, moneyText, TERMS, METHODS, recordPayment, receiptPdf, balanceCents, removePayment, depositPayment } from "../invoices/invoices.js";
import { logEvent } from "../privacy-log.js";
import { loadTime, saveTime } from "../time/store.js";
import { markInvoiced } from "../time/time.js";
import { t as tr, th } from "../i18n/i18n.js";

export const title = "Invoices";
export const lead = "Make an invoice, get its PDF and send it from your own email. Amounts and numbers are worked out by the app on this device; nothing is sent by Quiet Proof.";

const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "BRL", "MXN"];
const download = (blob, name) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
const randomId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function render(root, ctx) {
  root.innerHTML = `<div class="grid"><div class="card wide"><p class="muted">${th("Loading your invoices…")}</p></div></div>`;
  let docs = await listDocs();
  const runCheck = () => crossCheck(docs, { today: localToday(), confirmations: confirmationsForChecks(getSettings().confirmRequests || []), countAsIncome: getSettings().countAsIncome || [], confirmedRepairs: getSettings().confirmedRepairs || [], clients: clientsOf(getSettings().clients) });
  let check = await runCheck();
  if (!root.isConnected) return;
  const seller = getSettings().invoiceSeller || {};
  const p = ctx.profile || {};
  let rows = 3, msg = "", problems = [], paying = null, payProblems = [], listMsg = "";
  let prefill = ctx.invoicePrefill || null; // from Projects & time: { items, entryIds, client, currency, projectId }
  ctx.invoicePrefill = null; // used once: leaving this page drops it
  if (prefill) rows = Math.max(3, prefill.items.length);
  const emails = new Map(); // invoice id → client email typed when it was made (this visit only; never saved)

  const made = () => docs.filter((d) => d.source === "made" && d.made);
  /** Redraw, keeping what was typed in the new-invoice form (actions in the list must not erase it). */
  function repaint(focus) {
    const f = root.querySelector("#iv-f"), keep = f ? new FormData(f) : null;
    paint(focus);
    if (keep) refill(keep);
  }
  function paint(focus) {
    const today = localToday();
    const matchedIds = new Set((check.matches || []).filter((m) => m.name === "same").map((m) => m.invoiceId));
    const unsureIds = new Set((check.matches || []).filter((m) => m.name !== "same").map((m) => m.invoiceId));
    const list = made().sort((a, b) => String(b.made.number).localeCompare(String(a.made.number), "en", { numeric: true }));
    // Payment details: from your latest invoice (stored with your documents, sealed by the app lock), not from settings.
    const last = list[0]?.made;
    const nonUS = p.country && !/^(US|USA|United States)/i.test(p.country);
    const clients = clientsOf(getSettings().clients);
    root.innerHTML = `<div class="grid">
      <section class="card wide" aria-labelledby="iv-new-h"><h2 id="iv-new-h" tabindex="-1">${icon("doc")} ${th("New invoice")} <span class="small muted">${th("(next number {number}, for an invoice dated this year)", { number: nextNumber(made().map((d) => d.made), today, getSettings().invoiceNumbers || {}) })}</span></h2>
        <p class="state-msg warn small">${icon("info")}<span>${th("An invoice is a request for payment; it is not a receipt. An invoice you make here is **self-issued** evidence: it becomes “cross-checked” only when a bank deposit matches it, and “client-confirmed” after the client confirms. Not tax or legal advice.")}${nonUS ? ` ${th("Your profile country is outside the US: some countries require invoices from certified invoicing software (Portugal, for example), and Quiet Proof is not certified. Check your country's rules.")}` : ""}</span></p>
        ${problems.length ? `<div class="state-msg warn small" role="alert" tabindex="-1" id="iv-problems">${icon("warning")}<ul>${problems.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
        ${msg ? `<p class="state-msg ok small" role="status">${icon("check")}<span>${esc(msg)}</span></p>` : ""}
        ${prefill ? `<p class="state-msg small" role="status" id="iv-prefill">${icon("info")}<span>${th("Filled in from your hours in Projects & time. Check it, then make the invoice; the hours are marked as invoiced only then.")} <button class="btn ghost small-btn" type="button" id="iv-noprefill">${th("Start empty instead")}</button></span></p>` : ""}
        <form id="iv-f" class="iv-form" novalidate>
          <fieldset><legend>${th("From (you)")}</legend>
            <label>${th("Your name")} <input name="sellerName" maxlength="80" autocomplete="name" value="${esc(seller.name || p.name || "")}"></label>
            <label>${th("Business name")} <span class="small muted">${th("(optional)")}</span><input name="sellerBusiness" maxlength="80" value="${esc(seller.business || "")}"></label>
            <label>${th("Email")} <span class="small muted">${th("(optional)")}</span><input name="sellerEmail" maxlength="80" autocomplete="email" value="${esc(last?.seller.email || "")}"></label>
            <label>${th("Address")} <span class="small muted">${th("(optional)")}</span><input name="sellerAddress" maxlength="160" value="${esc(last?.seller.address || "")}"></label></fieldset>
          <fieldset><legend>${th("Bill to")}</legend>
            <label>${th("Client")} <input name="clientName" maxlength="80" list="iv-clients"><datalist id="iv-clients">${clients.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist></label>
            <label>${th("Client address")} <span class="small muted">${th("(optional)")}</span><input name="clientAddress" maxlength="160"></label>
            <label>${th("Client email")} <span class="small muted">${th("(optional, for your email app only; not saved)")}</span><input name="clientEmail" maxlength="80" type="text" inputmode="email"></label></fieldset>
          <fieldset><legend>${th("Dates and money")}</legend>
            <label>${th("Invoice date")} <input name="issueDate" type="date" value="${today}"></label>
            <label>${th("Payment terms")} <select name="terms">${TERMS.map((t) => `<option value="${t}" ${t === 30 ? "selected" : ""}>${th("Net {n} ({n} days)", { n: t })}</option>`).join("")}</select></label>
            <label>${th("Currency")} <select name="currency">${CURRENCIES.map((c) => `<option ${c === (p.currency || "USD") ? "selected" : ""}>${c}</option>`).join("")}</select></label>
            <label>${th("Sales tax %")} <span class="small muted">${th("(optional; check your state's rules)")}</span><input name="taxRate" inputmode="decimal" maxlength="6"></label></fieldset>
          <fieldset><legend>${th("Work")}</legend>
            <div class="iv-items">${Array.from({ length: rows }, (_, i) => `<div class="iv-row" role="group" aria-label="${esc(tr("Line {n}", { n: i + 1 }))}">
              <label>${th("Description")} <input name="d${i}" maxlength="120"></label>
              <label>${th("Qty")} <input name="q${i}" inputmode="decimal" maxlength="8"></label>
              <label>${th("Price")} <input name="p${i}" inputmode="decimal" maxlength="12"></label></div>`).join("")}</div>
            ${rows < 20 ? `<button class="btn ghost small-btn" type="button" id="iv-more">${icon("add")}${th("Add a line")}</button>` : ""}</fieldset>
          <label>${th("How to pay")} <span class="small muted">${th("(e.g. your bank transfer details or payment link)")}</span><textarea name="paymentInstructions" rows="2" maxlength="300">${esc(last?.paymentInstructions || "")}</textarea></label>
          <label>${th("Notes")} <span class="small muted">${th("(optional)")}</span><textarea name="notes" rows="2" maxlength="300"></textarea></label>
          <div class="btn-row"><button class="btn" type="submit">${icon("doc")}${th("Make the invoice")}</button></div>
        </form></section>
      <section class="card wide" aria-labelledby="iv-list-h"><h2 id="iv-list-h" tabindex="-1">${icon("log")} ${th("Invoices you made ({n})", { n: list.length })}</h2>
        ${listMsg ? `<p class="state-msg ok small" role="status">${icon("check")}<span>${esc(listMsg)}</span></p>` : ""}
        ${list.length ? `<ul class="iv-list">${list.map((d) => {
          const m = d.made, st = invoiceState(d, { matchedIds, unsureIds, today });
          return `<li><div><b>${esc(m.number)}</b> · ${esc(m.client.name)} · ${esc(moneyText(m.totalCents, m.currency))} <span class="iv-state ${st.state}">${esc(st.text)}</span>${st.state === "self-paid" ? ` <span class="small muted">${th("(self-reported)")}</span>` : ""}
            <div class="small muted">${th("Invoice date {date} · due {due}", { date: m.issueDate, due: m.dueDate })}${m.sentAt ? ` · ${th("marked sent {date}", { date: m.sentAt })}` : ""}</div></div>
            <div class="btn-row"><button class="btn ghost small-btn" type="button" data-pdf="${esc(d.id)}" aria-label="${esc(tr("Download the PDF of invoice {number}", { number: m.number }))}">${icon("download")}${th("PDF")}</button>
              <a class="btn ghost small-btn" href="${esc(mailtoLink(m, emails.get(d.id) || ""))}" data-mail="${esc(d.id)}" aria-label="${esc(tr("Email invoice {number} from your email app", { number: m.number }))}">${icon("mail")}${th("Email")}</a>
              ${m.sentAt ? "" : `<button class="btn ghost small-btn" type="button" data-sent="${esc(d.id)}" aria-label="${esc(tr("Mark invoice {number} as sent", { number: m.number }))}">${th("Mark as sent")}</button>`}
              ${matchedIds.has(d.id) && !(m.payments || []).length ? `<button class="btn ghost small-btn" type="button" data-depreceipt="${esc(d.id)}" aria-label="${esc(tr("Make a payment receipt for invoice {number} from the matching deposit", { number: m.number }))}">${icon("doc")}${th("Make payment receipt")}</button>` : ""}
              ${balanceCents(m) > 0 && (!matchedIds.has(d.id) || (m.payments || []).length) ? `<button class="btn ghost small-btn" type="button" data-pay="${esc(d.id)}" aria-label="${esc(tr("Record a payment for invoice {number}", { number: m.number }))}">${icon("wallet")}${th("Record a payment")}</button>` : ""}</div>
            ${(m.payments || []).length ? `<ul class="iv-pays small">${m.payments.map((x, k) => `<li>${esc(x.date)} · ${esc(moneyText(x.amountCents, m.currency))} · ${esc(x.method)}${x.fromDeposit ? ` ${th("(the matching deposit)")}` : ""} · ${th("payment receipt {number}", { number: x.receiptNumber })}
              <button class="btn ghost small-btn" type="button" data-receipt="${esc(d.id)}" data-k="${k}" aria-label="${esc(tr("Download payment receipt {number}", { number: x.receiptNumber }))}">${icon("download")}${th("Receipt PDF")}</button>
              <button class="btn ghost small-btn" type="button" data-unpay="${esc(d.id)}" data-k="${k}" aria-label="${esc(tr("Remove payment {number} (a mistake)", { number: x.receiptNumber }))}">${th("Remove")}</button></li>`).join("")}</ul>` : ""}
            ${paying === d.id ? `<form class="iv-payform" data-payform="${esc(d.id)}" novalidate aria-label="${esc(tr("Record a payment for invoice {number}", { number: m.number }))}">
              ${payProblems.length ? `<div class="state-msg warn small" role="alert" id="iv-payprob" tabindex="-1">${icon("warning")}<ul>${payProblems.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
              <label>${th("Date received")} <input name="date" type="date" value="${today}"></label>
              <label>${th("Amount received ({currency})", { currency: m.currency })} <input name="amount" inputmode="decimal" maxlength="14" value="${(balanceCents(m) / 100).toFixed(2)}"></label>
              <label>${th("How it was paid")} <select name="method">${METHODS.map((x) => `<option>${x}</option>`).join("")}</select></label>
              <div class="btn-row"><button class="btn" type="submit">${th("Save the payment")}</button><button class="btn ghost" type="button" data-paycancel>${th("Cancel")}</button></div>
              <p class="small muted">${th("A payment you record yourself is self-reported, like the invoice: it does not raise your passport's evidence. A matching bank deposit does.")}</p></form>` : ""}</li>`;
        }).join("")}</ul>
        <p class="small muted">${th("“Email” opens your own email app with the text filled in: attach the PDF you downloaded. “Paid” appears when a deposit in your bank statements matches the invoice (amount, date and payer name), or when you record the payments yourself; then you can give the client a **payment receipt** (the invoice asks for payment; the receipt confirms you received it).")}</p>` : `<p class="small muted">${th("No invoices made yet. They also appear in Documents, reminders and your passport (as self-issued).")}</p>`}
      </section></div>`;
    if (focus) root.querySelector(focus)?.focus();
  }

  root.addEventListener("click", async (e) => {
    const t = e.target;
    if (t.closest("#iv-noprefill")) { prefill = null; ctx.invoicePrefill = null; paint("#iv-new-h"); return; }
    if (t.closest("#iv-more")) { listMsg = ""; const f = root.querySelector("#iv-f"); const keep = new FormData(f); rows = Math.min(20, rows + 1); paint(); refill(keep); root.querySelector(`[name="d${rows - 1}"]`)?.focus(); return; }
    const pdf = t.closest("[data-pdf]")?.dataset.pdf;
    if (pdf) { const d = docs.find((x) => x.id === pdf); if (d?.blob) download(d.blob, `invoice-${d.made.number}.pdf`); return; }
    const mail = t.closest("[data-mail]")?.dataset.mail;
    if (mail) { logEvent("Opened your email app with an invoice text (Quiet Proof sends nothing)", "device"); return; }
    const pay = t.closest("[data-pay]")?.dataset.pay;
    if (pay) { paying = pay; payProblems = []; listMsg = ""; msg = ""; repaint(`[data-payform="${pay}"] input[name="amount"]`); return; }
    if (t.closest("[data-paycancel]")) { const id = paying; paying = null; payProblems = []; repaint(`[data-pay="${id}"]`); return; }
    const un = t.closest("[data-unpay]");
    if (un) {
      const d = docs.find((x) => x.id === un.dataset.unpay), k = Number(un.dataset.k), x = d?.made.payments?.[k];
      if (!x || !window.confirm(tr("Remove the payment of {amount} (receipt {number})? Its receipt number will not be used again.", { amount: moneyText(x.amountCents, d.made.currency), number: x.receiptNumber }))) return;
      const next = { ...d, made: removePayment(d.made, k) };
      try { await putDoc(next); } catch { snackbar(tr("Unlock the app first.")); return; }
      Object.assign(d, next);
      listMsg = tr("Payment removed from invoice {number}. Receipt number {receipt} will not be used again.", { number: d.made.number, receipt: x.receiptNumber });
      repaint("#iv-list-h"); return;
    }
    const rc = t.closest("[data-receipt]");
    if (rc) {
      const d = docs.find((x) => x.id === rc.dataset.receipt), x = d?.made.payments?.[Number(rc.dataset.k)];
      if (x) { const r = receiptPdf(d.made, x); download(new Blob([r.bytes], { type: "application/pdf" }), `payment-receipt-${x.receiptNumber}.pdf`); }
      return;
    }
    const dep = t.closest("[data-depreceipt]")?.dataset.depreceipt;
    if (dep) {
      if (root._busy) return; root._busy = true; setTimeout(() => { root._busy = false; }, 800); // no double click
      const d = docs.find((x) => x.id === dep), p = (check.payments || []).find((x) => x.invoiceId === dep && !x.unpaid);
      const dp = d ? depositPayment(d.made, p) : { ok: false, why: "The invoice was not found." };
      if (!dp.ok) { snackbar(dp.why); return; }
      const r = recordPayment(d.made, dp.form, { allMade: made().map((x) => x.made), used: getSettings().receiptNumbers || {}, today: localToday() });
      if (!r.ok) { snackbar(r.problems[0]); return; }
      const next = { ...d, made: { ...r.made, payments: r.made.payments.map((x, i) => (i === r.made.payments.length - 1 ? { ...x, fromDeposit: true } : x)) } };
      try { await putDoc(next); } catch { snackbar(tr("Unlock the app first.")); return; }
      Object.assign(d, next);
      const y = r.payment.receiptNumber.slice(2, 6);
      setSetting("receiptNumbers", { ...(getSettings().receiptNumbers || {}), [y]: Math.max(Number((getSettings().receiptNumbers || {})[y]) || 0, Number(r.payment.receiptNumber.slice(7))) });
      listMsg = `${tr("Payment receipt {receipt} made from the deposit of {date} that matches invoice {number}.", { receipt: r.payment.receiptNumber, date: p.date, number: d.made.number })}${dp.short ? ` ${tr("The deposit was {amount} less than the invoice: record the rest if it arrives.", { amount: moneyText(dp.short, d.made.currency) })}` : ""}`; msg = "";
      repaint(`[data-receipt="${d.id}"][data-k="${d.made.payments.length - 1}"]`);
      return;
    }
    const sent = t.closest("[data-sent]")?.dataset.sent;
    if (sent) {
      const d = docs.find((x) => x.id === sent); if (!d) return;
      const next = { ...d, made: { ...d.made, sentAt: localToday() } };
      try { await putDoc(next); } catch { snackbar(tr("Unlock the app first.")); return; }
      Object.assign(d, next);
      listMsg = tr("Invoice {number} marked as sent.", { number: d.made.number }); repaint("#iv-list-h");
    }
  });
  /** Fields named in the problems get aria-invalid (and point to the list of problems). */
  function markInvalid(list) {
    const txt = list.join(" ");
    const names = [["sellerName", /your name/], ["clientName", /client's name/], ["issueDate", /invoice date/], ["terms", /terms/], ["currency", /currency/], ["taxRate", /Sales tax/]];
    for (const [n, re] of names) if (re.test(txt)) root.querySelector(`#iv-f [name="${n}"]`)?.setAttribute("aria-invalid", "true");
    for (const m of txt.matchAll(/Line (\d+): (describe|the quantity|the price)/g)) root.querySelector(`#iv-f [name="${{ describe: "d", "the quantity": "q", "the price": "p" }[m[2]]}${Number(m[1]) - 1}"]`)?.setAttribute("aria-invalid", "true");
    root.querySelectorAll('#iv-f [aria-invalid="true"]').forEach((el) => el.setAttribute("aria-describedby", "iv-problems"));
  }
  function refill(fd) { for (const [k, v] of fd.entries()) { const el = root.querySelector(`#iv-f [name="${k}"]`); if (el && typeof v === "string") el.value = v; } }
  root.addEventListener("submit", async (e) => {
    const pf = e.target.closest("[data-payform]");
    if (pf) {
      e.preventDefault();
      const d = docs.find((x) => x.id === pf.dataset.payform); if (!d) return;
      const fd = new FormData(pf);
      const r = recordPayment(d.made, { date: fd.get("date"), amount: fd.get("amount"), method: fd.get("method") }, { allMade: made().map((x) => x.made), used: getSettings().receiptNumbers || {}, today: localToday() });
      if (!r.ok) {
        payProblems = r.problems; repaint("#iv-payprob");
        const f2 = root.querySelector(`[data-payform="${d.id}"]`), txt = r.problems.join(" ");
        for (const [k, v] of fd.entries()) { const el = f2?.querySelector(`[name="${k}"]`); if (el) el.value = v; }
        for (const [n, re] of [["date", /date/], ["amount", /amount|balance/], ["method", /how it was paid/]]) if (re.test(txt)) { const el = f2?.querySelector(`[name="${n}"]`); el?.setAttribute("aria-invalid", "true"); el?.setAttribute("aria-describedby", "iv-payprob"); }
        return;
      }
      const next = { ...d, made: r.made };
      try { await putDoc(next); } catch { payProblems = [tr("The app is locked: unlock it first.")]; repaint("#iv-payprob"); return; }
      Object.assign(d, next);
      const y = r.payment.receiptNumber.slice(2, 6);
      setSetting("receiptNumbers", { ...(getSettings().receiptNumbers || {}), [y]: Math.max(Number((getSettings().receiptNumbers || {})[y]) || 0, Number(r.payment.receiptNumber.slice(7))) });
      logEvent(`Recorded a payment for invoice ${d.made.number} on this device (nothing sent)`, "device");
      paying = null; payProblems = []; msg = ""; listMsg = `${tr("Payment recorded: {amount} for invoice {number}.", { amount: moneyText(r.payment.amountCents, d.made.currency), number: d.made.number })} ${r.balanceAfterCents ? tr("Still due: {amount}.", { amount: moneyText(r.balanceAfterCents, d.made.currency) }) : tr("It is fully paid.")} ${tr("Payment receipt {receipt} is ready to download.", { receipt: r.payment.receiptNumber })}`;
      repaint(`[data-receipt="${d.id}"][data-k="${r.made.payments.length - 1}"]`);
      return;
    }
    if (e.target.id !== "iv-f") return;
    e.preventDefault();
    const f = e.target, fd = new FormData(f), v = (k) => String(fd.get(k) ?? "");
    const form = { sellerName: v("sellerName"), sellerBusiness: v("sellerBusiness"), sellerEmail: v("sellerEmail"), sellerAddress: v("sellerAddress"), clientName: v("clientName"), clientAddress: v("clientAddress"),
      issueDate: v("issueDate"), terms: v("terms"), currency: v("currency"), taxRate: v("taxRate"), paymentInstructions: v("paymentInstructions"), notes: v("notes"),
      items: Array.from({ length: rows }, (_, i) => ({ description: v(`d${i}`), qty: v(`q${i}`), price: v(`p${i}`) })) };
    const r = buildInvoice(form, { made: made().map((d) => d.made), used: getSettings().invoiceNumbers || {} });
    if (!r.ok) { problems = r.problems; msg = ""; paint("#iv-problems"); refill(fd); markInvalid(r.problems); return; }
    const { bytes, replaced } = invoicePdf(r.invoice);
    const doc = invoiceDoc(r.invoice, new Blob([bytes], { type: "application/pdf" }), { id: `made-${randomId()}` });
    try { await putDoc(doc); } catch { problems = [tr("The app is locked: unlock it first.")]; paint("#iv-problems"); refill(fd); return; }
    // Only your name and business name are remembered (payment details and addresses are not kept outside the invoice itself).
    setSetting("invoiceSeller", { name: form.sellerName.trim(), business: form.sellerBusiness.trim() });
    const y = r.invoice.number.slice(0, 4);
    setSetting("invoiceNumbers", { ...(getSettings().invoiceNumbers || {}), [y]: Math.max(Number((getSettings().invoiceNumbers || {})[y]) || 0, Number(r.invoice.number.slice(5))) });
    logEvent(`Made invoice ${r.invoice.number} on this device (nothing sent)`, "device");
    // Hours put on this invoice from Projects & time are now invoiced (they are not offered again).
    let billedNote = "";
    // Only when the invoice still has the hours line from Projects & time (the user may have replaced it).
    const kept = prefill && r.invoice.items.some((it) => it.description === prefill.items[0].description && String(it.qty) === String(Number(prefill.items[0].qty)));
    if (prefill && !kept) { billedNote = ` ${tr("The hours line from Projects & time was changed, so those hours are not marked as invoiced.")}`; prefill = null; }
    if (prefill) {
      try { await saveTime(markInvoiced(await loadTime(), prefill.entryIds, r.invoice.number, prefill.projectId)); billedNote = ` ${tr("The hours from Projects & time are marked as invoiced in {number}.", { number: r.invoice.number })}`; }
      catch { billedNote = ` ${tr("The hours could not be marked as invoiced (the app is locked).")}`; }
      prefill = null; ctx.invoicePrefill = null;
    }
    docs = await listDocs(); check = await runCheck();
    if (!root.isConnected) return;
    problems = []; listMsg = ""; msg = `${tr("Invoice {number} made: {amount}, due {date}.", { number: r.invoice.number, amount: moneyText(r.invoice.totalCents, r.invoice.currency), date: r.invoice.dueDate })}${replaced ? ` ${tr("Some characters cannot be shown in the PDF and appear as “?”.")}` : ""} ${tr("Download the PDF, then email it.")}${billedNote}`;
    const email = v("clientEmail");
    if (email) emails.set(doc.id, email);
    paint("#iv-list-h");
  });
  paint(prefill ? "#iv-prefill" : undefined);
  if (prefill) {
    const f = root.querySelector("#iv-f"), set = (n, v) => { const el = f.querySelector(`[name="${n}"]`); if (el && v != null) el.value = v; };
    set("clientName", prefill.client); set("currency", prefill.currency);
    prefill.items.forEach((it, i) => { set(`d${i}`, it.description); set(`q${i}`, it.qty); set(`p${i}`, it.price); });
  }
}
