// Scope guard (Extras tab): paste what you agreed and the client's new message. Private AI (on this device only) lists
// each request and flags the ones that look outside the scope, quoting both texts; code checks every quote. Quiet Proof
// never says a request is covered: for the rest it shows where the AI pointed in the user's own scope. Then a polite change-order
// reply, written on this device (or by a template), with only the price and days you type.
import { esc, icon, badge, deviceBadge, snackbar } from "../ui.js";
import { scopePrompt, validateScope, checkRequests, changeOrderPrompt, templateChangeOrder, checkChangeOrder, MAX_CHARS } from "../scope/scope.js";
import { logEvent } from "../privacy-log.js";
import { t as tr, th, num } from "../i18n/i18n.js";

const SAMPLE = {
  scope: "Design of 4 product labels for the spring range. Two rounds of revisions. Print-ready files for each label.",
  message: "Hi Ana! Could you add a fifth label for our new tea? Also, can we tweak the colours on label 2? And we'd love a social media kit for the launch.",
};
const CHIP = () => ({ no: ["rm-late", tr("Not in scope")], check: ["lvl-self-reported", tr("Check against your scope")] });

export function mountScope(slot, ctx) {
  slot.innerHTML = `<div class="card wide" id="sg-card">
    <h2>${icon("compass")} ${th("Scope guard")}</h2>
    <p class="small muted">${th("Paste what you agreed and the client's new message.")} ${th("Both are read by private AI on this device only; nothing is sent.")}</p>
    <div class="sg-grid">
      <label>${th("What you agreed (the scope)")}<textarea id="sg-scope" rows="5" aria-describedby="sg-scope-count" placeholder="${th("e.g. 4 label designs, two rounds of revisions, print-ready files")}"></textarea><span class="count small muted" id="sg-scope-count"></span></label>
      <label>${th("The client's new message")}<textarea id="sg-msg" rows="5" aria-describedby="sg-msg-count" placeholder="${th("Paste the email or chat message")}"></textarea><span class="count small muted" id="sg-msg-count"></span></label>
    </div>
    <div class="btn-row"><button class="btn" id="sg-check">${icon("search")}${th("Check the message")}</button>
      <button class="btn ghost small-btn" id="sg-sample">${th("Fill in a fictional example")}</button></div>
    <div id="sg-out" aria-live="polite"></div>
  </div>`;
  const $ = (s) => slot.querySelector(s);
  let current = null; // { requests, dropped, scope, message }
  const co = { price: "", days: "", generated: null, edited: null, reply: "" }; // the reply and its inputs survive a new check

  const count = () => ["scope", "msg"].forEach((k) => {
    const n = $(`#sg-${k}`).value.length;
    $(`#sg-${k}-count`).textContent = n > MAX_CHARS ? tr("{n} characters: only the first {max} are read.", { n: num(n), max: num(MAX_CHARS) }) : n ? tr("{n} / {max} characters read", { n: num(n), max: num(MAX_CHARS) }) : "";
  });
  slot.addEventListener("input", (e) => { if (e.target.id === "sg-scope" || e.target.id === "sg-msg") count(); if (e.target.id === "sg-reply") co.reply = e.target.value; });
  $("#sg-sample").onclick = () => { $("#sg-scope").value = SAMPLE.scope; $("#sg-msg").value = SAMPLE.message; count(); $("#sg-check").focus(); };
  $("#sg-check").onclick = async () => {
    const scope = $("#sg-scope").value.trim(), message = $("#sg-msg").value.trim(), out = $("#sg-out"), btn = $("#sg-check");
    const fail = (html) => { out.innerHTML = html; const m = out.querySelector(".state-msg"); m?.setAttribute("tabindex", "-1"); m?.focus(); };
    if (!scope || !message) { fail(`<p class="state-msg warn small">${icon("info")}<span>${th("Paste both the scope and the message.")}</span></p>`); return; }
    const cut = scope.length > MAX_CHARS || message.length > MAX_CHARS;
    if (!ctx.ai.deviceReady?.()) {
      fail(`<p class="state-msg warn small">${icon("info")}<span>${th("The scope guard needs private AI on this device, because these texts are private.")} <a href="#model">${th("Set up private AI")}</a>. ${th("Nothing was sent anywhere.")}</span></p>`);
      return;
    }
    if (btn.disabled || $("#sg-write")?.disabled) return; // not while a reply is being written
    btn.disabled = true; btn.innerHTML = `${icon("hourglass")}${th("Reading on this device…")}`; out.setAttribute("aria-busy", "true");
    try {
      const r = await ctx.ai.readOnDevice({ task: "scope-check", prompt: scopePrompt(scope, message), validate: (d) => validateScope(d) });
      if (!slot.isConnected) return; // the user left the tab
      const checked = r.ok ? checkRequests(r.data.requests, scope.slice(0, MAX_CHARS), message.slice(0, MAX_CHARS)) : null;
      if (!r.ok || (!checked.requests.length && checked.dropped)) {
        current = null;
        fail(`<p class="state-msg warn small">${icon("warning")}<span>${th("Private AI could not give an answer Quiet Proof could check against your texts.")} ${th("Try again, or shorten the texts.")} ${th("Nothing was sent anywhere.")}</span></p>`);
        return;
      }
      current = { ...checked, scope, message, cut };
      paint();
      out.querySelector("h3")?.focus();
    } finally { btn.disabled = false; btn.innerHTML = `${icon("search")}${th("Check the message")}`; out.removeAttribute("aria-busy"); }
  };

  function paint() {
    const flagged = current.requests.filter((r) => r.status === "no");
    const notes = [];
    if (current.dropped) notes.push(current.dropped === 1 ? th("1 item was left out because its words are not in the client's message.") : th("{n} items were left out because their words are not in the client's message.", { n: current.dropped }));
    if (current.cut) notes.push(th("Only the first {max} characters of each text were read.", { max: num(MAX_CHARS) }));
    const chip = CHIP();
    const where = (sc) => sc ? ` ${sc.heading ? th("Your scope, under “{heading}”, says: “{sentence}”.", { heading: sc.heading, sentence: sc.sentence }) : th("Your scope says: “{sentence}”.", { sentence: sc.sentence })}
      <details class="sg-in-scope"><summary>${th("Show it in your whole scope")}</summary><div class="sg-scope-text">${esc(current.scope.slice(0, sc.start))}<mark>${esc(current.scope.slice(sc.start, sc.end))}</mark>${esc(current.scope.slice(sc.end))}</div></details>` : "";
    const reason = (r) => (/\bcover|\d/i.test(r.why) || !r.why ? th("Private AI flagged this as outside the agreed scope.") : th("Private AI's reason: {why}", { why: r.why }));
    $("#sg-out").innerHTML = `
      <div class="row-head" style="margin-top:16px"><h3 class="sub" style="margin:0" tabindex="-1">${th("What the client asks for")}</h3>${badge("ON_DEVICE")}</div>
      ${current.requests.length ? `<ul class="sg-list">${current.requests.map((r) => { const [cls, label] = chip[r.status]; return `<li>
        <div><span class="lvl ${cls}">${esc(label)}</span> “${esc(r.request)}”</div>
        <div class="how">${r.status === "no" ? reason(r) : r.scope ? th("Private AI pointed to this part of your scope; read it in full.") : th("Private AI found no line of your scope about this.")}${where(r.scope)}</div></li>`; }).join("")}</ul>`
        : `<p class="small">${th("No requests were found in this message.")}</p>`}
      <p class="small muted">${th("Read by private AI.")} ${th("Quotes are your own texts, matched by code.")} ${th("Quiet Proof flags what looks outside your scope; for everything else, you decide.")} ${th("Private AI can miss a request: read the message yourself too.")}${notes.length ? " " + notes.join(" ") : ""}</p>
      ${current.requests.length ? `<div class="sg-co">
        <h3 class="sub">${th("Reply with a change order")}</h3>
        <fieldset class="sg-pick"><legend class="small">${th("Include in the reply")}</legend>
          ${current.requests.map((r, i) => `<label><input type="checkbox" data-pick="${i}" ${r.status === "no" ? "checked" : ""}> ${esc(r.request)}</label>`).join("")}
        </fieldset>
        <div class="pp-form">
          <label>${th("Price for the extra work")} <span class="small muted">${th("(optional, e.g. $600)")}</span><input id="sg-price" maxlength="20" value="${esc(co.price)}"></label>
          <label>${th("Extra working days")} <span class="small muted">${th("(optional, whole days)")}</span><input id="sg-days" type="number" min="1" max="365" step="1" value="${esc(co.days)}"></label>
        </div>
        <div class="btn-row"><button class="btn tonal" id="sg-write">${icon("mail")}${th("Write the reply")}</button><span id="sg-where"></span></div>
        <label class="sr-only" for="sg-reply">${th("Change-order reply (you can edit it)")}</label>
        <textarea id="sg-reply" rows="8" hidden></textarea>
        <p class="small" id="sg-note" role="status"></p>
        <p class="small" id="sg-restore" role="status" hidden>${th("Your edited reply was replaced.")} <button type="button" class="btn ghost small-btn" id="sg-restore-btn">${th("Restore my reply")}</button></p>
        <div class="btn-row"><button class="btn ghost" id="sg-copy" hidden>${icon("copy")}${th("Copy")}</button></div></div>` : ""}
      ${current.requests.length && !flagged.length ? `<p class="state-msg warn small">${icon("info")}<span>${th("Nothing was flagged as outside your scope.")} ${th("Check each request against what you agreed.")}</span></p>` : ""}`;
    const w = $("#sg-write");
    if (w) w.onclick = () => {
      const picked = [...slot.querySelectorAll("[data-pick]:checked")].map((c) => current.requests[Number(c.dataset.pick)].request);
      if (!picked.length) { $("#sg-note").textContent = tr("Choose at least one request for the reply."); return; }
      writeReply(picked);
    };
    const c = $("#sg-copy");
    if (c) c.onclick = async () => { try { await navigator.clipboard.writeText($("#sg-reply").value); snackbar(tr("Reply copied")); } catch { $("#sg-reply").select(); snackbar(tr("Copy did not work here: the text is selected, copy it yourself.")); } };
    if (co.edited && $("#sg-restore")) $("#sg-restore").hidden = false;
    if (co.reply && $("#sg-reply")) { // the reply written before this new check stays
      $("#sg-reply").hidden = false; $("#sg-reply").value = co.reply; $("#sg-copy").hidden = false;
      $("#sg-note").textContent = tr("This is the reply you had; write it again if the requests changed.");
    }
    const rb = $("#sg-restore-btn");
    if (rb) rb.onclick = () => { $("#sg-reply").value = co.edited || $("#sg-reply").value; co.reply = $("#sg-reply").value; co.edited = null; $("#sg-restore").hidden = true; $("#sg-reply").focus(); };
    $("#sg-price")?.addEventListener("input", (e) => (co.price = e.target.value));
    $("#sg-days")?.addEventListener("input", (e) => (co.days = e.target.value));
  }

  async function writeReply(outs) {
    const priceRaw = $("#sg-price").value.trim(), daysRaw = $("#sg-days").value.trim();
    const note0 = $("#sg-note");
    if (daysRaw && !(Number.isInteger(Number(daysRaw)) && Number(daysRaw) > 0)) { note0.textContent = tr("Extra working days must be a whole number."); $("#sg-days").focus(); return; }
    const opts = { price: priceRaw || null, days: daysRaw ? Number(daysRaw) : null };
    const btn0 = $("#sg-write"), ta0 = $("#sg-reply");
    if (btn0.disabled) return;
    const edited = co.generated && !ta0.hidden && ta0.value !== co.generated ? ta0.value : null;
    btn0.disabled = true; ta0.setAttribute("aria-busy", "true"); $("#sg-check").disabled = true;
    try {
      let text = null, how, msg = "";
      if (ctx.ai.deviceReady?.()) {
        let problems = [];
        for (let attempt = 0; attempt < 2 && !text; attempt++) {
          try {
            const r = await ctx.ai.writeOnDevice("change-order", changeOrderPrompt(outs, opts) + (problems.length ? `\nYour last draft had problems: ${problems.join("; ")}.` : ""));
            problems = checkChangeOrder(r.text, outs, opts);
            if (!problems.length) { text = r.text.trim(); how = badge("ON_DEVICE"); }
          } catch { problems = []; break; }
        }
        if (!text) msg = problems.length ? tr("Private AI's draft was not right ({problems}), so Quiet Proof used its template.", { problems: problems.join("; ") }) : tr("Private AI could not answer, so Quiet Proof used its template.");
      }
      if (!text) { text = templateChangeOrder(outs, opts); how = deviceBadge(tr("Template (no AI)"), tr("Processed on this device; nothing was sent")); logEvent("Wrote a change-order reply from a template (no AI)", "device"); }
      // Look the elements up again: a new check may have redrawn the card while the model was writing.
      const ta = $("#sg-reply"), note = $("#sg-note");
      if (!ta) return;
      ta.hidden = false; ta.value = text; co.generated = text; co.reply = text;
      $("#sg-copy").hidden = false; $("#sg-where").innerHTML = how;
      if (edited) { co.edited = edited; $("#sg-restore").hidden = false; }
      if (!slot.isConnected) return;
      note.textContent = msg; // the restore line announces itself (role=status)
      ta.focus();
    } finally {
      const b = $("#sg-write"); if (b) b.disabled = false; $("#sg-check").disabled = false;
      $("#sg-reply")?.removeAttribute("aria-busy");
    }
  }
}
