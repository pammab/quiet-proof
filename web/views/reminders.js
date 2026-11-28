// Payment reminders (Extras tab): late invoices found by code, a reminder written on this device (or by a code
// template when private AI is not available), and a mailto link that opens the user's own email app.
import { esc, icon, money, badge, deviceBadge, snackbar } from "../ui.js";
import { lateInvoices, greeting, reminderPrompt, templateReminder, checkDraft, mailtoLink, DEFAULT_TERMS_DAYS } from "../reminders/late.js";
import { logEvent } from "../privacy-log.js";
import { t as tr, th, locale } from "../i18n/i18n.js";

// dText: the date as it goes into the reminder (English, like the reminder text the client gets); uiDate: on screen.
const dText = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const uiDate = (d) => new Date(d + "T00:00:00Z").toLocaleDateString(locale(), { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export function mountReminders(slot, ctx, { docs, payments, today }) {
  const stillReading = (docs || []).some((d) => ["reading", "waiting"].includes(d.status));
  const list = lateInvoices(docs, payments, today);
  const late = list.filter((x) => x.status === "late"), unknown = list.filter((x) => x.status === "unknown"), notDue = list.filter((x) => x.status === "not-due");
  const row = (x) => {
    const amount = money(x.total, x.currency);
    const due = x.assumedDue ? th("Due {date} (no due date on the invoice: {n} days after it was sent)", { date: uiDate(x.due), n: DEFAULT_TERMS_DAYS }) : th("Due {date}", { date: uiDate(x.due) });
    const seen = x.status === "late"
      ? ` · ${x.lastCovered < today ? th("no payment seen up to {date} (your last statement). Add a newer statement if it may have been paid since.", { date: uiDate(x.lastCovered) }) : th("no payment seen up to {date} (your last statement)", { date: uiDate(x.lastCovered) })}`
      : x.status === "unknown" ? ` · ${th("no bank statement after the due date yet, so Quiet Proof cannot tell if it was paid")}` : "";
    return `<li class="rm-row" data-id="${esc(x.invoiceId)}">
      <div class="rm-main"><b>${esc(x.number || tr("Invoice"))}</b> · ${esc(x.client || tr("client"))} · ${x.partlyPaid ? th("{amount} still due (partly paid)", { amount }) : amount}
        <div class="how">${due}${seen}</div></div>
      ${x.status === "late" ? `<span class="rm-late">${x.daysLate === 1 ? th("1 day past due") : th("{n} days past due", { n: x.daysLate })}</span>` : ""}
      <button class="btn tonal small-btn" data-write="${esc(x.invoiceId)}" aria-expanded="false" aria-controls="rm-panel-${esc(x.invoiceId)}">${icon("mail")}${th("Write a reminder")}</button>
      <div class="rm-panel" id="rm-panel-${esc(x.invoiceId)}" hidden></div></li>`;
  };
  slot.innerHTML = `<div class="card wide" id="rm-card">
    <h2>${icon("alarm")} ${th("Payment reminders")}</h2>
    ${list.length ? `<p class="small muted">${th("Invoices with no matching deposit in your statements. Reminders are written on this device and sent from your own email.")}</p>
      ${late.length ? `<ul class="rm-list">${late.map(row).join("")}</ul>` : `<p class="small">${th("No late invoices.")}</p>`}
      ${unknown.length ? `<details class="small"><summary>${th("Past due, but not covered by a statement yet ({n})", { n: unknown.length })}</summary><ul class="rm-list">${unknown.map(row).join("")}</ul></details>` : ""}
      ${notDue.length ? `<p class="small muted">${notDue.length === 1 ? th("1 unpaid invoice is not due yet.") : th("{n} unpaid invoices are not due yet.", { n: notDue.length })}</p>` : ""}`
      : `<p class="small muted">${stillReading ? th("No unpaid invoices so far: some documents are still being read. Add invoices and bank statements on the Passport page; an invoice without a matching deposit after its due date shows up here.") : th("No unpaid invoices. Add invoices and bank statements on the Passport page; an invoice without a matching deposit after its due date shows up here.")}</p>`}
  </div>`;

  slot.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || !slot.contains(b)) return;
    const li = b.closest(".rm-row");
    const x = list.find((i) => i.invoiceId === li?.dataset.id);
    if (!x) return;
    const panel = li.querySelector(".rm-panel");
    if (b.dataset.write !== undefined) {
      const open = panel.hidden;
      panel.hidden = !open; b.setAttribute("aria-expanded", String(open));
      if (open && !panel.innerHTML) { panel.innerHTML = panelHtml(x); await write(li, x, "friendly"); }
      return;
    }
    if (b.dataset.tone) { panel.querySelectorAll("[data-tone]").forEach((t) => t.setAttribute("aria-pressed", String(t === b))); await write(li, x, b.dataset.tone); }
    if (b.dataset.restore !== undefined) {
      const ta = panel.querySelector("textarea");
      ta.value = li._edited || ta.value; li._edited = null; // _generated stays: a later tone change still sees this as an edit
      panel.querySelector(".rm-restore").hidden = true; updateLink(li, x); ta.focus();
    }
    if (b.dataset.copy !== undefined) {
      try { await navigator.clipboard.writeText(panel.querySelector("textarea").value); snackbar(tr("Reminder copied")); } catch { panel.querySelector("textarea").select(); }
    }
  });
  slot.addEventListener("input", (e) => {
    const li = e.target.closest(".rm-row"); if (!li) return;
    const x = list.find((i) => i.invoiceId === li.dataset.id);
    if (x) updateLink(li, x);
  });

  const facts = (x) => ({ number: x.number, amount: money(x.total, x.currency), partlyPaid: !!x.partlyPaid, dueText: dText(x.due), daysLate: x.daysLate, greeting: greeting(x.client) });
  const panelHtml = (x) => `
    <div class="rm-tools">
      <div class="seg" role="group" aria-label="${esc(tr("Tone"))}"><button type="button" class="seg-btn" data-tone="friendly" aria-pressed="true">${icon("check")}${th("Friendly")}</button><button type="button" class="seg-btn" data-tone="firm" aria-pressed="false">${icon("check")}${th("Firm")}</button></div>
      <span class="rm-where" aria-live="polite"></span>
    </div>
    <label class="sr-only" for="rm-text-${esc(x.invoiceId)}">${th("Reminder text (you can edit it)")}</label>
    <textarea id="rm-text-${esc(x.invoiceId)}" rows="7" aria-busy="true">${th("Writing…")}</textarea>
    <p class="small rm-note" role="status"></p>
    <p class="small rm-restore" hidden>${th("Your edited text was replaced.")} <button type="button" class="btn ghost small-btn" data-restore>${th("Restore my text")}</button></p>
    <label class="rm-email small">${th("Client's email")} <span class="muted">${th("(stays on this device)")}</span><input type="email" autocomplete="off" placeholder="name@company.example"></label>
    <div class="btn-row"><a class="btn" data-mail aria-disabled="true" role="link">${icon("mail")}${th("Open email draft")}</a><button class="btn ghost" type="button" data-copy>${icon("copy")}${th("Copy")}</button></div>`;

  async function write(li, x, tone) {
    const f = facts(x), ta = li.querySelector("textarea"), where = li.querySelector(".rm-where"), note = li.querySelector(".rm-note");
    const req = (li._req = (li._req || 0) + 1); // only the latest tone click may paint
    const edited = li._generated && ta.value !== li._generated ? ta.value : null;
    ta.setAttribute("aria-busy", "true"); ta.readOnly = true; li.querySelector("[data-copy]").disabled = true;
    li.querySelector("[data-mail]").setAttribute("aria-disabled", "true"); li.querySelector("[data-mail]").removeAttribute("href");
    let text, how, msg = "", fromTemplate = false;
    const tplBadge = () => { fromTemplate = true; return deviceBadge(tr("Template (no AI)"), tr("Processed on this device; nothing was sent")); };
    if (ctx.ai.deviceReady?.()) {
      // The AI writes the wording; code checks the facts. One retry with the problems, then the code template.
      let problems = [];
      for (let attempt = 0; attempt < 2 && !text; attempt++) {
        try {
          const prompt = reminderPrompt(f, tone) + (problems.length ? `\nYour last draft had problems: ${problems.join("; ")}. Use the facts exactly.` : "");
          const r = await ctx.ai.writeOnDevice("reminder", prompt);
          problems = checkDraft(r.text, f);
          if (!problems.length) { text = r.text.trim(); how = badge("ON_DEVICE"); }
        } catch { problems = []; break; }
      }
      if (!text) { text = templateReminder(f, tone); how = tplBadge(); msg = problems.length ? tr("Private AI's draft was not right ({problems}), so Quiet Proof used its template.", { problems: problems.join("; ") }) : tr("Private AI could not answer, so Quiet Proof used its template."); }
    } else {
      text = templateReminder(f, tone); how = tplBadge();
      msg = tr("Private AI is not ready on this device, so Quiet Proof wrote this from a template. Nothing was sent anywhere.");
    }
    if (!li.isConnected || req !== li._req) return;
    if (fromTemplate) logEvent("Wrote a payment reminder from a template (no AI)", "device");
    ta.value = text; li._generated = text; ta.removeAttribute("aria-busy"); ta.readOnly = false; li.querySelector("[data-copy]").disabled = false;
    where.innerHTML = how; note.textContent = msg;
    if (edited) { li._edited = edited; li.querySelector(".rm-restore").hidden = false; note.textContent = `${msg ? msg + " " : ""}${tr("Your edited text was replaced; you can restore it.")}`; }
    updateLink(li, x);
  }
  function updateLink(li, x) {
    const a = li.querySelector("[data-mail]");
    if (!a || li.querySelector("textarea").readOnly) return;
    a.href = mailtoLink(li.querySelector(".rm-email input").value.trim(), facts(x), li.querySelector("textarea").value);
    a.removeAttribute("aria-disabled"); a.removeAttribute("role");
  }
}
