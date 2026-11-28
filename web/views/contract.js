// Contract check (Extras tab): paste a client contract, or add it as a text file, a picture or a PDF. Code flags some risks
// on its own; private AI on this device (when ready) quotes more clauses, and code keeps only quotes that are really in the
// contract. Not legal advice. Then an optional polite counter-proposal: the asks are written by code; AI may write only a
// friendly opening and closing, from the asks alone (no clause text), after the privacy receipt.
import { esc, icon, badge, deviceBadge, snackbar } from "../ui.js";
import { contractPrompt, validateFlags, checkFlags, templateCounter, counterPayload, checkCounter, composeCounter, COUNTER_INSTRUCTIONS, NOT_ADVICE, MAX_CHARS } from "../contract/contract.js";
import { MAX_CHARS as SCOPE_MAX } from "../scope/scope.js";
import { cloudWrite } from "../cloud/receipt.js";
import { logEvent } from "../privacy-log.js";
import { t as tr, th, num } from "../i18n/i18n.js";

export const SAMPLE = `Services. The Designer will create 4 product labels for the spring range. The Client may request unlimited revisions until satisfied.
Payment. The Client will pay each invoice within 60 days of receipt.
Ownership. All rights, title and interest in the work transfer to the Client upon delivery.
Exclusivity. During the term and for 12 months after, the Designer shall not provide similar services to any competitor of the Client.
Termination. The Client may terminate this agreement at any time without payment for work in progress.`;
const PDF_PAGES = 10;
const fmt = (n) => num(n);
// The risk names on screen, by kind (contract/contract.js keeps its English labels, kinds and checks; the explanations
// written by its checks stay English).
const RISK = () => ({
  "late-payment": tr("Payment more than 30 days after the invoice"), "no-late-fee": tr("No fee or interest for late payment"),
  "ip-before-payment": tr("Rights pass to the client before you are paid"), "unlimited-revisions": tr("Unlimited revisions"),
  "non-compete": tr("Non-compete"), "termination-no-pay": tr("The client can end the contract without paying for work done"),
});
// The disclaimer, in every language (as is if contract/contract.js changes it).
const notAdvice = () => (NOT_ADVICE === "Not legal advice: a quick check to help you ask the right questions. For anything important, ask a lawyer."
  ? tr("Not legal advice: a quick check to help you ask the right questions. For anything important, ask a lawyer.") : NOT_ADVICE);

/** Words with boxes → lines of text (a new line when the next word sits lower than the current line). */
function linesOf(words) {
  const ws = [...words].sort((a, b) => a.y - b.y || a.x - b.x), lines = [];
  for (const w of ws) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(w.y - last.y) < Math.max(4, Math.min(w.h, last.h) / 2)) last.words.push(w);
    else lines.push({ y: w.y, h: w.h, words: [w] });
  }
  return lines.map((l) => l.words.sort((a, b) => a.x - b.x).map((w) => w.text).join(" ")).join("\n");
}
/** All text of a PDF's first pages, from its text layer (on this device). */
async function pdfText(file) {
  const base = new URL("../vendor/pdfjs/", import.meta.url);
  const lib = await import(new URL("pdf.min.mjs", base).href);
  lib.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", base).href;
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
  try {
    const doc = await task.promise, pages = [];
    for (let i = 1; i <= Math.min(doc.numPages, PDF_PAGES); i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      pages.push(tc.items.map((it) => it.str + (it.hasEOL ? "\n" : " ")).join("").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n"));
    }
    return { text: pages.join("\n"), total: doc.numPages, read: Math.min(doc.numPages, PDF_PAGES) };
  } finally { task.destroy(); }
}
/** Text from a file, read on this device. Returns { text, how, partial }. */
async function fileText(file) {
  const name = file.name || "", type = file.type || "";
  if (/^text\//.test(type) || /\.txt$/i.test(name)) return { text: await file.text(), how: tr("text file"), partial: false };
  if (/pdf$/i.test(type) || /\.pdf$/i.test(name)) {
    const r = await pdfText(file);
    if (!r.text.trim()) throw new Error(tr("This PDF has no text layer (it may be a scan). Add a picture of each page instead, or paste the text."));
    return { text: r.text, how: r.total > r.read ? tr("PDF, pages 1 to {read} of {total}", { read: r.read, total: r.total }) : r.total === 1 ? tr("PDF, 1 page") : tr("PDF, {n} pages", { n: r.total }), partial: r.total > r.read };
  }
  if (/^image\/(png|jpeg)$/.test(type) || /\.(png|jpe?g)$/i.test(name)) {
    const ocr = await import("../portfolio/ocr.js");
    const r = await ocr.imageWords(await ocr.imageCanvas(file));
    if (!r.ok) throw new Error(tr("The word finder could not load here. Paste the contract's text instead."));
    return { text: linesOf(r.words), how: tr("picture, words found on this device"), partial: false, picture: true };
  }
  throw new Error(tr("Use a text file, a picture (PNG or JPEG) or a PDF."));
}

export function mountContract(slot, ctx) {
  slot.innerHTML = `<div class="card wide" id="ct-card">
    <h2>${icon("doc")} ${th("Contract check")}</h2>
    <p class="small muted">${th("Paste a client's contract, or add or drop it as a file.")} ${th("It is read on this device only.")} ${th("Nothing from it is sent; an optional AI re-wording of your reply sends only the list of changes you ask for, after you approve.")}</p>
    <p class="state-msg warn small">${icon("info")}<span>${esc(notAdvice())}</span></p>
    <label class="ct-field" for="ct-text">${th("The contract")}</label>
    <textarea id="ct-text" rows="7" aria-describedby="ct-count" placeholder="${th("Paste the contract text, or drop a file here")}"></textarea>
    <span class="count small muted" id="ct-count"></span>
    <div class="btn-row"><button class="btn" type="button" id="ct-check">${icon("search")}${th("Check the contract")}</button>
      <button class="btn ghost small-btn" type="button" id="ct-add">${icon("upload")}${th("Add a file")}</button><input id="ct-file" type="file" accept=".txt,text/plain,image/png,image/jpeg,application/pdf" hidden>
      <button class="btn ghost small-btn" type="button" id="ct-sample">${th("Fill in a fictional example")}</button></div>
    <p class="small" id="ct-file-note" role="status"></p>
    <div id="ct-out"></div>
  </div>`;
  const $ = (s) => slot.querySelector(s);
  let flags = [], checked = "", partialFile = false, run = 0, rewording = false;
  const count = () => { const n = $("#ct-text").value.length; $("#ct-count").textContent = n > MAX_CHARS ? tr("{n} characters: only the first {max} are read.", { n: fmt(n), max: fmt(MAX_CHARS) }) : n === 1 ? tr("1 of {max} characters", { max: fmt(MAX_CHARS) }) : n ? tr("{n} of {max} characters", { n: fmt(n), max: fmt(MAX_CHARS) }) : ""; };
  $("#ct-text").addEventListener("input", () => { count(); partialFile = false; });
  $("#ct-sample").onclick = () => { $("#ct-text").value = SAMPLE; count(); partialFile = false; $("#ct-check").focus(); };
  $("#ct-add").onclick = () => $("#ct-file").click();
  const useFile = async (f) => {
    if (!f) return;
    const note = $("#ct-file-note");
    note.textContent = tr("Reading {name} on this device…", { name: f.name });
    try {
      const { text, how, partial, picture } = await fileText(f);
      if (!text.trim()) throw new Error(tr("No text was found in this file. Paste the contract's text instead."));
      $("#ct-text").value = text.trim(); count(); partialFile = partial;
      note.textContent = [tr("Text from {name} ({how}).", { name: f.name, how }), text.trim().length > MAX_CHARS ? tr("Only the first {max} characters are checked: check the rest in parts.", { max: fmt(MAX_CHARS) }) : partial ? tr("Later pages were not read: paste them below the text to check them too.") : "",
        picture ? tr("Check it against the original: words found in pictures can be wrong.") : ""].filter(Boolean).join(" ");
      logEvent("Read a contract file on this device (nothing sent)", "device");
    } catch (err) { note.textContent = err.message || tr("This file could not be read. Paste the contract's text instead."); }
  };
  $("#ct-file").onchange = (e) => { const f = e.target.files?.[0]; e.target.value = ""; useFile(f); };
  const card = $("#ct-card");
  card.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); card.classList.add("ct-drop"); } });
  card.addEventListener("dragleave", (e) => { if (!card.contains(e.relatedTarget)) card.classList.remove("ct-drop"); });
  card.addEventListener("drop", (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); card.classList.remove("ct-drop"); useFile(e.dataTransfer.files[0]); });

  $("#ct-check").onclick = async () => {
    const text = $("#ct-text").value.trim(), out = $("#ct-out"), btn = $("#ct-check");
    if (rewording) { snackbar(tr("Wait until the reply is re-worded.")); return; }
    if (!text) { out.innerHTML = `<p class="state-msg warn small" tabindex="-1">${icon("info")}<span>${th("Paste the contract first.")}</span></p>`; out.firstElementChild.focus(); return; }
    if (btn.disabled) return;
    const me = ++run;
    btn.disabled = true; btn.innerHTML = `${icon("hourglass")}${th("Checking on this device…")}`; out.setAttribute("aria-busy", "true");
    flags = []; out.innerHTML = `<p class="small muted">${th("Checking on this device…")}</p>`; // the last results go: their buttons must not act on a new contract
    try {
      let ai = [], usedAI = false, aiFailed = false;
      if (ctx.ai.deviceReady?.()) {
        const r = await ctx.ai.readOnDevice({ task: "contract-check", prompt: contractPrompt(text), validate: validateFlags });
        if (r.ok) { ai = r.data.flags; usedAI = true; } else aiFailed = true;
      }
      if (!slot.isConnected || me !== run) return;
      const res = checkFlags(ai, text);
      flags = res.flags; checked = text;
      logEvent(`Checked a contract on this device (${usedAI ? "private AI and code" : "code only"}; nothing sent)`, "device");
      paint(res, { usedAI, aiFailed, cut: text.length > MAX_CHARS, partial: partialFile });
      out.querySelector("h3")?.focus();
    } finally { btn.disabled = false; btn.innerHTML = `${icon("search")}${th("Check the contract")}`; out.removeAttribute("aria-busy"); }
  };

  function paint(res, { usedAI, aiFailed, cut, partial }) {
    const notes = [];
    if (!usedAI) notes.push(aiFailed ? th("Private AI could not give an answer Quiet Proof could check, so only the app's own checks ran.") : `${th("Private AI is not set up on this device, so only the app's own checks ran.")} <a href="#model">${th("Set up private AI")}</a> ${th("to find more.")}`);
    if (res.dropped) notes.push(res.dropped === 1 ? th("1 point from private AI was left out because the app could not match it to one clause of your contract.") : th("{n} points from private AI were left out because the app could not match them to one clause of your contract.", { n: res.dropped }));
    if (cut) notes.push(th("Only the first {max} characters were read.", { max: fmt(MAX_CHARS) }));
    if (partial) notes.push(th("Only the first pages of the PDF were read."));
    const readPart = cut || partial;
    const risk = RISK();
    $("#ct-out").innerHTML = `
      <div class="row-head" style="margin-top:16px"><h3 class="sub" style="margin:0" tabindex="-1">${flags.length ? (flags.length === 1 ? th("1 point to look at") : th("{n} points to look at", { n: flags.length })) : th("Nothing flagged")}</h3>${usedAI ? badge("ON_DEVICE") : deviceBadge(tr("App checks (no AI)"), tr("Processed on this device; nothing was sent"))}</div>
      ${flags.length ? `<ul class="sg-list ct-list">${flags.map((f) => `<li>
        <div><span class="ct-risk">${esc(risk[f.kind] || f.label)}</span></div>
        ${f.quote ? `<blockquote class="ct-quote">“${esc(f.quote)}”</blockquote>` : `<p class="small muted">${readPart ? th("We did not find a late fee or interest for late payment in the part that was read.") : th("We did not find a late fee or interest for late payment.")}</p>`}
        <div class="how">${esc(f.why)}</div></li>`).join("")}</ul>`
        : `<p class="small">${readPart ? th("None of the six common risks was found in the part that was read.") : th("None of the six common risks was found.")} ${th("Read the whole contract yourself anyway.")}</p>`}
      <p class="small muted">${th("Quotes are whole sentences of your contract, matched by code.")} ${th("The app can miss risks worded in other ways.")} ${notes.join(" ")}</p>
      ${flags.length ? `<div class="sg-co">
        <h3 class="sub">${th("Ask for changes")}</h3>
        <p class="small">${th("A polite reply asking for fairer terms.")} ${th("Edit it freely before you send it yourself.")}</p>
        <label class="sr-only" for="ct-reply">${th("Reply asking for changes")}</label>
        <textarea id="ct-reply" rows="10">${esc(templateCounter(flags))}</textarea>
        <p class="small" id="ct-where">${deviceBadge(tr("Template (no AI)"), tr("Processed on this device; nothing was sent"))}</p>
        <p class="small" id="ct-note" role="status"></p>
        <p class="small" id="ct-restore" hidden>${th("Your edited reply was replaced.")} <button type="button" class="btn ghost small-btn" id="ct-restore-btn">${th("Restore my reply")}</button></p>
        <div class="btn-row"><button class="btn ghost" type="button" id="ct-copy">${icon("copy")}${th("Copy")}</button>
          <button class="btn tonal" type="button" id="ct-reword">${icon("mail")}${th("Re-word with AI")}</button></div></div>` : ""}
      <div class="btn-row"><button class="btn ghost small-btn" type="button" id="ct-scope">${icon("compass")}${th("Use this contract as the agreed scope")}</button></div>`;
    const c = $("#ct-copy");
    if (c) c.onclick = async () => { try { await navigator.clipboard.writeText($("#ct-reply").value); snackbar(tr("Reply copied")); } catch { $("#ct-reply").select(); snackbar(tr("Copy did not work here: the text is selected, copy it yourself.")); } };
    const rw = $("#ct-reword");
    if (rw) rw.onclick = reword;
    $("#ct-scope").onclick = () => {
      const sg = document.getElementById("sg-scope");
      if (!sg) { snackbar(tr("The scope guard is not on this screen.")); return; }
      sg.value = checked; sg.dispatchEvent(new Event("input", { bubbles: true }));
      sg.scrollIntoView({ block: "center" }); sg.focus();
      snackbar(checked.length > SCOPE_MAX ? tr("Contract copied into the scope guard. It reads only the first {max} characters: keep the part about the work.", { max: fmt(SCOPE_MAX) }) : tr("Contract copied into the scope guard as what you agreed."));
    };
  }

  async function reword() {
    const btn = $("#ct-reword");
    if (!btn || btn.disabled || rewording) return;
    const me = run, mine = flags, payload = counterPayload(flags), ta = $("#ct-reply");
    const generated = templateCounter(flags);
    rewording = true; $("#ct-check").disabled = true;
    let r;
    try {
      r = await cloudWrite(ctx.ai, { task: "contract-counter", title: "Re-word the reply", purpose: "AI will write a friendly opening and closing for your reply. The changes you ask for are written by the app. AI gets only that list, not your contract.",
        instructions: COUNTER_INSTRUCTIONS, payload, facts: ["Your contract text is not included: only the list of changes above."],
        busy: (b) => { const x = $("#ct-reword"); if (x) { x.disabled = b; x.innerHTML = b ? `${icon("hourglass")}${th("Writing…")}` : `${icon("mail")}${th("Re-word with AI")}`; } } });
    } finally { rewording = false; const k = $("#ct-check"); if (k) k.disabled = false; }
    if (!slot.isConnected || me !== run || !ta.isConnected) return; // a new check replaced this reply
    const note = $("#ct-note");
    if (r.cancelled) { snackbar(tr("Cancelled. Nothing was sent.")); return; }
    if (!r.ok) { note.textContent = r.error; return; }
    const got = checkCounter(r.text);
    if (got.problems) { note.textContent = tr("AI's version was not used ({problems}). The reply above is unchanged.", { problems: got.problems.join("; ") }); return; }
    const before = ta.value;
    ta.value = composeCounter(mine, got); $("#ct-where").innerHTML = badge(r.source);
    if (before !== generated) { $("#ct-restore").hidden = false; $("#ct-restore-btn").onclick = () => { ta.value = before; $("#ct-restore").hidden = true; ta.focus(); }; }
    note.textContent = tr("AI wrote the opening and closing. The changes you ask for are the app's own words.");
    ta.focus();
  }
}
