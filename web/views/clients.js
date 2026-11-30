// Clients page (mini CRM): a card per client, built by code from the invoices, payments and confirmations already on this
// device. The list itself (names and other names) is the one used to match bank lines; it is kept in this browser only.
import { esc, icon, money, snackbar } from "../ui.js";
import { crossCheck, localToday } from "../checks/crosscheck.js";
import { listDocs } from "../intake/intake.js";
import { confirmationsForChecks } from "../confirm/requests.js";
import { getSettings, setSetting } from "../settings.js";
import { clientsOf } from "./settings.js";
import { t as tr, th, locale } from "../i18n/i18n.js";
import { clientBook, saveClient, mergeClients, removeClient, ON_TIME_GRACE, DEFAULT_TERMS, MAX_ALIASES } from "../clients/clients.js";

export const title = "Clients";
export const lead = "Each client's invoices, payments, on-time record and confirmations, worked out on this device from your documents. Nothing is sent.";

const day = (iso) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale(), { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : tr("no date"));
const sums = (o, main) => Object.entries(o).sort(([a], [b]) => (a === main ? -1 : b === main ? 1 : a.localeCompare(b))).map(([c, v]) => money(v, c)).join(" + ") || money(0, main);

export async function render(root, ctx) {
  root.innerHTML = `<div class="grid"><div class="card wide"><p class="muted">${th("Loading your clients…")}</p></div></div>`;
  const docs = await listDocs();
  const list = () => clientsOf(getSettings().clients);
  const runCheck = () => crossCheck(docs, { today: localToday(), confirmations: confirmationsForChecks(getSettings().confirmRequests || []), countAsIncome: getSettings().countAsIncome || [], confirmedRepairs: getSettings().confirmedRepairs || [], clients: list() });
  let check = await runCheck();
  if (!root.isConnected) return;
  const invoices = docs.filter((d) => d.kind === "invoice" && ["green", "yellow"].includes(d.status) && d.data);
  let editing = null, msg = "";

  // The cross-check uses the client list (other names match bank lines), so it runs again after every change.
  const save = async (next, text, focus) => { setSetting("clients", next); msg = text; check = await runCheck(); if (!root.isConnected) return; paint(focus); };
  function paint(focusSel) {
    const clients = list();
    const book = clientBook({ invoices, check, requests: getSettings().confirmRequests || [], clients, today: localToday() });
    const form = (i, c = { name: "", aliases: [] }) => `<form class="cl-form" data-form="${i}" novalidate>
        <label>${th("Client name")} <input name="name" maxlength="60" value="${esc(c.name)}" required></label>
        <label>${th("Other names")} <span class="small muted">${th("(how they appear on bank statements, comma-separated)")}</span><input name="aliases" maxlength="400" value="${esc((c.aliases || []).join(", "))}"></label>
        <div class="btn-row"><button class="btn" type="submit">${i < 0 ? `${icon("add")}${th("Add client")}` : th("Save")}</button>${i >= 0 ? `<button class="btn ghost" type="button" data-cancel>${th("Cancel")}</button>` : ""}</div>
        <p class="small" role="status" data-msg></p></form>`;
    root.innerHTML = `<div class="grid">
      <section class="card wide" aria-labelledby="cl-add-h"><h2 id="cl-add-h" tabindex="-1">${icon("person")} ${th("Your clients")}</h2>
        <p class="small muted">${clients.length === 1 ? th("1 client listed.") : th("{n} clients listed.", { n: clients.length })} ${Object.keys(book.unassigned).length
          ? th("Received in all: **{amount}** (deposits found in your statements). Not linked to a listed client: {other} (add the names those deposits use as a client's other names).", { amount: sums(book.totals, book.mainCurrency), other: sums(book.unassigned, book.mainCurrency) })
          : th("Received in all: **{amount}** (deposits found in your statements).", { amount: sums(book.totals, book.mainCurrency) })} ${th("Shares are of your income in the same currency.")} ${th("“On time” means paid within the invoice's terms plus {grace} days ({terms} days when the invoice has no due date), as matched by the app; an overdue open invoice counts as not on time.", { grace: ON_TIME_GRACE, terms: DEFAULT_TERMS })} ${th("Deposits more than 45 days after an invoice are not matched to it.")}</p>
        ${msg ? `<p class="state-msg ok small" role="status">${icon("check")}<span>${esc(msg)}</span></p>` : ""}
        ${book.unlisted.length ? `<div class="cl-unlisted"><p class="small">${th("**Names on your invoices that are not in your list**")}</p><ul>${book.unlisted.map((u) => `<li>${esc(u.name)} <span class="small muted">${u.invoices === 1 ? th("(1 invoice)") : th("({n} invoices)", { n: u.invoices })}</span> <button class="btn ghost small-btn" type="button" data-addname="${esc(u.name)}">${icon("add")}${th("Add as a client")}</button></li>`).join("")}</ul></div>` : ""}
        <details class="cl-add" ${clients.length ? "" : "open"}><summary>${th("Add a client")}</summary>${form(-1)}</details>
      </section>
      ${book.rows.map((r, n) => {
        const i = r.index;
        const others = clients.filter((_, k) => k !== i);
        const paidCount = r.onTime + r.late;
        return `<section class="card wide cl-card" aria-labelledby="cl-h-${i}"><div class="row-head"><h2 id="cl-h-${i}" tabindex="-1" style="margin:0">${esc(r.name)}</h2>
          <div class="btn-row"><button class="btn ghost small-btn" type="button" data-edit="${i}" aria-label="${esc(tr("Edit {name}", { name: r.name }))}">${th("Edit")}</button></div></div>
          ${r.aliases.length ? `<p class="small muted">${th("Also appears as: {names}", { names: r.aliases.join(", ") })}</p>` : ""}
          ${editing === i ? form(i, clients[i]) : ""}
          <dl class="cl-stats">
            <div><dt>${th("Received")}</dt><dd>${esc(sums(r.received, book.mainCurrency))}</dd></div>
            <div><dt>${th("Share of your income")}</dt><dd>${Object.keys(r.shares).length ? Object.entries(r.shares).map(([c, v]) => `${v}%${Object.keys(book.totals).length > 1 ? ` <span class="small muted">${th("of {currency}", { currency: c })}</span>` : ""}`).join(", ") : "0%"}</dd></div>
            <div><dt>${th("Paid on time")}</dt><dd>${paidCount ? `${th("{n} of {total}", { n: r.onTime, total: paidCount })}${r.overdue.length ? ` <span class="small muted">${(r.overdue.length === 1 ? th("(incl. 1 overdue)") : th("(incl. {n} overdue)", { n: r.overdue.length }))}</span>` : ""}${r.avgPaidDays != null ? ` <span class="small muted">${(r.avgPaidDays === 1 ? th("(paid 1 day after the invoice on average)") : th("(paid {n} days after the invoice on average)", { n: r.avgPaidDays }))}</span>` : ""}` : `<span class="muted">${th("no matched payments or overdue invoices yet")}</span>`}</dd></div>
            <div><dt>${th("Open invoices")}</dt><dd>${r.open.length ? `${r.open.length} · ${esc(sums(r.open.reduce((o, x) => ((o[x.currency] = (o[x.currency] || 0) + (x.stillDue ?? x.total)), o), {}), book.mainCurrency))}` : th("none")}${r.handPaid ? ` <span class="small muted">${(r.handPaid === 1 ? th("(1 marked paid by you)") : th("({n} marked paid by you)", { n: r.handPaid }))}</span>` : ""}${r.overdue.length ? ` <span class="cl-over">${(r.overdue.length === 1 ? th("1 overdue") : th("{n} overdue", { n: r.overdue.length }))}</span>` : ""}</dd></div>
            <div><dt>${th("Client confirmations")}</dt><dd>${(r.confirmed === 1 ? th("1 confirmed") : th("{n} confirmed", { n: r.confirmed }))}${r.paymentOnly ? `, ${th("{n} payment only", { n: r.paymentOnly })}` : ""}${r.pending ? `, ${(r.pending === 1 ? th("1 waiting") : th("{n} waiting", { n: r.pending }))}` : ""}</dd></div>
          </dl>
          ${r.work.length ? `<p class="small">${th("**Work:**")} ${r.work.map(esc).join(", ")}</p>` : ""}
          ${r.invoices.length ? `<details class="small"><summary>${th("Invoices ({n})", { n: r.invoices.length })}</summary><ul class="cl-inv">${r.invoices.map((x) => {
            const ov = r.overdue.find((o) => o.id === x.id);
            return `<li><span>${esc(x.number)} · ${day(x.date)} · ${money(x.total, x.currency)}</span> <span class="${x.paid ? (x.paidDays <= x.terms + ON_TIME_GRACE ? "cl-ok" : "cl-late") : ov ? "cl-over" : "muted"}">${x.unsure ? th("deposit found; payer name not checked yet") : x.handPaid ? th("marked paid by you (self-reported)") : x.paid ? (x.paidDays <= x.terms + ON_TIME_GRACE ? (x.paidDays === 1 ? th("paid 1 day after the invoice") : th("paid {n} days after the invoice", { n: x.paidDays })) : th("paid {n} days after the invoice (terms: {terms} days)", { n: x.paidDays, terms: x.terms })) : ov ? (x.stillDue != null ? (ov.daysOver === 1 ? th("overdue 1 day, {amount} still due (partly paid, self-reported)", { amount: money(x.stillDue, x.currency) }) : th("overdue {n} days, {amount} still due (partly paid, self-reported)", { n: ov.daysOver, amount: money(x.stillDue, x.currency) })) : ov.daysOver === 1 ? th("overdue 1 day") : th("overdue {n} days", { n: ov.daysOver })) : x.stillDue != null ? th("open, {amount} still due (partly paid, self-reported)", { amount: money(x.stillDue, x.currency) }) : th("open")}</span></li>`;
          }).join("")}</ul></details>` : `<p class="small muted">${th("No invoices from this client in your documents yet.")}</p>`}
          <details class="small cl-more"><summary>${th("Merge or remove")}</summary>
            ${others.length ? `<label>${th("Merge another client into {name}", { name: r.name })} <select data-mergefrom="${i}"><option value="">${th("Choose a client…")}</option>${clients.map((c, k) => (k === i ? "" : `<option value="${k}">${esc(c.name)}</option>`)).join("")}</select></label>
              <button class="btn ghost small-btn" type="button" data-merge="${i}" aria-label="${esc(tr("Merge into {name}", { name: r.name }))}">${th("Merge")}</button>
              <p class="small muted">${th("The other client's names become other names of {name}; its invoices and payments then count here.", { name: r.name })}</p>` : ""}
            <button class="btn ghost small-btn danger" type="button" data-remove="${i}" aria-label="${esc(tr("Remove {name} from my list", { name: r.name }))}">${th("Remove from my list")}</button>
            <p class="small muted">${th("Removing does not delete documents; their invoices show as “not in your list”.")}</p></details>
        </section>`;
      }).join("")}</div>`;
    if (focusSel) root.querySelector(focusSel)?.focus();
  }

  root.addEventListener("submit", (e) => {
    const f = e.target.closest("[data-form]");
    if (!f) return;
    e.preventDefault();
    const i = Number(f.dataset.form);
    const r = saveClient(list(), i, { name: f.name.value, aliases: f.aliases.value });
    if (r.error) { f.querySelector("[data-msg]").textContent = r.error; f.name.focus(); return; }
    editing = null;
    const name = r.list[i < 0 ? r.list.length - 1 : i].name;
    save(r.list, `${i < 0 ? tr("Added {name}.", { name }) : tr("Saved {name}.", { name })}${r.weak.length ? ` ${tr("Too general to match bank lines (ignored there): {names}.", { names: r.weak.join(", ") })}` : ""}`, `#cl-h-${i < 0 ? r.list.length - 1 : i}`);
  });
  root.addEventListener("click", (e) => {
    const t = e.target;
    const ed = t.closest("[data-edit]");
    if (ed) { editing = Number(ed.dataset.edit); msg = ""; paint(`[data-form="${editing}"] input[name="name"]`); return; }
    if (t.closest("[data-cancel]")) { const i = editing; editing = null; paint(`#cl-h-${i}`); return; }
    const an = t.closest("[data-addname]");
    if (an) {
      const r = saveClient(list(), -1, { name: an.dataset.addname, aliases: [] });
      if (r.error) { snackbar(r.error); return; }
      save(r.list, tr("Added {name}. Edit it to add the names it uses on bank statements.", { name: an.dataset.addname }), "#cl-add-h"); return;
    }
    const mg = t.closest("[data-merge]");
    if (mg) {
      const into = Number(mg.dataset.merge), sel = root.querySelector(`[data-mergefrom="${into}"]`);
      if (!sel.value) { snackbar(tr("Choose the client to merge.")); sel.focus(); return; }
      const from = Number(sel.value), names = list();
      if (!window.confirm(tr("Merge {from} into {into}?", { from: names[from].name, into: names[into].name }))) return;
      const r = mergeClients(names, into, from);
      if (r.error) { snackbar(r.error); return; }
      save(r.list, `${tr("Merged {from} into {into}.", { from: names[from].name, into: names[into].name })}${r.lost.length ? ` ${tr("Only {max} other names are kept; left out: {names}.", { max: MAX_ALIASES, names: r.lost.join(", ") })}` : ""}`, `#cl-h-${into > from ? into - 1 : into}`); return;
    }
    const rm = t.closest("[data-remove]");
    if (rm) {
      const i = Number(rm.dataset.remove), names = list();
      if (!window.confirm(tr("Remove {name} from your client list?", { name: names[i].name }))) return;
      editing = null; save(removeClient(names, i), tr("Removed {name} from your list.", { name: names[i].name }), "#cl-add-h");
    }
  });
  paint();
}
