// The only Firestore use in Quiet Proof: passport revocation records and client confirmations. No documents, no
// statements, no names beyond what the user typed. With ?mock=1 (tests, demos) a local stand-in is used instead,
// so nothing leaves the browser.
//
// passports/{id} + passportStatus/{id}: lets the user revoke a shared link (see registerPassport)
// confirmations/{id}:  see client-confirm (amount, month, workTitle, status, quote, clientEmailType, createdAt)
// incomeRequests/{id}: a requester's terms ("income at least X over N months") and the freelancer's signed yes/no answer
// relays/{id} + relays/{id}/items/{item}: phone photos, locked on the phone with a key the server never sees (capture/relay.js)
// reviewRooms/{id} + /items + /notes: a review room for the user's own accountant, locked the same way (room/room.js)

const params = new URLSearchParams(typeof location !== "undefined" ? location.search : "");
export const cloudMode = params.has("mock") && params.get("mock") !== "0" ? "mock" : "live";

// ---------- mock (localStorage, same browser only) ----------
const MKEY = "quietproof.mockcloud.v1";
const mockRead = () => { try { return JSON.parse(localStorage.getItem(MKEY) || "{}"); } catch { return {}; } };
const mockWrite = (db) => { try { localStorage.setItem(MKEY, JSON.stringify(db)); } catch { /* ignore */ } };
const mock = {
  uid: () => "sample-user",
  async get(col, id) { return mockRead()[`${col}/${id}`] || null; },
  async setMany(writes) { const db = mockRead(); for (const [col, id, data] of writes) db[`${col}/${id}`] = data; mockWrite(db); },
  async update(col, id, data) { const db = mockRead(); if (!db[`${col}/${id}`]) throw new Error("not found"); Object.assign(db[`${col}/${id}`], data); mockWrite(db); },
  async list(col) { const db = mockRead(); return Object.keys(db).filter((k) => k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes("/")).map((k) => ({ id: k.slice(col.length + 1), data: db[k] })); },
  async remove(col, id) { const db = mockRead(); delete db[`${col}/${id}`]; mockWrite(db); },
  serverTime: () => new Date().toISOString(),
};

// ---------- live (Firestore from the official CDN; anonymous Auth only for writes) ----------
let livePromise = null;
function live({ signIn }) {
  livePromise = livePromise || (async () => {
    const { app, CDN } = await import("./firebase-app.js");
    const fs = await import(`${CDN}/firebase-firestore.js`);
    const db = fs.getFirestore(app);
    let auth = null;
    return {
      async ensureUser() {
        if (!auth) { const au = await import(`${CDN}/firebase-auth.js`); auth = au.getAuth(app); if (!auth.currentUser) await au.signInAnonymously(auth); }
        return auth.currentUser.uid;
      },
      uid: () => auth?.currentUser?.uid,
      async get(col, id) { const s = await fs.getDoc(fs.doc(db, col, id)); return s.exists() ? s.data() : null; },
      async setMany(writes) { const b = fs.writeBatch(db); for (const [col, id, data] of writes) b.set(fs.doc(db, col, id), data); await b.commit(); },
      async update(col, id, data) { await fs.updateDoc(fs.doc(db, col, id), data); },
      async list(col) { return (await fs.getDocs(fs.collection(db, col))).docs.map((d) => ({ id: d.id, data: d.data() })); },
      async remove(col, id) { await fs.deleteDoc(fs.doc(db, col, id)); },
      serverTime: () => fs.serverTimestamp(),
    };
  })();
  livePromise.catch(() => { livePromise = null; });
  return livePromise.then(async (s) => { if (signIn) await s.ensureUser(); return s; });
}
// Live calls fail at once when offline and give up after 12 s: Firestore keeps writes pending while offline and would
// otherwise never answer (the app would hang with no message).
export const OFFLINE_MSG = "You are offline. Try again when you are back online.";
const guard = (p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("No answer from the server. Check your connection and try again.")), 12000))]);
function guarded(s) {
  const wrap = (fn) => async (...a) => { if (!navigator.onLine) throw new Error(OFFLINE_MSG); return guard(fn(...a)); };
  return { ...s, get: wrap(s.get), setMany: wrap(s.setMany), update: wrap(s.update), list: wrap(s.list), remove: wrap(s.remove) };
}
const store = ({ signIn = false } = {}) => {
  if (cloudMode === "mock") return Promise.resolve(mock);
  if (typeof navigator !== "undefined" && !navigator.onLine) return Promise.reject(new Error(OFFLINE_MSG));
  return guard(live({ signIn })).then(guarded);
};

/**
 * Register a passport id so it can be revoked later. Two small records, nothing else:
 *   passports/{id}      { owner: <anonymous user id>, createdAt: <server time> }   (readable by the owner only)
 *   passportStatus/{id} { revoked: false, expires }                              (readable by anyone with the id)
 * Returns exactly what was sent, for the privacy log.
 */
/** The public status record of a shared passport (exactly the fields firestore.rules allows). */
export const newStatus = (expires, oneTime = false) => ({ revoked: false, expires, oneTime: !!oneTime, openedAt: null });
export async function registerPassport(id, expires, { oneTime = false } = {}) {
  const s = await store({ signIn: true });
  const owner = s.uid();
  const status = newStatus(expires, oneTime);
  await s.setMany([["passports", id, { owner, createdAt: s.serverTime() }], ["passportStatus", id, status]]);
  return { [`passports/${id}`]: { owner, createdAt: "(server time)" }, [`passportStatus/${id}`]: status };
}
const isoOf = (v) => (v == null ? null : typeof v === "string" ? v : typeof v?.toDate === "function" ? v.toDate().toISOString() : null);
/**
 * Full status for the owner's list and the viewer page: { state: "active"|"revoked"|"not-registered"|"unknown",
 * oneTime, openedAt (ISO or null) }. Reading needs no sign-in.
 */
export async function passportStatusFull(id) {
  try {
    const d = await (await store()).get("passportStatus", id);
    if (!d) return { state: "not-registered", oneTime: false, openedAt: null };
    return { state: d.revoked ? "revoked" : "active", oneTime: d.oneTime === true, openedAt: isoOf(d.openedAt) };
  } catch { return { state: "unknown", oneTime: false, openedAt: null }; }
}
/** Viewer page, first open of a registered link: records the time it was opened (nothing else). Returns what was sent. */
export async function markOpened(id) {
  const s = await store();
  await s.update("passportStatus", id, { openedAt: s.serverTime() });
  return { [`passportStatus/${id}`]: { openedAt: "(server time)" } };
}
/** Revoke (owner only). Returns exactly what was sent. */
export async function revokePassport(id) {
  const s = await store({ signIn: true });
  await s.update("passportStatus", id, { revoked: true });
  return { [`passportStatus/${id}`]: { revoked: true } };
}
/** "active" | "revoked" | "not-registered" | "unknown" (offline or blocked). Reading needs no sign-in. */
export async function passportStatus(id) {
  try {
    const d = await (await store()).get("passportStatus", id);
    if (!d) return "not-registered";
    return d.revoked ? "revoked" : "active";
  } catch { return "unknown"; }
}

// Generic access for the client confirmation feature. A field set to SERVER_TIME is written as the server's time.
export const SERVER_TIME = "__server_time__";
const stamp = (s, data) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v === SERVER_TIME ? s.serverTime() : v]));
export const cloud = {
  SERVER_TIME,
  get: async (col, id) => (await store()).get(col, id),
  setMany: async (writes) => { const s = await store({ signIn: true }); return s.setMany(writes.map(([c, i, d]) => [c, i, stamp(s, d)])); },
  /** Update without signing in (the client answering a confirmation has no account). */
  update: async (col, id, data) => { const s = await store(); return s.update(col, id, stamp(s, data)); },
  uid: async () => (await store({ signIn: true })).uid(),
  /** Create one record without signing in (the phone sending a locked photo has no account). */
  create: async (col, id, data) => { const s = await store(); return s.setMany([[col, id, stamp(s, data)]]); },
  /** List and delete need the owner's (anonymous) sign-in; the rules allow them for the relay owner only. */
  list: async (col) => (await store({ signIn: true })).list(col),
  /** List without signing in (the accountant opening a review room has no account; the rules allow it while the room is open). */
  listOpen: async (col) => (await store()).list(col),
  remove: async (col, id) => (await store({ signIn: true })).remove(col, id),
};
