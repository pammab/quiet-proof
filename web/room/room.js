// Review room: the freelancer invites their OWN accountant to look at chosen items before anything is filed.
// Everything is locked on the freelancer's device with a random AES-GCM key that travels only in the link after "#"
// (browsers never send that part to a server). Firestore holds the room record, scrambled items and scrambled notes
// (the accountant's marks and the chat), each with an expiry date; closing the room deletes them.
//   reviewRooms/{id}                {owner, createdAt, expireAt, status}
//   reviewRooms/{id}/items/{item}   {iv, data, createdAt, expireAt}            (owner writes; anyone with the link reads)
//   reviewRooms/{id}/notes/{note}   {iv, data, by, createdAt, expireAt}        (anyone with the link writes; scrambled;
//                                   by = "owner" only with the owner's sign-in (rules), else "guest")
import { cloud, cloudMode } from "../cloud-store.js";
import { lock, unlock, randomId } from "../capture/relay.js";

export const DURATIONS = [{ hours: 24, label: "24 hours" }, { hours: 72, label: "3 days" }, { hours: 168, label: "7 days" }];
export const MAX_ITEM_BYTES = 650_000; // one Firestore document holds at most 1 MiB; base64 adds a third
export const MAX_ITEMS = 40;
export const NOTE_MAX = 1000;
export const NOTE_MAX_SEALED = 5800; // the rules allow 6000 characters of scrambled note; long non-Latin text can need more
const enc = new TextEncoder(), dec = new TextDecoder();
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

// ---------- packing (pure) ----------
/** One item as bytes: 4-byte header length, the header JSON ({ title, kind, mime, name }), then the file bytes. */
export function packItem(header, bytes = new Uint8Array()) {
  const h = enc.encode(JSON.stringify(header));
  const out = new Uint8Array(4 + h.length + bytes.length);
  new DataView(out.buffer).setUint32(0, h.length);
  out.set(h, 4); out.set(bytes, 4 + h.length);
  return out;
}
export function unpackItem(u8) {
  const n = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(0);
  if (n > u8.length - 4 || n > 10000) throw new Error("bad item");
  const header = JSON.parse(dec.decode(u8.subarray(4, 4 + n)));
  return { header, bytes: u8.slice(4 + n) };
}
export const KINDS = ["table", "html", "image", "pdf"];
/** Only these headers are shown by the room page (anything else is ignored). */
export function cleanHeader(h) {
  if (!h || typeof h !== "object" || !KINDS.includes(h.kind)) return null;
  const mime = { table: "text/csv", html: "text/html", image: /^image\/(png|jpeg)$/.test(h.mime) ? h.mime : null, pdf: "application/pdf" }[h.kind];
  if (!mime) return null;
  return { kind: h.kind, mime, title: String(h.title || "").slice(0, 120), name: String(h.name || "").slice(0, 120), id: String(h.id || "").slice(0, 40) };
}
/** A note (the accountant's mark, a chat line, or "opened"). */
export function cleanNote(n) {
  if (!n || typeof n !== "object") return null;
  const from = n.from === "owner" ? "owner" : "accountant";
  const at = typeof n.at === "string" && /^\d{4}-\d{2}-\d{2}T/.test(n.at) ? n.at : null;
  const who = String(n.who || "").slice(0, 60);
  if (n.type === "mark" && ["ok", "question"].includes(n.mark) && typeof n.item === "string") return { type: "mark", item: n.item.slice(0, 40), mark: n.mark, text: String(n.text || "").slice(0, NOTE_MAX), from, at, who };
  if (n.type === "chat" && typeof n.text === "string" && n.text.trim()) return { type: "chat", text: n.text.trim().slice(0, NOTE_MAX), from, at, who };
  if (n.type === "opened") return { type: "opened", from: "accountant", at, who };
  return null;
}
/** The latest mark for each item, and the chat in time order. */
export function roomState(notes) {
  const marks = new Map(), chat = [], opened = [];
  // Ordered by the server's time when there is one (a sender's own clock could claim the future).
  const t = (n) => String(n.serverAt || n.at || "");
  for (const n of [...notes].sort((a, b) => (t(a) < t(b) ? -1 : 1))) {
    if (n.type === "mark") marks.set(n.item, n);
    else if (n.type === "chat") chat.push(n);
    else if (n.type === "opened") opened.push(n);
  }
  return { marks, chat, opened };
}

// ---------- links ----------
export function roomLink(base, id, keyText) {
  const q = cloudMode === "mock" ? "?mock=1" : "";
  return `${base}review.html${q}#r=${id}&k=${keyText}`;
}
export async function roomFromHash(hash) {
  const p = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  const id = p.get("r"), k = p.get("k");
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(id || "") || !/^[A-Za-z0-9_-]{43}$/.test(k || "")) return null;
  try { return { id, keyText: k, key: await crypto.subtle.importKey("raw", fromB64u(k), "AES-GCM", false, ["encrypt", "decrypt"]) }; }
  catch { return null; }
}
export async function keyFromText(k) { return crypto.subtle.importKey("raw", fromB64u(k), "AES-GCM", false, ["encrypt", "decrypt"]); }

// ---------- cloud ----------
/**
 * Freelancer: open a room with the chosen items (already packed: [{ header, bytes }]). Returns { id, keyText, expireAt,
 * sent } — `sent` is what reached the server (sizes only), for the privacy log.
 */
export async function createRoom(items, { hours }) {
  if (!DURATIONS.some((d) => d.hours === hours)) throw new Error("Choose how long the room stays open.");
  if (!items.length || items.length > MAX_ITEMS) throw new Error(`Choose between 1 and ${MAX_ITEMS} items.`);
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const keyText = b64u(await crypto.subtle.exportKey("raw", key));
  const id = randomId(), owner = await cloud.uid();
  const expireAt = new Date(Date.now() + hours * 3600_000);
  await cloud.setMany([["reviewRooms", id, { owner, createdAt: cloud.SERVER_TIME, expireAt, status: "open" }]]);
  const sent = [];
  sent.push(...await putItems(id, key, items, expireAt));
  return { id, keyText, expireAt: expireAt.toISOString(), sent };
}
async function putItems(id, key, items, expireAt) {
  const sent = [];
  for (const it of items) {
    const sealed = await lock(packItem(it.header, it.bytes), key);
    await cloud.setMany([[`reviewRooms/${id}/items`, randomId(), { ...sealed, createdAt: cloud.SERVER_TIME, expireAt }]]);
    sent.push({ item: "scrambled", bytes: sealed.data.length });
  }
  return sent;
}
/** Freelancer: add items to an open room (same key, same closing time). Returns what was sent (sizes). */
export async function addItems(id, keyText, items) {
  const room = await getRoom(id);
  if (!isOpen(room)) throw new Error("This room is closed.");
  return putItems(id, await keyFromText(keyText), items, room.expireAt);
}
/** Accountant or freelancer: the room record (null when missing). */
export const getRoom = (id) => cloud.get("reviewRooms", id);
export const isOpen = (room, now = Date.now()) => !!room && room.status === "open" && new Date(room.expireAt?.toDate ? room.expireAt.toDate() : room.expireAt).getTime() > now;
/** Unlock all items. Items not locked with this key, or not one of the allowed kinds, are skipped. */
export async function readItems(id, key) {
  const out = [];
  for (const { id: itemId, data } of await cloud.listOpen(`reviewRooms/${id}/items`)) {
    try {
      const { header, bytes } = unpackItem(await unlock(data, key));
      const h = cleanHeader(header);
      if (h) out.push({ ...h, docId: itemId, bytes });
    } catch { /* not for this key */ }
  }
  return out.sort((a, b) => (a.title < b.title ? -1 : 1));
}
/** Anyone with the link: add a scrambled note. */
/**
 * Add a scrambled note. asOwner: the freelancer, signed in (the rules accept by "owner" only from the room's owner);
 * everyone else writes as a guest. Throws Error("too-long") when the scrambled note would be over the rules' limit.
 */
export async function addNote(id, key, note, { asOwner = false } = {}) {
  const n = cleanNote({ ...note, from: asOwner ? "owner" : "accountant", at: new Date().toISOString() });
  if (!n) throw new Error("Empty note");
  const sealed = await lock(enc.encode(JSON.stringify(n)), key);
  if (sealed.data.length > NOTE_MAX_SEALED) throw new Error("too-long");
  const room = await getRoom(id);
  const rec = { ...sealed, by: asOwner ? "owner" : "guest", createdAt: cloud.SERVER_TIME, expireAt: room?.expireAt || new Date(Date.now() + 24 * 3600_000) };
  await (asOwner ? cloud.setMany([[`reviewRooms/${id}/notes`, randomId(), rec]]) : cloud.create(`reviewRooms/${id}/notes`, randomId(), rec));
  return n;
}
const isoOf = (v) => (v?.toDate ? v.toDate().toISOString() : typeof v === "string" ? v : null);
export async function readNotes(id, key) {
  const out = [];
  for (const { data } of await cloud.listOpen(`reviewRooms/${id}/notes`)) {
    try {
      const n = cleanNote(JSON.parse(dec.decode(await unlock(data, key))));
      // Who wrote it comes from the server record (checked by the rules), not from the scrambled text.
      if (n) out.push({ ...n, from: data.by === "owner" ? "owner" : "accountant", serverAt: isoOf(data.createdAt) });
    } catch { /* skip */ }
  }
  return out;
}
/** Freelancer: close the room now — every item and note is deleted, then the room record. */
/** Returns true only when nothing of the room is left on the server (false: offline, or not allowed — try again). */
export async function closeRoom(id) {
  try {
    for (const sub of ["items", "notes"]) for (const { id: d } of await cloud.list(`reviewRooms/${id}/${sub}`)) await cloud.remove(`reviewRooms/${id}/${sub}`, d);
    if (await cloud.get("reviewRooms", id)) await cloud.remove("reviewRooms", id);
    return true;
  } catch { return false; }
}
