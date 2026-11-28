// Document intake (browser): fingerprint → store locally → read on device → validate → traffic light.
// Nothing here sends a document anywhere. CSV statements are parsed by code; images and PDFs are read by the
// on-device model (PDF pages are rendered to images locally with pdf.js from web/vendor).
import { parseStatementCSV } from "./csv.js";
import { readPages } from "./reader.js";
import { check, light } from "./schemas.js";
import { putDoc, allDocs, deleteDoc } from "./store.js";
import { logEvent } from "../privacy-log.js";

const MAX_SIDE = 1024;      // keep images small: the on-device model has little memory on many laptops
const MAX_PDF_PAGES = 3;
const MAX_BYTES = 15 * 1024 * 1024;

const listeners = new Set();
export const onDocsChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const changed = () => listeners.forEach((fn) => fn());
// A document left "reading" by a closed tab or a reload is put back to "waiting" (read again when the model is ready).
let recovered = null;
async function recover() {
  recovered = recovered || (async () => {
    for (const d of await allDocs()) {
      if (d.status !== "reading") continue;
      if (d.type === "csv") readRecord(d, null); // CSVs need no AI: just parse again
      else { d.status = "waiting"; await putDoc(d); }
    }
  })();
  return recovered;
}
// Rate proofs (rateproofs.js) live in the same store but are not documents.
export async function listDocs() { await recover(); return (await allDocs()).filter((d) => d.status !== "proof" && d.status !== "data"); }
const inProgress = new Set(); // fingerprints being added right now (two quick drops of the same file)
const removed = new Set();    // removed while a read was still running: never written back
async function save(rec) { if (!removed.has(rec.id)) await putDoc(rec); }

/** SHA-256 of the file bytes, hex (WebCrypto). Same file twice = same fingerprint. */
export async function fingerprint(buf) {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function fileType(file) {
  const n = file.name.toLowerCase();
  if (file.type === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (["image/jpeg", "image/png"].includes(file.type) || /\.(jpe?g|png)$/.test(n)) return "image";
  if (file.type === "text/csv" || n.endsWith(".csv")) return "csv";
  return null;
}

// ---------- images ----------
const toBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1]);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});
function canvasToPage(canvas) {
  return new Promise((resolve) => canvas.toBlob(async (b) => resolve({ mimeType: "image/jpeg", data: await toBase64(b) }), "image/jpeg", 0.85));
}
async function imageToPage(blob) {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return canvasToPage(c);
}

// ---------- PDFs (local pdf.js) ----------
let pdfjs = null;
async function loadPdfjs() {
  if (pdfjs) return pdfjs;
  const base = new URL("../vendor/pdfjs/", import.meta.url);
  pdfjs = await import(new URL("pdf.min.mjs", base).href);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", base).href;
  return pdfjs;
}
async function pdfToPages(buf, max = MAX_PDF_PAGES) {
  const lib = await loadPdfjs();
  const task = lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false });
  try {
  const pdf = await task.promise;
  const pages = [];
  for (let i = 1; i <= Math.min(pdf.numPages, max); i++) {
    const page = await pdf.getPage(i);
    const v1 = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2, MAX_SIDE / Math.max(v1.width, v1.height)) });
    const c = document.createElement("canvas");
    c.width = Math.round(viewport.width); c.height = Math.round(viewport.height);
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport }).promise;
    pages.push(await canvasToPage(c));
  }
  return { pages, total: pdf.numPages };
  } finally { task.destroy(); } // free the parsed PDF (pdf.js 6: destroy the loading task)
}

/** PDF details stored in the file (producer, creator, dates). Read on this device; null when not a PDF or unreadable. */
export async function pdfInfo(rec) {
  if (rec?.type !== "pdf" || !rec.blob) return null;
  let task = null;
  try {
    const lib = await loadPdfjs();
    task = lib.getDocument({ data: new Uint8Array(await rec.blob.arrayBuffer()), isEvalSupported: false });
    const { info } = await (await task.promise).getMetadata();
    return { producer: info?.Producer || "", creator: info?.Creator || "", created: info?.CreationDate || "", modified: info?.ModDate || "" };
  } catch { return null; }
  finally { task?.destroy?.(); }
}
/** The first page as a small image for the private AI (pictures and PDFs; null for CSV). */
export async function firstPage(rec) {
  if (rec?.type === "image") return imageToPage(rec.blob);
  if (rec?.type === "pdf") return (await pdfToPages(await rec.blob.arrayBuffer(), 1)).pages[0] || null;
  return null;
}

// ---------- reading ----------
async function readRecord(rec, ai) {
  if (removed.has(rec.id)) return rec;
  rec.status = "reading"; await save(rec); changed();
  let result;
  try {
    if (rec.type === "csv") {
      const r = parseStatementCSV(await rec.blob.text());
      const extra = r.ok ? check("statement", r.data) : { problems: [], warnings: [] };
      const problems = [...r.problems, ...extra.problems];
      const warnings = [...new Set([...r.warnings, ...extra.warnings.filter((w) => !/balance not found/.test(w))])];
      result = { light: light({ problems, warnings }), kind: r.data ? "statement" : null, data: r.data || null, problems, warnings, notes: r.notes, source: "CODE" };
      logEvent(`Read ${rec.name} with code (no AI)`, "device");
    } else {
      let pages, notes = [];
      if (rec.type === "pdf") {
        try {
          const p = await pdfToPages(await rec.blob.arrayBuffer());
          pages = p.pages;
          if (p.total > MAX_PDF_PAGES) notes.push(`Only the first ${MAX_PDF_PAGES} of ${p.total} pages were read.`);
        } catch (e) {
          result = { light: "red", problems: ["This PDF could not be opened on this device. Try saving the page as a PNG or JPEG image."], warnings: [], notes: [String(e?.message || e)] };
        }
      } else {
        pages = [await imageToPage(rec.blob)];
      }
      if (!result) { const r = await readPages({ ai, fileName: rec.name, pages }); result = { ...r, notes: [...notes, ...(r.notes || [])] }; }
    }
  } catch (e) {
    result = { light: "red", problems: ["Something went wrong while reading this file."], warnings: [], notes: [String(e?.message || e)] };
  }
  Object.assign(rec, { status: result.light, kind: result.kind || rec.kind || null, data: result.data || null,
    problems: result.problems || [], warnings: result.warnings || [], notes: result.notes || [], source: result.source || null });
  await save(rec); changed();
  return rec;
}

/**
 * Add files (from a drop or a file picker). Returns { added, skipped: [{ name, why }] }.
 */
export async function addFiles(files, ai) {
  const added = [], skipped = [];
  await recover();
  const existing = new Set((await allDocs()).map((d) => d.id));
  for (const file of files) {
    const type = fileType(file);
    if (!type) { skipped.push({ name: file.name, why: "Only JPEG, PNG, PDF and CSV files can be added." }); continue; }
    if (file.size > MAX_BYTES) { skipped.push({ name: file.name, why: "The file is larger than 15 MB." }); continue; }
    const buf = await file.arrayBuffer();
    const id = await fingerprint(buf);
    if (existing.has(id) || inProgress.has(id)) { skipped.push({ name: file.name, why: "This exact file is already added." }); continue; }
    existing.add(id); inProgress.add(id); removed.delete(id);
    const rec = { id, name: file.name, type, size: file.size, addedAt: new Date().toISOString(),
      blob: new Blob([buf], { type: file.type || (type === "csv" ? "text/csv" : "") }), status: "reading" };
    await putDoc(rec);
    logEvent(`Saved ${file.name} on this device (fingerprint ${id.slice(0, 8)}…)`, "device");
    added.push(rec);
  }
  changed();
  for (const rec of added) { try { await readRecord(rec, ai); } finally { inProgress.delete(rec.id); } }
  return { added, skipped };
}

/** Read again every document that was waiting for private AI (called when the model becomes ready). */
let readingWaiting = null;
export function readWaiting(ai) {
  if (readingWaiting) return readingWaiting; // already running: don't read twice
  readingWaiting = (async () => {
    const waiting = (await allDocs()).filter((d) => d.status === "waiting" && !removed.has(d.id));
    for (const rec of waiting) await readRecord(rec, ai);
    return waiting.length;
  })().finally(() => { readingWaiting = null; });
  return readingWaiting;
}
export async function rereadDoc(id, ai) {
  const rec = (await allDocs()).find((d) => d.id === id);
  if (rec) await readRecord(rec, ai);
}
export async function removeDoc(id) {
  removed.add(id);
  await deleteDoc(id);
  logEvent("Removed a document from this device", "note");
  changed();
}
