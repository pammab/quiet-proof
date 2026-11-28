// A tiny ZIP writer (no compression, "stored"), so a pack can be downloaded without any library. Browser + Node.
// makeZip([{ name: "folder/file.csv", data: Uint8Array | string, date?: Date }]) → Uint8Array
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
const enc = new TextEncoder();
const dosTime = (d) => ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff;
const dosDate = (d) => (((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
/** Safe path inside the archive: no leading slash, no "..", no backslashes or control characters. */
export const safeName = (n) => String(n).replace(/\\/g, "/").split("/").map((p) => p.replace(/[\u0000-\u001f<>:"|?*]/g, "_").trim()).filter((p) => p && p !== "." && p !== "..").join("/") || "file";

/**
 * The final path of each entry: cleaned (safeName), and made unique ignoring case ("a.png", "a (2).png", …) because many
 * file systems do not tell "A.png" from "a.png". Shown to the person before export, so the list matches the ZIP.
 */
export function uniqueNames(names) {
  const seen = new Set(), out = [];
  for (const n of names) {
    const base = safeName(n);
    let name = base;
    for (let k = 2; seen.has(name.toLowerCase()); k++) name = base.replace(/(\.[^./]+)?$/, (x) => ` (${k})${x}`);
    seen.add(name.toLowerCase()); out.push(name);
  }
  return out;
}
export function makeZip(entries) {
  const parts = [], central = [];
  let offset = 0;
  const finalNames = uniqueNames(entries.map((e) => e.name));
  for (const [idx, e] of entries.entries()) {
    const name = finalNames[idx];
    const nameBytes = enc.encode(name);
    const data = typeof e.data === "string" ? enc.encode(e.data) : new Uint8Array(e.data);
    const crc = crc32(data), d = e.date || new Date(), t = dosTime(d), dt = dosDate(d);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); local.setUint16(10, t, true); local.setUint16(12, dt, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true); local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), nameBytes, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true); cd.setUint16(12, t, true); cd.setUint16(14, dt, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBytes.length, true); cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}
/** Read back the names and contents of a stored ZIP (for checks). */
export function readZip(u8) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), dec = new TextDecoder();
  let e = u8.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true);
  const files = [];
  for (let i = 0; i < n; i++) {
    const crc = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    const lnl = v.getUint16(off + 26, true), lel = v.getUint16(off + 28, true);
    const data = u8.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + size);
    files.push({ name, data, crcOk: crc32(data) === crc });
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return files;
}
