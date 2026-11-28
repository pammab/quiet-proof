// Reads document page images with the on-device model and validates the answers. Pure logic (browser + Node):
// the caller passes the AI layer and the page images (base64), so this can be tested with the mock.
import { PROMPTS, check, light } from "./schemas.js";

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

  // Statement: read every page, then merge (opening balance from the first page, closing from the last).
  const merged = { kind: "statement", currency: null, period: { from: null, to: null }, openingBalance: null, closingBalance: null, lines: [] };
  let source;
  for (let i = 0; i < pages.length; i++) {
    const r = await ai.readOnDevice({ task: "statement", prompt: PROMPTS.statement(fileName) + `\nThis is page ${i + 1} of ${pages.length}.`, parts: parts(pages[i]), validate: v("statement") });
    if (!r.ok) return lost() || { ...failed(`Could not read page ${i + 1} of this statement.`, r), kind };
    source = r.source;
    const d = r.data;
    merged.currency = merged.currency || d.currency;
    if (i === 0) merged.openingBalance = d.openingBalance ?? null;
    if (d.closingBalance != null) merged.closingBalance = d.closingBalance;
    merged.lines.push(...d.lines.map((l) => ({ date: l.date, description: String(l.description || ""), amount: l.amount, direction: l.direction })));
  }
  const dates = merged.lines.map((l) => l.date).sort();
  merged.period = { from: dates[0], to: dates.at(-1) };
  const { problems, warnings } = check("statement", merged, { today });
  return { light: light({ problems, warnings }), kind, data: merged, problems, warnings, source };
}
