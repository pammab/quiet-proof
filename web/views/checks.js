// Cross-checks panel (inside the Passport tab): statement totals, duplicates, dates, invoice ↔ deposit matches and the
// evidence level of every payment. Runs on this device whenever the documents change.
import { esc, money, badge, mark, deviceBadge } from "../ui.js";
import { crossCheck, makeAskName, LEVELS, LEVEL_TEXT, localToday } from "../checks/crosscheck.js";
import { logEvent } from "../privacy-log.js";
import { clientsOf } from "./settings.js";
import { getSettings, setSetting } from "../settings.js";
import { confirmationsForChecks } from "../confirm/requests.js";
import { t, th, msg } from "../i18n/i18n.js";

// Evidence levels in the current language (the English wording is LEVEL_TEXT in checks/crosscheck.js).
const levelLabel = (l) => ({ "self-reported": t("Self-reported"), documented: t("Documented"), "cross-checked": t("Cross-checked"), "client-confirmed": t("Client-confirmed") }[l]);
const levelMeaning = (l) => ({
  "self-reported": t("only your own invoice or entry supports it; no bank document shows the money arriving."),
  documented: t("the deposit appears in a bank statement you added."),
  "cross-checked": t("one of your invoices matches a deposit in a bank statement (amount, date and payer name)."),
  "client-confirmed": t("confirmed through a link sent to the client (Quiet Proof cannot see who opened it)."),
}[l] || LEVEL_TEXT[l]);
export const levelChip = (l) => `<span class="lvl lvl-${l}" title="${esc(`${levelLabel(l)}: ${levelMeaning(l)}`)}">${esc(levelLabel(l))}</span>`;

let last = null;
export const lastResult = () => last;
const listeners = new Set();
export const onChecks = (fn) => (listeners.add(fn), () => listeners.delete(fn));

export function mount(root, ctx) {
  const askName = makeAskName(ctx.ai);
  root.innerHTML = `<div class="card wide" id="checks-card" hidden>
      <h2>${th("Checks")} <span id="checks-where"></span></h2>
      <p class="small muted">${th("Code adds up every statement and compares invoices with deposits. The private AI only answers one question, on this device: is this bank line from this client?")}</p>
      <div id="checks-body"></div>
    </div>`;
  let timer = null, run = 0;
  let lastDocs = [];
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-count]");
    if (!b) return;
    const list = new Set(getSettings().countAsIncome || []);
    if (b.dataset.undo) list.delete(b.dataset.count); else list.add(b.dataset.count);
    setSetting("countAsIncome", [...list]);
    logEvent(b.dataset.undo ? "Chose: do not count a deposit as income" : "Chose: count a deposit as income", "note");
    update(lastDocs);
  });
  ctx.recheck = () => update(lastDocs);
  const update = (docs) => {
    lastDocs = docs;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++run;
      if (docs.some((d) => d.status === "reading")) return; // wait until reading is done
      const before = ctx.ai.callLog().length;
      // "Check payer names with private AI" (Profile & settings): off = code and your client list only.
      const res = await crossCheck(docs, { askName: getSettings().aiNameCheck === false ? undefined : askName, today: ctx.today || localToday(), confirmations: confirmationsForChecks(getSettings().confirmRequests), countAsIncome: getSettings().countAsIncome || [], clients: clientsOf(getSettings().clients) });
      if (mine !== run || !root.isConnected) return;
      const asked = ctx.ai.callLog().slice(before).filter((c) => c.task === "payer-match").length;
      if (asked) logEvent(`Checked ${asked} payer name(s) against invoices`, "device");
      last = res;
      listeners.forEach((fn) => fn(res));
      paint(root, res, asked);
    }, 150);
  };
  return { update };
}

function paint(root, r, asked) {
  const card = root.querySelector("#checks-card");
  const any = r.arithmetic.length || r.payments.length;
  card.hidden = !any;
  if (!any) return;
  root.querySelector("#checks-where").innerHTML = asked || r.matches.some((m) => m.nameBy === "on-device AI") ? badge("ON_DEVICE") : deviceBadge(t("On your device (code)"));
  const total = r.payments.length || 1;
  const issues = [
    ...r.duplicates.map((d) => d.kind === "line"
      ? th("{name}: “{line}” ({amount}, {date}) is already in {first}, so it is counted once.", { name: d.name, line: d.line.description, amount: money(d.line.amount), date: d.line.date, first: d.firstIn })
      : th("{name}: invoice {number} is a duplicate of {first}, so it is counted once.", { name: d.name, number: d.number || "", first: d.firstIn })),
    ...r.dateIssues.map((d) => `${esc(d.name)}: ${esc(msg(d.text, d))}`),
    // Messages written by the checking code come with a twin (msg() shows it in the current language).
    ...r.notCounted.map((n) => `${th("“{line}” ({amount}, {date}) is not counted as income: it looks like {why}.", { line: n.description, amount: money(n.amount, n.currency), date: n.date, why: msg(n.why, n.whyK) })}
      <button class="btn ghost small-btn" data-count="${esc(n.key)}">${th("Count as income")}</button>`),
    ...r.nameMismatches.map((m) => th("Invoice {number} ({client}) has the same amount as “{line}”, but the payer name is different, so they are not matched.", { number: m.invoice || "", client: m.client || "", line: m.line })),
  ];
  root.querySelector("#checks-body").innerHTML = `
    ${r.waiting ? `<p class="state-msg warn small">${r.waiting === 1 ? th("1 document is still waiting to be read on this device, so it is not in these checks yet.") : th("{n} documents are still waiting to be read on this device, so they are not in these checks yet.", { n: r.waiting })}</p>` : ""}
    <div class="levels" role="list" aria-label="${esc(t("Payments by evidence level"))}">
      ${LEVELS.map((l) => `<div class="lvl-count" role="listitem">${levelChip(l)}<b>${r.counts[l]}</b>
        <div class="lvl-bar"><i class="lvl-fill-${l}" style="width:${Math.round((r.counts[l] / total) * 100)}%"></i></div></div>`).join("")}
    </div>
    <details class="legend-levels small"><summary>${th("What the evidence levels mean")}</summary>
      <ul>${LEVELS.map((l) => `<li>${levelChip(l)} ${esc(levelMeaning(l))}</li>`).join("")}</ul></details>
    ${r.arithmetic.length ? `<h3 class="sub">${th("Statement totals")}</h3><ul class="checks">${r.arithmetic.map((a) => `
      <li>${mark(a.status === "ok" ? "ok" : a.status === "mismatch" ? "warn" : "info").replace("mark ", "mark sm ")} <b>${esc(a.name)}</b>:
        ${a.status === "ok" ? `${money(a.opening)} + ${money(a.credits)} − ${money(a.debits)} = ${money(a.closing)}. ${th("Adds up.")}`
          : a.status === "mismatch" ? `${money(a.opening)} + ${money(a.credits)} − ${money(a.debits)} = ${money(a.expected)}, ${th("but the statement says {closing}. Off by {diff}.", { closing: money(a.closing), diff: money(Math.abs(a.diff)) })}`
          : esc(msg(a.text, a))}</li>`).join("")}</ul>` : ""}
    ${issues.length ? `<h3 class="sub">${th("Things to look at")}</h3><ul class="checks">${issues.map((t) => `<li>${mark("warn").replace("mark ", "mark sm ")} ${t}</li>`).join("")}</ul>` : ""}
    ${r.payments.length ? `<h3 class="sub">${th("Payments")}</h3>
    <div class="table-wrap"><table class="pay">
      <thead><tr><th scope="col">${th("Date")}</th><th scope="col">${th("From")}</th><th scope="col" class="num">${th("Amount")}</th><th scope="col">${th("Evidence")}</th></tr></thead>
      <tbody>${r.payments.map((p) => `<tr>
        <td data-label="${esc(t("Date"))}">${esc(p.date)}</td>
        <td data-label="${esc(t("From"))}">${esc(msg(p.payer, p.payerK))}${p.unpaid ? ` <span class="small muted">${th("(invoice, no deposit found)")}</span>` : ""}<div class="how">${esc(msg(p.how, p.howK))}${(getSettings().countAsIncome || []).includes(p.key) ? ` <button class="btn ghost small-btn" data-count="${esc(p.key)}" data-undo="1">${th("Don't count")}</button>` : ""}</div></td>
        <td class="num" data-label="${esc(t("Amount"))}">${money(p.amount, p.currency)}</td>
        <td data-label="${esc(t("Evidence"))}">${levelChip(p.level)}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
}
