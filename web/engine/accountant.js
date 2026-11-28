// "Send to my accountant": the pack's tables, computed by code from the checked income and the receipts the person picks.
// Pure (browser + Node). The ZIP is made by lib/zip.js; nothing here leaves the device.
import { taxEstimate, PERIODS_2026 } from "./money.js";

export const CATEGORIES = ["Software & subscriptions", "Equipment", "Travel", "Meals", "Office & supplies", "Phone & internet", "Training", "Professional services", "Rent & utilities", "Other"];
// Words in a receipt's merchant or category (as read on the device) → a fixed category. First match wins; else "Other".
const RULES = [
  ["Software & subscriptions", /\b(software|subscription|saas|adobe|figma|canva|notion|github|dropbox|google workspace|microsoft 365|license|licence|app store|cloud)\b/i],
  ["Phone & internet", /\b(phone|mobile|internet|broadband|wifi|telecom|vodacom|movitel|sim)\b/i],
  ["Equipment", /\b(equipment|laptop|computer|monitor|camera|tablet|hardware|keyboard|mouse|printer|electronics)\b/i],
  ["Travel", /\b(travel|taxi|uber|bolt|flight|airline|train|bus|fuel|petrol|gas station|parking|hotel|lodging)\b/i],
  ["Meals", /\b(meal|meals|restaurant|cafe|café|coffee|lunch|dinner|food)\b/i],
  ["Office & supplies", /\b(office|supplies|stationery|paper|ink|postage|shipping|courier)\b/i],
  ["Training", /\b(training|course|courses|workshop|conference|book|books|education|tuition)\b/i],
  ["Professional services", /\b(accountant|accounting|lawyer|legal|consultant|bank fee|fees|insurance)\b/i],
  ["Rent & utilities", /\b(rent|coworking|co-working|electricity|water|utilities|utility)\b/i],
];
export function categoryOf(receipt) {
  const text = `${receipt?.category || ""} ${receipt?.merchant || ""}`;
  for (const [cat, re] of RULES) if (re.test(text)) return cat;
  return "Other";
}

const cents = (n) => Math.round(n * 100) / 100;
const money = (n) => (Math.round(n * 100) / 100).toFixed(2);
/** One CSV cell: quoted when needed; text that a spreadsheet would run as a formula gets a leading apostrophe. */
export function cell(v) {
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csv = (rows) => rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

/**
 * @param {object} p
 * @param {Array} p.payments   counted deposits from crossCheck (date, amount, currency, payer, level)
 * @param {string[]} p.months  months covered by statements (YYYY-MM)
 * @param {Array} p.receipts   the receipt documents the person picked ({ name, data: { merchant, date, total, currency, category } })
 * @param {number} p.incomeTaxRate  the person's flat rate (0–0.5)
 * @param {string} p.today
 * @returns {{ files: { name, text }[], totals }}
 */
export function buildPack({ payments = [], months = [], receipts = [], incomeTaxRate = 0.1, today, name = "", files: originals = [] }) {
  const inMonths = new Set(months);
  // Deposits only: an unpaid invoice (self-reported, or confirmed by the client but not seen in a statement) is not income.
  const income = payments.filter((p) => !p.unpaid && p.level !== "self-reported" && inMonths.has(String(p.date).slice(0, 7))).sort((a, b) => (a.date < b.date ? -1 : 1));
  const byMonth = new Map(months.map((m) => [m, new Map()]));
  for (const p of income) {
    const m = byMonth.get(p.date.slice(0, 7)), k = p.currency || "USD";
    const r = m.get(k) || { total: 0, n: 0, "cross-checked": 0, "client-confirmed": 0, documented: 0 };
    r.total = cents(r.total + p.amount); r.n++; r[p.level] = (r[p.level] || 0) + 1; m.set(k, r);
  }
  const incomeMonthRows = [["Month", "Currency", "Income counted", "Deposits", "Cross-checked", "Client-confirmed", "Documented"]];
  for (const [m, cur] of byMonth) {
    if (!cur.size) incomeMonthRows.push([m, "", "0.00", 0, 0, 0, 0]);
    for (const [k, r] of cur) incomeMonthRows.push([m, k, money(r.total), r.n, r["cross-checked"], r["client-confirmed"], r.documented]);
  }
  const incomeLineRows = [["Date", "Payer (as on the statement or invoice)", "Amount", "Currency", "Evidence"],
    ...income.map((p) => [p.date, p.payer || "", money(p.amount), p.currency || "USD", p.level])];

  const valid = (d) => d?.data && /^\d{4}-\d{2}-\d{2}$/.test(d.data.date || "") && d.data.total > 0;
  const rec = receipts.filter(valid)
    .map((d) => ({ date: d.data.date, merchant: d.data.merchant || "", category: categoryOf(d.data), total: cents(d.data.total), currency: d.data.currency || "USD", path: d.path || `receipts/${d.name}` }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const unread = receipts.filter((d) => !valid(d)).map((d) => ["", d?.data?.merchant || "", "", "amount or date not read", "", d.path || `receipts/${d?.name}`]);
  const byCat = new Map();
  for (const r of rec) { const k = `${r.date.slice(0, 7)}|${r.category}|${r.currency}`; const x = byCat.get(k) || { total: 0, n: 0 }; x.total = cents(x.total + r.total); x.n++; byCat.set(k, x); }
  const expenseCatRows = [["Month", "Category", "Currency", "Total", "Receipts"],
    ...[...byCat].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => { const [m, c, cur] = k.split("|"); return [m, c, cur, money(x.total), x.n]; })];
  const expenseLineRows = [["Date", "Merchant", "Category", "Amount", "Currency", "File in this pack"], ...rec.map((r) => [r.date, r.merchant, r.category, money(r.total), r.currency, r.path]), ...unread];

  // Tax estimate: the same formula as Extras (flat rate the person chose + U.S. self-employment tax), so US dollars only,
  // over ALL the months in this pack and the receipts in it (Extras uses your last 3 months and the costs you typed there).
  const main = "USD";
  const otherIncome = income.filter((p) => (p.currency || "USD") !== "USD").length, otherReceipts = rec.filter((r) => r.currency !== "USD").length;
  const mainIncome = income.filter((p) => (p.currency || "USD") === main);
  const avg = months.length ? cents(mainIncome.reduce((s, p) => s + p.amount, 0) / months.length) : 0;
  const mainCosts = rec.filter((r) => r.currency === main);
  // Receipts inside the statement months only, spread over those months (same base as the income average).
  const avgCosts = months.length ? cents(mainCosts.filter((r) => inMonths.has(r.date.slice(0, 7))).reduce((s, r) => s + r.total, 0) / months.length) : 0;
  const est = taxEstimate({ avgMonthlyIncome: avg, monthlyBusinessCosts: avgCosts, incomeTaxRate });
  const taxRows = [["Item", "Amount", "Notes"],
    ["Average monthly income counted", money(avg), `USD; all ${months.length} month(s) with bank statements in this pack`],
    ["Average monthly business costs (picked receipts)", money(avgCosts), "receipts in this pack dated in those months, ÷ the same months"],
    ["Yearly net estimate", money(est.annualNet), "(income − costs) × 12"],
    ["Self-employment tax (estimate)", money(est.seTax), "15.3% on 92.35% of net, 2026 rules"],
    ["Income tax at your rate", money(est.incomeTax), `${Math.round(incomeTaxRate * 1000) / 10}% flat rate you chose`],
    ["Estimated tax for the year", money(est.year), ""],
    ["Each quarterly payment", money(est.quarter), "equal payments"],
    ...PERIODS_2026.map((p) => [`Payment due ${p.due}`, money(est.quarter), `${p.label}${today && p.due < today ? " (date passed)" : ""}`]),
    ...(otherIncome || otherReceipts ? [["Left out of the estimate", "", `${otherIncome} deposit(s) and ${otherReceipts} receipt(s) in other currencies (they are in the other tables)`]] : []),
    ["Why this can differ from the Money area", "", "The Money area uses your last 3 months and the business costs you typed there"]];

  const totals = { incomeLines: income.length, receipts: rec.length, main, avg, avgCosts, est, otherIncome, otherReceipts };
  return {
    totals,
    files: [
      { name: "income-by-month.csv", text: csv(incomeMonthRows) },
      { name: "income-deposits.csv", text: csv(incomeLineRows) },
      { name: "expenses-by-category.csv", text: csv(expenseCatRows) },
      { name: "expenses-receipts.csv", text: csv(expenseLineRows) },
      { name: "tax-estimate.csv", text: csv(taxRows) },
      { name: "summary.html", text: summaryHTML({ name, months, totals, today, incomeMonthRows, expenseCatRows, taxRows, originals }) },
    ],
  };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const table = (rows) => `<table><thead><tr>${rows[0].map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
function summaryHTML({ name, months, totals, today, incomeMonthRows, expenseCatRows, taxRows, originals = [] }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Accountant pack${name ? ` · ${esc(name)}` : ""}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:860px;margin:24px auto;padding:0 16px;color:#1b1c1c}h1{font-size:22px}h2{font-size:17px;margin-top:28px}
table{border-collapse:collapse;width:100%;margin:8px 0}th,td{border-bottom:1px solid #ccc;padding:4px 8px;text-align:left}td:nth-child(n+3){font-variant-numeric:tabular-nums}.note{color:#555;font-size:12px}</style></head><body>
<h1>Accountant pack${name ? ` for ${esc(name)}` : ""}</h1>
<p>Prepared on ${esc(today || "")} with Quiet Proof, on the freelancer's own device. Months with bank statements: ${esc(months[0] || "—")} to ${esc(months.at(-1) || "—")} (${months.length}).
All totals were added up by code on that device, from the documents the freelancer added. To keep a PDF, open this file in a browser and print it.</p>
<h2>Income by month</h2>${table(incomeMonthRows)}
<p class="note">Evidence: cross-checked = an invoice matches the deposit (amount, date, payer); client-confirmed = confirmed through a link the freelancer sent to the client; documented = seen in a bank statement only. Only deposits seen in a bank statement are counted: an invoice that was not paid into the account is not income here.</p>
<h2>Expenses by category (receipts the freelancer picked)</h2>${expenseCatRows.length > 1 ? table(expenseCatRows) : "<p>No receipts in this pack.</p>"}
<p class="note">Categories were set by code from the merchant and category read on the freelancer's device; please check them.</p>
<h2>Tax estimate</h2>${table(taxRows)}
<p class="note">An estimate only, in US dollars: a flat income-tax rate the freelancer chose plus U.S. self-employment tax (2026 rules), no deductions, no state tax. Education only, not tax advice: please check every figure.</p>
<p class="note">Files: income-by-month.csv, income-deposits.csv, expenses-by-category.csv, expenses-receipts.csv, tax-estimate.csv, summary.html${originals.length ? `, and the original files: ${originals.map(esc).join(", ")}` : ""}.</p>
</body></html>`;
}
