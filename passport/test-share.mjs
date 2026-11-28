// Shared links: the status record and the "opened" update use exactly the fields firestore.rules allows.
// Run: node web/passport/test-share.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newStatus } from "../cloud-store.js";
import { openDecision } from "./share.js";

const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
const block = rules.slice(rules.indexOf("match /passportStatus/{id}"), rules.indexOf("match /confirmations/{id}"));
const list = (after) => block.slice(block.indexOf(after)).match(/hasOnly\(\[([^\]]*)\]\)/)[1].split(",").map((s) => s.trim().replace(/'/g, "")).sort();
assert.deepEqual(Object.keys(newStatus("2026-12-31", true)).sort(), list("allow create"), "status fields = rules");
assert.deepEqual(newStatus("2026-12-31"), { revoked: false, expires: "2026-12-31", oneTime: false, openedAt: null });
assert.ok(/affectedKeys\(\)\.hasOnly\(\['openedAt'\]\)/.test(block) && /resource\.data\.get\('openedAt', null\) == null/.test(block), "opened can be recorded once, and only that field");
assert.ok(/request\.resource\.data\.openedAt == request\.time/.test(block), "the opened time is the server's time");
assert.ok(/resource\.data\.revoked == false/.test(block.slice(block.indexOf("hasOnly(['openedAt'])"))), "a revoked link cannot be marked opened");

// the viewer's decision on open
const st = (state, openedAt = null) => ({ state, openedAt });
const d = (o) => openDecision({ revocable: true, oneTime: false, own: false, seenHere: false, status: st("active"), ...o });
assert.deepEqual(d({}), { block: false, mark: true, note: "opening" }, "first open is recorded");
assert.deepEqual(d({ status: st("active", "2026-11-23T10:00:00Z") }), { block: false, mark: false, note: "opening" }, "later opens of a normal link");
assert.deepEqual(d({ oneTime: true, status: st("active", "2026-11-23T10:00:00Z") }), { block: true, mark: false, note: "" }, "one-time, opened elsewhere");
assert.deepEqual(d({ oneTime: true, seenHere: true, status: st("active", "2026-11-23T10:00:00Z") }), { block: false, mark: false, note: "opening" }, "one-time, same browser");
assert.deepEqual(d({ own: true }), { block: false, mark: false, note: "own" }, "the owner's own browser is not counted");
assert.deepEqual(d({ oneTime: true, status: st("unknown") }), { block: false, mark: false, note: "unknown-one-time" }, "status unknown: say so");
assert.deepEqual(d({ status: st("revoked") }), { block: false, mark: false, note: "" }, "revoked: nothing recorded");
assert.deepEqual(d({ revocable: false }), { block: false, mark: false, note: "" }, "not registered: nothing recorded");
console.log("shared link checks passed");
