// Checks for signed passport links and the QR generator.
import assert from "node:assert";
import { signPassport, verifyFragment, expiryStatus, newId, b64u, unb64u, deviceKey } from "./link.js";
import { qrMatrix, qrSvg } from "../lib/qr.js";

const passport = { v: 1, id: newId(), iat: "2026-11-23", exp: "2026-12-23", name: "Ana R.", claims: [{ k: "average", label: "Average monthly income is at least $3,000", value: "Yes" }] };
const key = await deviceKey();
const { fragment, fingerprint } = await signPassport(passport, key);
assert.match(fingerprint, /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
let r = await verifyFragment("#" + fragment);
assert.ok(r.ok);
assert.deepStrictEqual(r.passport, passport);
assert.strictEqual(r.fingerprint, fingerprint);
assert.strictEqual((await deviceKey()), key, "the same device key is reused");

// Tampering: change one claim value inside the payload → signature fails
const [v, payload, sig, pub] = fragment.split(".");
const changed = JSON.parse(new TextDecoder().decode(unb64u(payload)));
changed.claims[0].value = "No";
const forged = [v, b64u(new TextEncoder().encode(JSON.stringify(changed))), sig, pub].join(".");
r = await verifyFragment(forged);
assert.ok(!r.ok && r.reason.includes("changed"));
// Someone else's key cannot sign for this passport's content with the original key shown
const other = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
const o = await signPassport(changed, other);
const mixed = [...o.fragment.split(".").slice(0, 3), pub].join(".");
assert.ok(!(await verifyFragment(mixed)).ok, "a signature from another key does not verify against the shown key");
assert.notStrictEqual(o.fingerprint, fingerprint);
// Damaged links
for (const bad of ["", "v2.a.b.c", "v1.abc", "v1.!!.??.**"]) assert.ok(!(await verifyFragment(bad)).ok);
assert.strictEqual(expiryStatus("2026-12-23", "2026-12-23"), "valid");
assert.strictEqual(expiryStatus("2026-12-23", "2026-12-24"), "expired");
assert.strictEqual(newId().length, 22);

// QR: sizes and fixed patterns (decoding was checked separately with an independent decoder)
const q = qrMatrix("https://example.org/verify.html#" + fragment, { ecl: "M" });
assert.strictEqual(q.size, q.version * 4 + 17);
const finder = (x, y) => [0, 6].every((d) => q.modules[y][x + d] && q.modules[y + d][x]) && !q.modules[y + 1][x + 1] && q.modules[y + 3][x + 3];
assert.ok(finder(0, 0) && finder(q.size - 7, 0) && finder(0, q.size - 7), "three finder patterns");
assert.ok(q.modules[q.size - 8][8], "dark module");
assert.strictEqual(qrMatrix("hello", { ecl: "L" }).version, 1);
assert.ok(qrSvg("hello").startsWith("<svg") && qrSvg("hello").includes('aria-label="QR code"'));
assert.throws(() => qrMatrix("x".repeat(3000), { ecl: "H" }));

// The evidence counts are signed with the passport: a link with userChosen verifies, changing it breaks the signature,
// and an older link without the field still verifies as before.
{
  const pair = await deviceKey();
  const ev = { statements: 2, payments: 7, crossChecked: 3, clientConfirmed: 1, documented: 2, clientsConfirmed: 1 };
  const base = { v: 1, id: newId(), iat: "2026-11-01", exp: "2099-01-01", period: { from: "2026-01", to: "2026-03", months: 3 }, claims: [], revocable: false };
  const older = await signPassport({ ...base, evidence: ev }, pair);
  const ro = await verifyFragment(older.fragment);
  assert.ok(ro.ok && !("userChosen" in ro.passport.evidence));
  const newer = await signPassport({ ...base, evidence: { ...ev, documented: 1, userChosen: 1 } }, pair);
  const rn = await verifyFragment(newer.fragment);
  assert.ok(rn.ok && rn.passport.evidence.userChosen === 1);
  const [v, payload, sig, pub] = newer.fragment.split(".");
  const changed = JSON.parse(new TextDecoder().decode(unb64u(payload))); changed.evidence.userChosen = 0;
  assert.ok(!(await verifyFragment([v, b64u(new TextEncoder().encode(JSON.stringify(changed))), sig, pub].join("."))).ok, "userChosen is signed");
  delete changed.evidence.userChosen;
  assert.ok(!(await verifyFragment([v, b64u(new TextEncoder().encode(JSON.stringify(changed))), sig, pub].join("."))).ok, "dropping it breaks the signature too");
}
console.log("passport link checks passed");
