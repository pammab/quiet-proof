// "Talk to AI" about one news item: a small chat panel. Answers are written on this device when private AI is ready;
// otherwise (or if it fails) by cloud AI after the privacy receipt shows exactly what is sent: the news item's public
// fields, the question and the last few turns. None of the user's documents are ever part of it.
import { esc, icon, badge, snackbar } from "../ui.js";
import { chatPayload, newFigures, CHAT_INSTRUCTIONS, CHAT_MAX_Q } from "../news/news.js";
import { buildCloudPrompt } from "../cloud/payloads.js";
import { cloudWrite } from "../cloud/receipt.js";
import { logEvent } from "../privacy-log.js";
import { getSettings } from "../settings.js";
import { t as tr, th } from "../i18n/i18n.js";
import { xlText, xlBar } from "../i18n/translate-ui.js";

export function openChat(ctx, item, opener) {
  const d = document.createElement("dialog");
  d.className = "receipt nw-chat";
  d.setAttribute("aria-labelledby", "nc-h");
  d.setAttribute("aria-describedby", "nc-item");
  const deviceOnly = getSettings().aiPrivacy === "device";
  const history = [];
  let busy = false;
  d.innerHTML = `<div class="bk">
    <div class="bk-top"><h2 id="nc-h" tabindex="-1">${icon("chip")} ${th("Talk to AI about this news")}</h2><button class="icon-btn" type="button" data-x aria-label="${esc(tr("Close"))}">${icon("close")}</button></div>
    <div class="nc-item" id="nc-item" data-xl><a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${xlText(item.title)}<span class="sr-only"> ${th("(opens in a new tab)")}</span></a>
      <div class="small muted">${esc(item.source)}${item.snippet ? ` · ${xlText(item.snippet.slice(0, 160))}` : ""}</div>${xlBar()}</div>
    <p class="small muted">${th("AI sees only this headline, its short summary, the source, the date, the link, your questions and its last answers in this chat — never your documents.")} ${deviceOnly ? th("Private AI on this device answers (cloud AI is off in Profile & settings).") : th("Private AI on this device answers when it is ready; otherwise cloud AI does, after you approve exactly what is sent.")} ${th("Answers can be wrong: read the article, and this is not legal, tax or financial advice.")}</p>
    <ol class="nc-log" id="nc-log"></ol><p class="sr-only" id="nc-live" aria-live="polite"></p>
    <form id="nc-f" class="nc-form" novalidate>
      <label for="nc-q">${th("Your question")}</label>
      <textarea id="nc-q" rows="2" maxlength="${CHAT_MAX_Q}" placeholder="${esc(tr("e.g. What could this mean for a freelance designer?"))}"></textarea>
      <div class="btn-row"><button class="btn" type="submit" id="nc-ask">${icon("chip")}${th("Ask")}</button></div>
      <p class="small" id="nc-msg" role="status"></p>
    </form></div>`;
  const $ = (s) => d.querySelector(s);
  const paint = () => { // adds the newest answer only (earlier ones stay as they are)
    const t = history[history.length - 1];
    $("#nc-log").insertAdjacentHTML("beforeend", [t].map((t) => `<li><p class="nc-q"><b>${th("You:")}</b> ${esc(t.q)}</p>
      <div class="nc-a" data-xl><div class="row-head"><b>AI</b>${badge(t.source)}</div>${xlText(t.a, "p")}${xlBar()}
      ${t.odd.length ? `<p class="small bad-text">${icon("warning")} ${th("The answer has figures that are not in the headline or summary ({figures}). Check them in the article.", { figures: t.odd.join(", ") })}</p>` : ""}</div></li>`).join(""));
    $("#nc-live").textContent = tr("AI answered: {answer}", { answer: t.a });
  };
  async function ask(q) {
    const payload = chatPayload(item, q, history);
    let text = null, source = null;
    if (ctx.ai.deviceReady?.() && ctx.ai.writeOnDevice) {
      // In "on this device only" mode a failure here is final: no second (receipt) step for the same on-device run.
      try {
        const r = await ctx.ai.writeOnDevice("news-chat", buildCloudPrompt(CHAT_INSTRUCTIONS, payload));
        if (String(r?.text || "").trim()) { text = String(r.text).trim(); source = "ON_DEVICE"; }
      } catch { if (deviceOnly) return { error: tr("Private AI on this device could not answer. Cloud AI is off, so nothing was sent. Try again.") }; }
      if (!text && deviceOnly) return { error: tr("Private AI on this device gave an empty answer. Nothing was sent. Try again.") };
    }
    if (!text) {
      const r = await cloudWrite(ctx.ai, { task: "news-chat", title: "Ask AI about this news item", purpose: "AI will answer your question about this news item.", instructions: CHAT_INSTRUCTIONS, payload,
        facts: ["Only the news item, your question and this chat's last answers are included: none of your documents."] });
      if (r.cancelled) return { cancelled: true };
      if (!r.ok) return { error: r.error };
      text = r.text; source = r.source;
    } else logEvent("Answered a question about a news item on this device (nothing sent)", "device");
    return { text: text.slice(0, 1500), source };
  }
  d.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const q = $("#nc-q").value.trim(), msg = $("#nc-msg");
    if (!q) { msg.textContent = tr("Type a question first."); $("#nc-q").focus(); return; }
    busy = true; $("#nc-ask").disabled = true; $("#nc-ask").innerHTML = `${icon("hourglass")}${th("Thinking…")}`; msg.textContent = ""; $("#nc-live").textContent = tr("Thinking…");
    try {
      const r = await ask(q);
      if (!d.isConnected) { if (r.text) snackbar(tr("The chat was closed before the answer arrived.")); return; }
      if (r.cancelled) { msg.textContent = tr("Cancelled. Nothing was sent."); return; }
      if (r.error) { msg.textContent = r.error; return; }
      history.push({ q, a: r.text, source: r.source, odd: newFigures(r.text, item) });
      $("#nc-q").value = ""; paint();
    } finally {
      if (d.isConnected) { busy = false; $("#nc-ask").disabled = false; $("#nc-ask").innerHTML = `${icon("chip")}${th("Ask")}`; $("#nc-q").focus(); }
    }
  });
  d.addEventListener("click", (e) => { if (e.target.closest("[data-x]")) d.close(); });
  d.addEventListener("close", () => { d.remove(); if (opener && document.body.contains(opener)) opener.focus(); else snackbar(tr("Chat closed")); }, { once: true });
  document.body.append(d);
  d.showModal();
  $("#nc-q").focus();
  return d;
}
