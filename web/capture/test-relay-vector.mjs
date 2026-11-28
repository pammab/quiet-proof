// The phone apps lock photos the same way as the web phone page. This fixed example is also checked by the iOS and
// Android unit tests, so all three agree byte for byte. Run: node web/capture/test-relay-vector.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { relayFromHash, unlock } from "./relay.js";

const v = JSON.parse(readFileSync(new URL("../../shared/relay-vector.json", import.meta.url), "utf8"));
const relay = await relayFromHash("#" + v.link.split("#")[1]);
assert.ok(relay, "the example link is a valid relay link");
assert.equal(relay.id, "abcdefghijklmnopqrstuvwx");
assert.equal(new TextDecoder().decode(await unlock({ iv: v.iv, data: v.data }, relay.key)), v.plaintext, "the computer unlocks the example");
assert.equal(Buffer.from(v.iv, "base64").toString("hex"), v.nonceHex);
const key = await crypto.subtle.importKey("raw", Buffer.from(v.keyBase64Url, "base64url"), "AES-GCM", false, ["encrypt"]);
const again = Buffer.from(await crypto.subtle.encrypt({ name: "AES-GCM", iv: Buffer.from(v.nonceHex, "hex") }, key, new TextEncoder().encode(v.plaintext))).toString("base64");
assert.equal(again, v.data, "same key + nonce + text gives the same data");
console.log("relay example checks passed");
