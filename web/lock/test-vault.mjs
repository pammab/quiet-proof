// Checks for the app-lock vault (node web/lock/test-vault.mjs).
import assert from "node:assert/strict";
import { newRecoveryCode, normalizeCode, createVault, unlockWithPrf, unlockWithCode, sealRecord, openRecord, isSealed, randomBytes, toB64, fromB64, newDataKey } from "./vault.js";

// recovery codes
const code = newRecoveryCode();
assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
assert.notEqual(code, newRecoveryCode());
assert.equal(normalizeCode(code.toLowerCase().replace(/-/g, " ")), code.replace(/-/g, ""));
assert.equal(normalizeCode("O".repeat(32)), "0".repeat(32)); // O read as zero
assert.equal(normalizeCode("il".repeat(16)), "1".repeat(32));
assert.equal(normalizeCode("ABC"), null);
assert.equal(normalizeCode("U".repeat(32)), null); // U is not in the alphabet
assert.deepEqual(fromB64(toB64(new Uint8Array([0, 255, 7]))), new Uint8Array([0, 255, 7]));

// vault: passkey secret and recovery code both open the same data key; wrong ones do not
const prf = randomBytes(32);
const { vault, dataKey } = await createVault({ credentialId: "cred", prfSalt: randomBytes(32), prf, code });
assert.equal(JSON.stringify(vault).includes(toB64(prf)), false, "the PRF secret is not stored");
assert.equal(JSON.stringify(vault).includes(code.replace(/-/g, "")), false, "the recovery code is not stored");
const rec = { id: "abc123", name: "bank-statement-2026-10.csv", addedAt: "2026-11-01T10:00:00Z", data: { total: 4200.5, lines: [{ d: "2026-10-02", a: 1000 }] }, blob: new Blob(["Date,Amount\n2026-10-02,4200.50\n"], { type: "text/csv" }) };
const sealed = await sealRecord(rec, dataKey);
assert.ok(isSealed(sealed));
assert.equal(sealed.id, rec.id);
assert.equal(Object.keys(sealed).sort().join(","), "blobs,ct,id,iv,sealed", "only the id is in the clear");
const flat = Buffer.from(new Uint8Array(sealed.ct)).toString("latin1") + Buffer.from(new Uint8Array(sealed.blobs.blob.ct)).toString("latin1");
assert.equal(/bank-statement|4200/.test(flat), false, "no plaintext in the ciphertext");
for (const k of [await unlockWithPrf(vault, prf), await unlockWithCode(vault, code.toLowerCase())]) {
  const back = await openRecord(sealed, k);
  assert.deepEqual({ ...back, blob: undefined }, { ...rec, blob: undefined });
  assert.equal(await back.blob.text(), await rec.blob.text());
  assert.equal(back.blob.type, "text/csv");
  assert.deepEqual(Object.keys(back), Object.keys(rec), "same fields in the same order");
}
await assert.rejects(unlockWithPrf(vault, randomBytes(32)));
await assert.rejects(unlockWithCode(vault, newRecoveryCode()));
await assert.rejects(unlockWithCode(vault, "nope"), /not-a-code/);
// the unwrapped key cannot be exported
const k = await unlockWithPrf(vault, prf);
assert.equal(k.extractable, false);
// a sealed record moved to another id, or opened with another key, fails
await assert.rejects(openRecord({ ...sealed, id: "other" }, k));
await assert.rejects(openRecord(sealed, await newDataKey()));
const tampered = { ...sealed, ct: new Uint8Array(sealed.ct).map((b, i) => (i === 5 ? b ^ 1 : b)).buffer };
await assert.rejects(openRecord(tampered, k));
// plain records pass through unchanged (records written before the lock was on)
assert.equal(await openRecord(rec, k), rec);
// same record sealed twice: different ciphertexts (fresh IVs)
const s2 = await sealRecord(rec, k);
assert.notDeepEqual(new Uint8Array(s2.iv), new Uint8Array(sealed.iv));
console.log("app lock vault checks passed");
