// Confirmations tab: ask a client to confirm one payment and the work behind it, then track the answers.
// A confirmed answer (payment AND work) makes that payment "client-confirmed" in the checks and the passport.
import { esc, money, mark, icon, snackbar } from "../ui.js";
import { sealedDoc } from "../illustrations.js";
import { lastResult } from "./checks.js";
import { crossCheck, localToday } from "../checks/crosscheck.js";
import { listDocs } from "../intake/intake.js";
import { cloud, cloudMode } from "../cloud-store.js";
import { createRequest, emailType, emailDraft, confirmationsForChecks, TITLE_MAX } from "../confirm/requests.js";
import { getSettings, setSetting } from "../settings.js";
import { clientsOf } from "./settings.js";
import { logEvent } from "../privacy-log.js";
import { t, th, currentLang, monthName } from "../i18n/i18n.js";

export const title = "Client confirmations";
export const lead = "Ask a client to confirm one payment and the work behind it. They see only the amount, the month and the work title you type.";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLabel = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`; // English: also used in the email draft to the client
const showMonth = (ym) => (currentLang() === "en" ? monthLabel(ym) : monthName(ym)); // on screen, in the app's language
const STATUS = () => ({
  pending: ["wait", t("Waiting for the client")], confirmed: ["ok", t("Confirmed: payment and work")],
  "payment-only": ["warn", t("Payment confirmed, work not confirmed")], declined: ["bad", t("Not confirmed")],
});
const requests = () => getSettings().confirmRequests || [];
const saveRequests = (list) => setSetting("confirmRequests", list);

export async function render(root, ctx) {
  root.innerHTML = `<div class="grid"><div class="card wide"><p class="muted">${th("Loading your payments…")}</p></div></div>`;
  let res = lastResult();
  if (!res) {
    // Code-only checks (no AI) so this tab works on its own.
    res = await crossCheck(await listDocs(), { today: localToday(), confirmations: confirmationsForChecks(requests()), countAsIncome: getSettings().countAsIncome || [], confirmedRepairs: getSettings().confirmedRepairs || [], clients: clientsOf(getSettings().clients) });
  }
  if (!root.isConnected) return;
  const payments = res.payments.filter((p) => p.level !== "client-confirmed");
  const asked = new Set(requests().map((r) => r.paymentKey));
  const shortName = (() => { const [a, b] = String(ctx.profile.name || "").split(" "); return b ? `${a} ${b[0]}.` : a; })();
  root.innerHTML = `
    <div class="grid">
      ${payments.length ? `<div class="card wide">
        <h2>${th("Ask a client to confirm a payment")}</h2>
        <p class="small muted">${th("The client gets a short page with two yes/no questions and an optional one-line comment. No account needed.")}
          ${th("Only the amount, the month, the work title and your name as you type it are stored with the request; no documents and no email address.")}</p>
        <form id="cf-form" class="cf-form" novalidate>
          <label>${th("Payment")} <select id="cf-pay" required>${payments.map((p, i) => `<option value="${i}">${esc(p.date)} · ${esc(p.payer)} · ${money(p.amount, p.currency)}${asked.has(p.key) ? ` · ${th("request already sent")}` : ""}</option>`).join("")}</select></label>
          <label>${th("Work title")} <span class="small muted">${th("(what you did, e.g. “Brand identity”)")}</span><input id="cf-title" maxlength="${TITLE_MAX}" required></label>
          <label>${th("Client's email")} <span class="small muted">${th("(stays on this device; used for your email draft)")}</span><input id="cf-email" type="email" autocomplete="off" required></label>
          <label>${th("Your name as the client sees it")} <input id="cf-name" maxlength="40" value="${esc(shortName)}"></label>
          <div class="btn-row"><button class="btn" type="submit">${th("Create confirmation link")}</button></div>
          <p id="cf-err" class="small bad-text" role="alert"></p>
        </form>
        <div id="cf-result" aria-live="polite"></div>
      </div>` : `<div class="card wide empty">${sealedDoc()}<h2>${th("No payments to confirm yet")}</h2>
        <p>${th("Add bank statements and invoices on the Passport page first.")}</p></div>`}
      <div class="card wide" id="cf-list-card">
        <div class="row-head"><h2>${th("Requests")}</h2><button class="btn ghost small-btn" id="cf-refresh">${icon("refresh")}${th("Check for answers")}</button></div>
        <ul class="checks" id="cf-list"></ul>
      </div>
    </div>`;

  const paintList = () => {
    const list = requests().slice().reverse();
    root.querySelector("#cf-list").innerHTML = list.length ? list.map((r) => {
      const st = STATUS(), [tone, label] = st[r.status] || st.pending;
      return `<li><b>${esc(r.workTitle)}</b> · ${money(r.amount, r.currency || "USD")} · ${esc(showMonth(r.month))} · ${r.emailType === "company" ? th("sent to what looks like a company address") : th("sent to a personal address")}
        <div class="req-status">${mark(tone).replace("mark ", "mark sm ")} <span>${esc(label)}${r.quote ? ` — “${esc(r.quote)}”` : ""}</span></div>
        <div class="how">${r.status === "confirmed" ? th("Confirmed through the link you sent. Quiet Proof cannot see who opened it.") : ""}
          ${r.status === "pending" ? `<a href="${esc(r.link.replace("#", (r.link.includes("?") ? "&" : "?") + "preview=1#"))}" target="_blank" rel="noopener">${th("Preview what the client sees")}</a>` : ""}</div></li>`;
    }).join("") : `<li class="muted small">${th("No requests yet.")}</li>`;
  };
  paintList();

  const refresh = async () => {
    let changed = false;
    for (const r of requests().filter((x) => x.status === "pending")) {
      try {
        const d = await cloud.get("confirmations", r.id);
        if (d && d.status !== "pending") {
          saveRequests(requests().map((x) => (x.id === r.id ? { ...x, status: d.status, quote: String(d.quote || "").slice(0, 140) } : x)));
          changed = true;
        }
      } catch { /* offline: try later */ }
    }
    if (changed) { logEvent("A client answered a confirmation request", "note"); paintList(); ctx.recheck?.(); }
  };
  root.querySelector("#cf-refresh").onclick = refresh;
  refresh();

  const form = root.querySelector("#cf-form");
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    const err = root.querySelector("#cf-err");
    const p = payments[Number(root.querySelector("#cf-pay").value)];
    const email = root.querySelector("#cf-email").value.trim();
    const type = emailType(email);
    const workTitle = root.querySelector("#cf-title").value.trim();
    if (!workTitle) { err.textContent = t("Please type a work title."); root.querySelector("#cf-title").focus(); return; }
    if (!type) { err.textContent = t("Please type the client's email address."); root.querySelector("#cf-email").focus(); return; }
    err.textContent = "";
    const fields = { amount: p.amount, currency: p.currency || "USD", month: p.date.slice(0, 7), workTitle, fromName: root.querySelector("#cf-name").value, clientEmailType: type };
    let created;
    try { created = await createRequest(cloud, fields); }
    catch (x) { err.textContent = t("Could not create the link right now (offline?). Nothing was sent."); return; }
    logEvent(`Created a client confirmation request${cloudMode === "mock" ? " (sample: kept in this browser)" : ""}`, "cloud", created.sent);
    const base = new URL("confirm.html", location.href);
    if (cloudMode === "mock") base.search = "?mock=1";
    const link = `${base.href}#${created.id}`;
    saveRequests([...requests(), { id: created.id, paymentKey: p.key, invoiceId: p.invoiceId || null, amount: fields.amount, currency: fields.currency, month: fields.month, workTitle, emailType: type, status: "pending", link, createdAt: new Date().toISOString() }]);
    const draft = emailDraft({ link, amount: money(fields.amount, p.currency), monthLabel: monthLabel(fields.month), workTitle, fromName: fields.fromName });
    root.querySelector("#cf-result").innerHTML = `<div class="pp-share"><div class="pp-link">
      <p class="req-status">${mark("ok").replace("mark ", "mark sm ")}<span>${th("**Link ready.** Send it to your client from your own email. Quiet Proof does not send emails.")}</span></p>
      <label class="small muted" for="cf-link">${th("Link")}</label><textarea id="cf-link" readonly rows="2">${esc(link)}</textarea>
      <div class="btn-row"><a class="btn" href="mailto:${encodeURIComponent(email)}${esc(draft.mailto.slice(7))}">${icon("mail")}${th("Open email draft")}</a>
        <button class="btn ghost" id="cf-copy">${icon("copy")}${th("Copy link")}</button></div></div></div>`;
    root.querySelector("#cf-copy").onclick = async (ev) => { try { await navigator.clipboard.writeText(link); snackbar(t("Link copied")); } catch { root.querySelector("#cf-link").select(); } };
    paintList();
  };
}
