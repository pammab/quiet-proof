// Ana's fictional sample files (web/data/demo, listed in manifest.json) for people trying Quiet Proof without their own
// documents. They are added exactly like files you drop in: read on this device, nothing is uploaded.
import { registerSampleWords } from "./portfolio/ocr.js";
import { fingerprint } from "./intake/intake.js";

const base = new URL("data/demo/", import.meta.url);
const TYPES = { csv: "text/csv", png: "image/png", pdf: "application/pdf" };
let manifest = null;
async function list() {
  manifest ||= await (await fetch(new URL("manifest.json", base))).json();
  return manifest;
}
async function file(name) {
  const res = await fetch(new URL(name, base));
  if (!res.ok) throw new Error(`could not load ${name}`);
  return new File([await res.blob()], name, { type: TYPES[name.split(".").pop()] || "application/octet-stream" });
}

/** Statements and invoices (12 statements, 18 invoices). */
export async function demoDocuments() {
  return Promise.all((await list()).documents.map((d) => file(d.file)));
}

/** Work screenshots. Their word boxes ship with them (they were drawn by the generator), so no OCR is needed. */
export async function demoWork() {
  return Promise.all((await list()).work.map(async (w) => {
    const f = await file(w.file);
    const words = await (await fetch(new URL(w.words, base))).json();
    registerSampleWords(await fingerprint(await f.arrayBuffer()), words);
    return f;
  }));
}
