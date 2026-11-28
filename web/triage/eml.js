// Read an exported email file (.eml, as saved by Gmail "Download message" or Outlook "Save as") on this device: sender name,
// subject, date and the plain text of the message, without the quoted earlier messages. Nothing is sent. Pure.

export const MAX_EML_BYTES = 2_000_000;

/** Headers and body split; folded header lines joined. Header names in lower case. */
function splitHeaders(raw) {
  const text = String(raw).replace(/\r\n/g, "\n");
  const end = text.search(/\n\n/);
  const head = end < 0 ? text : text.slice(0, end), body = end < 0 ? "" : text.slice(end + 2);
  const headers = {};
  for (const line of head.replace(/\n[ \t]+/g, " ").split("\n")) {
    const m = line.match(/^([A-Za-z0-9-]+):\s*(.*)$/);
    if (m && !(m[1].toLowerCase() in headers)) headers[m[1].toLowerCase()] = m[2];
  }
  return { headers, body };
}
const decoderFor = (charset) => { try { return new TextDecoder(charset || "utf-8"); } catch { return new TextDecoder("utf-8"); } };
const bytesFromBinary = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
/** "=?UTF-8?B?...?=" / "=?utf-8?Q?...?=" words in a header. */
export function decodeWords(s) {
  return String(s || "").replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=(\s+(?==\?))?/g, (_, cs, enc, data) => {
    try {
      const bin = enc.toUpperCase() === "B" ? atob(data) : data.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (__, h) => String.fromCharCode(parseInt(h, 16)));
      return decoderFor(cs).decode(bytesFromBinary(bin));
    } catch { return data; }
  });
}
function decodeBody(body, encoding, charset) {
  const enc = String(encoding || "").toLowerCase();
  let bin = body;
  if (enc === "base64") { try { bin = atob(body.replace(/[^A-Za-z0-9+/=]/g, "")); } catch { return ""; } }
  else if (enc === "quoted-printable") bin = body.replace(/=\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  // 7bit / 8bit: the bytes as they are, decoded with the part's charset (UTF-8 when none is given).
  // Labels are often wrong: valid UTF-8 is read as UTF-8 first; otherwise the declared charset, else windows-1252.
  const bytes = bytesFromBinary(bin);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { /* not UTF-8 */ }
  return decoderFor(charset && !/^(us-ascii|utf-?8)$/i.test(charset) ? charset : "windows-1252").decode(bytes);
}
/** A part that is a file: "attachment", or any part with a file name (Apple Mail marks attachments "inline"). */
const isAttachment = (h) => /attachment/i.test(h["content-disposition"] || "") || /filename\s*\*?=/i.test(h["content-disposition"] || "") || /\bname\s*\*?=/i.test(h["content-type"] || "");
const param = (v, name) => (String(v || "").match(new RegExp(`${name}\\s*=\\s*"?([^";]+)"?`, "i")) || [])[1] || null;
/** The best text part: text/plain first, else text/html turned into text. Looks inside nested multiparts. */
function textOf({ headers, body }) {
  const type = String(headers["content-type"] || "text/plain").toLowerCase();
  if (type.startsWith("multipart/")) {
    const b = param(headers["content-type"], "boundary");
    if (!b) return "";
    const parts = body.split(`--${b}`).slice(1).filter((p) => !p.startsWith("--")).map((p) => splitHeaders(p.replace(/^\n/, "")));
    const plain = parts.find((p) => String(p.headers["content-type"] || "text/plain").toLowerCase().startsWith("text/plain") && !isAttachment(p.headers));
    if (plain) return textOf(plain);
    for (const p of parts) { const t = textOf(p); if (t.trim()) return t; }
    return "";
  }
  if (isAttachment(headers)) return "";
  const text = decodeBody(body, headers["content-transfer-encoding"], param(headers["content-type"], "charset"));
  if (type.startsWith("text/html")) return htmlToText(text);
  if (type.startsWith("text/")) return text;
  return "";
}
const cp = (n) => (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "");
const NAMED = { eacute: "é", egrave: "è", aacute: "á", agrave: "à", oacute: "ó", uacute: "ú", iacute: "í", ccedil: "ç", atilde: "ã", otilde: "õ", ntilde: "ñ", uuml: "ü", ouml: "ö", auml: "ä", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", euro: "€", copy: "©" };
export function htmlToText(html) {
  return String(html).replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x([0-9a-f]{1,6});/gi, (_, h) => cp(parseInt(h, 16))).replace(/&#(\d{1,7});/g, (_, d) => cp(Number(d)))
    .replace(/&(eacute|egrave|aacute|agrave|oacute|uacute|iacute|ccedil|atilde|otilde|ntilde|uuml|ouml|auml|rsquo|lsquo|rdquo|ldquo|ndash|mdash|hellip|euro|copy);/g, (_, n) => NAMED[n]).replace(/[ \t\u00a0]+/g, " ");
}
/** Remove the earlier messages quoted under a reply ("On … wrote:", "-----Original Message-----", lines starting with ">"). */
export function withoutQuotes(text) {
  const lines = String(text).split("\n"), out = [];
  const ATTRIB = /^\s*(On|Am|Le|El|Em|Il|Op)\b.{4,240}\s(wrote|schrieb|a écrit|escribió|escreveu|ha scritto|schreef)(\s.{0,80})?\s*:\s*$/i;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], two = `${l} ${lines[i + 1] || ""}`;
    // A forwarded message: keep it (the client's words are below the marker), without the marker and its header lines.
    if (/^-{2,}\s*Forwarded message\s*-{2,}|^Begin forwarded message:/i.test(l)) { while (i + 1 < lines.length && /^\s*(From|Date|Sent|Subject|To|Cc):/i.test(lines[i + 1])) i++; continue; }
    if (ATTRIB.test(l) || (ATTRIB.test(two) && /^\s*\S*\s*(wrote|schrieb|a écrit|escribió|escreveu)\s*:\s*$/i.test(lines[i + 1] || ""))) break;
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(l) || /^_{10,}\s*$/.test(l)) break; // Outlook
    if (/^\s*From:\s.+$/i.test(l) && /^\s*(Sent|Date|Gesendet|Envoyé|Enviado):/i.test(lines[i + 1] || "")) break; // Outlook reply header
    if (/^\s*>/.test(l)) continue;
    out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
/** Sender's display name only (the address is left out). */
export function senderName(from) {
  const f = decodeWords(utf8(from)).trim();
  const m = f.match(/^"?([^"<]*?)"?\s*<[^>]+>$/);
  const name = (m ? m[1] : f).trim();
  return name.includes("@") ? "" : name.slice(0, 80);
}
/** Header text that is raw UTF-8 (one character per byte) → real characters; anything else unchanged. */
const utf8 = (s) => { if (/[^\x00-\xff]/.test(s) || !/[\x80-\xff]/.test(s)) return s; try { return new TextDecoder("utf-8", { fatal: true }).decode(bytesFromBinary(s)); } catch { return s; } };
/** Email text made safe for the triage box: no separator lines (they would split one email), tidy blank lines, addresses hidden. */
export function tidyText(t) {
  return String(t).split("\n").map((l) => l.replace(/[ \t\u00a0]+$/g, ""))
    .filter((l) => !/^\s*(-{2,}|—+|_{3,}|={3,}|\*{3,})\s*$/.test(l))
    .join("\n").replace(/\n{3,}/g, "\n\n").replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]").trim();
}
/**
 * One .eml file → { ok, message: { subject, from, date, text } } or { ok: false, why }. `bytes`: the file as Uint8Array.
 * The text is what the triage reads: "Subject: …" then the body without quoted history (from the address: name only).
 */
export function readEml(bytes) {
  if (!bytes || bytes.length > MAX_EML_BYTES) return { ok: false, why: "too large (over 2 MB)" };
  // One character per byte (not TextDecoder "latin1", which is windows-1252); each part is decoded with its own charset.
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const parsed = splitHeaders(raw);
  if (!parsed.headers.from && !parsed.headers.subject) return { ok: false, why: "not an email file" };
  let body = textOf(parsed);
  const subject = tidyText(decodeWords(utf8(parsed.headers.subject || ""))).replace(/\n/g, " ").slice(0, 200);
  const text = tidyText(withoutQuotes(body)).slice(0, 4000);
  if (!text && !subject) return { ok: false, why: "no text found" };
  const from = senderName(parsed.headers.from || "");
  return { ok: true, message: { subject, from, date: parsed.headers.date || "", text: `${subject ? `Subject: ${subject}\n` : ""}${from ? `From: ${from}\n` : ""}\n${text}`.trim() } };
}
