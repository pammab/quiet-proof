// Answer an income request (#request/<id>): a landlord, lender or client asked "prove monthly income of at least X over
// N months". The freelancer sees exactly what will be answered and what will be stored, then approves or declines.
// Every figure is computed by code from the checked deposits (engine/proof.js); the answer is signed on this device.
import { esc, icon, money } from "../ui.js";
import { cloud, cloudMode } from "../cloud-store.js";
import { crossCheck, localToday } from "../checks/crosscheck.js";
import { listDocs } from "../intake/intake.js";
import { confirmationsForChecks } from "../confirm/requests.js";
import { computeClaims, claimText } from "../engine/proof.js";
import { signPassport, newId } from "../passport/link.js";
import { loadIncomeRequest, buildAnswer, answerUpdate, declineUpdate, sendAnswer, requestStamp, ROLE_LABEL } from "../request/requests.js";
import { getSettings, setSetting } from "../settings.js";
import { sharingDefaults, clientsOf } from "./settings.js";
import { logEvent } from "../privacy-log.js";
import { t as tr, th, locale } from "../i18n/i18n.js";

export const title = "Answer a request";
export const lead = "Someone asked you to prove your income. Review exactly what will be answered before anything is sent.";

const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const shortName = (n) => { const [a, b] = String(n || "").split(" "); return b ? `${a} ${b[0]}.` : a; };
const ownRequests = () => { try { return JSON.parse(localStorage.getItem("quietproof.myIncomeRequests.v1") || "[]"); } catch { return []; } };
const VALID_DAYS = 30;
/** Cloud errors in plain words. */
function friendly(err) {
  const m = String(err?.message || "");
  if (/permission|insufficient/i.test(m)) return tr("The server refused this answer: the request may have been answered or declined already. Ask the person who sent you the link to check, or to send a new request.");
  if (/offline/i.test(m)) return m; // written by the cloud code: stays in English
  if (/already answered/i.test(m)) return m === "This request was already answered." ? tr("This request was already answered.") : tr("This request was already answered or declined.");
  return tr("Could not send. Check your connection and try again.");
}

export async function render(root, ctx) {
  const id = location.hash.split("/")[1] || "";
  root.innerHTML = `<div class="card wide"><p class="muted">${th("Loading the request…")}</p></div>`;
  let t;
  try { t = await loadIncomeRequest(cloud, id); }
  catch { if (root.isConnected) root.innerHTML = `<div class="card wide"><p class="state-msg warn">${icon("warning")}<span>${th("Could not load the request. Check your connection and open the link again.")}</span></p></div>`; return; }
  if (!root.isConnected) return;
  if (!t) { root.innerHTML = `<div class="card wide"><p class="state-msg warn">${icon("warning")}<span>${th("This request was not found. The link may be incomplete: ask for it again.")}</span></p></div>`; return; }
  const askVars = { role: ROLE_LABEL[t.role] ? tr(ROLE_LABEL[t.role]) : "", amount: money(t.minIncome, t.currency), months: t.months, rent: t.rent ? money(t.rent, t.currency) : "" };
  const ask = t.months === 1
    ? (t.rent ? th("{role} asks: **is your average monthly income at least {amount}** over the last {months} month, for a monthly rent of {rent}?", askVars) : th("{role} asks: **is your average monthly income at least {amount}** over the last {months} month?", askVars))
    : (t.rent ? th("{role} asks: **is your average monthly income at least {amount}** over the last {months} months, for a monthly rent of {rent}?", askVars) : th("{role} asks: **is your average monthly income at least {amount}** over the last {months} months?", askVars));
  if (t.status !== "open") {
    root.innerHTML = `<div class="card wide"><h2>${icon("checkCircle")} ${th("Request")}</h2><p>${ask}</p>
      <p class="state-msg ok">${icon("check")}<span>${t.status === "declined" ? th("This request was already declined. A request can be answered once.") : th("This request was already answered. A request can be answered once.")}
        ${th("If you did not answer it, tell the person who sent you the link and ask for a new request.")}</span></p></div>`;
    return;
  }
  // A request made in this browser (request.html) cannot be answered from it: the cloud refuses answers from the requester.
  if (cloudMode !== "mock" && ownRequests().includes(id)) {
    root.innerHTML = `<div class="card wide"><h2>${icon("doc")} ${th("Request")}</h2><p>${ask}</p>
      <p class="state-msg warn">${icon("info")}<span>${th("This request was created in this browser, so it cannot be answered here. Send the link to the freelancer: they open it in Quiet Proof on their own device.")}</span></p></div>`;
    return;
  }

  const docs = await listDocs();
  const checks = await crossCheck(docs, { today: localToday(), confirmations: confirmationsForChecks(getSettings().confirmRequests || []), countAsIncome: getSettings().countAsIncome || [], confirmedRepairs: getSettings().confirmedRepairs || [], clients: clientsOf(getSettings().clients) });
  if (!root.isConnected) return;
  const statements = docs.filter((d) => d.kind === "statement" && ["green", "yellow"].includes(d.status) && d.data);
  // Answers are strict passports too: only deposits backed by statements that add up.
  const strict = true;
  const statementStatus = Object.fromEntries(checks.arithmetic.map((a) => [a.docId, a.status]));
  const res = computeClaims({ payments: checks.payments, statements, months: t.months, rent: t.rent || 0, rentMultiple: sharingDefaults().rentMultiple, fx: getSettings().fx || null, strict, statementStatus });
  const opts = { mode: "yesno", showName: true, days: VALID_DAYS };
  let done = false; // after sending or declining, the card is locked

  const paint = () => {
    const a = buildAnswer(res, t, opts);
    if (!a.ok) {
      root.innerHTML = `<div class="card wide"><h2>${icon("doc")} ${th("Request")}</h2><p>${ask}</p>
        <p class="state-msg warn">${icon("warning")}<span>${esc(a.reason)}</span></p>
        <div class="btn-row"><a class="btn" href="#${res.needsRates ? "passport" : "documents"}">${icon(res.needsRates ? "info" : "upload")} ${res.needsRates ? th("Open the Passport page") : th("Add bank statements")}</a>
          <button class="btn ghost" id="rq-decline" type="button">${th("Decline the request")}</button></div>
        <div id="rq-result" aria-live="polite"></div></div>`;
      return;
    }
    const lines = a.claims.map((c) => claimText(c, { t: tr, locale: locale() })).filter(Boolean); // the wording on screen only: the signed answer holds the claims, not this text
    const stored = { status: "answered", answer: a.answer, evidence: a.evidence, passport: "(the signed answer below, as a link code)" };
    root.innerHTML = `<div class="grid">
      <div class="card wide">
        <h2>${icon("doc")} ${th("Request")}</h2>
        <p>${ask}</p>
        <p class="small muted">${th("The request was typed by the person who sent you the link. Quiet Proof does not know who they are.")}</p>
      </div>
      <div class="card wide">
        <h2>${icon("eye")} ${th("What they will see")}</h2>
        ${a.short ? `<p class="state-msg warn">${icon("warning")}<span>${a.period.months === 1 ? th("Your bank statements cover {n} month, not {months}. The answer will say so; you can add statements first.", { n: a.period.months, months: t.months }) : th("Your bank statements cover {n} months, not {months}. The answer will say so; you can add statements first.", { n: a.period.months, months: t.months })}</span></p>` : ""}
        <ul class="facts-mini">${lines.map((l) => `<li><span>${esc(l.label)}</span><b class="${l.answer === true ? "yes" : l.answer === false ? "no" : ""}">${esc(l.value)}</b></li>`).join("")}</ul>
        <p class="small">${a.period.months === 1 ? th("Period: **{from} to {to}** ({n} month with bank statements).", { from: a.period.from, to: a.period.to, n: a.period.months }) : th("Period: **{from} to {to}** ({n} months with bank statements).", { from: a.period.from, to: a.period.to, n: a.period.months })}
          ${a.evidence.statements === 1 ? th("Evidence: {payments} deposits counted ({crossChecked} cross-checked, {clientConfirmed} client-confirmed, {documented} documented) from {n} statement.", { ...a.evidence, n: a.evidence.statements }) : th("Evidence: {payments} deposits counted ({crossChecked} cross-checked, {clientConfirmed} client-confirmed, {documented} documented) from {n} statements.", { ...a.evidence, n: a.evidence.statements })}</p>
        <fieldset class="seg"><legend>${th("How much to share")}</legend>
          <label><input type="radio" name="rq-mode" value="yesno" ${opts.mode === "yesno" ? "checked" : ""}>${icon("check")}${th("Yes / no only")}</label>
          <label><input type="radio" name="rq-mode" value="exact" ${opts.mode === "exact" ? "checked" : ""}>${icon("check")}${th("Also the exact average")}</label>
        </fieldset>
        <label class="rq-name"><input type="checkbox" class="switch" role="switch" id="rq-name" ${opts.showName ? "checked" : ""}> ${th("Show my name as “{name}”", { name: shortName(ctx.profile.name) })}</label>
        <details class="rq-stored"><summary>${th("What is stored in the cloud with the request")}</summary>
          <pre>${esc(JSON.stringify(stored, null, 2))}</pre>
          <p class="small muted">${opts.showName ? th("The signed answer contains only the lines above, the period, the evidence counts, your name as shown and the request terms.") : th("The signed answer contains only the lines above, the period, the evidence counts and the request terms.")} ${opts.mode === "exact" ? th("No documents, transactions, client names or other amounts.") : th("No documents, transactions, client names or amounts.")} ${th("It is valid for {days} days.", { days: VALID_DAYS })}</p>
        </details>
        <div class="btn-row">
          <button class="btn" id="rq-send" type="button">${icon("key")} ${th("Sign and send this answer")}</button>
          <button class="btn ghost" id="rq-decline" type="button">${th("Decline")}</button>
        </div>
        <div id="rq-result" aria-live="polite"></div>
      </div></div>`;
  };
  paint();

  root.addEventListener("change", (e) => {
    if (done) return;
    if (e.target.name === "rq-mode") opts.mode = e.target.value;
    else if (e.target.id === "rq-name") opts.showName = e.target.checked;
    else return;
    paint();
    (root.querySelector(e.target.name ? `input[name="${e.target.name}"][value="${e.target.value}"]` : `#${e.target.id}`))?.focus();
  });
  /** After sending or declining: every control is disabled, so the answer on screen is the one that was sent. */
  const lock = () => root.querySelectorAll("button, input").forEach((el) => (el.disabled = true));
  root.addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn || !["rq-send", "rq-decline"].includes(btn.id)) return;
    const out = root.querySelector("#rq-result");
    if (done) return;
    root.querySelectorAll("#rq-send, #rq-decline").forEach((b) => (b.disabled = true));
    try {
      // Answer once: check the request is still open right before sending.
      const now = await loadIncomeRequest(cloud, id);
      if (!now || now.status !== "open") throw new Error("This request was already answered or declined.");
      if (btn.id === "rq-decline") {
        const sent = await sendAnswer(cloud, id, declineUpdate());
        logEvent("Declined an income request", "cloud", sent);
        done = true; lock();
        out.innerHTML = `<p class="state-msg ok">${icon("check")}<span>${th("Declined. The requester sees that you declined, nothing else.")}</span></p>`;
        return;
      }
      const a = buildAnswer(res, t, opts);
      const iat = localToday();
      const passport = { v: 1, id: newId(), iat, exp: addDays(iat, opts.days), name: opts.showName ? shortName(ctx.profile.name) : null,
        period: a.period, claims: a.claims, revocable: false, evidence: { ...a.evidence, ...(res.evidence.userChosen ? { userChosen: res.evidence.userChosen } : {}), clientsConfirmed: res.evidence.clientsConfirmed },
        strict: true, excluded: res.excluded,
        request: requestStamp(id, t) };
      const { fragment, fingerprint } = await signPassport(passport);
      logEvent("Signed an answer to an income request on this device", "device");
      const sent = await sendAnswer(cloud, id, answerUpdate(a, fragment));
      logEvent("Sent the answer to an income request", "cloud", sent);
      setSetting("answeredRequests", [...(getSettings().answeredRequests || []), { id, at: iat, answer: a.answer }]);
      done = true; lock();
      out.innerHTML = `<p class="state-msg ok">${icon("checkCircle")}<span>${th("**Sent.** The requester can now see your answer. Your key code is **{code}**: if they ask, tell them this code so they know the answer came from you.", { code: fingerprint })}</span></p>`;
    } catch (err) {
      out.innerHTML = `<p class="state-msg warn">${icon("warning")}<span>${esc(friendly(err))}</span></p>`;
      root.querySelectorAll("#rq-send, #rq-decline").forEach((b) => (b.disabled = false));
    }
  });
}
