// Checks for the review room's packing and notes (node web/room/test-room.mjs).
import assert from "node:assert/strict";
import { packItem, unpackItem, cleanHeader, cleanNote, roomState, roomFromHash, isOpen } from "./room.js";

const bytes = new Uint8Array([1, 2, 3, 250]);
const p = unpackItem(packItem({ kind: "image", mime: "image/png", title: "Receipt", name: "r.png", id: "x1" }, bytes));
assert.deepEqual(p.bytes, bytes);
assert.equal(p.header.title, "Receipt");
assert.throws(() => unpackItem(new Uint8Array([0, 0, 255, 255, 1])));
assert.equal(cleanHeader({ kind: "script", mime: "text/javascript" }), null);
assert.equal(cleanHeader({ kind: "image", mime: "image/svg+xml" }), null, "no SVG (it can carry scripts)");
assert.equal(cleanHeader({ kind: "html", mime: "text/plain", title: "x" }).mime, "text/html");
assert.equal(cleanNote({ type: "mark", item: "a", mark: "maybe" }), null);
assert.equal(cleanNote({ type: "chat", text: "   " }), null);
assert.equal(cleanNote({ type: "chat", text: "x".repeat(5000), from: "hacker" }).text.length, 1000);
assert.equal(cleanNote({ type: "chat", text: "hi", from: "hacker" }).from, "accountant");
const st = roomState([
  { type: "mark", item: "a", mark: "question", text: "Where is May?", at: "2026-11-23T10:00:00Z" },
  { type: "mark", item: "a", mark: "ok", at: "2026-11-23T11:00:00Z" },
  { type: "chat", text: "second", at: "2026-11-23T12:00:00Z" }, { type: "chat", text: "first", at: "2026-11-23T09:00:00Z" },
  { type: "opened", at: "2026-11-23T08:00:00Z", who: "Maria" },
]);
assert.equal(st.marks.get("a").mark, "ok", "the latest mark wins");
assert.deepEqual(st.chat.map((c) => c.text), ["first", "second"]);
assert.equal(st.opened.length, 1);
// the server's time wins over a sender's clock that claims the future
const st2 = roomState([{ type: "mark", item: "a", mark: "ok", at: "2099-01-01T00:00:00Z", serverAt: "2026-11-23T10:00:00Z" }, { type: "mark", item: "a", mark: "question", text: "?", at: "2026-11-23T11:00:00Z", serverAt: "2026-11-23T11:00:00Z" }]);
assert.equal(st2.marks.get("a").mark, "question");
assert.equal(await roomFromHash("#r=short&k=x"), null);
const k = "A".repeat(43);
assert.ok(await roomFromHash(`#r=${"a".repeat(24)}&k=${k}`));
assert.ok(isOpen({ status: "open", expireAt: new Date(Date.now() + 1000).toISOString() }));
assert.ok(!isOpen({ status: "open", expireAt: new Date(Date.now() - 1000).toISOString() }));
assert.ok(!isOpen({ status: "closed", expireAt: new Date(Date.now() + 1000).toISOString() }));
console.log("review room checks passed");
