// The privacy log: what ran where and what left the device.
// Merges AI calls (ai.callLog()) with app events (logEvent), newest first.
const events = [];
const listeners = new Set();
let aiLayer = null;

export function attachAI(ai) { aiLayer = ai; ai.onCallLog?.(() => notify()); }

/**
 * Record an app event.
 * where: "device" (private work done on this device, e.g. a file fingerprinted), "cloud" (something left the device;
 * payload = exactly what was sent), or "note" (a choice or status, no data processed: no badge).
 */
export function logEvent(text, where = "device", payload = null) {
  const source = where === "cloud" ? "IN_CLOUD" : where === "device" ? "ON_DEVICE" : null;
  events.push({ text, source, kind: where === "cloud" ? "plan" : "event", at: new Date().toISOString(), sentToCloud: where === "cloud" ? payload : null });
  notify();
}
export const onLogChange = (fn) => listeners.add(fn);
export const offLogChange = (fn) => listeners.delete(fn);
export const notify = () => listeners.forEach((fn) => fn());

const TASK_LABELS = {
  "doc-kind": "Recognised a document type", invoice: "Read an invoice", receipt: "Read a receipt", statement: "Read a bank statement",
  "payer-match": "Matched a payer name", redact: "Found confidential words", reminder: "Wrote a payment reminder",
  "cover-letter": "Wrote a cover letter", "case-study": "Wrote a case study", "scope-check": "Checked a client message against the scope",
  "job-screen": "Checked job posts", "rate-proof": "Read the rates in a rate proof", "change-order": "Drafted a change order", proposal: "Drafted a proposal",
};

export function entries() {
  const ai = (aiLayer?.callLog() || []).map((c) => ({ text: TASK_LABELS[c.task] || c.task, source: c.source, kind: c.kind, at: c.at, sentToCloud: c.sentToCloud }));
  return [...ai, ...events].sort((a, b) => (a.at < b.at ? 1 : -1));
}

/** What left the device: { approved: cloud calls with data the user approved, drafts: short writing requests, no documents }. */
export function sentSummary() {
  const cloud = entries().filter((e) => e.source === "IN_CLOUD");
  const drafts = cloud.filter((e) => e.kind === "draft").length;
  return { total: cloud.length, drafts, approved: cloud.length - drafts };
}
