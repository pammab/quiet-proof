// Rate proof files (a screenshot or PDF of the page a conversion rate came from). Kept on this device with the documents
// (sealed too when the app lock is on) but never counted as documents: id "rp-<SHA-256>", status "proof".
// Private AI only transcribes the rates it sees (engine/rateproof.js PROMPT); code decides if the typed rate is there.
import { putDoc, getDoc, allDocs, deleteDoc } from "./store.js";
import { fingerprint, fileType, firstPage } from "./intake.js";
import { PROMPT, checkRows } from "../engine/rateproof.js";
import { logEvent } from "../privacy-log.js";

const MAX_BYTES = 15 * 1024 * 1024;
export const isRateProof = (d) => d?.status === "proof" || String(d?.id || "").startsWith("rp-");

/** Save a proof file. Returns { ok, rec } or { ok: false, why }. */
export async function addRateProof(file) {
  const type = fileType(file);
  if (type !== "image" && type !== "pdf") return { ok: false, why: "Attach a PNG or JPEG screenshot, or a PDF." };
  if (file.size > MAX_BYTES) return { ok: false, why: "The file is larger than 15 MB." };
  const buf = await file.arrayBuffer();
  const sha256 = await fingerprint(buf);
  const id = `rp-${sha256}`;
  const old = await getDoc(id);
  if (old) return { ok: true, rec: old };
  const rec = { id, sha256, name: file.name, type, size: file.size, addedAt: new Date().toISOString(),
    blob: new Blob([buf], { type: file.type || "" }), status: "proof", kind: "rate-proof", read: "waiting", data: null };
  await putDoc(rec);
  logEvent(`Saved the rate proof ${file.name} on this device (fingerprint ${sha256.slice(0, 8)}…)`, "device");
  return { ok: true, rec };
}
export const getRateProof = (id) => getDoc(id);
export async function listRateProofs() { return (await allDocs()).filter(isRateProof); }
export async function removeRateProof(id) { await deleteDoc(id); }
/** Delete every proof file that no rate uses any more (keep: the ids still referenced). */
export async function pruneRateProofs(keep) {
  // A file saved in the last minute may be one still being attached (its rate is not linked yet): keep it this time.
  const fresh = (p) => Date.now() - Date.parse(p.addedAt || 0) < 60000;
  for (const p of await listRateProofs()) if (!keep.includes(p.id) && !fresh(p)) await deleteDoc(p.id);
}

/** Read the rates in a proof with private AI on this device. Updates rec.read: "done" | "waiting" | "failed". */
export async function readRateProof(rec, ai) {
  if (!rec || rec.read === "done") return rec;
  if (!ai?.deviceReady?.()) { rec.read = "waiting"; return rec; }
  let page = null;
  try { page = await firstPage(rec); } catch { /* unreadable file */ }
  if (!page) { rec.read = "failed"; await putDoc(rec); return rec; }
  const r = await ai.readOnDevice({ task: "rate-proof", prompt: PROMPT, parts: [{ inlineData: page }], validate: checkRows });
  if (r.ok) { rec.read = "done"; rec.data = { against: r.data.against || null, direction: r.data.direction || null, rows: r.data.rows, source: r.data.source || null }; }
  else rec.read = ai.deviceReady() ? "failed" : "waiting";
  await putDoc(rec);
  return rec;
}

/**
 * Save an answer fetched from the U.S. Treasury as a rate proof. The answer is code-read (engine/treasury.js), so the
 * proof is already "read": no AI. Returns the stored record.
 */
export async function addFetchedProof({ code, text, data, recordDate }) {
  const buf = new TextEncoder().encode(text);
  const sha256 = await fingerprint(buf);
  const id = `rp-${sha256}`;
  const old = await getDoc(id);
  if (old) return old;
  const rec = { id, sha256, name: `us-treasury-rate-${code}-${recordDate}.json`, type: "json", size: buf.length, addedAt: new Date().toISOString(),
    blob: new Blob([buf], { type: "application/json" }), status: "proof", kind: "rate-proof", read: "done", data, fetched: true };
  await putDoc(rec);
  logEvent(`Saved the U.S. Treasury answer for ${code} on this device as the rate's proof`, "device");
  return rec;
}
