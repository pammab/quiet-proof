// Finds words and their boxes in a work sample, on this device.
// - PDF: the text layer from the local pdf.js copy (exact, offline).
// - Images: Tesseract.js (open-source OCR, Apache-2.0) running in a browser worker. Its code and English model are fetched
//   once from a public CDN; the picture itself is never uploaded. If that download is blocked or offline, the user marks
//   areas by hand with the brush.
import { splitRun } from "./detect.js";

export const MAX_SIDE = 2000; // working size for pictures (keeps memory and OCR time reasonable)
const TESSERACT_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";

// Word lists that ship with fictional sample pictures (the generated test sample and Ana's demo work): no OCR is needed
// for those, in any mode. The UI labels them "Sample word list".
const sampleWords = new Map();
export const registerSampleWords = (fingerprint, words) => sampleWords.set(fingerprint, words);

/** Picture → canvas at working size. */
export async function imageCanvas(blob) {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

let tess = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (tess) return tess;
  tess = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = TESSERACT_URL; s.async = true; s.crossOrigin = "anonymous";
    const timer = setTimeout(() => reject(new Error("timed out")), 20000);
    s.onload = () => { clearTimeout(timer); window.Tesseract ? resolve(window.Tesseract) : reject(new Error("not loaded")); };
    s.onerror = () => { clearTimeout(timer); reject(new Error("blocked or offline")); };
    document.head.append(s);
  }).catch((e) => { tess = null; throw e; });
  return tess;
}

let workerP = null; // one shared worker (created once, even if two pictures are added at the same time)
const within = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} timed out`)), ms))]);

/**
 * Words in a picture: { ok, words: [{text, x, y, w, h}], by } or { ok: false, reason }.
 * Every word with text is kept (even when OCR is unsure), so a faintly read email can still be found and offered.
 * `fingerprint` lets generated sample pictures skip OCR.
 */
export async function imageWords(canvas, { fingerprint } = {}) {
  if (sampleWords.has(fingerprint)) return { ok: true, words: sampleWords.get(fingerprint), by: "sample" };
  try {
    const T = await loadTesseract();
    workerP ||= within(T.createWorker("eng"), 90000, "starting the word finder");
    const worker = await workerP;
    const { data } = await within(worker.recognize(canvas), 120000, "finding words");
    const raw = data.words?.length ? data.words
      : (data.blocks || []).flatMap((b) => b.paragraphs || []).flatMap((p) => p.lines || []).flatMap((l) => l.words || []);
    const words = raw.filter((w) => w.text?.trim() && w.bbox)
      .map((w) => ({ text: w.text.trim(), x: w.bbox.x0, y: w.bbox.y0, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0 }));
    return { ok: true, words, by: "ocr" };
  } catch (e) {
    const stuck = workerP;
    workerP = null;
    stuck?.then((w) => w.terminate()).catch(() => {}); // stop a worker that timed out
    return { ok: false, reason: `The word finder could not load (${e.message || "offline"}). Hide private areas with the brush or with "Add a box".` };
  }
}

let pdfjs = null;
async function loadPdfjs() {
  if (pdfjs) return pdfjs;
  const base = new URL("../vendor/pdfjs/", import.meta.url);
  pdfjs = await import(new URL("pdf.min.mjs", base).href);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", base).href;
  return pdfjs;
}

/** First page of a PDF → { canvas, words } (words from the text layer, in canvas pixels). */
export async function pdfPage(blob) {
  const lib = await loadPdfjs();
  const task = lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(3, MAX_SIDE / Math.max(base.width, base.height)) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
    const g = canvas.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: g, viewport }).promise;
    const text = await page.getTextContent();
    // Measure words in the run's own font family, so boxes follow wide and narrow letters.
    const m = document.createElement("canvas").getContext("2d");
    const words = text.items.flatMap((it) => {
      if (!it.str) return [];
      const t = lib.Util.transform(viewport.transform, it.transform);
      const size = Math.hypot(t[2], t[3]);
      const family = text.styles?.[it.fontName]?.fontFamily || "sans-serif";
      m.font = `${Math.max(1, Math.round(size))}px ${family}`;
      // Box from above the capitals to below the descenders (baseline is t[5]).
      return splitRun({ str: it.str, x: t[4], y: t[5] - size * 0.95, w: it.width * viewport.scale, h: size * 1.25 }, (s) => m.measureText(s).width);
    });
    return { canvas, words };
  } finally { task.destroy(); }
}
