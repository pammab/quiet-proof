// Phone → laptop photo relay. The laptop makes a random relay id and an AES-GCM key and shows both in a QR code (the key
// is in the part of the link after "#", which browsers never send to a server). The phone locks each photo with that key
// and leaves it at relays/{id}/items. The relay server only ever holds scrambled bytes; the laptop unlocks the photo and
// reads it on this device like any other document, then deletes it from the relay.
import { cloud, cloudMode } from "../cloud-store.js";

export const RELAY_MINUTES = 15;
export const MAX_PHOTO_BYTES = 700_000; // a Firestore document holds at most 1 MiB; base64 adds a third
const ITEM_FIELDS = ["iv", "data", "type", "createdAt"];

const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
// Large buffers: build the base64 string in chunks (spreading a big array into fromCharCode overflows the stack).
function toB64(bytes) {
  const u = new Uint8Array(bytes); let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const randomId = (bytes = 18) => b64u(crypto.getRandomValues(new Uint8Array(bytes))); // 24 characters

/** A new relay: { id, key (CryptoKey), keyText, link }. */
export async function newRelay(base) {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const keyText = b64u(await crypto.subtle.exportKey("raw", key));
  const id = randomId();
  // In sample mode the phone page must use the sample relay too (it shows "Sample page… nothing leaves this browser").
  const q = cloudMode === "mock" ? "?mock=1" : "";
  return { id, key, keyText, link: `${base}capture.html${q}#r=${id}&k=${keyText}` };
}

/** Reads "#r=…&k=…" on the phone. Returns { id, key } or null when the link is incomplete. */
export async function relayFromHash(hash) {
  const p = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  const id = p.get("r"), k = p.get("k");
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(id || "") || !/^[A-Za-z0-9_-]{43}$/.test(k || "")) return null;
  try { return { id, key: await crypto.subtle.importKey("raw", fromB64u(k), "AES-GCM", false, ["encrypt", "decrypt"]) }; }
  catch { return null; }
}

/** Lock bytes with the relay key: { iv, data } as base64 text (AES-GCM also detects any change on the way). */
export async function lock(bytes, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes);
  return { iv: toB64(iv), data: toB64(data) };
}
export async function unlock({ iv, data }, key) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv) }, key, fromB64(data)));
}

/**
 * Phone side: a JPEG small enough for the relay. Drawing the photo onto a canvas also drops the file's hidden details
 * (location, camera, time). Returns a Blob, or throws when the image cannot be read.
 */
export async function shrinkPhoto(file) {
  // Older Safari rejects the options object; the plain call still decodes (and newer browsers apply the photo's rotation).
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => createImageBitmap(file));
  for (const [side, q] of [[2200, 0.85], [1800, 0.8], [1500, 0.75], [1200, 0.7], [1000, 0.65]]) {
    const s = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", q));
    if (blob && blob.size <= MAX_PHOTO_BYTES) return blob;
  }
  throw new Error("This photo is too large to send. Try again from a little further away.");
}

// ---------- cloud (only scrambled data and a random id; see firestore.rules) ----------
/** Laptop: open the relay. Returns exactly what was sent, for the privacy log. */
export async function openRelay(id) {
  const owner = await cloud.uid();
  const expireAt = new Date(Date.now() + 24 * 3600_000); // a server TTL policy on expireAt removes anything left behind
  await cloud.setMany([["relays", id, { owner, createdAt: cloud.SERVER_TIME, expireAt }]]);
  return { [`relays/${id}`]: { owner, createdAt: "(server time)", expireAt: expireAt.toISOString() } };
}
/** Phone: leave one locked photo (no account needed). Returns what was sent (sizes only, for the screen). */
export async function sendPhoto(relay, blob) {
  const sealed = await lock(new Uint8Array(await blob.arrayBuffer()), relay.key);
  const itemId = randomId();
  await cloud.create(`relays/${relay.id}/items`, itemId, { ...sealed, type: "image/jpeg", createdAt: cloud.SERVER_TIME, expireAt: new Date(Date.now() + 24 * 3600_000) });
  return { itemId, bytes: sealed.data.length };
}
/** Laptop: unlock waiting photos, hand them over as Files, and delete them from the relay. */
export async function collect(relay, seen = new Set()) {
  const files = [];
  for (const { id, data } of await cloud.list(`relays/${relay.id}/items`)) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (!data || !ITEM_FIELDS.every((f) => f in data) || data.type !== "image/jpeg") { await cloud.remove(`relays/${relay.id}/items`, id).catch(() => {}); continue; }
    try {
      const bytes = await unlock(data, relay.key);
      files.push(new File([bytes], `phone-photo-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}-${files.length + 1}.jpg`, { type: "image/jpeg" }));
    } catch { /* not locked with this key: ignore it */ }
    await cloud.remove(`relays/${relay.id}/items`, id).catch(() => {});
  }
  return files;
}
/** Laptop: close the relay (the photos were already deleted when collected). */
export async function closeRelay(relay) {
  for (const { id } of await cloud.list(`relays/${relay.id}/items`).catch(() => [])) await cloud.remove(`relays/${relay.id}/items`, id).catch(() => {});
  await cloud.remove("relays", relay.id).catch(() => {});
}
