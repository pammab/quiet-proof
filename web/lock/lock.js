// App lock with a passkey (WebAuthn PRF): turn on, unlock, lock, turn off. Runs on this device only; no server.
// The passkey gives a secret (PRF) only after the person verifies with Windows Hello, Touch ID, a PIN or a security key;
// that secret unwraps the data key (lock/vault.js). The vault (wrapped keys and salts only) is kept in settings.
import { getSettings, setSetting, resetSettings } from "../settings.js";
import { setVaultKey, vaultKey } from "./state.js";
import { createVault, unlockWithPrf, unlockWithCode, newRecoveryCode, randomBytes, toB64, fromB64 } from "./vault.js";
import { allDocs, rewriteDocs, rawDocs } from "../intake/store.js";
import { allPieces, rewritePieces, rawPieces } from "../portfolio/store.js";
import { isSealed } from "./vault.js";
import { t } from "../i18n/i18n.js";

export const AUTO_LOCK_MINUTES = 15;
export const lockVault = () => getSettings().appLock || null;
export const isLockOn = () => !!lockVault();
export const isUnlocked = () => !!vaultKey();

// ---------- passkey providers ----------
// Real: WebAuthn with the PRF extension. Test mode (?mock=1): a clearly fake passkey (a random secret kept in this browser)
// so the automated checks can run the whole encryption path. The test passkey is never used outside ?mock=1.
const realPasskey = {
  label: "passkey",
  async supported() {
    if (typeof PublicKeyCredential === "undefined" || !navigator.credentials?.create) return { ok: false, reason: t("This browser does not support passkeys.") };
    try {
      const caps = await PublicKeyCredential.getClientCapabilities?.();
      if (caps && caps["extension:prf"] === false) return { ok: false, reason: t("This browser cannot get a key from a passkey (the PRF extension is missing). Try a recent Chrome or Edge.") };
    } catch { /* unknown: try at setup */ }
    if (PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable && !(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false))) {
      return { ok: true, note: t("No built-in Windows Hello or Touch ID was found: a phone or a security key that supports passkeys can be used.") };
    }
    return { ok: true };
  },
  async create() {
    const cred = await navigator.credentials.create({ publicKey: {
      rp: { name: "Quiet Proof" },
      user: { id: randomBytes(16), name: "Quiet Proof app lock", displayName: "Quiet Proof app lock" }, // no personal data
      challenge: randomBytes(32), // nothing is sent to a server: the lock relies on the PRF secret, not on a signature check
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
      timeout: 120000,
      extensions: { prf: {} },
    } });
    if (!cred) throw new Error("cancelled");
    if (cred.getClientExtensionResults?.().prf?.enabled === false) throw new Error("no-prf");
    return toB64(new Uint8Array(cred.rawId));
  },
  async prf(credentialId, salt) {
    const a = await navigator.credentials.get({ publicKey: {
      challenge: randomBytes(32), allowCredentials: [{ type: "public-key", id: fromB64(credentialId) }],
      userVerification: "required", timeout: 120000, extensions: { prf: { eval: { first: salt } } },
    } });
    const out = a?.getClientExtensionResults?.().prf?.results?.first;
    if (!out) throw new Error("no-prf");
    return new Uint8Array(out);
  },
};
const TEST_KEY = "quietproof.test-passkey";
const testPasskey = {
  label: "test passkey",
  async supported() { return { ok: true, note: t("Test mode: a fake passkey stands in for Windows Hello or Touch ID.") }; },
  async create() {
    testMemory = { id: toB64(randomBytes(16)), secret: toB64(randomBytes(32)) };
    try { localStorage.setItem(TEST_KEY, JSON.stringify(testMemory)); } catch { /* memory only */ }
    return testMemory.id;
  },
  async prf(credentialId, salt) {
    let t = testMemory;
    try { t = JSON.parse(localStorage.getItem(TEST_KEY)) || t; } catch { /* memory */ }
    if (!t || t.id !== credentialId) throw new Error("no-credential");
    const k = await crypto.subtle.importKey("raw", fromB64(t.secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return new Uint8Array(await crypto.subtle.sign("HMAC", k, salt));
  },
};
let testMemory = null;
let provider = realPasskey;
/** Use the fake passkey (only called in ?mock=1). */
export function useTestPasskey() { provider = testPasskey; }
export const passkeyLabel = () => (provider === testPasskey ? t("test passkey") : t("passkey"));
export const lockSupported = () => provider.supported();

/**
 * Plain-language message for a WebAuthn failure. atUnlock: on the lock screen nothing was being changed, so the
 * "Nothing changed." sentence is left out.
 */
export function passkeyError(e, { atUnlock = false } = {}) {
  const n = e?.name && e.name !== "Error" ? e.name : e?.message || ""; // DOMException name, or our own Error message
  const nc = atUnlock ? "" : ` ${t("Nothing changed.")}`;
  if (n === "NotAllowedError" || n === "cancelled" || n === "AbortError") return t("The passkey request was cancelled or timed out.") + nc;
  if (n === "no-prf") return `${t("This passkey cannot give Quiet Proof a key (the PRF extension is missing), so the lock cannot use it.")}${nc} ${t("You can delete the passkey named “Quiet Proof app lock” in your device's passkey settings.")}`;
  if (n === "InvalidStateError") return t("This device already has a matching passkey. Try again.");
  if (n === "SecurityError") return t("Passkeys only work on a secure (https) address.");
  if (n === "no-credential") return t("This passkey is not on this device. Use your recovery code.");
  return t("The passkey did not work.") + nc;
}

// ---------- turn on ----------
/**
 * Step 1: create the passkey and get its secret. Returns a pending setup (nothing saved yet) with the recovery code to show.
 * Step 2 (finishSetup) saves the vault and encrypts the stored documents.
 */
export async function startSetup() {
  const credentialId = await provider.create();
  const prfSalt = randomBytes(32);
  const prf = await provider.prf(credentialId, prfSalt); // asks for Windows Hello / Touch ID once more
  return { credentialId, prfSalt, prf, code: newRecoveryCode() };
}
export async function finishSetup(pending, onProgress = () => {}) {
  const docs = await allDocs(), pieces = await allPieces(); // read while still plain
  const { vault, dataKey } = await createVault(pending);
  pending.prf.fill(0);
  // Save the vault BEFORE sealing anything: if the tab closes half way, every sealed record can still be opened.
  setSetting("appLock", vault);
  setVaultKey(dataKey);
  onProgress(0, docs.length + pieces.length);
  await rewriteDocs(docs, dataKey); onProgress(docs.length, docs.length + pieces.length);
  await rewritePieces(pieces, dataKey); onProgress(docs.length + pieces.length, docs.length + pieces.length);
  return { documents: docs.length, pieces: pieces.length };
}

// ---------- unlock / lock ----------
export async function unlockWithPasskey() {
  const v = lockVault();
  const prf = await provider.prf(v.credentialId, fromB64(v.prfSalt));
  try { setVaultKey(await unlockWithPrf(v, prf)); } finally { prf.fill(0); }
  await sealLeftovers();
}
/** Throws Error("not-a-code") for a malformed code and an OperationError for a wrong one. */
export async function unlockWithRecovery(typed) { setVaultKey(await unlockWithCode(lockVault(), typed)); await sealLeftovers(); }
/** Records still in the clear (setup interrupted half way, or written before the lock): seal them now. Returns how many. */
export async function sealLeftovers() {
  const docs = (await rawDocs()).filter((r) => !isSealed(r));
  const pieces = (await rawPieces()).filter((r) => !isSealed(r));
  try { await rewriteDocs(docs, vaultKey()); await rewritePieces(pieces, vaultKey()); }
  catch { return 0; } // e.g. storage full: the app still opens; the next unlock tries again
  return docs.length + pieces.length;
}
/** Lock now: forget the key by reloading the page into the lock screen. */
export function lockNow() { setVaultKey(null); location.reload(); }

// ---------- turn off ----------
export async function turnOff() {
  if (!vaultKey()) throw new Error("locked");
  const docs = await allDocs(), pieces = await allPieces();
  // Every stored record must open with this key before anything is decrypted: otherwise stop and keep the lock.
  const ok = new Set([...docs, ...pieces].map((r) => r.id));
  if ([...(await rawDocs()), ...(await rawPieces())].some((r) => !ok.has(r.id))) throw new Error("unreadable");
  await rewriteDocs(docs, null); await rewritePieces(pieces, null);
  // Forget the key first: a save that lands now is refused rather than sealed with a key about to be thrown away.
  setVaultKey(null);
  if ([...(await rawDocs()), ...(await rawPieces())].some(isSealed)) throw new Error("unreadable"); // the lock stays on
  setSetting("appLock", null); // removed only once no record is sealed
  return { documents: docs.length, pieces: pieces.length };
}

/**
 * Last resort when both the passkey and the recovery code are lost: delete everything Quiet Proof keeps in this browser
 * (documents, work samples, settings, the passport signing key and the lock). `keep`: localStorage keys to leave (the
 * "Reset demo" button keeps the language and the theme).
 */
export async function eraseLocalData({ keep = [] } = {}) {
  setSetting("appLock", null); // first: a later settings write would put the old settings back
  for (const db of ["quietproof", "quietproof-portfolio", "quietproof-keys"]) await new Promise((r) => { try { const q = indexedDB.deleteDatabase(db); q.onsuccess = q.onerror = q.onblocked = () => r(); } catch { r(); } });
  try { for (const k of Object.keys(localStorage)) if (k.startsWith("quietproof") && !keep.includes(k)) localStorage.removeItem(k); } catch { /* ignore */ }
  try { sessionStorage.removeItem("quietproof.reviewer"); } catch { /* ignore */ } // the name typed in a review room
  resetSettings(); // the in-memory copy must not be written back
}

// ---------- auto-lock ----------
let hiddenAt = 0;
export function startAutoLock() {
  document.addEventListener("visibilitychange", () => {
    if (!isLockOn() || !isUnlocked()) return;
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > AUTO_LOCK_MINUTES * 60000) lockNow();
  });
}
