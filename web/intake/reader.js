// Reads document page images with the on-device model and validates the answers. Pure logic (browser + Node):
// the caller passes the AI layer and the page images (base64), so this can be tested with the mock.
import { PROMPTS, check, light, balanceCheck, repairDirection, statementPeriod, BALANCE_HINT } from "./schemas.js";

// Turn the AI layer's technical problems into one plain sentence; keep the details as notes.
const failed = (what, r) => ({
  light: "red", problems: [`${what} The private AI's answer did not pass the checks twice in a row. Try "Read again", or use a clearer image.`],
  warnings: [], notes: (r?.problems || []).map((p) => "Detail: " + p),
});

/**
 * @param {object} p
 * @param {object} p.ai        AI layer (ai.js or ai-mock.js)
 * @param {string} p.fileName
 * @param {{mimeType: string, data: string}[]} p.pages  base64 images, first page first
 * @param {string} [p.today]
 * @returns {Promise<{ light, kind?, data?, problems: string[], warnings: string[], source? }>}
 */
export async function readPages({ ai, fileName, pages, today }) {
  if (!ai.deviceReady()) {
    return { light: "waiting", problems: [], warnings: ["Waiting for private AI. The file is saved on this device only."] };
  }
  const parts = (pg) => [{ inlineData: pg }];
  const v = (kind) => (d) => check(kind, d, { today }).problems;

  // If the model stops being ready during a read, the document goes back to waiting (not "could not read").
  const lost = () => !ai.deviceReady() && { light: "waiting", problems: [], warnings: [] };
  const k = await ai.readOnDevice({ task: "doc-kind", prompt: PROMPTS["doc-kind"](fileName), parts: parts(pages[0]), validate: v("doc-kind") });
  if (!k.ok) return lost() || failed("Could not tell what kind of document this is.", k);
  const kind = k.data.kind;
  if (kind === "other") return { light: "red", kind, problems: ["This does not look like an invoice, a receipt or a bank statement, so it is not used."], warnings: [] };

  if (kind !== "statement") {
    const r = await ai.readOnDevice({ task: kind, prompt: PROMPTS[kind](fileName), parts: parts(pages[0]), validate: v(kind) });
    if (!r.ok) return lost() || { ...failed(`Could not read this ${kind}.`, r), kind };
    const { warnings } = check(kind, r.data, { today });
    const notes = pages.length > 1 ? [`Only page 1 was read for this ${kind}.`] : [];
    return { light: light({ warnings }), kind, data: r.data, problems: [], warnings, notes, source: r.source };
  }

  // Statement: read every page, then merge (opening balance and period start from the first page that shows them,
  // closing balance and period end from the last). Code then checks that the lines add up to the balances.
  const readAll = async (hint) => {
    const merged = { kind: "statement", currency: null, period: { from: null, to: null }, openingBalance: null, closingBalance: null, lines: [] };
    let source, header = { from: null, to: null };
    for (let i = 0; i < pages.length; i++) {
      const r = await ai.readOnDevice({ task: "statement", prompt: PROMPTS.statement(fileName) + `\nThis is page ${i + 1} of ${pages.length}.` + (hint ? `\n${hint}` : ""), parts: parts(pages[i]), validate: v("statement") });
      if (!r.ok) return { fail: lost() || { ...failed(`Could not read page ${i + 1} of this statement.`, r), kind } };
      source = r.source;
      const d = r.data;
      merged.currency = merged.currency || d.currency;
      if (merged.openingBalance == null && d.openingBalance != null) merged.openingBalance = d.openingBalance;
      if (d.closingBalance != null) merged.closingBalance = d.closingBalance;
      if (header.from == null && d.period?.from != null) header.from = d.period.from;
      if (d.period?.to != null) header.to = d.period.to;
      merged.lines.push(...d.lines.map((l) => ({ date: l.date, description: String(l.description || ""), amount: l.amount, direction: l.direction })));
    }
    return { data: merged, header, source };
  };
  let read = await readAll(null);
  if (read.fail) return read.fail;
  const notes = [], extra = [];
  let bal = balanceCheck(read.data);
  if (bal.status === "mismatch") {
    // Ask once more with a short hint (an answer that fails the checks keeps the first one).
    const again = await readAll(BALANCE_HINT);
    if (again.fail && !ai.deviceReady()) return again.fail;
    if (!again.fail) read = again;
    bal = balanceCheck(read.data);
  }
  if (bal.status === "mismatch") {
    const fix = repairDirection(read.data);
    if (fix) {
      read = { ...read, data: fix.data };
      extra.push(`The direction of “${fix.line}” was corrected by code so the statement adds up with its opening and closing balances.`);
    } else extra.push("Money in and money out do not add up to the closing balance. Check this statement.");
  } else if (bal.status === "missing") extra.push("Opening and closing balances could not be read, so this statement could not be checked.");
  const { period, headerIgnored } = statementPeriod(read.header, read.data.lines);
  read.data.period = period;
  if (headerIgnored && (read.header.from != null || read.header.to != null)) notes.push("The period in the header does not fit the dates of the lines, so the dates of the first and last lines are used.");
  const { problems, warnings: w } = check("statement", read.data, { today });
  // The balance message above replaces the general one.
  const warnings = [...extra, ...w.filter((x) => !/^Opening or closing balance not found/.test(x))];
  return { light: light({ problems, warnings }), kind, data: read.data, problems, warnings, notes, source: read.source };
}
