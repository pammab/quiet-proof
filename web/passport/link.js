// Signed passport links. The passport is signed on this device with an ECDSA P-256 key (WebCrypto); the private key
// never leaves the browser (stored non-extractable in IndexedDB). The link carries the passport, the signature and
// the public key in the URL fragment (#...), which browsers never send to a server.
//
//   link:  verify.html#v1.<payload>.<signature>.<publicKey>    (each part base64url)
// Pure enough for Node tests (WebCrypto is global in Node 20+; key storage falls back to memory).

const enc = new TextEncoder(), dec = new TextDecoder();
export const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));
const ALG = { name: "ECDSA", namedCurve: "P-256" };
const SIGN = { name: "ECDSA", hash: "SHA-256" };

// ---------- device key ----------
let memoryKey = null, keyPromise = null;
function idb() {
  return new Promise((resolve) => {
    try {
      const r = indexedDB.open("quietproof-keys", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("keys");
      r.onsuccess = () => { const db = r.result; db.onversionchange = () => db.close(); resolve(db); }; // never block a reset in another tab
      r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
const idbGet = (db, k) => new Promise((res) => { const q = db.transaction("keys").objectStore("keys").get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
const idbPut = (db, k, v) => new Promise((res) => { const t = db.transaction("keys", "readwrite"); t.objectStore("keys").put(v, k); t.oncomplete = () => res(true); t.onerror = () => res(false); });

/** This device's signing key pair (created once). */
export function deviceKey() {
  keyPromise = keyPromise || loadOrCreateKey();
  return keyPromise;
}
async function loadOrCreateKey() {
  if (memoryKey) return memoryKey;
  const db = typeof indexedDB !== "undefined" ? await idb() : null;
  if (db) { const k = await idbGet(db, "passport-signing"); if (k) return (memoryKey = k); }
  const pair = await crypto.subtle.generateKey(ALG, false, ["sign", "verify"]);
  if (db) await idbPut(db, "passport-signing", pair);
  return (memoryKey = pair);
}

/** Short, human-comparable fingerprint of a raw public key: "3F9A-12CD-77E0". */
export async function keyFingerprint(rawPub) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", rawPub));
  return [...h.slice(0, 6)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase().match(/.{4}/g).join("-");
}

/** Random passport id (128 bits, base64url). */
export const newId = () => b64u(crypto.getRandomValues(new Uint8Array(16)));

/**
 * Sign a passport object and return the link fragment ("v1.<payload>.<sig>.<pub>") plus the key fingerprint.
 * The payload is signed exactly as it appears in the link.
 */
export async function signPassport(passport, pair) {
  pair = pair || (await deviceKey());
  const payload = b64u(enc.encode(JSON.stringify(passport)));
  const sig = await crypto.subtle.sign(SIGN, pair.privateKey, enc.encode(payload));
  const raw = await crypto.subtle.exportKey("raw", pair.publicKey);
  return { fragment: `v1.${payload}.${b64u(sig)}.${b64u(raw)}`, fingerprint: await keyFingerprint(raw) };
}

/**
 * Read and verify a link fragment.
 * @returns {{ ok: boolean, passport?: object, fingerprint?: string, reason?: string }}
 *   ok = the signature matches the content and the public key in the link.
 */
export async function verifyFragment(fragment) {
  try {
    const [v, payload, sig, pub] = String(fragment || "").replace(/^#/, "").split(".");
    if (v !== "v1" || !payload || !sig || !pub) return { ok: false, reason: "This link is incomplete or damaged." };
    const raw = unb64u(pub);
    const key = await crypto.subtle.importKey("raw", raw, ALG, false, ["verify"]);
    const good = await crypto.subtle.verify(SIGN, key, unb64u(sig), enc.encode(payload));
    let passport = null;
    try { passport = JSON.parse(dec.decode(unb64u(payload))); } catch { return { ok: false, reason: "The passport data in this link cannot be read." }; }
    const fingerprint = await keyFingerprint(raw);
    if (!good) return { ok: false, passport, fingerprint, reason: "The signature does not match: the content was changed after it was signed." };
    return { ok: true, passport, fingerprint };
  } catch (e) {
    return { ok: false, reason: "This link is incomplete or damaged." };
  }
}

/** "expired" | "valid" for an expiry date (YYYY-MM-DD, inclusive) and today's date. */
export const expiryStatus = (exp, today) => (exp && today > exp ? "expired" : "valid");
