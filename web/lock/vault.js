// App-lock vault: pure WebCrypto helpers (browser and Node). No WebAuthn here.
// A random AES-GCM data key encrypts records. It is stored only wrapped: once by a key derived from the passkey's PRF secret
// (HKDF-SHA-256) and once by a key derived from the recovery code (PBKDF2-SHA-256). The record id is the AES-GCM additional
// data, so a sealed record cannot be moved to another id.
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder(), dec = new TextDecoder();
export const VAULT_VERSION = 1;
export const PBKDF2_ITERATIONS = 210000;
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32 (no I, L, O, U)

export const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
export const toB64 = (u8) => { let s = ""; for (const b of new Uint8Array(u8)) s += String.fromCharCode(b); return btoa(s); };
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** A new recovery code: 160 random bits as 32 Crockford base32 characters, in groups of 4. */
export function newRecoveryCode() {
  const bytes = randomBytes(20);
  let bits = 0, val = 0, out = "";
  for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += ALPHABET[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  return out.match(/.{4}/g).join("-");
}
/** Typed code → canonical form (case, spaces and dashes ignored; O→0, I/L→1). null when it cannot be a code. */
export function normalizeCode(s) {
  const c = String(s || "").toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{32}$/.test(c) ? c : null;
}

/** Key-encryption key from the passkey PRF output (32 bytes). */
export async function kekFromPrf(prf, salt) {
  const base = await subtle.importKey("raw", prf, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode("quiet-proof app lock v1") }, base, { name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
}
/** Key-encryption key from the recovery code (already normalised). */
export async function kekFromCode(code, salt, iterations = PBKDF2_ITERATIONS) {
  const base = await subtle.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
}

/** A new data key (extractable only so it can be wrapped right after; the unwrapped copy used later is not extractable). */
export const newDataKey = () => subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
export async function wrap(dataKey, kek) {
  const iv = randomBytes(12);
  return { iv: toB64(iv), ct: toB64(new Uint8Array(await subtle.wrapKey("raw", dataKey, kek, { name: "AES-GCM", iv }))) };
}
/** Unwrap → non-extractable data key. Throws when the key-encryption key is wrong. */
export async function unwrap(w, kek) {
  return subtle.unwrapKey("raw", fromB64(w.ct), kek, { name: "AES-GCM", iv: fromB64(w.iv) }, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const isBlob = (v) => typeof Blob !== "undefined" && v instanceof Blob;
/**
 * Seal a record: everything but the id is encrypted. Top-level Blob fields (the original files) are encrypted as bytes
 * next to the JSON of the other fields. Returns { id, sealed: 1, iv, ct, blobs: { field: { iv, ct, type } } }.
 */
export async function sealRecord(rec, key) {
  const plain = {}, blobs = {};
  for (const [k, v] of Object.entries(rec)) if (k !== "id") (isBlob(v) ? (blobs[k] = v) : (plain[k] = v));
  const ad = enc.encode(String(rec.id));
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: ad }, key, enc.encode(JSON.stringify({ f: plain, k: Object.keys(rec) })));
  const out = { id: rec.id, sealed: VAULT_VERSION, iv, ct, blobs: {} };
  for (const [k, b] of Object.entries(blobs)) {
    const biv = randomBytes(12);
    const bad = enc.encode(`${rec.id}|${k}`);
    out.blobs[k] = { iv: biv, ct: await subtle.encrypt({ name: "AES-GCM", iv: biv, additionalData: bad }, key, await b.arrayBuffer()), type: b.type };
  }
  return out;
}
export const isSealed = (r) => !!r && r.sealed === VAULT_VERSION && r.ct != null;
/** Open a sealed record (plain records pass through). Throws when the key is wrong or the record was moved/changed. */
export async function openRecord(r, key) {
  if (!isSealed(r)) return r;
  const ad = enc.encode(String(r.id));
  const { f, k: keys } = JSON.parse(dec.decode(await subtle.decrypt({ name: "AES-GCM", iv: r.iv, additionalData: ad }, key, r.ct)));
  const blobs = {};
  for (const [k, b] of Object.entries(r.blobs || {})) {
    const bytes = await subtle.decrypt({ name: "AES-GCM", iv: b.iv, additionalData: enc.encode(`${r.id}|${k}`) }, key, b.ct);
    blobs[k] = new Blob([bytes], { type: b.type || "" });
  }
  // Same fields in the same order as the record that was sealed.
  const rec = {};
  for (const k of keys || ["id", ...Object.keys(f), ...Object.keys(blobs)]) rec[k] = k === "id" ? r.id : k in blobs ? blobs[k] : f[k];
  return rec;
}

/**
 * Create the vault for a new lock: returns { vault (to store in settings: only wrapped keys and salts), dataKey }.
 * prf: the passkey's PRF output for vault.prfSalt; code: the recovery code shown to the user.
 */
export async function createVault({ credentialId, prfSalt, prf, code }) {
  const dataKey = await newDataKey();
  const hkdfSalt = randomBytes(16), codeSalt = randomBytes(16);
  const byPasskey = await wrap(dataKey, await kekFromPrf(prf, hkdfSalt));
  const byCode = await wrap(dataKey, await kekFromCode(normalizeCode(code), codeSalt));
  const usable = await unwrap(byPasskey, await kekFromPrf(prf, hkdfSalt)); // checks the round trip; non-extractable copy
  return {
    vault: { v: VAULT_VERSION, credentialId, prfSalt: toB64(prfSalt), hkdfSalt: toB64(hkdfSalt), byPasskey, codeSalt: toB64(codeSalt), iterations: PBKDF2_ITERATIONS, byCode, createdAt: new Date().toISOString() },
    dataKey: usable,
  };
}
export async function unlockWithPrf(vault, prf) { return unwrap(vault.byPasskey, await kekFromPrf(prf, fromB64(vault.hkdfSalt))); }
export async function unlockWithCode(vault, typed) {
  const code = normalizeCode(typed);
  if (!code) throw new Error("not-a-code");
  return unwrap(vault.byCode, await kekFromCode(code, fromB64(vault.codeSalt), vault.iterations || PBKDF2_ITERATIONS));
}
