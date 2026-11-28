// Prompts (with the JSON shape the on-device model must return) and validation for each document kind.
// The model only reads; code validates every field. Pure module: browser and Node.

export const KINDS = ["invoice", "receipt", "statement"];

const RULES = "Return ONLY one JSON object, no text around it. Dates as YYYY-MM-DD. Amounts as plain numbers (no currency signs, no thousands separators). Currency as a 3-letter ISO code. If a field is not on the document, use null. Never guess or calculate numbers.";

export const PROMPTS = {
  "doc-kind": (fileName) => `You see one page of a financial document. FILE NAME: ${fileName}
Which kind is it? invoice = a bill the freelancer sent to a client; receipt = proof of a purchase or expense; statement = a bank or payment account statement with many transactions; other = anything else.
${RULES}
JSON: {"kind": "invoice" | "receipt" | "statement" | "other"}`,
  invoice: (fileName) => `Read this invoice. FILE NAME: ${fileName}
${RULES}
JSON: {"kind":"invoice","number":string|null,"issuer":string|null,"client":string|null,"date":"YYYY-MM-DD","dueDate":"YYYY-MM-DD"|null,"total":number,"currency":"3-letter code as printed"}`,
  receipt: (fileName) => `Read this receipt. FILE NAME: ${fileName}
${RULES}
JSON: {"kind":"receipt","merchant":string|null,"date":"YYYY-MM-DD","total":number,"currency":"3-letter code as printed","category":string|null}`,
  statement: (fileName) => `Read this bank statement page. List every transaction line exactly as printed. FILE NAME: ${fileName}
${RULES} "amount" is always positive; "direction" is "credit" for money in and "debit" for money out.
JSON: {"kind":"statement","period":{"from":"YYYY-MM-DD","to":"YYYY-MM-DD"},"currency":"3-letter code as printed","openingBalance":number|null,"closingBalance":number|null,"lines":[{"date":"YYYY-MM-DD","description":string,"amount":number,"direction":"credit"|"debit"}]}`,
};

// ---------- field checks ----------
export function isISODate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
const isAmount = (n) => typeof n === "number" && Number.isFinite(n) && n > 0 && n < 10_000_000;
const isCurrency = (c) => typeof c === "string" && /^[A-Z]{3}$/.test(c);

/**
 * Validate a model answer. `problems` are hard errors (the model is asked again once, then the document is red);
 * `warnings` make the document yellow ("check this").
 * @param {string} kind
 * @param {object} d
 * @param {{ today?: string }} [opt]
 */
export function check(kind, d, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const problems = [], warnings = [];
  if (!d || typeof d !== "object") return { problems: ["answer is not an object"], warnings };
  const future = (s) => isISODate(s) && s > today;
  if (kind === "doc-kind") {
    if (![...KINDS, "other"].includes(d.kind)) problems.push(`kind must be one of ${KINDS.join(", ")}, other`);
    return { problems, warnings };
  }
  if (d.kind !== kind) problems.push(`kind must be "${kind}"`);
  if (kind === "invoice" || kind === "receipt") {
    if (!isISODate(d.date)) problems.push("date must be a real date as YYYY-MM-DD");
    if (!isAmount(d.total)) problems.push("total must be a number greater than 0");
    if (!isCurrency(d.currency)) problems.push("currency must be a 3-letter code like USD or EUR");
    if (future(d.date)) warnings.push("The date is in the future.");
  }
  if (kind === "invoice") {
    if (!d.client) warnings.push("No client name found.");
    if (!d.number) warnings.push("No invoice number found.");
    if (d.dueDate != null && !isISODate(d.dueDate)) problems.push("dueDate must be YYYY-MM-DD or null");
    if (isISODate(d.dueDate) && isISODate(d.date) && d.dueDate < d.date) warnings.push("The due date is before the invoice date.");
  }
  if (kind === "receipt" && !d.merchant) warnings.push("No merchant name found.");
  if (kind === "statement") {
    if (!isCurrency(d.currency)) problems.push("currency must be a 3-letter code like USD or EUR");
    if (!Array.isArray(d.lines) || !d.lines.length) problems.push("lines must be a non-empty list");
    else d.lines.forEach((l, i) => {
      if (!isISODate(l?.date)) problems.push(`line ${i + 1}: date must be YYYY-MM-DD`);
      if (!isAmount(l?.amount)) problems.push(`line ${i + 1}: amount must be a number greater than 0`);
      if (!["credit", "debit"].includes(l?.direction)) problems.push(`line ${i + 1}: direction must be credit or debit`);
    });
    for (const k of ["openingBalance", "closingBalance"]) {
      if (d[k] != null && !(typeof d[k] === "number" && Number.isFinite(d[k]))) problems.push(`${k} must be a number or null`);
    }
    if (d.openingBalance == null || d.closingBalance == null) warnings.push("Opening or closing balance not found, so the totals cannot be checked.");
    if (Array.isArray(d.lines) && d.lines.some((l) => future(l?.date))) warnings.push("Some lines are dated in the future.");
  }
  return { problems: problems.slice(0, 6), warnings };
}

/** Traffic light from the reading result. */
export function light({ problems = [], warnings = [], waiting = false }) {
  if (waiting) return "waiting";
  if (problems.length) return "red";
  if (warnings.length) return "yellow";
  return "green";
}
