// Local store for portfolio pieces: IndexedDB ("quietproof-portfolio" / "pieces"), memory fallback (private windows).
// A piece: { id (SHA-256 of the original file), name, addedAt, blob (original, never uploaded), width, height, words,
//   findings [{i, kind, by}], hidden [word indexes], strokes [{x, y, r, mode: "hide"|"show"}], style "black"|"blur",
//   boxes [{x, y, w, h}] (added with the keyboard), ai: "waiting"|"done"|"failed"|"skipped", confirmId }.
// With the app lock on, every piece except its id is sealed (AES-GCM, see lock/vault.js) before it is written.
import { sealRecord, openRecord, isSealed } from "../lock/vault.js";
import { vaultKey } from "../lock/state.js";
import { getSettings } from "../settings.js";
const DB = "quietproof-portfolio", STORE = "pieces", VERSION = 1;
let dbp = null;
const memory = new Map();
const listeners = new Set();

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, VERSION);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
      // Another tab (or "Reset demo") deleting or upgrading the database: close at once so it is not blocked; the next
      // call opens it again.
      req.onsuccess = () => { const db = req.result; db.onversionchange = () => { db.close(); dbp = null; }; resolve(db); };
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbp;
}
async function tx(mode, fn) {
  const db = await open();
  if (!db) return fn(null);
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(out && typeof out === "object" && "result" in out ? out.result : out);
    t.onerror = () => reject(t.error);
  });
}
export const onPiecesChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const changed = () => listeners.forEach((fn) => fn());

async function opened(r) {
  if (!isSealed(r)) return r || null;
  if (!vaultKey()) return null;
  try { return await openRecord(r, vaultKey()); } catch { return null; }
}
export async function putPiece(rec) {
  if (getSettings().appLock && !vaultKey()) throw new Error("locked"); // never write a piece in the clear while locked
  return write(rec, vaultKey());
}
async function write(rec, key, strict = false) {
  memory.set(rec.id, rec);
  try {
    const stored = key ? await sealRecord(rec, key) : rec;
    await tx("readwrite", (s) => s?.put(stored));
  } catch (e) { if (strict) throw e; /* otherwise kept in memory */ }
  changed();
  return rec;
}
// The memory copy is always the newest in this tab (written first), so it wins over IndexedDB.
export async function getPiece(id) {
  if (memory.has(id)) return memory.get(id);
  return (await opened(await tx("readonly", (s) => s?.get(id)).catch(() => null))) || null;
}
export async function allPieces() {
  const stored = (await Promise.all(((await tx("readonly", (s) => s?.getAll()).catch(() => null)) || []).map(opened))).filter(Boolean);
  const byId = new Map(stored.map((p) => [p.id, p]));
  for (const [id, p] of memory) byId.set(id, p);
  return [...byId.values()].sort((a, b) => (a.addedAt < b.addedAt ? -1 : 1));
}
export async function deletePiece(id) {
  memory.delete(id);
  await tx("readwrite", (s) => s?.delete(id)).catch(() => {});
  changed();
}
/** Raw stored pieces (sealed or not), for the lock's own check. */
export async function rawPieces() { return (await tx("readonly", (s) => s?.getAll()).catch(() => null)) || []; }
/** Write every piece again sealed with `key`, or plain when it is null. */
export async function rewritePieces(records, key) { for (const r of records) await write(r, key, true); }
