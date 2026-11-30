// Local document store: IndexedDB ("quietproof" / "documents"), with an in-memory fallback (private windows).
// Records: { id (SHA-256 hex of the file), name, type, size, addedAt, blob, status, kind, data, problems, warnings, notes, source }.
// With the app lock on, every record except its id is sealed (AES-GCM, see lock/vault.js) before it is written.
import { sealRecord, openRecord, isSealed } from "../lock/vault.js";
import { vaultKey } from "../lock/state.js";
import { getSettings } from "../settings.js";
const DB = "quietproof", STORE = "documents", VERSION = 1;
let dbp = null;
const memory = new Map();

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
    // A request's result (undefined when a key is missing: never the request object itself).
    t.oncomplete = () => resolve(out && typeof out === "object" && "result" in out ? out.result : out);
    t.onerror = () => reject(t.error);
  });
}
// A sealed record that cannot be opened (still locked) is left out rather than shown half-empty.
async function opened(r) {
  if (!isSealed(r)) return r || null;
  if (!vaultKey()) return null;
  try { return await openRecord(r, vaultKey()); } catch { return null; }
}
export async function putDoc(rec) {
  // Lock on but still locked: never write a document in the clear.
  if (getSettings().appLock && !vaultKey()) throw new Error("locked");
  return write(rec, vaultKey());
}
async function write(rec, key) {
  memory.set(rec.id, rec);
  const stored = key ? await sealRecord(rec, key) : rec; // sealed before the transaction (it must not await)
  await tx("readwrite", (s) => s?.put(stored));
  return rec;
}
export async function getDoc(id) {
  const r = await opened(await tx("readonly", (s) => s?.get(id)));
  return r || memory.get(id) || null;
}
export async function allDocs() {
  const r = await tx("readonly", (s) => s?.getAll());
  const list = r ? (await Promise.all(r.map(opened))).filter(Boolean) : [...memory.values()];
  return list.sort((a, b) => (a.addedAt < b.addedAt ? -1 : 1));
}
export async function deleteDoc(id) {
  memory.delete(id);
  await tx("readwrite", (s) => s?.delete(id));
}
/** Raw stored records (sealed or not), for the lock's own check. */
export async function rawDocs() { return (await tx("readonly", (s) => s?.getAll())) || []; }
/** Write every record again sealed with `key`, or plain when it is null: used when the lock is turned on or off. */
export async function rewriteDocs(records, key) { for (const r of records) await write(r, key); }
