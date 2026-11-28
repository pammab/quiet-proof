// Documents panel (inside the Passport tab): add files, see each document's traffic light and what was read.
import { esc, money, badge, mark, deviceBadge, icon } from "../ui.js";
import { t, th, msg } from "../i18n/i18n.js";
import { twinOf } from "../intake/messages.js";
import { addFiles, listDocs, onDocsChange, removeDoc, rereadDoc, readWaiting } from "../intake/intake.js";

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
      <div class="doc-name"><b>${esc(d.name)}</b> <span class="doc-label">${esc(label)}</span> ${where(d)}</div>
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

export function mount(root, ctx) {
  root.innerHTML = `
    <div class="card wide">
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
      <ul class="docs" id="docs"></ul>
      <p class="small muted legend"><span>${mark("ok").replace("mark ", "mark sm ")} ${th("read, no problems found")}</span><span>${mark("warn").replace("mark ", "mark sm ")} ${th("check this")}</span><span>${mark("bad").replace("mark ", "mark sm ")} ${th("could not read or not used")}</span><span>${mark("pause").replace("mark ", "mark sm ")} ${th("waiting for private AI")}</span></p>
      <p class="sr-only" id="docs-status" role="status" aria-live="polite"></p>
    </div>`;
  const input = root.querySelector("#file");
  const drop = root.querySelector("#drop");
  const add = async (files) => {
    const { skipped } = await addFiles([...files], ctx.ai);
    root.querySelector("#skipped").innerHTML = skipped.map((s) => `<p class="state-msg warn small">${esc(s.name)}: ${esc(msg(s.why, twinOf(s.why)))}</p>`).join("");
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
  let focusAfter = null;
  const last = new Map(); // id → status, to announce changes only
  const paint = async () => {
    if (!list.isConnected) return unsub();
    const docs = await listDocs();
    const said = docs.filter((d) => last.has(d.id) ? last.get(d.id) !== d.status : d.status !== "reading")
      .filter((d) => d.status !== "reading").map((d) => `${d.name}: ${(lights()[d.status] || lights().reading)[1]}.`);
    docs.forEach((d) => last.set(d.id, d.status));
    if (said.length) root.querySelector("#docs-status").textContent = said.join(" ");
    root.querySelector("#docs-card").hidden = !docs.length;
    root.querySelector("#docs-count").textContent = docs.length ? `(${docs.length})` : "";
    list.innerHTML = docs.map((d) => row(d, ctx)).join("");
    if (focusAfter) { root.querySelector(focusAfter)?.focus(); if (!docs.find((d) => d.status === "reading")) focusAfter = null; }
    ctx.onDocs?.(docs);
  };
  const unsub = onDocsChange(paint);
  paint();
  return { add, readWaiting: () => readWaiting(ctx.ai), refresh: paint };
}
