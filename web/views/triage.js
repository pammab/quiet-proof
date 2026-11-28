// Inbox triage (Extras tab): paste client emails or chat messages, separated by a line with --- . Each one gets a label,
// the words that show it, and a next step that opens the right tool. Read on this device only; nothing is sent.
import { esc, icon, badge, deviceBadge, snackbar } from "../ui.js";
import { splitMessages, triage, triagePrompt, validateTriage, counts, LABELS, MAX_MESSAGES, MAX_MESSAGE_CHARS } from "../triage/triage.js";
import { logEvent } from "../privacy-log.js";
import { readEml } from "../triage/eml.js";
import { getSettings } from "../settings.js";
import { t as tr, th, num } from "../i18n/i18n.js";

const SAMPLE = [
  "Hi Ana, I found your portfolio and love your packaging work. Are you available for a new project in March? What are your rates?",
  "Hello! Just to let you know the payment for invoice INV-1056 was sent this morning.",
  "Hi Ana! Could you add a fifth label for our new tea? Also, can we tweak the colours on label 2?",
  "Congratulations, you are hired! Easy design job. Pay a small registration fee of $50 to start and contact us on Telegram.",
  "Thanks for the call yesterday, it was lovely to chat.",
].join("\n---\n");
const CHIP = { scam: "tr-scam", payment: "tr-pay", change: "tr-change", lead: "tr-lead", other: "tr-other" };
const ACTION = () => ({ scope: tr("Open in the scope guard"), jobs: tr("Open in the job post check"), reminders: tr("Go to payment reminders") });
// The label and next step on screen, by the label's id (triage/triage.js keeps its English labels, ids and checks).
const NAME = () => ({ scam: tr("Scam risk"), payment: tr("Payment"), change: tr("Change request"), lead: tr("New lead"), other: tr("Other") });
const NEXT = () => ({
  scam: tr("Do not pay, share private data or move to another app. Check it with the job post check."),
  payment: tr("Match it to your invoice, then mark the invoice paid or send a reminder."),
  change: tr("Check it against what you agreed with the scope guard."),
  lead: tr("Reply soon. Check the post or the person first if you don't know them."),
  other: tr("Read it yourself."),
});
const WHY = () => ({
  scam: tr("It has a common sign of a scam"), payment: tr("It is about money paid or owed"), change: tr("The client asks for something new or different"),
  lead: tr("Someone asks about new work"), other: tr("No clear sign of a lead, a payment or a change"),
});
const COUNT = (k, n) => ({
  scam: n === 1 ? tr("1 scam risk") : tr("{n} scam risks", { n }),
  payment: n === 1 ? tr("1 payment") : tr("{n} payments", { n }),
  change: n === 1 ? tr("1 change request") : tr("{n} change requests", { n }),
  lead: n === 1 ? tr("1 new lead") : tr("{n} new leads", { n }),
  other: n === 1 ? tr("1 other") : tr("{n} other", { n }),
}[k] || `${n} ${LABELS[k].label.toLowerCase()}`);
// "It has a common sign of a scam: asks you to pay." The reason is translated by id; the sign found by code stays English.
const whyOf = (r, whys) => {
  const base = LABELS[r.label]?.why, w = whys[r.label];
  if (!base || !w || !r.why.startsWith(base)) return r.why;
  return w + r.why.slice(base.length);
};
const idOf = (label) => Object.keys(LABELS).find((k) => LABELS[k].label === label);

export function mountTriage(slot, ctx) {
  slot.innerHTML = `<div class="card wide" id="tr-card">
    <h2>${icon("mail")} ${th("Inbox triage")}</h2>
    <p class="small muted">${th("Paste up to {n} client emails or messages, separated by a line with --- , or add emails saved as .eml files (in Gmail: ⋮ → “Download message”; in Outlook: drag the email to a folder, or File → Save as).", { n: MAX_MESSAGES })} ${th("Each gets a label and a next step.")} ${th("Read on this device only; nothing is sent, and Quiet Proof does not connect to your mailbox.")}</p>
    <label class="ct-field" for="tr-text">${th("Messages")}</label>
    <textarea id="tr-text" rows="7" placeholder="${th("Paste a message")}&#10;---&#10;${th("Paste another message")}&#10;${th("(or drop .eml files here)")}"></textarea>
    <div class="btn-row"><button class="btn" type="button" id="tr-check">${icon("search")}${th("Sort the messages")}</button>
      <button class="btn ghost small-btn" type="button" id="tr-add">${icon("upload")}${th("Add .eml files")}</button><input id="tr-file" type="file" accept=".eml,message/rfc822" multiple hidden>
      <button class="btn ghost small-btn" type="button" id="tr-sample">${th("Fill in fictional examples")}</button></div>
    <p class="small" id="tr-file-note" role="status"></p>
    <div id="tr-out"></div>
  </div>`;
  const $ = (s) => slot.querySelector(s);
  let run = 0, results = [];
  $("#tr-sample").onclick = () => { $("#tr-text").value = SAMPLE; $("#tr-check").focus(); };
  // Emails saved as .eml files: read on this device (sender's name, subject, the text without quoted replies).
  const addEml = async (files) => {
    const list = [...files].filter((f) => /\.eml$/i.test(f.name) || f.type === "message/rfc822");
    const note = $("#tr-file-note");
    if (!list.length) { note.textContent = tr("Use emails saved as .eml files."); return; }
    const ok = [], bad = [];
    for (const f of list.slice(0, MAX_MESSAGES)) {
      let r;
      try { r = f.size > 2_000_000 ? { ok: false, why: tr("too large (over 2 MB)") } : readEml(new Uint8Array(await f.arrayBuffer())); }
      catch { r = { ok: false, why: tr("could not be read") }; } // one bad file never loses the others
      if (r.ok) ok.push(r.message.text); else bad.push(tr("{name} ({why})", { name: f.name, why: r.why }));
    }
    if (ok.length) { const ta = $("#tr-text"); ta.value = [ta.value.trim(), ...ok].filter(Boolean).join("\n---\n"); }
    note.textContent = [ok.length ? (ok.length === 1 ? tr("1 email added from .eml files (read on this device; email addresses shown as [email]).") : tr("{n} emails added from .eml files (read on this device; email addresses shown as [email]).", { n: ok.length })) : tr("No email could be read."),
      bad.length ? tr("Not read: {files}.", { files: bad.join(", ") }) : "", list.length > MAX_MESSAGES ? tr("Only the first {n} files were read.", { n: MAX_MESSAGES }) : ""].filter(Boolean).join(" ");
    if (ok.length) logEvent(`Read ${ok.length} email file${ok.length === 1 ? "" : "s"} on this device (nothing sent)`, "device");
  };
  $("#tr-add").onclick = () => $("#tr-file").click();
  $("#tr-file").onchange = (e) => { const fs = [...(e.target.files || [])]; e.target.value = ""; addEml(fs); };
  const card = $("#tr-card");
  card.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); card.classList.add("ct-drop"); } });
  card.addEventListener("dragleave", (e) => { if (!card.contains(e.relatedTarget)) card.classList.remove("ct-drop"); });
  card.addEventListener("drop", (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); card.classList.remove("ct-drop"); addEml(e.dataTransfer.files); });
  $("#tr-check").onclick = async () => {
    const out = $("#tr-out"), btn = $("#tr-check");
    const { messages, extra, skipped, cut } = splitMessages($("#tr-text").value);
    if (!messages.length) { out.innerHTML = `<p class="state-msg warn small" tabindex="-1">${icon("info")}<span>${th("Paste at least one message.")}</span></p>`; out.firstElementChild.focus(); return; }
    if (btn.disabled) return;
    const me = ++run;
    btn.disabled = true; btn.innerHTML = `${icon("hourglass")}${th("Sorting on this device…")}`; out.setAttribute("aria-busy", "true");
    out.innerHTML = `<p class="small muted">${th("Sorting on this device…")}</p>`;
    try {
      let ai = [], usedAI = false, aiFailed = false;
      if (ctx.ai.deviceReady?.()) {
        const r = await ctx.ai.readOnDevice({ task: "inbox-triage", prompt: triagePrompt(messages), validate: validateTriage });
        if (r.ok) { ai = r.data.messages; usedAI = true; } else aiFailed = true;
      }
      if (!slot.isConnected || me !== run) return;
      const res = triage(messages, ai);
      results = res.results;
      logEvent(`Sorted ${messages.length} message${messages.length === 1 ? "" : "s"} on this device (${usedAI ? "private AI and code" : "code only"}; nothing sent)`, "device");
      paint(res, { usedAI, aiFailed, extra, skipped, cut });
      out.querySelector("h3")?.focus();
    } finally { btn.disabled = false; btn.innerHTML = `${icon("search")}${th("Sort the messages")}`; out.removeAttribute("aria-busy"); }
  };

  function paint(res, { usedAI, aiFailed, extra, skipped, cut }) {
    const notes = [];
    if (!usedAI) notes.push(aiFailed ? th("Private AI could not give an answer Quiet Proof could check, so only the app's own checks ran.") : `${th("Private AI is not set up on this device, so only the app's own checks ran.")} <a href="#model">${th("Set up private AI")}</a> ${th("to sort more messages.")}`);
    if (res.dropped) notes.push(res.dropped === 1 ? th("1 label from private AI was not used because the app could not check it against the message.") : th("{n} labels from private AI were not used because the app could not check them against the message.", { n: res.dropped }));
    if (extra) notes.push(extra === 1 ? th("Only the first {max} messages were sorted; 1 more was left out.", { max: MAX_MESSAGES }) : th("Only the first {max} messages were sorted; {n} more were left out.", { max: MAX_MESSAGES, n: extra }));
    if (skipped) notes.push(skipped === 1 ? th("1 very short piece was skipped.") : th("{n} very short pieces were skipped.", { n: skipped }));
    if (cut) notes.push(th("Only the first {n} characters of a long message are read.", { n: num(MAX_MESSAGE_CHARS) }));
    const sum = counts(res.results).map(([k, n]) => COUNT(k, n)).join(", ");
    const names = NAME(), nexts = NEXT(), acts = ACTION(), whys = WHY();
    $("#tr-out").innerHTML = `
      <div class="row-head" style="margin-top:16px"><h3 class="sub" style="margin:0" tabindex="-1">${esc(sum)}</h3>${usedAI ? badge("ON_DEVICE") : deviceBadge(tr("App checks (no AI)"), tr("Processed on this device; nothing was sent"))}</div>
      <ol class="sg-list tr-list" role="list">${res.results.map((r) => `<li>
        <div class="tr-head"><span class="tr-chip ${CHIP[r.label]}">${esc(names[r.label] || r.name)}</span> <span class="small muted">${th("Message {n}", { n: r.index + 1 })}</span></div>
        <p class="tr-msg">${esc(r.text.length > 220 ? r.text.slice(0, 220) + "…" : r.text)}</p>
        <div class="how">${esc(whyOf(r, whys))}${r.quote ? ` ${/[.!?]$/.test(r.quote) ? th("It says: “{quote}”", { quote: r.quote }) : th("It says: “{quote}”.", { quote: r.quote })}` : ""}${r.by === "ai" && r.label !== "other" ? ` ${th("(found by private AI)")}` : ""}${r.aiDisagrees && r.label === "scam" ? ` ${th("Private AI did not see it as a scam; the app's own check keeps the warning.")}` : ""}${r.alsoCode ? ` ${th("The app's own check saw a {label}; the scam warning comes first.", { label: (names[idOf(r.alsoCode)] || r.alsoCode).toLowerCase() })}` : ""}</div>
        <div class="how">${th("**Next:** {step}", { step: nexts[r.label] || r.next })}</div>
        ${r.action ? `<div class="btn-row"><button class="btn ghost small-btn" type="button" data-act="${r.action}" data-i="${r.index}" aria-label="${th("{action} (message {n})", { action: acts[r.action], n: r.index + 1 })}">${icon(r.action === "reminders" ? "alarm" : r.action === "scope" ? "compass" : "search")}${esc(acts[r.action])}</button></div>` : ""}</li>`).join("")}</ol>
      <p class="small muted">${th("Labels help you sort; read each message yourself.")} ${th("Quotes are the message's own words, matched by code.")} ${th("Quiet Proof never says a message is safe.")} ${notes.join(" ")}</p>`;
  }

  slot.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const r = results[Number(b.dataset.i)];
    if (!r) return;
    const go = (id, field) => {
      const el = document.getElementById(id);
      if (!el) { snackbar(tr("That tool is not on this screen.")); return false; }
      if (field) {
        const f = document.getElementById(field);
        if (f.value.trim() && f.value.trim() !== r.text.trim() && !window.confirm(tr("Replace the text that is already in that box with this message?"))) return false;
        f.value = r.text; f.dispatchEvent(new Event("input", { bubbles: true })); f.scrollIntoView({ block: "center" }); f.focus(); }
      else { el.scrollIntoView({ block: "start" }); const h = el.querySelector("h2"); h?.setAttribute("tabindex", "-1"); h?.focus(); }
    };
    if (r.action === "scope") { if (go("sg-card", "sg-msg") !== false) snackbar(tr("Message copied into the scope guard. Add what you agreed, then check it.")); }
    else if (r.action === "jobs") { if (go("jb-card", "jb-posts") !== false) snackbar(tr("Message copied into the job post check.")); }
    else if (r.action === "reminders") {
      if (getSettings().remindersOn === false) { snackbar(tr("Payment reminders are off. Turn them on in Profile & settings.")); return; }
      location.hash = "#money-reminders"; // Money → Reminders
      const wait = (n) => { const c = document.getElementById("rm-card"); if (c) { c.scrollIntoView({ block: "start" }); const h = c.querySelector("h2"); h?.setAttribute("tabindex", "-1"); h?.focus(); } else if (n > 0) setTimeout(() => wait(n - 1), 200); };
      wait(30);
    }
  });
}
