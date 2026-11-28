// Confidential-word detection for portfolio pieces. Pure functions (no DOM), tested in test-portfolio.mjs.
// Words come from local OCR or a PDF's text layer: [{ text, x, y, w, h }] in image pixels.
// Code finds the patterns it can be sure of (emails, links, phone numbers, amounts, long numbers); the on-device AI adds
// names (clients, brands, people, places). The final list is always editable by the user.

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const URL_RE = /^(https?:\/\/|www\.)\S+$|^[a-z0-9-]+\.(com|net|org|io|co|example|dev|app|studio|design)(\/\S*)?$/i;
const MONEY = /^[([]?([$€£¥]|USD|EUR|GBP)?\s?\d[\d,.]*(k|m)?([$€£]|USD|EUR|GBP)?[)\].,;:]?$/i;
const CURRENCY_SIGN = /[$€£¥]|USD|EUR|GBP/i;
const LONG_NUMBER = /^#?([A-Z]{1,4}-?\d{3,}|\d{6,})[-\d]*[.,;:]?$/i; // invoice / account / order numbers
const PHONE_FULL = /^\+?\(?\d{1,4}\)?[-.\s]?\d{2,4}[-.\s]?\d{3,4}([-.\s]?\d{2,4})?[.,;:]?$/;
const PHONE_START = /^(\+\d{1,3}|\(?\d{3}\)?)$/;
const PHONE_PART = /^\d{3}[-.]?\d{4}[.,;:]?$|^\d{3,4}$/;

export const KIND_LABEL = { email: "Email", link: "Website", phone: "Phone number", amount: "Amount", number: "Reference number", name: "Name (private AI)", manual: "Added by you" };

/**
 * Patterns code is sure about. Returns Map index → kind.
 * Phone numbers split by OCR ("(555)" "014-2290") are joined across neighbouring words on the same line.
 */
export function codeFindings(words) {
  const found = new Map();
  const t = (i) => String(words[i]?.text ?? "").trim();
  for (let i = 0; i < words.length; i++) {
    const s = t(i);
    if (!s) continue;
    const bare = s.replace(/^[("'\[<]+/, "").replace(/[)"'\]>.,;:!?]+$/, ""); // "(maya@x.example):" → the address
    if (EMAIL.test(bare)) found.set(i, "email");
    else if (URL_RE.test(bare)) found.set(i, "link");
    else if (CURRENCY_SIGN.test(s) && MONEY.test(s)) found.set(i, "amount");
    else if (/^[$€£]$/.test(s) && /^\d[\d,.]*$/.test(t(i + 1))) { found.set(i, "amount"); found.set(i + 1, "amount"); }
    else if (/^\d[\d,.]*$/.test(s) && /^(USD|EUR|GBP)[.,;:]?$/i.test(t(i + 1))) { found.set(i, "amount"); found.set(i + 1, "amount"); }
    else if (PHONE_START.test(s) && phoneRun(words, i).length) phoneRun(words, i).forEach((j) => found.set(j, "phone"));
    else if (PHONE_FULL.test(s) && s.replace(/\D/g, "").length >= 9) found.set(i, "phone");
    else if (LONG_NUMBER.test(s) && !/^(19|20)\d{2}$/.test(s)) found.set(i, "number");
  }
  return found;
}

/** Indexes of a phone number written over several words from i ("(555)" "014-2290"), or [] when the digits are too few. */
function phoneRun(words, i) {
  const run = [i];
  let j = i + 1;
  while (run.length < 4 && PHONE_PART.test(String(words[j]?.text ?? "").trim()) && sameLine(words[j - 1], words[j])) run.push(j++);
  const digits = run.map((k) => String(words[k].text).replace(/\D/g, "")).join("").length;
  return run.length > 1 && digits >= 10 ? run : [];
}

function sameLine(a, b) {
  if (!a || !b) return false;
  const ca = a.y + a.h / 2, cb = b.y + b.h / 2;
  return Math.abs(ca - cb) < Math.max(a.h, b.h) * 0.6 && b.x >= a.x;
}

export const MAX_WORDS_PER_CALL = 160;

/** Prompt for the on-device model: words only (never the image), as "index:word". */
export function redactPrompt(words) {
  const list = words.map((w, i) => `${i}:${String(w.text).replace(/\s+/g, "")}`).join(" ");
  return `You help a freelance designer hide confidential details in a picture of their work before it goes in a portfolio.
Below are the words found in the picture, written as index:word.
Return JSON only: {"hide": [indexes], "reasons": [one short reason per index]}.
Hide: client and company names, brand and product names, people's names, email addresses, phone numbers, street addresses,
money amounts, invoice or account numbers, website addresses.
Do not hide generic design words (for example: Logo, Colors, Typography, Brand, Guidelines, Primary, Secondary, Page).
WORDS: ${list}`;
}

/** Checks the model's JSON. n = number of words sent. Returns a list of problems ([] = ok). */
export function validateRedact(data, n) {
  const problems = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) return ["answer is not a JSON object"];
  if (!Array.isArray(data.hide)) return ["\"hide\" must be a list of word indexes"];
  const bad = data.hide.filter((i) => !Number.isInteger(i) || i < 0 || i >= n);
  if (bad.length) problems.push(`indexes out of range: ${bad.slice(0, 5).join(", ")}`);
  if (data.hide.length > n) problems.push("more indexes than words");
  if (data.reasons !== undefined && !Array.isArray(data.reasons)) problems.push("\"reasons\" must be a list");
  return problems;
}

/**
 * Combine code findings and AI answers into one list of found words.
 * Returns [{ i, kind, by: "code" | "ai" }] sorted by index. Code wins on kind.
 */
export function mergeFindings(code, aiIndexes = []) {
  const out = new Map();
  for (const [i, kind] of code) out.set(i, { i, kind, by: "code" });
  for (const i of aiIndexes) if (!out.has(i)) out.set(i, { i, kind: "name", by: "ai" });
  return [...out.values()].sort((a, b) => a.i - b.i);
}

/** Box for a hidden word, padded so letter edges do not show. */
export function padBox(w, pad = 0.18) {
  const p = Math.max(2, Math.round(w.h * pad));
  return { x: w.x - p, y: w.y - p, w: w.w + 2 * p, h: w.h + 2 * p };
}

/**
 * Split one PDF text item into words with boxes (pdf.js gives one box per text run).
 * item: { str, x, y, w, h } in image pixels (y = top). `measure(text)` gives a text width in any unit (e.g. canvas
 * measureText in the run's font); positions are scaled so the whole run is exactly item.w wide. Without it, every
 * character counts the same.
 */
export function splitRun(item, measure = (t) => t.length) {
  const str = String(item.str || "");
  if (!str.trim()) return [];
  const total = measure(str) || str.length;
  const k = item.w / total;
  const out = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(str))) {
    const x0 = measure(str.slice(0, m.index)) * k, x1 = measure(str.slice(0, m.index + m[0].length)) * k;
    out.push({ text: m[0], x: item.x + x0, y: item.y, w: Math.max(1, x1 - x0), h: item.h });
  }
  return out;
}

/** Brush strokes → paths: consecutive points of the same stroke (same group g and mode) form one path. */
export function strokePaths(strokes) {
  const paths = [];
  for (const s of strokes) {
    const last = paths.at(-1);
    if (last && last.g === s.g && last.mode === s.mode) last.points.push(s);
    else paths.push({ g: s.g, mode: s.mode === "show" ? "show" : "hide", points: [s] });
  }
  return paths;
}

/**
 * Blocks used by "blur": a covered box is split into blocks at least as wide as it is tall (≥ one text-height), each
 * filled with one colour, so no letter shape survives whatever the text size.
 */
export function blurBands(b) {
  const n = Math.max(1, Math.floor(b.w / Math.max(1, b.h)));
  const w = b.w / n;
  return Array.from({ length: n }, (_, k) => ({ x: b.x + k * w, y: b.y, w, h: b.h }));
}

/** Distance from point p to segment a–b. */
function distToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Indexes of words that are covered in the picture: hidden words, plus words even partly covered by keyboard boxes or by
 * "Hide area" brush strokes (after "Show area" strokes). Same order of drawing as render.js. Used so text sent anywhere
 * never contains a word the picture hides.
 */
export function coveredWords(piece) {
  const out = new Set(piece.hidden || []);
  const paths = strokePaths(piece.strokes || []);
  const boxes = piece.boxes || [];
  (piece.words || []).forEach((w, i) => {
    if (out.has(i)) return;
    let covered = 0, total = 0;
    for (let gx = 0; gx < 5; gx++) for (let gy = 0; gy < 3; gy++) {
      const p = { x: w.x + ((gx + 0.5) / 5) * w.w, y: w.y + ((gy + 0.5) / 3) * w.h };
      total++;
      let hid = false;
      for (const path of paths) {
        const pts = path.points;
        const hit = pts.length === 1 ? Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= pts[0].r
          : pts.some((q, k) => k > 0 && distToSegment(p, pts[k - 1], q) <= Math.max(q.r, pts[k - 1].r));
        if (hit) hid = path.mode === "hide";
      }
      if (!hid) hid = boxes.some((b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
      if (hid) covered++;
    }
    if (covered > 0) out.add(i); // any part covered → treat the whole word as hidden in text
  });
  return [...out].sort((a, b) => a - b);
}

/** Replace every whole-word occurrence of a covered word in free text with the marker (case-insensitive). */
export function scrubText(text, coveredTexts, marker = "[hidden]") {
  let s = String(text || "");
  const words = [...new Set(coveredTexts.map((t) => String(t).trim().replace(/^[^\p{L}\p{N}@$€£#(+]+|[^\p{L}\p{N})]+$/gu, "")).filter((t) => t.length >= 2))]
    .sort((a, b) => b.length - a.length);
  for (const t of words) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu");
    s = s.replace(re, marker);
  }
  return s;
}
