// Portfolio pieces: add a work sample, find words on this device, mark confidential ones (code + on-device AI).
// Nothing here talks to the cloud: the picture and its words stay in this browser.
import { fingerprint } from "../intake/intake.js";
import { putPiece, getPiece, allPieces } from "./store.js";
import { imageCanvas, imageWords, pdfPage } from "./ocr.js";
import { codeFindings, redactPrompt, validateRedact, mergeFindings, MAX_WORDS_PER_CALL } from "./detect.js";
import { logEvent } from "../privacy-log.js";

export const MAX_BYTES = 25 * 1024 * 1024;
const kindOf = (file) => {
  const n = file.name.toLowerCase();
  if (file.type === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (["image/jpeg", "image/png"].includes(file.type) || /\.(jpe?g|png)$/.test(n)) return "image";
  return null;
};
const toPng = (canvas) => new Promise((r) => canvas.toBlob(r, "image/png"));

/**
 * Add files. Returns { added: [ids], skipped: [{ name, why }] }.
 * Each piece keeps a working copy of the picture (≤ 2000 px, PNG) in IndexedDB; the file itself is not kept.
 */
export async function addPieces(files, ai) {
  const added = [], skipped = [];
  for (const file of files) {
    const kind = kindOf(file);
    if (!kind) { skipped.push({ name: file.name, why: "Only JPEG, PNG and PDF files can be added." }); continue; }
    if (file.size > MAX_BYTES) { skipped.push({ name: file.name, why: "This file is larger than 25 MB." }); continue; }
    const id = await fingerprint(await file.arrayBuffer());
    if (await getPiece(id)) { skipped.push({ name: file.name, why: "This file is already in your portfolio." }); continue; }
    let canvas, words = [], ocr;
    try {
      if (kind === "pdf") {
        ({ canvas, words } = await pdfPage(file));
        ocr = { ok: true, by: "pdf" };
        if (!words.length) { ocr = await imageWords(canvas, { fingerprint: id }); words = ocr.ok ? ocr.words : []; } // scanned PDF: no text layer
      }
      else {
        canvas = await imageCanvas(file);
        ocr = await imageWords(canvas, { fingerprint: id });
        words = ocr.ok ? ocr.words : [];
      }
    } catch {
      skipped.push({ name: file.name, why: "This file could not be opened." }); continue;
    }
    const code = codeFindings(words);
    const piece = {
      id, name: file.name, addedAt: new Date().toISOString(), blob: await toPng(canvas), width: canvas.width, height: canvas.height,
      words, ocr: { ok: ocr.ok, by: ocr.by || null, reason: ocr.reason || null }, findings: mergeFindings(code), hidden: [...code.keys()],
      strokes: [], boxes: [], style: "black", ai: words.length ? "waiting" : "skipped", confirmId: null,
    };
    await putPiece(piece);
    logEvent(`Looked for words in a work sample on this device (${words.length} found)`, "device");
    if (ocr.by === "ocr") logEvent("Used the open-source word finder in this browser. Its code and English model come from a public CDN; your picture was not uploaded.", "note");
    added.push(id);
    await findNames(id, ai);
  }
  return { added, skipped };
}

/**
 * Ask the on-device model which words are names (clients, brands, people, places). Words only, never the picture.
 * Not ready → stays "waiting" (retried when private AI is ready). Invalid answers after a retry → "failed".
 */
export async function findNames(id, ai) {
  const piece = await getPiece(id);
  if (!piece || !piece.words.length || piece.ai === "done") return piece;
  if (!ai?.deviceReady?.()) { if (piece.ai !== "waiting") await putPiece({ ...piece, ai: "waiting" }); return piece; }
  const hits = [];
  let failed = false;
  for (let start = 0; start < piece.words.length; start += MAX_WORDS_PER_CALL) {
    const chunk = piece.words.slice(start, start + MAX_WORDS_PER_CALL);
    const r = await ai.readOnDevice({ task: "redact", prompt: redactPrompt(chunk), validate: (d) => validateRedact(d, chunk.length) });
    if (!r.ok) { failed = true; if (r.needsConsent && !ai.deviceReady()) return piece; continue; }
    hits.push(...r.data.hide.map((i) => i + start));
  }
  const fresh = await getPiece(id);
  if (!fresh) return null; // removed meanwhile
  const code = new Map(fresh.findings.filter((f) => f.by === "code").map((f) => [f.i, f.kind]));
  const findings = mergeFindings(code, [...new Set(hits)]);
  const newOnes = findings.filter((f) => f.by === "ai" && !fresh.findings.some((x) => x.i === f.i)).map((f) => f.i);
  // AI findings are hidden by default; anything the user already showed again stays as the user left it.
  const hidden = [...new Set([...fresh.hidden, ...newOnes])];
  return putPiece({ ...fresh, findings, hidden, ai: failed ? "failed" : "done" });
}

/** Pieces whose names were not checked yet (private AI was not ready): check them now. */
export async function findWaiting(ai) {
  for (const p of await allPieces()) if (p.ai === "waiting") await findNames(p.id, ai);
}
