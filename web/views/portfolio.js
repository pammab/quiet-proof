// Portfolio tab: confidential work samples. Words are found and covered on this device; only the hidden version is
// exported. A piece can be linked to a client confirmation (payment and work confirmed through a link sent to the client).
import { esc, icon, badge, deviceBadge, mark, money, snackbar } from "../ui.js";
import { redaction } from "../illustrations.js";
import { addPieces, findNames, findWaiting } from "../portfolio/pieces.js";
import { allPieces, getPiece, putPiece, deletePiece, onPiecesChange } from "../portfolio/store.js";
import { drawRedacted, redactedPng } from "../portfolio/render.js";
import { KIND_LABEL, coveredWords, scrubText } from "../portfolio/detect.js";
import { getSettings } from "../settings.js";
import { redactedText, caseStudyPayload, INSTRUCTIONS } from "../cloud/payloads.js";
import { cloudWrite } from "../cloud/receipt.js";
import { logEvent } from "../privacy-log.js";
import { skippedNotice } from "./notice.js";
import { t as tr, th, currentLang, monthName } from "../i18n/i18n.js";

export const title = "Confidential portfolio";
export const lead = "Show your work without breaking an NDA. Client names, emails and amounts are hidden on this device before you share anything.";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (ym) => (/^\d{4}-\d{2}$/.test(ym || "") ? (currentLang() === "en" ? `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}` : monthName(ym, "short")) : "");
const confirmed = () => (getSettings().confirmRequests || []).filter((r) => r.status === "confirmed");
const BRUSH = { small: 1.2, medium: 2.4, large: 4.5 }; // % of the longer side
// The finding kinds of portfolio/detect.js (KIND_LABEL), in the app's language.
const kindLabel = (k) => ({ email: tr("Email"), link: tr("Website"), phone: tr("Phone number"), amount: tr("Amount"), number: tr("Reference number"), name: tr("Name (private AI)"), manual: tr("Added by you") }[k] || KIND_LABEL[k]);
const sizeLabel = (k) => ({ small: tr("Small"), medium: tr("Medium"), large: tr("Large") }[k] || k);
const images = new Map(); // piece id → ImageBitmap of the working copy (this tab only)
async function bitmap(p) {
  if (!images.has(p.id)) images.set(p.id, await createImageBitmap(p.blob));
  return images.get(p.id);
}

export function onDevice(root, ctx) {
  if (ctx.device.state === "ready") findWaiting(ctx.ai);
}

export function render(root, ctx) {
  root.innerHTML = `
    <div class="grid">
      <div class="card wide">
        <h2>${th("Add a work sample")}</h2>
        <label class="drop" id="pf-drop" tabindex="0" role="button" aria-describedby="pf-hint">
          <input type="file" id="pf-file" multiple accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" hidden>
          <span class="drop-ic">${icon("portfolio")}</span>
          <span class="drop-big">${th("Drop a screenshot or PDF of your work")}</span>
          <span class="small muted" id="pf-hint">${th("or __choose files__ · JPEG, PNG or PDF (first page) · hidden on this device; the original is never uploaded").replace(/<i>(.*?)<\/i>/, "<u>$1</u>")}</span>
        </label>
        <p class="small muted demo-row">${th("No work at hand?")} <button class="btn ghost small-btn" id="pf-demo">${th("Try Ana's sample work")}</button>
          <span>${th("Two fictional client screenshots.")}</span></p>
        <div id="pf-msg" aria-live="polite"></div>
      </div>
      <div class="card wide empty" id="pf-empty">
        ${redaction()}
        <h2>${th("No work samples yet")}</h2>
        <p>${th("Add a screenshot of your work. Confidential words are found and covered on this device; the original never leaves it.")}</p>
        <div class="btn-row" style="justify-content:center"><button class="btn" id="pf-start-demo">${icon("portfolio")}${th("See it with {name}'s sample work", { name: (ctx.demoProfile || ctx.profile).first })}</button></div>
        <p class="small muted">${th("Two fictional client screenshots.")}</p>
      </div>
      <div class="wide-slot" id="pf-editor-slot"></div>
      <div class="wide-slot" id="pf-gallery-slot"></div>
    </div>`;
  const input = root.querySelector("#pf-file"), drop = root.querySelector("#pf-drop");
  let selected = null;
  const add = async (files) => {
    root.querySelector("#pf-msg").innerHTML = `<p class="small muted">${mark("wait").replace("mark ", "mark sm ")} ${th("Looking for words on this device…")}</p>`;
    const { added, skipped } = await addPieces([...files], ctx.ai);
    if (added.length) selected = added.at(-1);
    // One compact line for all skipped files, with the list under "Details".
    const DUP = "This file is already in your portfolio.";
    root.querySelector("#pf-msg").innerHTML = skippedNotice(skipped.map((s) => ({ name: s.name, why: s.why === DUP ? tr("already added") : s.why })), { dupWhy: tr("already added") });
    await paint();
    if (added.length) root.querySelector("#pf-editor")?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  input.onchange = () => { add(input.files); input.value = ""; };
  root.querySelector("#pf-start-demo").onclick = async (e) => {
    const b = e.currentTarget;
    if (b.disabled) return;
    b.disabled = true; const label = b.innerHTML; b.innerHTML = `${icon("hourglass")}${th("Loading the sample work…")}`;
    try {
      const { demoWork } = await import("../demo.js");
      const files = await demoWork();
      await add(files);
      const first = (await allPieces()).find((p) => p.name === files[0].name); // open the brand guidelines first
      if (first && selected !== first.id) { selected = first.id; editorFor = null; await paint(); }
      const ed = root.querySelector("#pf-editor");
      ed?.scrollIntoView({ behavior: "smooth", block: "start" });
      const h = ed?.querySelector("h2"); h?.setAttribute("tabindex", "-1"); h?.focus({ preventScroll: true });
      snackbar(tr("Sample work added. Confidential words are already hidden; check them, then download the hidden version."));
    } catch { root.querySelector("#pf-msg").innerHTML = `<p class="state-msg warn small">${th("The sample pictures could not be loaded.")}</p>`; }
    finally { b.disabled = false; b.innerHTML = label; } // ready again if the samples are removed later
  };
  root.querySelector("#pf-demo").onclick = async (e) => {
    e.target.disabled = true;
    try { const { demoWork } = await import("../demo.js"); await add(await demoWork()); }
    catch { root.querySelector("#pf-msg").innerHTML = `<p class="state-msg warn small">${th("The sample pictures could not be loaded.")}</p>`; }
    finally { e.target.disabled = false; }
  };
  drop.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } };
  ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => add(e.dataTransfer.files));

  const ui = { tool: "hide", size: "medium", compare: 0, box: null };
  let csDirty = false; // the user edited the case-study text by hand
  let pendingFocus = null; // selector to focus after the next repaint (buttons are rebuilt)
  let cur = null; // the selected piece as last painted (lets the brush start without waiting for storage)
  let editorFor = null; // id the editor DOM was built for (rebuilt only when the selection changes)

  async function paint() {
    if (!root.isConnected) return unsub();
    const pieces = await allPieces();
    root.querySelector("#pf-empty").hidden = pieces.length > 0;
    if (!pieces.find((p) => p.id === selected)) selected = pieces.at(-1)?.id || null;
    await paintGallery(pieces);
    const p = pieces.find((x) => x.id === selected);
    cur = p || null;
    if (!p) { root.querySelector("#pf-editor-slot").innerHTML = ""; editorFor = null; return; }
    if (editorFor !== p.id) buildEditor(p); else refreshEditor(p);
  }

  async function paintGallery(pieces) {
    const slot = root.querySelector("#pf-gallery-slot");
    if (pieces.length < 2) { slot.innerHTML = ""; return; }
    slot.innerHTML = `<div class="card wide"><h2>${th("Your work samples")} <span class="small muted">(${pieces.length})</span></h2>
      <ul class="pf-gallery">${pieces.map((p) => `<li><button class="pf-thumb" data-pick="${esc(p.id)}" aria-pressed="${p.id === selected}">
        <canvas data-thumb="${esc(p.id)}" aria-hidden="true"></canvas>
        <span class="pf-thumb-name">${esc(p.name)}</span>
        <span class="small muted">${p.confirmId ? th("{n} hidden · linked to a confirmation", { n: p.hidden.length }) : th("{n} hidden", { n: p.hidden.length })}</span></button></li>`).join("")}</ul></div>`;
    for (const p of pieces) {
      const c = slot.querySelector(`canvas[data-thumb="${CSS.escape(p.id)}"]`);
      if (c) drawRedacted(c, await bitmap(p), p);
    }
  }

  function statusHtml(p) {
    const parts = [];
    if (!p.ocr.ok) parts.push(`<p class="state-msg warn small">${icon("warning")}<span>${esc(p.ocr.reason)}</span></p>`);
    else if (!p.words.length) parts.push(`<p class="state-msg warn small">${icon("info")}<span>${th("No words were found in this picture. Cover private areas with the brush.")}</span></p>`);
    if (p.ai === "waiting") parts.push(`<p class="state-msg warn small">${icon("info")}<span>${ctx.device.state === "unavailable"
      ? `${th("Private AI is not available here, so names were not checked. Emails, phone numbers and amounts were found by code. **Check client and people's names yourself.**")} <a href="#model">${th("What can I do?")}</a>.`
      : `${th("Names are checked when private AI is ready. Emails, phone numbers and amounts were already found by code.")} <a href="#model">${th("Set up private AI")}</a>.`}</span></p>`);
    if (p.ai === "failed") parts.push(`<p class="state-msg warn small">${icon("warning")}<span>${th("Private AI could not check every word. **Check names yourself** before sharing.")}
      <button class="btn ghost small-btn" data-act="recheck">${th("Check names again")}</button></span></p>`);
    return parts.join("");
  }

  function foundHtml(p) {
    const found = new Set(p.findings.map((f) => f.i));
    const chip = (i, label) => `<button class="chip toggle" data-word="${i}" aria-pressed="${p.hidden.includes(i)}" title="${p.hidden.includes(i) ? th("Hidden. Press to show") : th("Shown. Press to hide")}">
      ${icon(p.hidden.includes(i) ? "lock" : "eye")}<span>${esc(p.words[i].text)}</span>${label ? `<span class="chip-kind">${esc(label)}</span>` : ""}</button>`;
    const others = p.words.map((_, i) => i).filter((i) => !found.has(i));
    return `${p.findings.length ? `<div class="pf-chips" role="group" aria-label="${th("Words found as confidential")}">${p.findings.map((f) => chip(f.i, kindLabel(f.kind))).join("")}</div>`
      : `<p class="small muted">${th("No confidential words were found automatically.")}</p>`}
      ${others.length ? `<details class="pf-more"><summary>${th("Hide other words ({n})", { n: others.length })}</summary>
        <div class="pf-chips" role="group" aria-label="${th("Other words")}">${others.map((i) => chip(i, "")).join("")}</div></details>` : ""}`;
  }

  function linkHtml(p) {
    const list = confirmed();
    const linked = list.find((r) => r.id === p.confirmId);
    return `<label class="pf-link">${th("Link to a client confirmation")}
      <select id="pf-confirm"><option value="">${th("Not linked")}</option>${list.map((r) => `<option value="${esc(r.id)}" ${r.id === p.confirmId ? "selected" : ""}>${esc(r.workTitle)} · ${money(r.amount, r.currency || "USD")} · ${esc(monthLabel(r.month))}</option>`).join("")}</select></label>
      ${linked ? `<p class="pf-linked">${mark("ok").replace("mark ", "mark sm ")}<span><span class="lvl lvl-client-confirmed">${th("Client-confirmed")}</span>
        ${th("Payment and work for “{title}” were confirmed through a link you sent to the client. Quiet Proof cannot see who opened it.", { title: linked.workTitle })}</span></p>`
        : list.length ? "" : `<p class="small muted">${th("No confirmed requests yet. Ask a client on the Client confirmations page.")}</p>`}`;
  }

  function caseHtml(text, source = "IN_CLOUD") {
    return `<div class="row-head" style="margin-top:12px"><span class="small"><b>${th("Your case study")}</b></span>${badge(source)}</div>
      <label class="sr-only" for="pf-cs-result">${th("Case study text (you can edit it)")}</label>
      <textarea id="pf-cs-result" rows="7">${esc(text)}</textarea>
      <div class="btn-row"><button class="btn ghost small-btn" data-act="cs-copy">${icon("copy")}${th("Copy")}</button></div>`;
  }

  function boxesHtml(p) {
    const boxes = p.boxes || [];
    return `<div class="pf-chips" role="group" aria-label="${th("Boxes")}">${boxes.map((b, k) => `
      <button class="chip toggle" data-box="${k}" aria-pressed="${ui.box === k}" title="${th("Select, then move with the arrow keys on the picture")}">${icon("lock")}<span>${th("Box {n}", { n: k + 1 })}</span></button>
      <button class="icon-btn sm" data-box-remove="${k}" aria-label="${th("Remove box {n}", { n: k + 1 })}">${icon("close")}</button>`).join("")}
      <button class="btn ghost small-btn" data-act="addbox" id="pf-addbox">${icon("add")}${th("Add a box")}</button></div>`;
  }

  function paintBoxSel(p) {
    const sel = root.querySelector("#pf-box-sel");
    if (!sel) return;
    const b = (p.boxes || [])[ui.box];
    sel.hidden = !b;
    if (!b) return;
    Object.assign(sel.style, { left: `${(b.x / p.width) * 100}%`, top: `${(b.y / p.height) * 100}%`, width: `${(b.w / p.width) * 100}%`, height: `${(b.h / p.height) * 100}%` });
  }

  function buildEditor(p) {
    editorFor = p.id;
    csDirty = false;
    const slot = root.querySelector("#pf-editor-slot");
    slot.innerHTML = `<div class="card wide pf-editor" id="pf-editor">
      <div class="row-head"><h2>${esc(p.name)}</h2><span id="pf-where"></span></div>
      <div id="pf-status"></div>
      <div class="pf-layout">
        <div class="pf-left">
          <div class="pf-stage ${ui.tool !== "off" ? "brush" : ""}" id="pf-stage" style="aspect-ratio:${p.width} / ${p.height}" tabindex="0"
            aria-describedby="pf-stage-help" aria-label="${th("Work sample with confidential parts covered")}">
            <canvas id="pf-orig" aria-hidden="true"></canvas>
            <canvas id="pf-red" aria-hidden="true"></canvas>
            <div class="pf-split" id="pf-split" aria-hidden="true"><span>${th("Original")}</span></div>
            <div class="pf-box-sel" id="pf-box-sel" aria-hidden="true" hidden></div>
          </div>
          <p class="small muted" id="pf-stage-help">${th("Keyboard: press “Add a box”, then with the picture focused use the arrow keys to move the selected box, Shift + arrows to resize it, and hold Alt for smaller steps.")}</p>
          <label class="pf-compare small">${icon("open")}<span>${th("Compare with the original")} <span class="muted">${th("(only you see it)")}</span></span>
            <input type="range" id="pf-slider" min="0" max="100" step="1" value="${ui.compare}" aria-valuetext="${th("{pct}% original", { pct: ui.compare })}"></label>
        </div>
        <div class="pf-side">
          <fieldset class="seg" id="pf-style"><legend>${th("How to cover")}</legend>
            ${[["black", th("Black boxes")], ["blur", th("Blur")]].map(([v, l]) => `<label><input type="radio" name="pf-style" value="${v}" id="pf-style-${v}" ${p.style === v ? "checked" : ""}>${icon("check")}${l}</label>`).join("")}</fieldset>
          <p class="small muted" id="pf-style-note"></p>
          <h3 class="sub">${th("Brush")}</h3>
          <fieldset class="seg" id="pf-tool"><legend>${th("Brush")}</legend>
            ${[["hide", th("Hide area")], ["show", th("Show area")], ["off", th("Off")]].map(([v, l]) => `<label><input type="radio" name="pf-tool" value="${v}" id="pf-tool-${v}" ${ui.tool === v ? "checked" : ""}>${icon("check")}${l}</label>`).join("")}</fieldset>
          <div class="pf-brush-row small">
            <label>${th("Size")} <select id="pf-size">${Object.keys(BRUSH).map((k) => `<option value="${k}" ${ui.size === k ? "selected" : ""}>${esc(sizeLabel(k))}</option>`).join("")}</select></label>
            <button class="btn ghost small-btn" data-act="undo" id="pf-undo">${th("Undo brush")}</button>
          </div>
          <h3 class="sub">${th("Boxes")}</h3>
          <div id="pf-boxes"></div>
          <h3 class="sub">${th("Words")}</h3>
          <div id="pf-found"></div>
          <h3 class="sub">${th("Proof")}</h3>
          <div id="pf-link"></div>
          <h3 class="sub">${th("Case study")} <span class="muted" style="text-transform:none;letter-spacing:0">${th("(optional; written on this device when private AI is ready, otherwise in the cloud unless cloud AI is off in settings)")}</span></h3>
          <label class="pf-cs-label small" for="pf-cs-text">${th("Text the AI will see (words hidden in the picture are removed; edit freely)")}</label>
          <textarea id="pf-cs-text" rows="5">${esc(redactedText(p.words, coveredWords(p)))}</textarea>
          <p class="small" id="pf-cs-warn" role="status"></p>
          <div class="pf-brush-row small">
            <button class="btn ghost small-btn" data-act="cs-reset">${icon("refresh")}${th("Take text from the picture again")}</button>
          </div>
          <label class="pf-cs-label small" for="pf-cs-note">${th("Anything to add?")} <span class="muted">${th("(optional, e.g. what you did)")}</span></label>
          <input id="pf-cs-note" maxlength="300" placeholder="${th("e.g. Logo, colours and a 12-page guide in three weeks")}">
          <div class="btn-row"><button class="btn tonal" data-act="cs-write" id="pf-cs-write">${icon("doc")}${th("Write a case study…")}</button></div>
          <div id="pf-cs-out" aria-live="polite">${p.caseStudy ? caseHtml(p.caseStudy, p.caseStudySource) : ""}</div>
          <div class="btn-row">
            <button class="btn" data-act="export" id="pf-export">${icon("upload")}${th("Download hidden version (PNG)")}</button>
            <button class="btn ghost" data-act="remove">${th("Remove")}</button>
          </div>
          <p class="small muted">${th("Only the hidden version is exported, as a new picture with no file details. Look at it before you share it.")}</p>
        </div>
      </div></div>`;
    wireStage(slot);
    refreshEditor(p);
  }

  async function refreshEditor(p) {
    const ed = root.querySelector("#pf-editor");
    if (!ed) return;
    ed.querySelector("#pf-where").innerHTML = `${p.ocr.by === "sample" ? `<span class="badge none" title="${th("This fictional sample comes with its word list")}">${th("Sample word list")}</span>`
      : deviceBadge(p.ocr.by === "pdf" ? tr("Words read on your device (PDF text)") : tr("Words found on your device"), tr("Processed on this device; nothing was sent"))}
      ${p.ai === "done" ? badge("ON_DEVICE") : ""}`;
    ed.querySelector("#pf-status").innerHTML = statusHtml(p);
    const focusKey = document.activeElement?.dataset?.word;
    const moreOpen = ed.querySelector(".pf-more")?.open;
    ed.querySelector("#pf-found").innerHTML = foundHtml(p);
    if (moreOpen && ed.querySelector(".pf-more")) ed.querySelector(".pf-more").open = true;
    if (focusKey) ed.querySelector(`[data-word="${focusKey}"]`)?.focus();
    const focusBox = document.activeElement?.dataset?.box;
    ed.querySelector("#pf-boxes").innerHTML = boxesHtml(p);
    if (focusBox !== undefined) (ed.querySelector(`[data-box="${focusBox}"]`) || ed.querySelector("#pf-addbox"))?.focus();
    paintBoxSel(p);
    // Keep the case-study text in step with what the picture hides.
    const cs = ed.querySelector("#pf-cs-text");
    if (cs && !csDirty) cs.value = redactedText(p.words, coveredWords(p));
    const warn = ed.querySelector("#pf-cs-warn");
    if (warn) warn.textContent = csDirty ? tr("You edited this text. Words hidden in the picture are still removed before anything is sent.") : "";
    if (pendingFocus) { (ed.querySelector(pendingFocus) || ed.querySelector("#pf-addbox"))?.focus(); pendingFocus = null; }
    const focusLink = document.activeElement?.id === "pf-confirm";
    ed.querySelector("#pf-link").innerHTML = linkHtml(p);
    if (focusLink) ed.querySelector("#pf-confirm")?.focus();
    ed.querySelector("#pf-style-note").textContent = p.style === "blur"
      ? tr("Blur looks softer, but black boxes are safest for text.")
      : tr("Black boxes are the safest way to hide text.");
    await redraw(p);
  }

  async function redraw(p) {
    const ed = root.querySelector("#pf-editor");
    if (!ed) return;
    const img = await bitmap(p);
    const orig = ed.querySelector("#pf-orig");
    orig.width = p.width; orig.height = p.height;
    orig.getContext("2d").drawImage(img, 0, 0);
    drawRedacted(ed.querySelector("#pf-red"), img, p);
    setCompare(ui.compare);
  }

  function setCompare(v) {
    ui.compare = Number(v);
    const ed = root.querySelector("#pf-editor");
    if (!ed) return;
    // Left part shows the original, right part the hidden version.
    ed.querySelector("#pf-red").style.clipPath = `inset(0 0 0 ${ui.compare}%)`;
    const split = ed.querySelector("#pf-split");
    split.style.left = `${ui.compare}%`; split.hidden = ui.compare === 0;
    ed.querySelector("#pf-slider").setAttribute("aria-valuetext", ui.compare ? tr("{pct}% original shown", { pct: ui.compare }) : tr("Hidden version only"));
  }

  // ---------- brush on the picture ----------
  function wireStage(slot) {
    const red = slot.querySelector("#pf-red"), stage = slot.querySelector("#pf-stage");
    let drawing = null, raf = 0;
    const at = (e) => {
      const r = red.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * red.width, y: ((e.clientY - r.top) / r.height) * red.height };
    };
    const addPoint = (e) => {
      const { x, y } = at(e);
      const r = (BRUSH[ui.size] / 100) * Math.max(drawing.p.width, drawing.p.height);
      const pt = { x: Math.round(x), y: Math.round(y), r: Math.round(r), mode: ui.tool, g: drawing.g };
      drawing.added.push(pt); drawing.p.strokes.push(pt);
      if (!raf) raf = requestAnimationFrame(async () => { raf = 0; if (drawing) drawRedacted(red, await bitmap(drawing.p), drawing.p); });
    };
    red.addEventListener("pointerdown", (e) => {
      if (ui.tool === "off" || e.button !== 0 || !cur) return;
      e.preventDefault();
      try { red.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      drawing = { p: { ...cur, strokes: [...cur.strokes] }, added: [], g: Date.now() };
      addPoint(e);
    });
    const end = async () => {
      if (!drawing) return;
      const { added } = drawing; drawing = null;
      // Append to the newest stored copy, so an AI answer that arrived during the stroke is kept.
      const fresh = await getPiece(selected);
      if (fresh && added.length) await putPiece({ ...fresh, strokes: [...fresh.strokes, ...added] });
    };
    red.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      if (e.pointerType === "mouse" && !(e.buttons & 1)) return end(); // button released outside the window
      addPoint(e);
    });
    red.addEventListener("pointerup", end);
    red.addEventListener("pointercancel", end);
    red.addEventListener("lostpointercapture", end);
    slot.querySelector("#pf-slider").addEventListener("input", (e) => setCompare(e.target.value));
    // Keyboard: arrows move the selected box, Shift + arrows resize it.
    stage.addEventListener("keydown", async (e) => {
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!dir || ui.box === null || !cur?.boxes?.[ui.box]) return;
      e.preventDefault();
      const p = await getPiece(selected), b = { ...p.boxes[ui.box] };
      const step = Math.max(2, Math.round(Math.max(p.width, p.height) * (e.altKey ? 0.005 : 0.02))); // Alt = fine steps
      if (e.shiftKey) { b.w = Math.min(p.width - b.x, Math.max(step, b.w + dir[0] * step)); b.h = Math.min(p.height - b.y, Math.max(step, b.h + dir[1] * step)); }
      else { b.x = Math.min(p.width - b.w, Math.max(0, b.x + dir[0] * step)); b.y = Math.min(p.height - b.h, Math.max(0, b.y + dir[1] * step)); }
      await putPiece({ ...p, boxes: p.boxes.map((x, k) => (k === ui.box ? b : x)) });
    });
  }

  // ---------- controls ----------
  root.addEventListener("input", (e) => {
    if (e.target.id === "pf-cs-text") { csDirty = true; const w = root.querySelector("#pf-cs-warn"); if (w) w.textContent = tr("You edited this text. Words hidden in the picture are still removed before anything is sent."); }
  });
  root.addEventListener("change", async (e) => {
    const t = e.target;
    if (t.id === "pf-cs-result") { const p0 = await getPiece(selected); if (p0) await putPiece({ ...p0, caseStudy: t.value }); return; }
    if (t.name === "pf-tool") { ui.tool = t.value; root.querySelector("#pf-stage")?.classList.toggle("brush", ui.tool !== "off"); return; }
    if (t.id === "pf-size") { ui.size = t.value; return; }
    const p = await getPiece(selected);
    if (!p) return;
    if (t.name === "pf-style") await putPiece({ ...p, style: t.value });
    if (t.id === "pf-confirm") {
      await putPiece({ ...p, confirmId: t.value || null });
      if (t.value) logEvent("Linked a work sample to a client confirmation", "note");
    }
  });
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || !root.contains(b)) return;
    if (b.dataset.pick) { selected = b.dataset.pick; editorFor = null; ui.box = null; await paint(); root.querySelector("#pf-editor")?.scrollIntoView({ block: "start" }); return; }
    const p = await getPiece(selected);
    if (!p) return;
    if (b.dataset.word !== undefined) {
      const i = Number(b.dataset.word);
      const hidden = p.hidden.includes(i) ? p.hidden.filter((x) => x !== i) : [...p.hidden, i];
      await putPiece({ ...p, hidden });
    } else if (b.dataset.box !== undefined) {
      ui.box = ui.box === Number(b.dataset.box) ? null : Number(b.dataset.box);
      refreshEditor(p);
    } else if (b.dataset.boxRemove !== undefined) {
      const k = Number(b.dataset.boxRemove);
      ui.box = null;
      pendingFocus = "#pf-addbox";
      await putPiece({ ...p, boxes: p.boxes.filter((_, j) => j !== k) });
    } else if (b.dataset.act === "addbox") {
      const w = Math.round(p.width * 0.2), h = Math.round(p.height * 0.12);
      const boxes = [...(p.boxes || []), { x: Math.round((p.width - w) / 2), y: Math.round((p.height - h) / 2), w, h }];
      ui.box = boxes.length - 1;
      pendingFocus = `[data-box="${ui.box}"]`;
      await putPiece({ ...p, boxes });
      snackbar(tr("Box added. Focus the picture and use the arrow keys to move it."));
    } else if (b.dataset.act === "cs-reset") {
      root.querySelector("#pf-cs-text").value = redactedText(p.words, coveredWords(p));
      csDirty = false; refreshEditor(p);
    } else if (b.dataset.act === "cs-copy") {
      try { await navigator.clipboard.writeText(root.querySelector("#pf-cs-result").value); snackbar(tr("Case study copied")); }
      catch { root.querySelector("#pf-cs-result").select(); }
    } else if (b.dataset.act === "cs-write") {
      const link = confirmed().find((r) => r.id === p.confirmId);
      // Code removes every word the picture hides (by word, box or brush) from ALL text, even text the user typed.
      const gone = coveredWords(p).map((i) => p.words[i].text);
      const payload = caseStudyPayload({ role: ctx.profile.role, workTitle: link?.workTitle ? scrubText(link.workTitle, gone) : null, clientConfirmed: !!link,
        visibleText: scrubText(root.querySelector("#pf-cs-text").value, gone), note: scrubText(root.querySelector("#pf-cs-note").value.trim(), gone) || null });
      const busy = (on) => { const w = root.querySelector("#pf-cs-write"); if (w && selected === p.id) { w.disabled = on; w.innerHTML = on ? `${icon("hourglass")}${th("Writing…")}` : `${icon("doc")}${th("Write a case study…")}`; } };
      const r = await cloudWrite(ctx.ai, { task: "case-study", title: "Write a case study", purpose: "AI will write a short case study from the text you checked.",
        instructions: INSTRUCTIONS["case-study"](payload), payload, busy,
        facts: ["The picture is not sent. Words hidden in the picture (by word, box or brush) are replaced by [hidden], also in text you typed.", "Check the text for anything else private before approving."] });
      if (!root.isConnected) return;
      if (selected !== p.id) { // another piece is open now: keep the result with the piece it was written for
        if (r.ok) { const fresh = await getPiece(p.id); if (fresh) await putPiece({ ...fresh, caseStudy: r.text, caseStudySource: r.source }); }
        return;
      }
      root.querySelector("#pf-cs-write")?.focus();
      const out = root.querySelector("#pf-cs-out");
      if (!out) return;
      if (r.cancelled) { snackbar(tr("Cancelled. Nothing was sent.")); return; }
      if (!r.ok) { out.innerHTML = `<p class="state-msg warn small">${icon("warning")}<span>${esc(r.error)}</span></p>`; return; }
      const fresh = await getPiece(p.id);
      if (fresh) await putPiece({ ...fresh, caseStudy: r.text, caseStudySource: r.source });
      out.innerHTML = caseHtml(r.text, r.source);
    } else if (b.dataset.act === "undo") {
      if (!p.strokes.length) return snackbar(tr("Nothing to undo"));
      const g = p.strokes.at(-1).g;
      await putPiece({ ...p, strokes: p.strokes.filter((s) => s.g !== g) });
    } else if (b.dataset.act === "recheck") {
      pendingFocus = "#pf-export";
      await putPiece({ ...p, ai: "waiting" });
      await findNames(p.id, ctx.ai);
    } else if (b.dataset.act === "export") {
      const blob = await redactedPng(await bitmap(p), p);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      // A neutral name: the original file name may contain the client's name.
      a.download = `work-sample-${new Date().toISOString().slice(0, 10)}-hidden.png`;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      logEvent("Exported the hidden version of a work sample (saved on this device)", "device");
      snackbar(tr("Hidden version downloaded"));
    } else if (b.dataset.act === "remove") {
      await deletePiece(p.id); images.delete(p.id);
      selected = null; editorFor = null;
      logEvent("Removed a work sample from this device", "note");
      snackbar(tr("Removed from this device"));
      root.querySelector("#pf-drop")?.focus();
    }
  });

  const unsub = onPiecesChange(() => paint());
  paint();
  if (ctx.device.state === "ready") findWaiting(ctx.ai);
  root._pf = {
    add,
    selected: () => getPiece(selected),
    setCompare: (v) => { const s = root.querySelector("#pf-slider"); if (s) s.value = v; setCompare(v); },
  };
}
