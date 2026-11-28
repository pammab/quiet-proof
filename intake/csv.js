// Bank statement CSV → statement document. Pure code, no AI: columns are found from the header row,
// date order and decimal style are decided once per file, and a running balance (when present) is checked.
// Works in the browser and in Node (tests).

/** Split CSV text into rows (handles quotes, "" escapes, CRLF). Delimiter: , ; or tab (detected on the busiest line). */
export function parseRows(text) {
  const src = String(text || "").replace(/^﻿/, "");
  const sample = src.split(/\r?\n/).slice(0, 15);
  const score = (d) => Math.max(...sample.map((l) => { let q = false, n = 0; for (const ch of l) { if (ch === '"') q = !q; else if (!q && ch === d) n++; } return n; }));
  const delim = [",", ";", "\t"].map((d) => [d, score(d)]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = "", inQ = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row.map((c) => c.trim()));
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row.map((c) => c.trim()));
  return rows;
}

const SYMBOLS = { "$": "USD", "€": "EUR", "£": "GBP" };

/**
 * Parse an amount. decimal: "." (1,234.56) or "," (1.234,56). Without it, a lone comma followed by 1–2 digits is a decimal.
 * Handles (12.00), -12, 12-, Unicode minus, "12.00 DR" (negative) / "12.00 CR" (positive), currency symbols and codes.
 * Returns a number (signed) or null.
 */
export function parseAmount(s, decimal) {
  let t = String(s ?? "").trim().replace(/−/g, "-");
  if (!t) return null;
  // Any sign of "money out" makes it negative: DR, (parentheses), a leading or trailing minus. CR makes it positive.
  let neg = false, credit = false;
  const dc = t.match(/(?<=[\d\s).])(DR|CR)\.?$/i);
  if (dc) { if (dc[1].toUpperCase() === "DR") neg = true; else credit = true; t = t.slice(0, dc.index).trim(); }
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  t = t.replace(/\b[A-Z]{3}\b/g, "").replace(/[$€£\s ']/g, "");
  if (/-$/.test(t)) { neg = true; t = t.slice(0, -1); }
  if (t.startsWith("-")) { neg = true; t = t.slice(1); }
  if (credit) neg = false;
  if (t.startsWith("+")) t = t.slice(1);
  if (!decimal) {
    const hasDot = t.includes("."), commas = (t.match(/,/g) || []).length;
    if (hasDot && commas) decimal = t.lastIndexOf(",") > t.lastIndexOf(".") ? "," : ".";
    else decimal = commas === 1 && /,\d{1,2}$/.test(t) ? "," : ".";
  }
  t = decimal === "," ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return neg ? -n : n;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const real = (y, m, d) => {
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const dt = new Date(iso + "T00:00:00Z");
  return !isNaN(dt) && dt.toISOString().slice(0, 10) === iso ? iso : null;
};

/**
 * Dates: 2026-01-31, 2026/01/31, 01/31/2026 or 31/01/2026 (order "MDY" | "DMY"; without it, day > 12 decides, else MDY),
 * Jan 31 2026, Jan 31, 2026, 31 Jan 2026, 31-Jan-2026, 31-Jan-26. Returns YYYY-MM-DD or null.
 */
export function parseDate(s, order) {
  const t = String(s ?? "").trim();
  let mm;
  if ((mm = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/))) return real(mm[1], +mm[2], +mm[3]);
  if ((mm = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/))) {
    const a = +mm[1], b = +mm[2], y = mm[3].length === 2 ? "20" + mm[3] : mm[3];
    const dmy = order ? order === "DMY" : a > 12;
    return dmy ? real(y, b, a) : real(y, a, b);
  }
  const mon = (w) => MONTHS.indexOf(w.slice(0, 3).toLowerCase()) + 1;
  if ((mm = t.match(/^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/)) && mon(mm[1])) return real(mm[3], mon(mm[1]), +mm[2]);
  if ((mm = t.match(/^(\d{1,2})[ -]([A-Za-z]{3,9})\.?[ -](\d{2}|\d{4})$/)) && mon(mm[2])) return real(mm[3].length === 2 ? "20" + mm[3] : mm[3], mon(mm[2]), +mm[1]);
  return null;
}

// ---------- columns ----------
const clean = (h) => String(h || "").toLowerCase().replace(/[^a-z/ ]+/g, " ").replace(/\s+/g, " ").trim();
// For each role: patterns in priority order. A column is used for one role only.
const ROLES = [
  ["date", [/^date$/, /^(transaction|posting|posted|booking|trans) date$/, /^date (posted|of transaction)$/, /^(?!.*value).*\bdate\b/, /^value date$/]],
  ["indicator", [/^(cr\/dr|dr\/cr|credit\/debit|debit\/credit)( indicator)?$/, /^(type|transaction type|indicator)$/]],
  ["debit", [/^(debit|debits|withdrawal|withdrawals|money out|paid out|debit amount|out)$/, /\b(debit|withdrawal)s?\b/]],
  ["credit", [/^(credit|credits|deposit|deposits|money in|paid in|credit amount|in)$/, /\b(credit|deposit)s?\b/]],
  ["amount", [/^amount$/, /^(transaction )?amount\b/, /\bamount\b/]],
  ["balance", [/^(running )?balance$/, /\bbalance\b/]],
  ["currency", [/^currency$/, /\bcurrency\b/]],
  ["desc", [/^description$/, /^(details|memo|narrative|payee|text|reference|particulars)$/, /\b(description|details|memo|narrative|payee)\b/, /^(name|counterparty|merchant)$/, /\bname\b/]],
];
export function findColumns(header) {
  const h = header.map(clean), used = new Set(), col = {};
  for (const [role, pats] of ROLES) {
    col[role] = -1;
    for (const p of pats) {
      const i = h.findIndex((x, j) => !used.has(j) && p.test(x));
      if (i >= 0) { col[role] = i; used.add(i); break; }
    }
  }
  // An indicator column only counts if it isn't really the amount; a "type" column with other values is ignored later.
  return col;
}

/** Decide DMY vs MDY and the decimal style once for the whole file. */
function fileStyle(dates, amounts) {
  let dmy = 0, mdy = 0;
  for (const d of dates) {
    const m = String(d).trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}$/);
    if (!m) continue;
    if (+m[1] > 12) dmy++;
    if (+m[2] > 12) mdy++;
  }
  let comma = 0, dot = 0;
  for (const a of amounts) {
    const t = String(a).replace(/\s*(DR|CR)\.?$/i, "").trim();
    if (/,\d{1,2}\)?-?$/.test(t)) comma++;
    else if (/\.\d{1,2}\)?-?$/.test(t)) dot++;
    else if (/\.\d{3}\)?-?$/.test(t) && !/,/.test(t)) comma += 0.5; // 1.500 with no other hint: thousands dot (EU)
  }
  return { order: dmy > mdy ? "DMY" : "MDY", decimal: comma > dot ? "," : ".", ambiguousDates: !dmy && !mdy };
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Parse a statement CSV.
 * @returns {{ ok: boolean, data?: object, problems: string[], warnings: string[], notes: string[] }}
 *   data = { kind: "statement", currency, period: {from,to}, openingBalance?, closingBalance?, lines: [{date, description, amount, direction}] }
 *   problems → red, warnings → yellow, notes → information only.
 */
export function parseStatementCSV(text) {
  const rows = parseRows(text);
  const problems = [], warnings = [], notes = [];
  const fail = (p) => ({ ok: false, problems: [p], warnings, notes });
  if (rows.length < 2) return fail("The file has no rows.");
  // Header = first row (of the first 10) with a date column AND an amount, debit or credit column.
  let h = -1, col;
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const c = findColumns(rows[i]);
    if (c.date >= 0 && (c.amount >= 0 || c.debit >= 0 || c.credit >= 0)) { h = i; col = c; break; }
  }
  if (h < 0) return fail("No header row with a date column and an amount (or debit/credit) column was found.");
  const body = rows.slice(h + 1);
  const amountCells = body.flatMap((r) => [r[col.amount], r[col.debit], r[col.credit], r[col.balance]]).filter((x) => x);
  const style = fileStyle(body.map((r) => r[col.date]), amountCells);
  if (style.order === "DMY") notes.push("Dates read as day/month/year.");
  if (style.decimal === ",") notes.push("Amounts read with a decimal comma (1.234,56).");
  if (style.ambiguousDates && body.some((r) => /^\d{1,2}[-/.]\d{1,2}[-/.]/.test(r[col.date] || ""))) notes.push("Dates like 03/04 were read as month/day (US).");

  const lines = [], balances = [];
  let skipped = 0, currency = null;
  for (const r of body) {
    const date = parseDate(r[col.date], style.order);
    let signed = null;
    if (col.amount >= 0 && (r[col.amount] || "") !== "") {
      signed = parseAmount(r[col.amount], style.decimal);
      const ind = col.indicator >= 0 ? String(r[col.indicator] || "").trim().toLowerCase() : "";
      if (signed !== null && /^(dr|debit|d|withdrawal)$/.test(ind)) signed = -Math.abs(signed);
      if (signed !== null && /^(cr|credit|c|deposit)$/.test(ind)) signed = Math.abs(signed);
    } else {
      const cr = col.credit >= 0 ? parseAmount(r[col.credit], style.decimal) : null;
      const dr = col.debit >= 0 ? parseAmount(r[col.debit], style.decimal) : null;
      if (cr) signed = Math.abs(cr); else if (dr) signed = -Math.abs(dr);
    }
    if (!date || signed === null || signed === 0) { skipped++; continue; }
    if (col.currency >= 0 && /^[A-Z]{3}$/.test(r[col.currency] || "")) currency = currency || r[col.currency];
    if (!currency) { const sym = String(r[col.amount] ?? r[col.credit] ?? r[col.debit] ?? "").match(/[$€£]/); if (sym) currency = SYMBOLS[sym[0]]; }
    lines.push({ date, description: (col.desc >= 0 ? r[col.desc] : "") || "(no description)", amount: round2(Math.abs(signed)), direction: signed > 0 ? "credit" : "debit" });
    if (col.balance >= 0) balances.push({ signed, balance: parseAmount(r[col.balance], style.decimal) });
  }
  if (!lines.length) return fail("No transaction rows could be read.");
  if (skipped) notes.push(`${skipped} row(s) without a date or amount were skipped.`);
  if (lines.some((l) => l.amount >= 1_000_000)) warnings.push("Some amounts are over 1,000,000: check that the right column was used.");
  const dates = lines.map((l) => l.date).sort();
  const data = { kind: "statement", currency: currency || "USD", period: { from: dates[0], to: dates.at(-1) }, lines };
  if (!currency && style.decimal === ",") warnings.push("No currency in the file and amounts use a decimal comma: shown as USD, check the currency.");
  else if (!currency) notes.push("No currency in the file: assumed USD.");

  // Running balance: opening/closing + a consistency check (each row: previous balance + amount = balance).
  const bal = balances.filter((b) => b.balance !== null);
  if (bal.length && bal.length === balances.length) {
    const mismatches = (list) => list.slice(1).filter((b, i) => Math.abs(round2(list[i].balance + b.signed - b.balance)) > 0.01).length;
    const fwd = mismatches(bal), rev = mismatches([...bal].reverse());
    const ordered = rev < fwd ? [...bal].reverse() : bal; // file may be newest-first
    const bad = Math.min(fwd, rev);
    data.openingBalance = round2(ordered[0].balance - ordered[0].signed);
    data.closingBalance = ordered.at(-1).balance;
    if (bal.length > 1 && bad > (bal.length - 1) / 2) {
      problems.push("The amounts and the running balance do not add up, so the columns may have been read wrongly.");
    } else if (bad) warnings.push(`${bad} row(s) where the running balance does not add up.`);
    else if (bal.length > 1) notes.push(`Running balance checked on ${bal.length} rows: it adds up.`);
  } else {
    warnings.push("No running balance column, so the amounts cannot be checked against the balance.");
  }
  return { ok: !problems.length, data, problems, warnings, notes };
}
