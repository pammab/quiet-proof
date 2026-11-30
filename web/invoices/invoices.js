// Invoices made in the app. Code does every sum (in cents), the numbering and the PDF; nothing is sent. A made invoice is
// stored as a document of kind "invoice", so the cross-check, reminders, taxes and passport use it like a read invoice —
// as SELF-ISSUED evidence: only a matching bank deposit ("cross-checked") or the client's confirmation raises it. Pure.

export const TERMS = [7, 14, 30, 45];
export const MAX_ITEMS = 20;
const cents = (n) => Math.round(Number(n) * 100);
/** "2.25" → 225, "3" → 300 (exact: from the text, not from floating point). */
const hundredths = (s) => { const [a, b = ""] = String(s).split("."); return Number(a) * 100 + Number((b + "00").slice(0, 2)); };
const thousandths = (s) => { const [a, b = ""] = String(s).split("."); return Number(a) * 1000 + Number((b + "000").slice(0, 3)); };
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** The next number for the year of `date`: "2026-001", "2026-002"… after the highest one already made that year. */
export function nextNumber(made, date, used = {}) {
  const y = String(date || "").slice(0, 4);
  // `used`: the highest number ever given per year (kept in settings), so a deleted invoice's number is never given again.
  const max = made.map((m) => String(m.number || "")).filter((n) => n.startsWith(`${y}-`)).map((n) => Number(n.slice(5)) || 0).reduce((a, b) => Math.max(a, b), Number(used[y]) || 0);
  return `${y}-${String(max + 1).padStart(3, "0")}`;
}

/**
 * Check and compute an invoice from the form. Returns { ok, invoice } or { ok: false, problems }.
 * invoice: { number, seller, client, issueDate, dueDate, terms, currency, items: [{ description, qty, price, amountCents }],
 *   subtotalCents, taxRate, taxCents, totalCents, paymentInstructions, notes }
 */
export const MAX_TOTAL_CENTS = 100_000_000_00; // 100 million: above this, refuse (and keep the math exact)
export function buildInvoice(f, { made = [], used = {} } = {}) {
  const problems = [];
  const t = (x, n) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const seller = { name: t(f.sellerName, 80), business: t(f.sellerBusiness, 80), email: t(f.sellerEmail, 80), address: t(f.sellerAddress, 160) };
  const client = { name: t(f.clientName, 80), address: t(f.clientAddress, 160) };
  if (!seller.name) problems.push("Type your name (the seller).");
  if (!client.name) problems.push("Type the client's name.");
  if (!isDay(f.issueDate)) problems.push("Choose the invoice date.");
  const terms = Number(f.terms);
  if (!TERMS.includes(terms)) problems.push("Choose the payment terms.");
  const currency = /^[A-Z]{3}$/.test(String(f.currency || "")) ? f.currency : null;
  if (!currency) problems.push("Choose a currency.");
  const items = [];
  for (const [n, it] of (f.items || []).slice(0, MAX_ITEMS).entries()) {
    const description = t(it.description, 120), qtyRaw = String(it.qty ?? "").trim(), priceRaw = String(it.price ?? "").trim();
    if (!description && !qtyRaw && !priceRaw) continue; // an empty row
    // Checked as text, then worked out in whole numbers: hundredths of a unit × cents.
    const okQty = /^(\d{1,6}(\.\d{1,2})?|\.\d{1,2})$/.test(qtyRaw) && Number(qtyRaw) > 0, okPrice = /^\d{1,9}(\.\d{1,2})?$/.test(priceRaw);
    if (!description) problems.push(`Line ${n + 1}: describe the work.`);
    if (!okQty) problems.push(`Line ${n + 1}: the quantity must be a number above 0, like 3 or 2.25.`);
    if (!okPrice) problems.push(`Line ${n + 1}: the price must be an amount like 1200 or 1200.50.`);
    if (description && okQty && okPrice) {
      const q100 = hundredths(qtyRaw), pc = hundredths(priceRaw);
      items.push({ description, qty: Number(qtyRaw), price: Number(priceRaw), amountCents: Math.round((q100 * pc) / 100) });
    }
  }
  if (!items.length && !problems.some((p) => p.startsWith("Line"))) problems.push("Add at least one line of work.");
  const taxRaw = String(f.taxRate ?? "").trim(), taxRate = taxRaw && /^\d+(\.\d{1,3})?$/.test(taxRaw) ? Number(taxRaw) : 0;
  if (taxRaw && !(taxRate >= 0 && taxRate <= 25 && /^\d+(\.\d{1,3})?$/.test(taxRaw))) problems.push("Sales tax must be a percent between 0 and 25.");
  const number = nextNumber(made, f.issueDate, used);
  const subtotalCents = items.reduce((a, b) => a + b.amountCents, 0);
  const rateMilli = taxRaw ? thousandths(taxRaw) : 0; // 8.875% → 8875
  const taxCents = Math.round((subtotalCents * rateMilli) / 100000);
  if (!problems.length && subtotalCents + taxCents <= 0) problems.push("The total is 0: add the price of the work.");
  if (subtotalCents + taxCents > MAX_TOTAL_CENTS) problems.push("The total is too large for one invoice.");
  if (problems.length) return { ok: false, problems };
  return { ok: true, invoice: {
    number, seller, client, issueDate: f.issueDate, dueDate: addDays(f.issueDate, terms), terms, currency, items,
    subtotalCents, taxRate, taxCents, totalCents: subtotalCents + taxCents,
    paymentInstructions: t(f.paymentInstructions, 300), notes: t(f.notes, 300),
  } };
}

/** The document record stored with the user's documents (kind "invoice", made in the app). */
export function invoiceDoc(inv, pdfBlob, { id, now = new Date().toISOString() } = {}) {
  return {
    id, name: `Invoice ${inv.number} (made in Quiet Proof).pdf`, type: "pdf", size: pdfBlob?.size || 0, addedAt: now, blob: pdfBlob,
    status: "green", kind: "invoice", source: "made",
    data: { kind: "invoice", number: inv.number, issuer: inv.seller.business || inv.seller.name, client: inv.client.name, date: inv.issueDate, dueDate: inv.dueDate, total: inv.totalCents / 100, currency: inv.currency },
    problems: [], warnings: [], notes: ["Made in Quiet Proof: self-issued. A matching bank deposit or the client's confirmation is what raises its evidence level."],
    made: { ...inv, sentAt: null },
  };
}

/** Where a made invoice stands: "ready" (not sent), "sent", "overdue", or "paid" (a deposit matched it in the cross-check). */
export function invoiceState(doc, { matchedIds = new Set(), unsureIds = new Set(), today }) {
  const m = doc.made || {};
  if (matchedIds.has(doc.id)) {
    const left = (m.payments || []).length ? Math.max(0, m.totalCents - paidCents(m)) : 0;
    return { state: "paid", text: `Paid: a deposit in your statements matches it${left ? `; ${money(left, m.currency)} still due` : ""}` };
  }
  const got = paidCents(m);
  if (got && got >= m.totalCents) return { state: "self-paid", text: "Marked paid by you" };
  if (got) {
    const late = m.sentAt && today && m.dueDate && m.dueDate < today ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${m.dueDate}T00:00:00Z`)) / 864e5) : 0;
    return { state: late ? "overdue" : "partly", text: `Partly paid: ${money(m.totalCents - got, m.currency)} still due${late ? `, overdue by ${late} day${late === 1 ? "" : "s"}` : ""}` };
  }
  if (unsureIds.has(doc.id)) return { state: "sent", text: "A deposit may match it (payer name not checked yet)" };
  if (!m.sentAt) return { state: "ready", text: "Not sent yet" };
  if (today && m.dueDate && m.dueDate < today) {
    const d = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${m.dueDate}T00:00:00Z`)) / 864e5);
    return { state: "overdue", text: `Overdue by ${d} day${d === 1 ? "" : "s"}` };
  }
  return { state: "sent", text: `Sent, due ${m.dueDate}` };
}

const money = (c, cur) => { const v = (c / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ","); return cur === "USD" ? `$${v}` : `${v} ${cur}`; };
export const moneyText = money;

/** The email text (the user's own email app opens it; the PDF is attached by the user). */
export function mailtoLink(inv, email = "") {
  const subject = `Invoice ${inv.number} from ${inv.seller.business || inv.seller.name}`;
  const body = `Hello,\n\nPlease find attached invoice ${inv.number} for ${money(inv.totalCents, inv.currency)}, due on ${inv.dueDate}.\n${inv.paymentInstructions ? `\nHow to pay: ${inv.paymentInstructions}\n` : ""}\nThank you,\n${inv.seller.name}`;
  const to = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i.test(email) ? encodeURIComponent(email) : "";
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// ---------- PDF (one A4/Letter page, built by code; standard Helvetica, Latin-1 text) ----------
/** Text a standard PDF font can show: Latin-1 letters kept, others replaced with "?" (and reported). */
export function pdfSafe(s) {
  let replaced = false;
  const out = String(s ?? "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, () => { replaced = true; return "?"; });
  return { text: out, replaced };
}
const pdfStr = (s) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
/** Wrap text to lines of at most n characters (by words; a longer word is split, never cut). */
function wrap(s, n) {
  const out = []; let line = "";
  for (let w of String(s).split(" ")) {
    while (w.length > n) { if (line) { out.push(line); line = ""; } out.push(w.slice(0, n)); w = w.slice(n); }
    if ((line + " " + w).trim().length > n) { if (line) out.push(line); line = w; } else line = (line + " " + w).trim();
  }
  if (line) out.push(line);
  return out;
}
/** The PDF file as bytes (Uint8Array), on as many pages as needed. Returns { bytes, replaced, pages }. */
export function invoicePdf(inv) {
  const W = 612, H = 792, BOTTOM = 72, pages = [[]];
  let replaced = false, y = H - 64;
  const ops = () => pages[pages.length - 1];
  let inItems = false;
  const room = (need) => { if (y - need < BOTTOM) { pages.push([]); y = H - 56; text(40, y, `Invoice ${inv.number} (continued)`, 9, true); y -= 24; if (inItems) head(); } };
  const text = (x, yy, s, size = 10, bold = false) => { const p = pdfSafe(s); replaced ||= p.replaced; ops().push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${yy} Td (${pdfStr(p.text)}) Tj ET`); };
  const right = (xr, yy, s, size = 10, bold = false) => { const p = pdfSafe(s); text(Math.max(40, xr - p.text.length * size * 0.5), yy, s, size, bold); };
  const rule = (yy) => ops().push(`0.8 G 40 ${yy} m ${W - 40} ${yy} l S 0 G`);
  const para = (s, n = 95) => { for (const l of wrap(s, n)) { room(12); text(40, y, l); y -= 12; } };
  text(40, y, "INVOICE", 20, true); right(W - 40, y, `No. ${inv.number}`, 12, true); y -= 28;
  text(40, y, inv.seller.business || inv.seller.name, 11, true); y -= 14;
  if (inv.seller.business) { text(40, y, inv.seller.name); y -= 13; }
  for (const l of [inv.seller.address, inv.seller.email].filter(Boolean)) para(l, 60);
  y -= 10; text(40, y, "Bill to", 9, true); right(W - 40, y, `Invoice date: ${inv.issueDate}`); y -= 13;
  text(40, y, inv.client.name, 11); right(W - 40, y, `Due date: ${inv.dueDate} (net ${inv.terms})`); y -= 13;
  if (inv.client.address) para(inv.client.address, 60);
  y -= 14; rule(y + 4); y -= 12;
  function head() { text(40, y, "Description", 9, true); right(380, y, "Qty", 9, true); right(470, y, "Price", 9, true); right(W - 40, y, "Amount", 9, true); y -= 8; rule(y); y -= 14; }
  head();
  inItems = true;
  for (const it of inv.items) {
    const lines = wrap(it.description, 52);
    room(12 * lines.length + 4);
    text(40, y, lines[0]); right(380, y, String(it.qty)); right(470, y, money(cents(it.price), inv.currency)); right(W - 40, y, money(it.amountCents, inv.currency));
    for (const l of lines.slice(1)) { y -= 12; text(40, y, l); }
    y -= 16;
  }
  inItems = false;
  room(70);
  rule(y + 6); y -= 10;
  right(470, y, "Subtotal"); right(W - 40, y, money(inv.subtotalCents, inv.currency)); y -= 14;
  if (inv.taxRate) { right(470, y, `Sales tax (${inv.taxRate}%)`); right(W - 40, y, money(inv.taxCents, inv.currency)); y -= 14; }
  right(470, y, "Total due", 11, true); right(W - 40, y, money(inv.totalCents, inv.currency), 11, true); y -= 28;
  if (inv.paymentInstructions) { room(30); text(40, y, "How to pay", 9, true); y -= 13; para(inv.paymentInstructions); y -= 8; }
  if (inv.notes) { room(30); text(40, y, "Notes", 9, true); y -= 13; para(inv.notes); }
  const n = pages.length;
  pages.forEach((p, k) => { p.push(`BT /F1 8 Tf 40 40 Td (${pdfStr(`This invoice is a request for payment. It is not a receipt.${n > 1 ? `   Page ${k + 1} of ${n}` : ""}`)}) Tj ET`); });
  return { ...pdfFile(pages, `Invoice ${inv.number}`), replaced, pages: n };
}
/**
 * A plain text document as a PDF (Letter pages, standard Helvetica, Latin-1 text; used for the passport viewer's "Save as
 * PDF" on phones). blocks: [{ text, size = 10, bold = false, gap = 4 (points after), indent = 0 }]; long lines wrap by
 * words, and pages are added as needed. footer: a small line at the bottom of every page (with "k / n" when several).
 * Text a standard font cannot show becomes "?" and `replaced` is true (callers with non-Latin text use English instead).
 * Returns { bytes, replaced, pages }.
 */
export function textPdf(title, blocks, { footer = "" } = {}) {
  const W = 612, H = 792, LEFT = 40, BOTTOM = 64, pages = [[]];
  let replaced = false, y = H - 56;
  const ops = () => pages[pages.length - 1];
  for (const b of blocks || []) {
    const size = b.size || 10, indent = b.indent || 0, lead = Math.round(size * 1.3);
    // Helvetica's average glyph is about half the font size wide; 0.52 keeps lines inside the margins.
    const n = Math.max(20, Math.floor((W - 2 * LEFT - indent) / (size * 0.52)));
    for (const line of wrap(String(b.text ?? "").replace(/€/g, "EUR ").replace(/\s+/g, " ").trim(), n)) {
      if (y - lead < BOTTOM) { pages.push([]); y = H - 56; }
      const p = pdfSafe(line); replaced ||= p.replaced;
      ops().push(`BT /${b.bold ? "F2" : "F1"} ${size} Tf ${LEFT + indent} ${y} Td (${pdfStr(p.text)}) Tj ET`);
      y -= lead;
    }
    y -= b.gap ?? 4;
  }
  const n = pages.length;
  pages.forEach((p, k) => { const f = pdfSafe(`${footer}${n > 1 ? `   ${k + 1} / ${n}` : ""}`); replaced ||= f.replaced; if (f.text.trim()) p.push(`BT /F1 8 Tf ${LEFT} 40 Td (${pdfStr(f.text)}) Tj ET`); });
  return { ...pdfFile(pages, title), replaced, pages: n };
}
/** Pages of drawing operations → a PDF file (Uint8Array). Objects: catalog, pages, 2 fonts, info, then page + content. */
function pdfFile(pages, title) {
  const W = 612, H = 792, n = pages.length;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, k) => `${6 + 2 * k} 0 R`).join(" ")}] /Count ${n} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Title (${pdfStr(pdfSafe(title).text)}) /Producer (Quiet Proof) >>`,
  ];
  pages.forEach((p, k) => {
    const content = p.join("\n");
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + 2 * k} 0 R >>`);
    objs.push(`<< /Length ${latin1Length(content)} >>\nstream\n${content}\nendstream`);
  });
  let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(latin1Length(pdf)); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = latin1Length(pdf);
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { bytes: Uint8Array.from(pdf, (c) => c.charCodeAt(0) & 0xff) };
}

// ---------- payments marked by hand, and payment receipts ----------
export const METHODS = ["Bank transfer", "Card", "PayPal", "Cash", "Check", "Other"];
export const paidCents = (m) => (m.payments || []).reduce((a, p) => a + p.amountCents, 0);
export const balanceCents = (m) => Math.max(0, m.totalCents - paidCents(m));
/** The next payment receipt number for the year of `date` ("R-2026-001"), never below `used[year]`. */
export function nextReceiptNumber(allMade, date, used = {}) {
  const y = String(date || "").slice(0, 4);
  const max = allMade.flatMap((m) => m.payments || []).map((p) => String(p.receiptNumber || "")).filter((n) => n.startsWith(`R-${y}-`)).map((n) => Number(n.slice(7)) || 0).reduce((a, b) => Math.max(a, b), Number(used[y]) || 0);
  return `R-${y}-${String(max + 1).padStart(3, "0")}`;
}
/**
 * Record a payment the user received (marked by hand: self-reported, like the invoice). Returns { ok, made, payment } or
 * { ok: false, problems }. The amount may not be more than the balance due; the date not before the invoice nor after today.
 */
export function recordPayment(made, f, { allMade = [], used = {}, today }) {
  const problems = [];
  const typed = String(f.amount ?? "").trim();
  // Commas only as thousands groups ("1,320.15"); "1,50" is refused rather than read as 150.
  const amountRaw = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(typed) ? typed.replace(/,/g, "") : typed;
  if (!isDay(f.date)) problems.push("Choose the date the payment arrived.");
  else if (f.date < made.issueDate) problems.push("The payment date is before the invoice date.");
  else if (today && f.date > today) problems.push("The payment date is in the future.");
  const AMT = /^(\d{1,9}(\.\d{1,2})?|\.\d{1,2})$/;
  if (!AMT.test(amountRaw) || hundredths(amountRaw) <= 0) problems.push("Type the amount received, like 500 or 1,500.25.");
  if (!METHODS.includes(f.method)) problems.push("Choose how it was paid.");
  const amountCents = AMT.test(amountRaw) ? hundredths(amountRaw) : 0;
  const balance = balanceCents(made);
  if (amountCents > balance) problems.push(`That is more than the balance due (${money(balance, made.currency)}).`);
  if (problems.length) return { ok: false, problems };
  const payment = { date: f.date, amountCents, method: f.method, receiptNumber: nextReceiptNumber(allMade, f.date, used), recordedAt: today || null };
  const next = { ...made, payments: [...(made.payments || []), payment] };
  return { ok: true, made: next, payment, balanceAfterCents: balanceCents(next) };
}
/**
 * The payment to record from the bank deposit that matched a made invoice (the cross-check matches within $1). Returns
 * { ok, form, short } — form for recordPayment (amount capped at the balance), short: cents the deposit was below the total —
 * or { ok: false, why } (already has payments, no deposit, nothing due).
 */
export function depositPayment(made, deposit) {
  if ((made.payments || []).length) return { ok: false, why: "This invoice already has a recorded payment." };
  if (!deposit || !(deposit.amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(deposit.date))) return { ok: false, why: "The matching deposit was not found." };
  const bal = balanceCents(made);
  if (bal <= 0) return { ok: false, why: "Nothing is due on this invoice." };
  const dep = Math.round(deposit.amount * 100), amount = Math.min(dep, bal);
  return { ok: true, form: { date: deposit.date, amount: (amount / 100).toFixed(2), method: "Bank transfer" }, short: Math.max(0, bal - dep) };
}
/** Remove a recorded payment (a mistake). Its receipt number is not given again (the counter in settings keeps it). */
export const removePayment = (made, k) => ({ ...made, payments: (made.payments || []).filter((_, i) => i !== k) });
/** A payment receipt for the client (one page), issued by the seller. Returns { bytes, replaced }. */
export function receiptPdf(made, payment) {
  const W = 612, ops = [];
  let replaced = false, y = 792 - 64;
  const text = (x, yy, s, size = 10, bold = false) => { const p = pdfSafe(s); replaced ||= p.replaced; ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${yy} Td (${pdfStr(p.text)}) Tj ET`); };
  const right = (xr, yy, s, size = 10, bold = false) => { const p = pdfSafe(s); text(Math.max(40, xr - p.text.length * size * 0.5), yy, s, size, bold); };
  // Balance after this payment: every payment received on or before its date (ties: in the order recorded).
  const all = made.payments || [], idx = all.indexOf(payment);
  const paidUpTo = all.filter((p, i) => p.date < payment.date || (p.date === payment.date && i <= idx)).reduce((a, p) => a + p.amountCents, 0);
  text(40, y, "PAYMENT RECEIPT", 20, true); right(W - 40, y, `No. ${payment.receiptNumber}`, 12, true); y -= 28;
  text(40, y, made.seller.business || made.seller.name, 11, true); y -= 14;
  if (made.seller.business) { text(40, y, made.seller.name); y -= 13; }
  for (const l of [made.seller.address, made.seller.email].filter(Boolean)) { text(40, y, l.slice(0, 90)); y -= 13; }
  y -= 10; text(40, y, "Received from", 9, true); y -= 13; text(40, y, made.client.name, 11); y -= 26;
  for (const [k, v] of [["For invoice", `${made.number} (dated ${made.issueDate})`], ["Invoice total", money(made.totalCents, made.currency)], ["Amount received", money(payment.amountCents, made.currency)],
    ["Date received", payment.date], ["Payment method", payment.method], ["Balance due after this payment", money(Math.max(0, made.totalCents - paidUpTo), made.currency)]]) {
    text(40, y, k, 10, k === "Amount received"); right(W - 40, y, v, 10, k === "Amount received"); y -= 18;
  }
  text(40, 40, "This receipt confirms a payment received. It was issued by the seller.", 8);
  return { ...pdfFile([ops], `Payment receipt ${payment.receiptNumber}`), replaced };
}
const latin1Length = (s) => s.length; // every character is one byte (Latin-1 only, see pdfSafe)
