// Documents panel (Work → Documents): add files, find a document, see each document's traffic light and what was read.
// The list of documents lives at app level (startDocs, started once by the app shell), so documents keep being read and
// checked whichever page is open; the panel and the Passport page only read it.
import { esc, money, badge, mark, deviceBadge, icon } from "../ui.js";
import { t, th, msg } from "../i18n/i18n.js";
import { twinOf } from "../intake/messages.js";
import { addFiles, listDocs, onDocsChange, removeDoc, rereadDoc, readWaiting } from "../intake/intake.js";
import { skippedNotice } from "./notice.js";

// Labels are read at paint time, in the current language. Problems, warnings and notes written by the intake code are
// matched to their sentence (intake/messages.js twinOf) at paint time, also for documents stored earlier; technical
// details and anything else that matches no sentence keep their English.
const lights = () => ({
  green: ["ok", t("Read, no problems found")],
  yellow: ["warn", t("Check this")],
  red: ["bad", t("Could not read")],
  waiting: ["pause", t("Waiting for private AI")],
  reading: ["wait", t("Reading on this device…")],
});

function summary(d) {
  const x = d.data;
  if (!x) return "";
  const cur = x.currency || "USD";
  if (d.kind === "invoice") return `${th("Invoice {number}", { number: x.number || "" })} · ${esc(x.client || t("client unknown"))} · ${esc(x.date)} · <b>${money(x.total, cur)}</b>`;
  if (d.kind === "receipt") return `${th("Expense receipt")} · ${esc(x.merchant || t("merchant unknown"))} · ${esc(x.date)} · <b>${money(x.total, cur)}</b>`;
  if (d.kind === "statement") {
    const sum = (dir) => x.lines.filter((l) => l.direction === dir).reduce((a, l) => a + l.amount, 0);
    return `${th("Statement")} · ${th("{from} to {to}", { from: x.period.from, to: x.period.to })} · ${x.lines.length === 1 ? th("1 line") : th("{n} lines", { n: x.lines.length })} · ${th("in")} <b>${money(sum("credit"), cur)}</b> · ${th("out")} <b>${money(sum("debit"), cur)}</b>`;
  }
  return "";
}

function where(d) {
  if (d.source === "made") return deviceBadge(t("Made on your device"), t("Made in Quiet Proof on this device; nothing was sent"));
  if (d.source === "CODE") return deviceBadge(t("On your device (no AI)"), t("Read by code on this device; no AI needed"));
  if (d.source) return badge(d.source);
  return "";
}

function row(d, ctx) {
  const L = lights();
  let [icon, label] = L[d.status] || L.reading;
  if (d.source === "made") label = t("Made in Quiet Proof (self-issued)");
  if (d.status === "red" && d.kind === "other") label = t("Not a financial document");
  else if (d.status === "red" && d.data) label = t("Read, but the check failed");
  const shown = (list) => (list || []).map((m) => msg(m, twinOf(m)));
  const msgs = d.status === "waiting" ? [] : [...shown(d.problems), ...shown(d.warnings)];
  const notes = shown(d.notes);
  return `<li class="doc ${esc(d.status)}" data-id="${esc(d.id)}">
    <div class="doc-light">${mark(icon, label)}</div>
    <div class="doc-main">
      <div class="doc-name"><b>${esc(d.name)}</b> <span class="doc-label">${esc(label)}</span> ${where(d)}${(d.data?.lines || []).some((l) => l?.repaired) ? ` <span class="chip-repaired small">${th("Direction corrected by code")}</span>` : ""}</div>
      <div class="doc-sum">${summary(d) || (d.status === "waiting" ? (ctx.device.state === "unavailable"
        ? `${th("Saved on this device only. Private AI is not available here, so it is not read yet.")} <a href="#model">${th("What can I do?")}</a>`
        : `${th("Saved on this device only.")} <a href="#model">${th("Set up private AI to read it.")}</a>`) : "")}</div>
      ${msgs.length ? `<ul class="doc-msgs">${msgs.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
      ${notes.length ? `<details class="small"><summary>${th("Notes")}</summary><ul class="doc-msgs">${notes.map((m) => `<li>${esc(m)}</li>`).join("")}</ul></details>` : ""}
      ${d.source === "made" ? "" : `<div class="doc-fp small muted" title="${esc(t("SHA-256 fingerprint of the file"))}">${th("Fingerprint {fp}…", { fp: d.id.slice(0, 12) })}</div>`}
    </div>
    <div class="doc-actions">
      ${["red", "yellow"].includes(d.status) && d.type !== "csv" ? `<button class="btn ghost small-btn" data-act="reread" aria-label="${esc(t("Read {name} again", { name: d.name }))}">${th("Read again")}</button>` : ""}
      <button class="btn ghost small-btn" data-act="remove" aria-label="${esc(t("Remove {name}", { name: d.name }))}">${th("Remove")}</button>
    </div>
  </li>`;
}

// ---------- app-level list of documents ----------
let docsNow = [], started = false, seq = 0, loaded = false;
const subs = new Set();
/** The documents as last read from this device's store (newest list). */
export const docsList = () => docsNow;
/** True once the list was read from the store at least once (before that, an empty list means "not known yet"). */
export const docsReady = () => loaded;
/** Called with the full list whenever documents are added, read, changed or removed. Returns an unsubscribe function. */
export const onDocList = (fn) => (subs.add(fn), () => subs.delete(fn));
/** Start once (app shell): follows the store, keeps ctx.docs current and reads waiting documents when private AI is ready. */
export function startDocs(ctx) {
  if (started) return;
  started = true;
  const run = async () => {
    const mine = ++seq;
    let docs;
    try { docs = await listDocs(); } catch { return; } // locked or storage blocked: keep the last list
    if (mine !== seq) return; // a newer read is on its way
    docsNow = docs; ctx.docs = docs; loaded = true;
    subs.forEach((fn) => { try { fn(docs); } catch (e) { console.warn(e); } });
  };
  onDocsChange(run);
  run();
}
/** Read the documents saved while private AI was not ready (the shell calls this when it becomes ready). */
export const readWaitingDocs = (ctx) => readWaiting(ctx.ai);
/** Add files from anywhere (the Passport page's sample button): same intake as the panel. */
export const addDocuments = (files, ctx) => addFiles([...files], ctx.ai);

// ---------- finding a document (code only, on this device) ----------
const KINDS = ["statement", "invoice", "receipt", "other"];
const kindOf = (d) => (KINDS.slice(0, 3).includes(d.kind) ? d.kind : "other");
/** Words a person may look for: name, client, merchant, invoice number, and the text read from it. */
export function docText(d) {
  const x = d.data || {};
  return [d.name, x.client, x.merchant, x.number, x.date, x.period?.from, x.period?.to, ...(x.lines || []).map((l) => l.description),
    ...(d.problems || []), ...(d.warnings || []), ...(d.notes || [])].filter(Boolean).join(" ").toLowerCase();
}
const docDates = (d) => { const x = d.data || {}; return x.period ? [x.period.from, x.period.to] : x.date ? [x.date, x.date] : null; };
const docAmounts = (d) => { const x = d.data || {}; return typeof x.total === "number" ? [x.total] : (x.lines || []).map((l) => l.amount); };
/** f: { q, kind, status, from, to, min, max } — each empty value matches everything. */
export function filterDocs(docs, f = {}) {
  const q = String(f.q || "").trim().toLowerCase(), words = q ? q.split(/\s+/) : [];
  const min = f.min === "" || f.min == null ? null : Number(f.min), max = f.max === "" || f.max == null ? null : Number(f.max);
  return docs.filter((d) => {
    if (f.kind && f.kind !== "all" && kindOf(d) !== f.kind) return false;
    if (f.status === "look" && !["yellow", "red", "waiting"].includes(d.status)) return false;
    if (f.status === "read" && d.status !== "green") return false;
    if (words.length) { const hay = docText(d); if (!words.every((w) => hay.includes(w))) return false; }
    if (f.from || f.to) {
      const r = docDates(d); if (!r) return false;
      if (f.from && r[1] < f.from) return false;
      if (f.to && r[0] > f.to) return false;
    }
    if (min != null || max != null) {
      const a = docAmounts(d).filter((n) => typeof n === "number");
      if (!a.some((n) => (min == null || n >= min) && (max == null || n <= max))) return false;
    }
    return true;
  });
}
const newestFirst = (docs) => [...docs].sort((a, b) => String(b.addedAt || "").localeCompare(String(a.addedAt || "")));
export const SHOW_FIRST = 5;

export function mount(root, ctx) {
  root.innerHTML = `
    <div class="card wide" id="add-card">
      <h2>${th("Add documents")}</h2>
      <label class="drop" id="drop" tabindex="0" role="button" aria-describedby="drop-hint">
        <input type="file" id="file" multiple accept=".jpg,.jpeg,.png,.pdf,.csv,image/jpeg,image/png,application/pdf,text/csv" hidden>
        <span class="drop-ic">${icon("upload")}</span>
        <span class="drop-big">${th("Drop bank statements, invoices or receipts here")}</span>
        <span class="small muted" id="drop-hint">${th("or __choose files__ · JPEG, PNG, PDF or CSV · read on this device, nothing is uploaded").replace("<i>", "<u>").replace("</i>", "</u>")}</span>
      </label>
      <p class="small muted demo-row">${th("No documents at hand?")} <button class="btn ghost small-btn" id="demo-docs">${th("Try Ana's sample documents")}</button>
        <span>${th("12 months of statements and 18 invoices, all fictional.")}</span></p>
      <p class="small muted demo-row">${th("Paper invoice or receipt?")} <button class="btn ghost small-btn" id="phone-add">${icon("phone")}${th("Take a photo with your phone…")}</button>
        <span>${th("Locked on your phone, unlocked and read here.")}</span></p>
      <div id="skipped" aria-live="polite"></div>
    </div>
    <div class="card wide" id="docs-card">
      <h2>${th("Your documents")} <span class="small muted" id="docs-count"></span></h2>
      <p class="small muted docs-nolimit">${th("No limit on the number of documents.")}</p>
      <div class="flt" role="search" aria-label="${esc(t("Find a document"))}">
        <label class="flt-q">${icon("search")}<span class="sr-only">${th("Search documents")}</span>
          <input type="search" id="docs-q" autocomplete="off" placeholder="${esc(t("Search name, client, merchant, invoice number or text"))}"></label>
        <label class="flt-sel"><span class="sr-only">${th("Type")}</span><select id="docs-kind">
          <option value="all">${th("All types")}</option><option value="statement">${th("Statements")}</option><option value="invoice">${th("Invoices")}</option>
          <option value="receipt">${th("Receipts")}</option><option value="other">${th("Other")}</option></select></label>
        <label class="flt-sel"><span class="sr-only">${th("Status")}</span><select id="docs-st">
          <option value="all">${th("Any status")}</option><option value="look">${th("Needs a look")}</option><option value="read">${th("Read")}</option></select></label>
        <details class="flt-more" id="docs-more"><summary>${th("More filters")}</summary>
          <div class="flt-range">
            <label>${th("From")} <input type="date" id="docs-from"></label><label>${th("To")} <input type="date" id="docs-to"></label>
            <label>${th("Min amount")} <input type="number" id="docs-min" inputmode="decimal" min="0" step="any"></label><label>${th("Max amount")} <input type="number" id="docs-max" inputmode="decimal" min="0" step="any"></label>
          </div></details>
      </div>
      <p class="small muted flt-count" id="docs-shown"></p>
      <p class="sr-only" id="flt-live" aria-live="polite"></p>
      <ul class="docs" id="docs"></ul>
      <div class="btn-row flt-toggle"><button class="btn ghost small-btn" id="docs-all" type="button" hidden aria-controls="docs"></button>
        <button class="btn ghost small-btn" id="docs-clear" type="button" hidden>${th("Clear filters")}</button></div>
      <p class="small muted legend"><span>${mark("ok").replace("mark ", "mark sm ")} ${th("read, no problems found")}</span><span>${mark("warn").replace("mark ", "mark sm ")} ${th("check this")}</span><span>${mark("bad").replace("mark ", "mark sm ")} ${th("could not read or not used")}</span><span>${mark("pause").replace("mark ", "mark sm ")} ${th("waiting for private AI")}</span></p>
      <p class="sr-only" id="docs-status" role="status" aria-live="polite"></p>
    </div>`;
  const input = root.querySelector("#file");
  const drop = root.querySelector("#drop");
  const DUP = "This exact file is already added.";
  const add = async (files) => {
    const { skipped } = await addFiles([...files], ctx.ai);
    // One compact line for every skipped file (adding the sample twice used to stack one block per file).
    const box = root.querySelector("#skipped");
    if (box) box.innerHTML = skippedNotice(skipped.map((s) => ({ name: s.name, why: s.why === DUP ? t("already added") : msg(s.why, twinOf(s.why)) })), { dupWhy: t("already added") });
    return { skipped };
  };
  input.onchange = () => { add(input.files); input.value = ""; };
  root.querySelector("#demo-docs").onclick = async (e) => {
    e.target.disabled = true;
    try { const { demoDocuments } = await import("../demo.js"); await add(await demoDocuments()); }
    catch { root.querySelector("#skipped").innerHTML = `<p class="state-msg warn small">${th("The sample files could not be loaded.")}</p>`; }
    finally { e.target.disabled = false; }
  };
  root.querySelector("#phone-add").onclick = async () => {
    const { openPhoneCapture } = await import("./phone-capture.js");
    root._phone = await openPhoneCapture(add);
  };
  drop.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } };
  ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => add(e.dataTransfer.files));

  const list = root.querySelector("#docs");
  list.onclick = async (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const li = b.closest("li.doc"), id = li.dataset.id;
    if (b.dataset.act === "remove") {
      const nextId = (li.nextElementSibling || li.previousElementSibling)?.dataset.id;
      focusAfter = nextId ? `li.doc[data-id="${nextId}"] button[data-act="remove"]` : "#drop";
      await removeDoc(id);
    } else {
      focusAfter = `li.doc[data-id="${id}"] button`;
      await rereadDoc(id, ctx.ai);
    }
  };
  let focusAfter = null, showAll = false, all = docsList();
  const last = new Map(); // id → status, to announce changes only
  const val = (id) => root.querySelector(id)?.value || "";
  const filters = () => ({ q: val("#docs-q"), kind: val("#docs-kind"), status: val("#docs-st"), from: val("#docs-from"), to: val("#docs-to"), min: val("#docs-min"), max: val("#docs-max") });
  const filtering = (f) => !!(f.q.trim() || f.kind !== "all" || f.status !== "all" || f.from || f.to || f.min || f.max);
  const paintList = () => {
    const f = filters(), found = newestFirst(filterDocs(all, f));
    const shown = showAll ? found : found.slice(0, SHOW_FIRST);
    list.innerHTML = shown.map((d) => row(d, ctx)).join("")
      || `<li class="docs-none small muted">${th("No document matches these filters.")}</li>`;
    const more = root.querySelector("#docs-all");
    more.hidden = found.length <= SHOW_FIRST;
    more.textContent = showAll ? t("Show less") : t("Show all ({n})", { n: found.length });
    more.setAttribute("aria-expanded", String(showAll));
    root.querySelector("#docs-clear").hidden = !filtering(f);
    root.querySelector("#docs-shown").textContent = filtering(f)
      ? t("{n} of {all} documents match.", { n: found.length, all: all.length })
      : shown.length < all.length ? t("The {n} most recent are shown.", { n: shown.length }) : "";
    // The page's one polite live region for filter results (documents and payments): only while filtering.
    const live = document.getElementById("flt-live");
    if (live && filtering(f) && live.textContent !== root.querySelector("#docs-shown").textContent) live.textContent = root.querySelector("#docs-shown").textContent;
  };
  const paint = (docs) => {
    if (!list.isConnected) return unsub();
    all = docs;
    const said = docs.filter((d) => last.has(d.id) ? last.get(d.id) !== d.status : d.status !== "reading")
      .filter((d) => d.status !== "reading").map((d) => `${d.name}: ${(lights()[d.status] || lights().reading)[1]}.`);
    docs.forEach((d) => last.set(d.id, d.status));
    if (said.length) root.querySelector("#docs-status").textContent = said.join(" ");
    root.querySelector("#docs-card").hidden = !docs.length;
    root.querySelector("#docs-count").textContent = docs.length ? `(${docs.length})` : "";
    paintList();
    if (focusAfter) { root.querySelector(focusAfter)?.focus(); if (!docs.find((d) => d.status === "reading")) focusAfter = null; }
  };
  const card = root.querySelector("#docs-card");
  card.addEventListener("input", (e) => { if (e.target.closest(".flt")) paintList(); });
  card.addEventListener("change", (e) => { if (e.target.closest(".flt")) paintList(); });
  root.querySelector("#docs-all").onclick = () => { showAll = !showAll; paintList(); };
  root.querySelector("#docs-clear").onclick = () => {
    for (const id of ["#docs-q", "#docs-from", "#docs-to", "#docs-min", "#docs-max"]) root.querySelector(id).value = "";
    root.querySelector("#docs-kind").value = "all"; root.querySelector("#docs-st").value = "all";
    paintList(); root.querySelector("#docs-q").focus();
  };
  const unsub = onDocList(paint);
  paint(all);
  return { add, readWaiting: () => readWaiting(ctx.ai), refresh: () => paint(docsList()), filterDocs };
}
