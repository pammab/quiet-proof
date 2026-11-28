// Projects and time: projects (hourly or fixed price), a timer, manual entries, a weekly view, and "Add hours to an
// invoice" (opens the invoice form filled in; the hours are marked invoiced once that invoice is made). All on this device.
import { esc, icon, money, snackbar } from "../ui.js";
import { getSettings } from "../settings.js";
import { clientsOf } from "./settings.js";
import { makeProject, makeEntry, timerMinutes, weekOf, weekView, invoiceLines, uninvoiced, showDuration, localDay, billedValueCents, splitTimer } from "../time/time.js";
import { loadTime, saveTime, newId } from "../time/store.js";
import { logEvent } from "../privacy-log.js";
import { t as tr, th, locale, currentLang } from "../i18n/i18n.js";

export const title = "Projects & time";
export const lead = "Track hours per project with a timer or by hand, see your week, and put unbilled hours on an invoice. Kept on this device.";
const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "BRL", "MXN"];
const dayName = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
// The column head: the short weekday ("Mon"); in other languages asked for directly (their dates are not "Mon, Nov 24").
const weekday = (d) => (currentLang() === "en" ? dayName(d).split(",")[0] : new Date(`${d}T12:00:00Z`).toLocaleDateString(locale(), { weekday: "short", timeZone: "UTC" }));

export async function render(root, ctx) {
  root.innerHTML = `<div class="grid"><div class="card wide"><p class="muted">${th("Loading…")}</p></div></div>`;
  let data;
  try { data = await loadTime(); } catch { root.innerHTML = `<div class="grid"><div class="card wide"><p class="state-msg warn small">${icon("lock")}<span>${th("The app is locked. Unlock it to see your projects and time.")}</span></p></div></div>`; return; }
  if (!root.isConnected) return;
  let week = localDay(new Date()), msg = "", problems = { project: [], entry: [] }, tick = null;
  const save = async (next, text, focus) => {
    try { data = await saveTime(next); } catch { snackbar(tr("Unlock the app first.")); return false; }
    msg = text; paint(focus); return true;
  };
  function paint(focus) {
    const today = localDay(new Date());
    const active = data.projects.filter((p) => !p.archived);
    const w = weekView(data, week), clients = clientsOf(getSettings().clients);
    const running = data.timer ? data.projects.find((p) => p.id === data.timer.projectId) : null;
    const opts = (sel) => active.map((p) => `<option value="${esc(p.id)}" ${p.id === sel ? "selected" : ""}>${esc(p.name)}</option>`).join("");
    const probs = (list, id) => (list.length ? `<div class="state-msg warn small" role="alert" id="${id}" tabindex="-1">${icon("warning")}<ul>${list.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "");
    // "running for {time}": th() escapes its values, so the time goes in as a marker ("\u0001") that is then swapped for the
    // live <span id="tm-elapsed"> (the timer updates it), wherever the language puts it in the sentence.
    root.innerHTML = `<div class="grid">
      ${msg ? `<p class="state-msg ok small wide" role="status">${icon("check")}<span>${esc(msg)}</span></p>` : ""}
      <section class="card wide" aria-labelledby="tm-timer-h"><h2 id="tm-timer-h" tabindex="-1">${icon("hourglass")} ${th("Timer")}</h2>
        ${running ? `<p><b>${esc(running.name)}</b> · ${th("running for {time}", { time: "\u0001" }).replace("\u0001", `<span id="tm-elapsed">${showDuration(timerMinutes(data.timer))}</span>`)}${timerMinutes(data.timer) >= 24 * 60 ? ` <b class="bad-text">${th("— stopped counting at 24 hours: check the time")}</b>` : ""} ${th("(since {time})", { time: new Date(data.timer.startedAt).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" }) })}</p>
          <div class="btn-row"><button class="btn" type="button" id="tm-stop">${icon("pause")}${th("Stop and save")}</button><button class="btn ghost" type="button" id="tm-discard">${th("Discard")}</button></div>`
        : active.length ? `<div class="tm-row"><label>${th("Project")} <select id="tm-proj">${opts()}</select></label><button class="btn" type="button" id="tm-start">${icon("alarm")}${th("Start")}</button></div>
          <p class="small muted">${th("The timer keeps running if you close the tab; it stops at 24 hours.")}</p>` : `<p class="small muted">${th("Add a project first.")}</p>`}
      </section>
      <section class="card wide" aria-labelledby="tm-week-h"><div class="row-head"><h2 id="tm-week-h" tabindex="-1" style="margin:0">${icon("calendar")} ${th("Week of {date}", { date: dayName(w.days[0]) })}</h2>
        <div class="btn-row"><button class="btn ghost small-btn" type="button" data-week="-7" aria-label="${esc(tr("Previous week"))}">${th("‹ Previous")}</button><button class="btn ghost small-btn" type="button" data-week="0">${th("This week")}</button><button class="btn ghost small-btn" type="button" data-week="7" aria-label="${esc(tr("Next week"))}">${th("Next ›")}</button></div></div>
        ${w.rows.length ? `<div class="tm-scroll" tabindex="0" role="region" aria-label="${esc(tr("Hours, week of {date}", { date: dayName(w.days[0]) }))}"><table class="tm-week"><thead><tr><th scope="col">${th("Project")}</th>${w.days.map((d) => `<th scope="col" class="num${d === today ? " tm-today" : ""}">${esc(weekday(d))}<span class="small muted"> ${esc(d.slice(8))}</span>${d === today ? `<span class="tm-dot" aria-hidden="true">•</span><span class="sr-only"> ${th("(today)")}</span>` : ""}</th>`).join("")}<th scope="col" class="num">${th("Total")}</th><th scope="col" class="num">${th("Value")}</th></tr></thead>
          <tbody>${w.rows.map((r) => `<tr><th scope="row">${esc(r.project.name)}${r.project.client ? `<div class="small muted">${esc(r.project.client)}</div>` : ""}</th>${r.per.map((m) => `<td class="num">${m ? showDuration(m) : `<span class="muted" aria-hidden="true">–</span><span class="sr-only">${th("none")}</span>`}</td>`).join("")}<td class="num"><b>${showDuration(r.total)}</b></td><td class="num">${r.valueCents != null ? money(r.valueCents / 100, r.project.currency) : `<span class="small muted">${th("fixed price")}</span>`}</td></tr>`).join("")}</tbody>
          <tfoot><tr><th scope="row">${th("All projects")}</th>${w.perDay.map((m) => `<td class="num">${m ? showDuration(m) : ""}</td>`).join("")}<td class="num"><b>${showDuration(w.total)}</b></td><td></td></tr></tfoot></table></div>
          <p class="small muted">${th("Hours as h:mm. Value = hours rounded to 2 decimals (as an invoice shows them) × the project's hourly rate, worked out by the app.")}</p>
          ${(() => { const list = data.entries.filter((x) => w.days.includes(x.date)).sort((a, b) => a.date.localeCompare(b.date)); return list.length ? `<details class="small"><summary>${th("Entries this week ({n})", { n: list.length })}</summary><ul class="tm-entries">${list.map((x) => { const p = data.projects.find((q) => q.id === x.projectId); return `<li>${esc(x.date)} · ${esc(p?.name || "?")} · ${showDuration(x.minutes)}${x.note ? ` · ${esc(x.note)}` : ""}${x.invoicedIn ? ` · <span class="muted">${th("invoiced in {number}", { number: x.invoicedIn })}</span>` : ` <button class="btn ghost small-btn" type="button" data-del="${esc(x.id)}" aria-label="${esc(tr("Delete {time} hours on {date} for {project}", { time: showDuration(x.minutes), date: x.date, project: p?.name || "" }))}">${th("Delete")}</button>`}</li>`; }).join("")}</ul></details>` : ""; })()}` : `<p class="small muted">${th("No projects yet.")}</p>`}
      </section>
      <section class="card wide" aria-labelledby="tm-add-h"><h2 id="tm-add-h" tabindex="-1">${icon("add")} ${th("Add time by hand")}</h2>
        ${active.length ? `${probs(problems.entry, "tm-entry-prob")}<form id="tm-entry" class="tm-form" novalidate>
          <label>${th("Project")} <select name="projectId">${opts()}</select></label>
          <label>${th("Date")} <input name="date" type="date" value="${today}" max="${today}"></label>
          <label>${th("Time")} <span class="small muted">${th("(1:30, 1.5 or 45m)")}</span><input name="duration" maxlength="10" inputmode="decimal"></label>
          <label>${th("Note")} <span class="small muted">${th("(optional)")}</span><input name="note" maxlength="140"></label>
          <div class="btn-row"><button class="btn" type="submit">${th("Add the time")}</button></div></form>` : `<p class="small muted">${th("Add a project first.")}</p>`}
      </section>
      <section class="card wide" aria-labelledby="tm-proj-h"><h2 id="tm-proj-h" tabindex="-1">${icon("doc")} ${th("Projects")}</h2>
        ${active.length ? `<ul class="tm-projects">${active.map((p) => {
          const open = uninvoiced(data, p.id), mins = open.reduce((a, e) => a + e.minutes, 0);
          return `<li><div><b>${esc(p.name)}</b>${p.client ? ` · ${esc(p.client)}` : ""} · ${p.kind === "hourly" ? th("{amount} an hour", { amount: money(p.rateCents / 100, p.currency) }) : th("fixed price {amount}", { amount: money(p.priceCents / 100, p.currency) })}
            <div class="small muted">${p.kind === "fixed" && p.billedIn ? `${th("Billed in invoice {number}", { number: p.billedIn })}${mins ? ` · ${th("{time} hours logged since", { time: showDuration(mins) })}` : ""}` : `${th("Not invoiced yet: {time} hours", { time: showDuration(mins) })}${p.kind === "hourly" && mins ? ` · ${money(billedValueCents(mins, p.rateCents) / 100, p.currency)}` : ""}`}</div></div>
            <div class="btn-row">${(p.kind === "hourly" ? mins : !p.billedIn) ? `<button class="btn tonal small-btn" type="button" data-bill="${esc(p.id)}" aria-label="${esc(tr("Add the hours of {name} to an invoice", { name: p.name }))}">${icon("doc")}${th("Add hours to an invoice")}</button>` : ""}
              <button class="btn ghost small-btn" type="button" data-archive="${esc(p.id)}" aria-label="${esc(tr("Archive {name}", { name: p.name }))}">${th("Archive")}</button></div></li>`;
        }).join("")}</ul>` : ""}
        ${data.projects.some((p) => p.archived) ? `<details class="small"><summary>${th("Archived projects")}</summary><ul class="tm-entries">${data.projects.filter((p) => p.archived).map((p) => `<li>${esc(p.name)} <button class="btn ghost small-btn" type="button" data-restore="${esc(p.id)}" aria-label="${esc(tr("Restore {name}", { name: p.name }))}">${th("Restore")}</button></li>`).join("")}</ul></details>` : ""}
        ${probs(problems.project, "tm-proj-prob")}
        <details ${active.length ? "" : "open"}><summary>${th("New project")}</summary><form id="tm-project" class="tm-form" novalidate>
          <label>${th("Name")} <input name="name" maxlength="80"></label>
          <label>${th("Client")} <input name="client" maxlength="80" list="tm-clients"><datalist id="tm-clients">${clients.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist></label>
          <fieldset class="tm-kind"><legend class="small">${th("Price")}</legend><label><input type="radio" name="kind" value="hourly" checked> ${th("Hourly rate")}</label><label><input type="radio" name="kind" value="fixed"> ${th("Fixed price")}</label></fieldset>
          <label>${th("Amount")} <input name="amount" inputmode="decimal" maxlength="12"></label>
          <label>${th("Currency")} <select name="currency">${CURRENCIES.map((c) => `<option ${c === (ctx.profile?.currency || "USD") ? "selected" : ""}>${c}</option>`).join("")}</select></label>
          <div class="btn-row"><button class="btn" type="submit">${icon("add")}${th("Add project")}</button></div></form></details>
      </section></div>`;
    if (focus) root.querySelector(focus)?.focus();
    clearInterval(tick);
    if (data.timer) tick = setInterval(() => { const el = root.querySelector("#tm-elapsed"); if (!el || !root.isConnected) return clearInterval(tick); el.textContent = showDuration(timerMinutes(data.timer)); }, 15000);
  }

  root.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target), v = (k) => String(fd.get(k) ?? "");
    if (e.target.id === "tm-project") {
      const r = makeProject({ name: v("name"), client: v("client"), kind: v("kind"), amount: v("amount"), currency: v("currency") }, { projects: data.projects, id: newId() });
      if (!r.ok) { problems.project = r.problems; msg = ""; paint("#tm-proj-prob"); root.querySelector("#tm-project")?.closest("details")?.setAttribute("open", ""); for (const [k, x] of fd.entries()) { if (k === "kind") { const rb = root.querySelector(`#tm-project [name="kind"][value="${x}"]`); if (rb) rb.checked = true; continue; } const el = root.querySelector(`#tm-project [name="${k}"]`); if (el) el.value = x; } return; }
      problems.project = [];
      await save({ ...data, projects: [...data.projects, r.project] }, tr("Project “{name}” added.", { name: r.project.name }), "#tm-proj-h");
    }
    if (e.target.id === "tm-entry") {
      const r = makeEntry({ projectId: v("projectId"), date: v("date"), duration: v("duration"), note: v("note") }, { data, id: newId(), today: localDay(new Date()) });
      if (!r.ok) { problems.entry = r.problems; msg = ""; paint("#tm-entry-prob"); for (const [k, x] of fd.entries()) { const el = root.querySelector(`#tm-entry [name="${k}"]`); if (el) el.value = x; } return; }
      problems.entry = [];
      week = r.entry.date;
      await save({ ...data, entries: [...data.entries, r.entry] }, tr("Added {time} hours on {date}.", { time: showDuration(r.entry.minutes), date: r.entry.date }), "#tm-week-h");
    }
  });
  root.addEventListener("click", async (e) => {
    const t = e.target;
    const wk = t.closest("[data-week]");
    if (wk) { const n = Number(wk.dataset.week); week = n ? weekOf(week)[0] : localDay(new Date()); if (n) week = new Date(Date.parse(`${week}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10); msg = ""; paint("#tm-week-h"); return; }
    if (t.closest("#tm-start")) { await save({ ...data, timer: { projectId: root.querySelector("#tm-proj").value, startedAt: new Date().toISOString() } }, tr("Timer started."), "#tm-stop"); logEvent("Started a timer (on this device)", "device"); return; }
    if (t.closest("#tm-discard")) { if (!window.confirm(tr("Discard the running time?"))) return; await save({ ...data, timer: null }, tr("Timer discarded."), "#tm-timer-h"); return; }
    if (t.closest("#tm-stop")) {
      // Split at midnight, so each day gets its own time (a long timer can be saved).
      if (timerMinutes(data.timer) >= 24 * 60 && !window.confirm(tr("The timer stopped counting at 24 hours (it may have been left running). Save 24 hours anyway? Choose Cancel to keep it running; then use Discard and add the real time by hand."))) return;
      const parts = splitTimer(data.timer.startedAt), added = [];
      let probe = data;
      for (const part of parts) {
        const r = makeEntry({ projectId: data.timer.projectId, date: part.date, duration: showDuration(part.minutes), note: "Timer" }, { data: probe, id: newId(), today: localDay(new Date()) });
        if (!r.ok) { snackbar(`${r.problems[0]} ${tr("The timer keeps running: add the time by hand, then discard it.")}`); return; }
        added.push(r.entry); probe = { ...probe, entries: [...probe.entries, r.entry] };
      }
      const mins = added.reduce((a, x) => a + x.minutes, 0);
      week = added.at(-1).date;
      await save({ ...data, timer: null, entries: [...data.entries, ...added] }, added.length > 1 ? tr("Saved {time} hours from the timer, split over {n} days.", { time: showDuration(mins), n: added.length }) : tr("Saved {time} hours from the timer.", { time: showDuration(mins) }), "#tm-week-h");
      return;
    }
    const arch = t.closest("[data-archive]")?.dataset.archive;
    if (arch && data.timer?.projectId === arch) { snackbar(tr("Stop or discard the timer for this project first.")); return; }
    const rest = t.closest("[data-restore]")?.dataset.restore;
    if (rest) { await save({ ...data, projects: data.projects.map((x) => (x.id === rest ? { ...x, archived: false } : x)) }, tr("Project restored."), "#tm-proj-h"); return; }
    const del = t.closest("[data-del]")?.dataset.del;
    if (del) { const x = data.entries.find((q) => q.id === del); if (!x || x.invoicedIn || !window.confirm(tr("Delete {time} hours on {date}?", { time: showDuration(x.minutes), date: x.date }))) return; await save({ ...data, entries: data.entries.filter((q) => q.id !== del) }, tr("Entry deleted."), "#tm-week-h"); return; }
    if (arch) { const p = data.projects.find((x) => x.id === arch); if (!window.confirm(tr("Archive “{name}”? Its hours stay in past weeks; you can restore it.", { name: p.name }))) return; await save({ ...data, projects: data.projects.map((x) => (x.id === arch ? { ...x, archived: true } : x)) }, tr("“{name}” archived.", { name: p.name }), "#tm-proj-h"); return; }
    const bill = t.closest("[data-bill]")?.dataset.bill;
    if (bill) {
      const lines = invoiceLines(data, bill);
      if (!lines) { snackbar(tr("No hours to invoice for this project.")); return; }
      ctx.invoicePrefill = { ...lines, projectId: bill }; // read by the Invoices page; the hours are marked invoiced only when the invoice is made
      ctx.go("invoices");
    }
  });
  paint();
}
