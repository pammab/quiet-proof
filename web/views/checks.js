// Reconciliation (Work → Documents): statement totals, duplicates, dates, invoice ↔ deposit matches and the
// evidence level of every payment. Runs on this device whenever the documents change.
import { esc, money, badge, mark, deviceBadge, icon } from "../ui.js";
import { crossCheck, makeAskName, LEVELS, LEVEL_TEXT, localToday } from "../checks/crosscheck.js";
import { logEvent } from "../privacy-log.js";
import { clientsOf } from "./settings.js";
import { getSettings, setSetting } from "../settings.js";
import { confirmationsForChecks } from "../confirm/requests.js";
import { t, th, msg } from "../i18n/i18n.js";
import "../passport/claim-info.js"; // the page's ⓘ tips: open on hover, keyboard focus or tap; Esc closes

// Evidence levels in the current language (the English wording is LEVEL_TEXT in checks/crosscheck.js).
const levelLabel = (l) => ({ "self-reported": t("Self-reported"), documented: t("Documented"), "cross-checked": t("Cross-checked"), "client-confirmed": t("Client-confirmed") }[l]);
const levelMeaning = (l) => ({
  "self-reported": t("only your own word supports it: your invoice or entry with no deposit in a bank statement, or a deposit you chose to count as income yourself."),
  documented: t("the deposit appears in a bank statement you added."),
  "cross-checked": t("one of your invoices matches a deposit in a bank statement (amount, date and payer name)."),
  "client-confirmed": t("confirmed through a link sent to the client (Quiet Proof cannot see who opened it)."),
}[l] || LEVEL_TEXT[l]);
// What each level does to the passport and to proof strength (engine/proof.js and engine/strength.js count documented,
// cross-checked and client-confirmed payments, and deposits you chose to count, which stay self-reported; only
// cross-checked and client-confirmed ones are "matched").
const levelEffect = (l) => ({
  "self-reported": th("**Effect:** an invoice without a deposit is not counted as income; a matching deposit in a statement makes it count. A deposit you chose to count is counted in your income and average, but it does not raise proof strength (it counts as a deposit not matched to an invoice), and whoever opens your passport sees that you chose it."),
  documented: th("**Effect:** counted as income. In proof strength it is a deposit not yet matched: adding its invoice makes it cross-checked."),
  "cross-checked": th("**Effect:** counted as income, and it raises the “Deposits matched to an invoice or confirmed” part of proof strength (up to 30 points)."),
  "client-confirmed": th("**Effect:** counted as income. It raises the same matched part, and confirming clients add points: 10 for one client, 20 for two or more."),
}[l]);
// The tip next to "Count as income" and "Don't count" (crosscheck.js: a deposit counted by choice is "self-reported",
// marked as your own choice, and does not raise proof strength; undoing it puts it back under "Things to look at").
const COUNT_TIP = () => t("Counts this deposit as income, marked as your own choice. It does not raise your proof strength, and whoever opens your passport sees that you chose it. Use it only if the app got it wrong. You can undo it.");
const UNCOUNT_TIP = () => t("Stops counting this deposit as income. It goes back to “Things to look at”, where you can count it again, and your passport no longer shows it as your own choice.");
let tipN = 0;
const actTip = (button, tip) => { const id = `act-tip-${++tipN}`; return `<span class="itip act-tip">${button.replace("<button ", `<button aria-describedby="${id}" `)}<span class="itip-pop act-pop" id="${id}" role="tooltip">${esc(tip)}</span></span>`; };
export const levelChip = (l) => `<span class="lvl lvl-${l}" title="${esc(`${levelLabel(l)}: ${levelMeaning(l)}`)}">${esc(levelLabel(l))}</span>`;

let last = null, lastAsked = 0, startedFor = null;
export const lastResult = () => last;
const listeners = new Set();
export const onChecks = (fn) => (listeners.add(fn), () => listeners.delete(fn));

/**
 * Start once (app shell): run the checks on this device whenever the documents change, whichever page is open. The
 * Documents page shows the result (mount below); the Passport cards listen with onChecks.
 */
export function startChecks(ctx, onDocList) {
  if (startedFor) return;
  startedFor = ctx;
  const askName = makeAskName(ctx.ai);
  let timer = null, run = 0, lastDocs = [];
  const update = (docs) => {
    lastDocs = docs;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++run;
      if (docs.some((d) => d.status === "reading")) return; // wait until reading is done
      const before = ctx.ai.callLog().length;
      // "Check payer names with private AI" (Profile & settings): off = code and your client list only.
      let res;
      try {
        res = await crossCheck(docs, { askName: getSettings().aiNameCheck === false ? undefined : askName, today: ctx.today || localToday(), confirmations: confirmationsForChecks(getSettings().confirmRequests), countAsIncome: getSettings().countAsIncome || [], confirmedRepairs: getSettings().confirmedRepairs || [], clients: clientsOf(getSettings().clients) });
      } catch (e) { console.warn("checks", e); return; }
      if (mine !== run) return;
      const asked = ctx.ai.callLog().slice(before).filter((c) => c.task === "payer-match").length;
      if (asked) logEvent(`Checked ${asked} payer name(s) against invoices`, "device");
      last = res; lastAsked = asked;
      listeners.forEach((fn) => fn(res));
    }, 150);
  };
  ctx.recheck = () => update(lastDocs);
  onDocList(update);
}

const LEVEL_FILTER = () => [["all", t("All evidence levels")], ...LEVELS.map((l) => [l, levelLabel(l)])];
/** Payments matching a search (payer, date, amount) and an evidence level. Code only. */
export function filterPayments(list, { q = "", level = "all" } = {}) {
  const words = String(q).trim().toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((p) => {
    if (level !== "all" && p.level !== level) return false;
    if (!words.length) return true;
    const hay = [p.payer, msg(p.payer, p.payerK), p.date, String(p.amount), money(p.amount, p.currency), p.how].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w) || hay.replace(/[,$€£]/g, "").includes(w.replace(/[,$€£]/g, "")));
  });
}
const SHOW_FIRST = 5;

/** The Reconciliation card (id checks-card) and the Payments card (Work → Documents). */
export function mount(root, ctx) {
  root.innerHTML = `<div class="card wide" id="checks-card" hidden>
      <h2>${th("Reconciliation")} <span id="checks-where"></span></h2>
      <p class="small muted">${th("Code adds up every statement and compares invoices with deposits. The private AI only answers one question, on this device: is this bank line from this client?")}</p>
      <div id="checks-body"></div>
    </div>
    <div class="card wide" id="pay-card" hidden>
      <h2>${th("Payments")} <span class="small muted" id="pay-count"></span></h2>
      <div class="flt" role="search" aria-label="${esc(t("Find a payment"))}">
        <label class="flt-q">${icon("search")}<span class="sr-only">${th("Search payments")}</span>
          <input type="search" id="pay-q" autocomplete="off" placeholder="${esc(t("Search payer, date or amount"))}"></label>
        <label class="flt-sel"><span class="sr-only">${th("Evidence")}</span><select id="pay-level">${LEVEL_FILTER().map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></label>
      </div>
      <p class="small muted flt-count" id="pay-shown"></p>
      <div id="pay-body"></div>
      <div class="btn-row flt-toggle"><button class="btn ghost small-btn" id="pay-all" type="button" hidden aria-controls="pay-body"></button></div>
    </div>`;
  root.addEventListener("click", (e) => {
    const tot = e.target.closest("button[data-totals]");
    if (tot) { totalsOpen = !totalsOpen; if (last) paint(root, last, lastAsked); root.querySelector("button[data-totals]")?.focus(); return; }
    const cf = e.target.closest("button[data-confirm-line]");
    if (cf) {
      const list = new Set(getSettings().confirmedRepairs || []);
      if (cf.dataset.undo) list.delete(cf.dataset.confirmLine); else list.add(cf.dataset.confirmLine);
      setSetting("confirmedRepairs", [...list]);
      logEvent(cf.dataset.undo ? "Undid: a line whose direction code corrected is no longer confirmed" : "Confirmed a line whose direction code corrected", "note");
      ctx.recheck?.();
      return;
    }
    const b = e.target.closest("button[data-count]");
    if (!b) return;
    const list = new Set(getSettings().countAsIncome || []);
    if (b.dataset.undo) list.delete(b.dataset.count); else list.add(b.dataset.count);
    setSetting("countAsIncome", [...list]);
    logEvent(b.dataset.undo ? "Chose: do not count a deposit as income" : "Chose: count a deposit as income", "note");
    ctx.recheck?.();
  });
  const place = (e) => {
    const tip = e.target.closest?.(".act-tip");
    const pop = tip?.querySelector(".act-pop"), btn = tip?.querySelector("button");
    if (!pop || !btn) return;
    const r = btn.getBoundingClientRect(), w = Math.min(320, innerWidth - 32);
    Object.assign(pop.style, { position: "fixed", width: `${w}px`, maxWidth: "none", right: "auto",
      left: `${Math.max(16, Math.min(r.left, innerWidth - w - 16))}px`, top: `${r.bottom + 6}px` });
  };
  root.addEventListener("mouseover", place);
  root.addEventListener("focusin", place);
  let showAll = false;
  const paintPay = () => {
    const r = last;
    const card = root.querySelector("#pay-card");
    card.hidden = !r?.payments.length;
    if (card.hidden) return;
    const f = { q: root.querySelector("#pay-q").value, level: root.querySelector("#pay-level").value };
    const found = newest(filterPayments(r.payments, f)), shown = showAll ? found : found.slice(0, SHOW_FIRST);
    root.querySelector("#pay-count").textContent = `(${r.payments.length})`;
    root.querySelector("#pay-body").innerHTML = shown.length ? payTable(shown) : `<p class="small muted">${th("No payment matches these filters.")}</p>`;
    const more = root.querySelector("#pay-all");
    more.hidden = found.length <= SHOW_FIRST;
    more.textContent = showAll ? t("Show less") : t("Show all ({n})", { n: found.length });
    more.setAttribute("aria-expanded", String(showAll));
    const filtering = f.q.trim() || f.level !== "all";
    root.querySelector("#pay-shown").textContent = filtering ? t("{n} of {all} payments match.", { n: found.length, all: r.payments.length })
      : shown.length < found.length ? t("The {n} most recent are shown.", { n: shown.length }) : "";
    // Read out through the page's one live region for filter results (views/documents.js), only while filtering.
    const live = document.getElementById("flt-live");
    if (live && filtering && live.textContent !== root.querySelector("#pay-shown").textContent) live.textContent = root.querySelector("#pay-shown").textContent;
  };
  root.querySelector("#pay-card").addEventListener("input", (e) => { if (e.target.closest(".flt")) paintPay(); });
  root.querySelector("#pay-card").addEventListener("change", (e) => { if (e.target.closest(".flt")) paintPay(); });
  root.querySelector("#pay-all").onclick = () => { showAll = !showAll; paintPay(); };
  const show = (res) => { if (!root.isConnected) return unsub(); paint(root, res, lastAsked); paintPay(); };
  const unsub = onChecks(show);
  if (last) show(last);
  return { refresh: () => last && show(last) };
}

// Statement totals: folded under a one-line summary; the statements that do not add up (or cannot be checked) always stay
// in view.
let totalsOpen = false;
const totalLine = (a) => `<li>${mark(a.status === "ok" ? "ok" : a.status === "mismatch" ? "warn" : "info").replace("mark ", "mark sm ")} <b>${esc(a.name)}</b>:
        ${a.status === "ok" ? `${money(a.opening)} + ${money(a.credits)} − ${money(a.debits)} = ${money(a.closing)}. ${th("Adds up.")}`
          : a.status === "mismatch" ? `${money(a.opening)} + ${money(a.credits)} − ${money(a.debits)} = ${money(a.expected)}, ${th("but the statement says {closing}. Off by {diff}.", { closing: money(a.closing), diff: money(Math.abs(a.diff)) })}`
          : esc(msg(a.text, a))}</li>`;
function totals(list) {
  const ok = list.filter((a) => a.status === "ok"), bad = list.filter((a) => a.status === "mismatch"), unknown = list.filter((a) => a.status !== "ok" && a.status !== "mismatch");
  const parts = [ok.length === 1 ? th("1 statement adds up") : th("{n} statements add up", { n: ok.length }),
    bad.length === 1 ? th("1 doesn't add up") : th("{n} don't add up", { n: bad.length }),
    ...(unknown.length ? [unknown.length === 1 ? th("1 could not be checked") : th("{n} could not be checked", { n: unknown.length })] : [])];
  return `<div class="tot-sum small">${mark(bad.length ? "warn" : "ok").replace("mark ", "mark sm ")}<span id="tot-line">${parts.join(" · ")}</span>
      ${ok.length ? `<button class="btn ghost small-btn" type="button" data-totals="1" aria-expanded="${totalsOpen}" aria-controls="tot-ok">${totalsOpen ? th("Show less") : th("Show all")}</button>` : ""}</div>
    ${bad.length || unknown.length ? `<ul class="checks compact">${[...bad, ...unknown].map(totalLine).join("")}</ul>` : ""}
    ${ok.length ? `<ul class="checks compact" id="tot-ok" ${totalsOpen ? "" : "hidden"}>${ok.map(totalLine).join("")}</ul>` : ""}`;
}

// Newest first: the payments' dates are ISO (YYYY-MM-DD).
const newest = (list) => [...list].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
function payTable(list) {
  return `<div class="table-wrap"><table class="pay">
      <thead><tr><th scope="col">${th("Date")}</th><th scope="col">${th("From")}</th><th scope="col" class="num">${th("Amount")}</th><th scope="col">${th("Evidence")}</th></tr></thead>
      <tbody>${list.map((p) => `<tr>
        <td data-label="${esc(t("Date"))}">${esc(p.date)}</td>
        <td data-label="${esc(t("From"))}">${esc(msg(p.payer, p.payerK))}${p.unpaid ? ` <span class="small muted">${th("(invoice, no deposit found)")}</span>` : ""}${p.repaired ? ` <span class="chip-repaired small">${th("Direction corrected by code")}</span>` : ""}<div class="how">${esc(msg(p.how, p.howK))}${p.repairPending
          ? ` <button class="btn ghost small-btn" type="button" data-confirm-line="${esc(p.key)}">${th("Confirm this line")}</button>`
          : p.repaired ? ` <button class="btn ghost small-btn" type="button" data-confirm-line="${esc(p.key)}" data-undo="1">${th("Undo confirmation")}</button>` : ""}${(getSettings().countAsIncome || []).includes(p.key) ? ` ${actTip(`<button class="btn ghost small-btn" type="button" data-count="${esc(p.key)}" data-undo="1">${th("Don't count")}</button>`, UNCOUNT_TIP())}` : ""}</div></td>
        <td class="num" data-label="${esc(t("Amount"))}">${money(p.amount, p.currency)}</td>
        <td data-label="${esc(t("Evidence"))}">${levelChip(p.level)}</td></tr>`).join("")}</tbody></table></div>`;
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
      ${actTip(`<button class="btn ghost small-btn" type="button" data-count="${esc(n.key)}">${th("Count as income")}</button>`, COUNT_TIP())}
      <span class="act-hint small muted" aria-hidden="true">${th("Counts as self-reported income; doesn't raise strength.")}</span>`),
    ...r.nameMismatches.map((m) => th("Invoice {number} ({client}) has the same amount as “{line}”, but the payer name is different, so they are not matched.", { number: m.invoice || "", client: m.client || "", line: m.line })),
  ];
  root.querySelector("#checks-body").innerHTML = `
    ${r.waiting ? `<p class="state-msg warn small">${r.waiting === 1 ? th("1 document is still waiting to be read on this device, so it is not in these checks yet.") : th("{n} documents are still waiting to be read on this device, so they are not in these checks yet.", { n: r.waiting })}</p>` : ""}
    <div class="levels levels-2x2" role="list" aria-label="${esc(t("Payments by evidence level"))}">
      ${LEVELS.map((l) => `<div class="lvl-count itip lvl-tile" role="listitem">
        <button type="button" class="itip-btn lvl-btn" aria-expanded="false" aria-controls="lvl-tip-${l}">
          <span class="lvl lvl-${l}">${esc(levelLabel(l))}</span><b>${r.counts[l]}</b><span class="lvl-i" aria-hidden="true">ⓘ</span>
          <span class="lvl-bar" aria-hidden="true"><i class="lvl-fill-${l}" style="width:${Math.round((r.counts[l] / total) * 100)}%"></i></span></button>
        <span class="itip-pop lvl-pop" id="lvl-tip-${l}" role="note"><ul><li><b>${esc(levelLabel(l))}:</b> ${esc(levelMeaning(l))}</li><li>${levelEffect(l)}</li></ul></span></div>`).join("")}
    </div>
    ${r.arithmetic.length ? `<h3 class="sub">${th("Statement totals")}</h3>${totals(r.arithmetic)}` : ""}
    ${issues.length ? `<h3 class="sub">${th("Things to look at")}</h3><ul class="checks compact">${issues.map((t) => `<li>${mark("warn").replace("mark ", "mark sm ")} ${t}</li>`).join("")}</ul>` : ""}
`;
}
