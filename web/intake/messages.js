// The sentences the intake code writes about a document (problems, warnings, notes, and why a file was skipped), so the
// Documents card can show them in the person's language. The card matches each stored English sentence when it paints
// (also documents stored earlier): it gets a twin { k, v } when it is exactly one of these sentences (or several of them
// in a row); anything else (the private AI's technical details, an error message) has no twin and is shown in English.
// Pure module (browser + Node).
const say = (k) => k;
export const SENTENCES = [
  // csv.js
  say("The file has no rows."),
  say("No header row with a date column and an amount (or debit/credit) column was found."),
  say("Dates read as day/month/year."),
  say("Amounts read with a decimal comma (1.234,56)."),
  say("Dates like 03/04 were read as month/day (US)."),
  say("No transaction rows could be read."),
  say("{n} row(s) without a date or amount were skipped."),
  say("Some amounts are over 1,000,000: check that the right column was used."),
  say("No currency in the file and amounts use a decimal comma: shown as USD, check the currency."),
  say("No currency in the file: assumed USD."),
  say("The amounts and the running balance do not add up, so the columns may have been read wrongly."),
  say("{n} row(s) where the running balance does not add up."),
  say("Running balance checked on {n} rows: it adds up."),
  say("No running balance column, so the amounts cannot be checked against the balance."),
  // intake.js
  say("Only the first {n} of {total} pages were read."),
  say("This PDF could not be opened on this device. Try saving the page as a PNG or JPEG image."),
  say("Something went wrong while reading this file."),
  say("Only JPEG, PNG, PDF and CSV files can be added."),
  say("The file is larger than 15 MB."),
  say("This exact file is already added."),
  // reader.js
  say("Could not tell what kind of document this is."),
  say("Could not read this invoice."),
  say("Could not read this receipt."),
  say("Could not read page {n} of this statement."),
  say("The private AI's answer did not pass the checks twice in a row. Try \"Read again\", or use a clearer image."),
  say("Waiting for private AI. The file is saved on this device only."),
  say("This does not look like an invoice, a receipt or a bank statement, so it is not used."),
  say("Only page 1 was read for this invoice."),
  say("Only page 1 was read for this receipt."),
  say("The direction of “{line}” was corrected by code so the statement adds up with its opening and closing balances."),
  say("Money in and money out do not add up to the closing balance. Check this statement."),
  say("Opening and closing balances could not be read, so this statement could not be checked."),
  say("The period in the header does not fit the dates of the lines, so the dates of the first and last lines are used."),
  // schemas.js (warnings; the "… must be …" answer checks are technical and stay English)
  say("The date is in the future."),
  say("No client name found."),
  say("No invoice number found."),
  say("The due date is before the invoice date."),
  say("No merchant name found."),
  say("Opening or closing balance not found, so the totals cannot be checked."),
  say("Some lines are dated in the future."),
];

// {holes} in these sentences are whole numbers only, so a sentence with other text in it never gets a twin; the one
// exception is {line}, a bank line's description, which always sits between “ and ” (and cannot contain ”).
const RES = SENTENCES.map((k) => {
  const names = [];
  const body = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{(\w+)\\\}/g, (_, n) => (names.push(n), n === "line" ? "([^”]+)" : "(\\d+)"));
  return { k, names, re: new RegExp(`^${body}(?: |$)`) };
});
function parse(text) {
  for (const { k, names, re } of RES) {
    const m = re.exec(text);
    if (!m) continue;
    const one = names.length ? { k, v: Object.fromEntries(names.map((n, i) => [n, m[i + 1]])) } : { k };
    const rest = text.slice(m[0].length);
    if (!rest) return [one];
    const more = m[0].endsWith(" ") ? parse(rest) : null;
    if (more) return [one, ...more];
  }
  return null;
}
/** The twin of one stored English sentence ({ k, v }, or a list for several sentences in a row), or null. */
export function twinOf(text) {
  const p = typeof text === "string" && text ? parse(text) : null;
  return !p ? null : p.length === 1 ? p[0] : p;
}
