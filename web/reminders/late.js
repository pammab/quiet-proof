// Late invoices and payment reminders. Pure code (tested in test-reminders.mjs): code finds which invoices are late and
// how late; the on-device AI only writes the wording, and code makes sure the facts in it are right.

const DAY = 86400000;
const days = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
export const DEFAULT_TERMS_DAYS = 30;

/**
 * Invoices with no matching deposit, sorted most late first.
 * status: "late" (due date passed and statements cover the due date, so a payment would have shown),
 *         "unknown" (due date passed but no statement goes that far), "not-due".
 * Invoices without a due date are treated as due DEFAULT_TERMS_DAYS after the invoice date.
 */
export function lateInvoices(docs, payments, today) {
  // An invoice made in the app but not marked as sent is not late: the client may not have it yet.
  const invoices = new Map((docs || []).filter((d) => d.kind === "invoice" && d.data && ["green", "yellow"].includes(d.status) && !(d.source === "made" && (!d.made?.sentAt || (d.made.payments || []).reduce((t, x) => t + x.amountCents, 0) >= d.made.totalCents))).map((d) => [d.id, d]));
  // Only statements that were read without errors count (the same ones the checks use).
  const lastCovered = (docs || []).filter((d) => d.kind === "statement" && ["green", "yellow"].includes(d.status) && d.data?.period?.to).map((d) => d.data.period.to).sort().at(-1) || null;
  const out = [];
  for (const p of payments || []) {
    if (!p.unpaid || !p.invoiceId || p.level === "client-confirmed") continue; // a client-confirmed payment is not late
    const doc = invoices.get(p.invoiceId), inv = doc?.data;
    if (!inv) continue;
    // A made invoice partly paid (recorded by hand): the reminder asks for the balance, not the full total.
    const paidByHand = doc.source === "made" ? (doc.made?.payments || []).reduce((t, x) => t + x.amountCents, 0) : 0;
    const total = paidByHand ? Math.round(doc.made.totalCents - paidByHand) / 100 : inv.total;
    const assumed = !inv.dueDate;
    const due = inv.dueDate || addDays(inv.date, DEFAULT_TERMS_DAYS);
    const overdue = days(due, today);
    const status = overdue <= 0 ? "not-due" : lastCovered && lastCovered >= due ? "late" : "unknown";
    out.push({ invoiceId: p.invoiceId, number: inv.number || "", client: inv.client || "", total, partlyPaid: !!paidByHand, currency: inv.currency || "USD",
      date: inv.date, due, assumedDue: assumed, daysLate: Math.max(0, overdue), status, lastCovered });
  }
  const order = { late: 0, unknown: 1, "not-due": 2 };
  return out.sort((a, b) => order[a.status] - order[b.status] || b.daysLate - a.daysLate);
}

/** "Hi Sam" for a person, "Hi Juniper Lane Co. team" for a company (as the invoice names them). */
export function greeting(client) {
  const c = String(client || "").trim();
  if (!c) return "there";
  return /\b(llc|inc|ltd|co|corp|gmbh|studio|agency|group|company)\b\.?/i.test(c) ? `${c} team` : c.split(/\s+/)[0];
}

/** Prompt for the on-device model: the facts as fields, and what to write. No other data. */
export function reminderPrompt(f, tone) {
  return `Write a short, polite email body (under 90 words) reminding a client to pay a late invoice. Plain text, no subject line.
Use exactly these facts and no others. Do not invent dates, amounts or penalties. ${tone === "firm" ? "Tone: firm but courteous; ask for a payment date this week." : "Tone: warm and friendly; assume it was missed by accident."}
End with "Thank you," and nothing after it.
INVOICE: ${f.number}
${f.partlyPaid ? "REMAINING BALANCE (part was already paid; say so)" : "AMOUNT"}: ${f.amount}
DUE: ${f.dueText}
DAYS_LATE: ${f.daysLate}
CLIENT_GREETING: ${f.greeting}
TONE: ${tone}`;
}

/** The same reminder written by code (used when private AI is not available). */
export function templateReminder(f, tone) {
  const body = tone === "firm"
    ? `I'm following up on ${f.partlyPaid ? `the remaining balance of ${f.amount} on invoice ${f.number}` : `invoice ${f.number} for ${f.amount}`}, which was due on ${f.dueText} (${f.daysLate} days ago). Could you let me know this week when the payment will be made?`
    : `I hope you're well! A quick reminder that ${f.partlyPaid ? `the remaining balance of ${f.amount} on invoice ${f.number}` : `invoice ${f.number} for ${f.amount}`} was due on ${f.dueText}. Could you let me know when the payment is planned?`;
  return `Hi ${f.greeting},\n\n${body}\n\nThank you,`;
}

/**
 * Checks an AI draft against the facts: the invoice number, the amount and the due date must appear exactly, and no other
 * number may. Returns a list of problems ([] = the draft can be used). A draft with problems is never shown as is: the
 * app asks once more, then uses the code template.
 */
export function checkDraft(text, f) {
  const t = String(text || "").trim();
  const problems = [];
  const norm = (x) => x.replace(/[.,]$/, "").replace(/,/g, "");
  const allowed = new Set(([f.number, f.amount, f.dueText, String(f.daysLate), f.greeting || ""].join(" ").match(/\d[\d,.]*/g) || []).map(norm));
  const extra = [...new Set((t.match(/\d[\d,.]*/g) || []).map(norm).filter((x) => !allowed.has(x)))];
  if (extra.length) problems.push(`numbers that are not on the invoice: ${extra.join(", ")}`);
  if (!t.includes(f.number)) problems.push("the invoice number is missing");
  if (!t.includes(f.amount)) problems.push("the amount is missing");
  if (!t.includes(f.dueText)) problems.push("the due date is missing");
  if (/\b(fees?|penalt(y|ies)|interest|late charges?|legal action|lawyer|collections?)\b/i.test(t)) problems.push("it mentions fees, interest or legal steps");
  if (!t) problems.push("empty answer");
  return problems;
}

/** mailto: link (subject + body), opened in the user's own email app. */
export function mailtoLink(email, f, body) {
  const subject = `Invoice ${f.number}: payment reminder`;
  const addr = encodeURIComponent(email || "").replace(/%40/g, "@"); // keep "@" readable in mail apps
  return `mailto:${addr}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(String(body).replace(/\r?\n/g, "\r\n"))}`;
}
