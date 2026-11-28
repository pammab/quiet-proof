// Checks for the phone photo relay (pure crypto and link parts). Run: node web/capture/test-capture.mjs
import assert from "node:assert/strict";
import { newRelay, relayFromHash, lock, unlock, randomId } from "./relay.js";

const r = await newRelay("https://quietproof.example/");
assert.match(r.link, /^https:\/\/quietproof\.example\/capture\.html#r=[A-Za-z0-9_-]{24}&k=[A-Za-z0-9_-]{43}$/);
assert.ok(!r.link.split("#")[0].includes(r.keyText), "the key is only after # (never sent to a server)");
const phone = await relayFromHash("#" + r.link.split("#")[1]);
assert.equal(phone.id, r.id);
const photo = new Uint8Array(200_000).map((_, i) => (i * 31) % 251);
const sealed = await lock(photo, phone.key);
assert.equal(atob(sealed.iv).length, 12);
assert.ok(!sealed.data.includes(btoa(String.fromCharCode(...photo.subarray(0, 48)))), "the relay holds no readable photo bytes");
assert.deepEqual(await unlock(sealed, r.key), photo, "the laptop unlocks what the phone locked");
const other = await newRelay("https://quietproof.example/");
await assert.rejects(unlock(sealed, other.key), "another key cannot open it");
const bytes = Uint8Array.from(atob(sealed.data), (c) => c.charCodeAt(0)); bytes[10] ^= 1;
await assert.rejects(unlock({ iv: sealed.iv, data: Buffer.from(bytes).toString("base64") }, r.key), "a changed photo is refused");
for (const bad of ["", "#r=short&k=x", `#r=${r.id}`, `#r=${r.id}&k=${"A".repeat(42)}`, "#r=../../x&k=" + r.keyText]) assert.equal(await relayFromHash(bad), null, bad);
assert.notEqual(randomId(), randomId());
console.log("phone capture checks passed");
