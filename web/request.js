// Requester page: a landlord, lender or client asks a freelancer to prove a monthly income, then reads the answer.
// The answer shown here is taken from the SIGNED answer (checked in this browser), never from the plain cloud fields.
import { cloud, cloudMode } from "./cloud-store.js";
import { createIncomeRequest, loadIncomeRequest, answersRequest, ROLES, ROLE_LABEL, MONTH_CHOICES, CURRENCIES, ID_RE } from "./request/requests.js";
import { verifyFragment, expiryStatus } from "./passport/link.js";
import { claimText } from "./engine/proof.js";
import { strictBlock } from "./passport/claim-info.js"; // also sets up the ⓘ tips
import { qrSvg } from "./lib/qr.js";
import { icon, logo } from "./icons.js";
import "./sw-register.js";
import { passportCard } from "./illustrations.js";
import { initLang, useLang, t as tr, th, locale, monthName, mountPickerBar, englishLeft } from "./i18n/i18n.js";
await initLang();
mountPickerBar();
document.title = `${tr("Proof of income request")} · Quiet Proof`;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n, cur) => { try { return new Intl.NumberFormat(locale(), { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(n); } catch { return `${cur} ${n}`; } };
// Deposits counted by the answerer's own choice (self-reported). Older answers have no such field: nothing is shown.
const userChosenLine = (e) => {
  const u = Number.isInteger(e?.userChosen) && e.userChosen > 0 && e.userChosen < 1e6 ? e.userChosen : 0;
  return !u ? "" : u === 1 ? th("1 deposit self-reported by the applicant: the statement shows the money arriving, but nothing else shows it is income.") : th("{n} deposits self-reported by the applicant: the statement shows the money arriving, but nothing else shows it is income.", { n: u });
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const box = document.getElementById("box");
const KEY = "quietproof.myIncomeRequests.v1";
const mine = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } };
const remember = (id) => { try { localStorage.setItem(KEY, JSON.stringify([...new Set([...mine(), id])].slice(-20))); } catch { /* private window */ } };
const head = (sub) => `${cloudMode === "mock" ? `<p class="sample">${icon("flask")}<span>${th("Sample page: nothing leaves this browser.")}</span></p>` : ""}
  <div class="head"><div><div class="brand">${logo(28)}<span>Quiet Proof</span></div><div class="sub">${sub}</div></div><div class="head-art">${passportCard()}</div></div>`;
const method = () => `<p class="method">${th("Quiet Proof does not see the applicant's documents and is not a bank. The applicant's bank statements and invoices are read on their own device; the answer is computed there by code and signed with a key that never leaves their device. This page stores only your request terms and, later, their answer. No account and no email address are needed. Education only, not financial advice.")}</p>`;
const askText = (q) => (q.rent
  ? th("Is your average monthly income at least **{min}** over the last {n} months, for a monthly rent of **{rent}**?", { min: money(q.minIncome, q.currency), n: q.months, rent: money(q.rent, q.currency) })
  : th("Is your average monthly income at least **{min}** over the last {n} months?", { min: money(q.minIncome, q.currency), n: q.months }));
const monthsText = (n) => (n === 1 ? tr("1 month") : tr("{n} months", { n }));
const SUB = () => th("Proof of income request");

function formView(msg = "") {
  document.title = `${tr("Ask for proof of income")} · Quiet Proof`;
  box.innerHTML = `${head(th("Ask for proof of income"))}
    <h1>${th("Ask a freelancer to prove their income")}</h1>
    <p class="who">${th("They answer from their own bank statements, on their device. You get a signed yes/no answer and how strong the evidence is, without their documents.")}</p>
    <form id="f" class="rq-form" novalidate>
      <fieldset><legend>${th("I am a")}</legend><div class="choices">${ROLES.map((r, i) => `<label><input type="radio" name="role" value="${r}" ${i === 0 ? "checked" : ""}> ${th(ROLE_LABEL[r])}</label>`).join("")}</div></fieldset>
      <div class="rq-row">
        <label class="field">${th("Monthly income to prove (at least)")}<input id="min" type="number" min="1" step="50" inputmode="numeric" placeholder="${th("e.g. 4500")}" required></label>
        <label class="field">${th("Currency")}<select id="cur">${CURRENCIES.map((c) => `<option>${c}</option>`).join("")}</select></label>
      </div>
      <div class="rq-row">
        <label class="field">${th("Over the last")}<select id="months">${MONTH_CHOICES.map((m) => `<option value="${m}" ${m === 6 ? "selected" : ""}>${esc(monthsText(m))}</option>`).join("")}</select></label>
        <label class="field">${th("Monthly rent")} <span class="sub">${th("(optional)")}</span><input id="rent" type="number" min="1" step="50" inputmode="numeric" placeholder="${th("e.g. 1500")}"></label>
      </div>
      <p class="err" id="err" role="alert">${esc(msg)}</p>
      <div><button class="send" type="submit">${th("Create the request link")}</button></div>
    </form>${method()}`;
  document.getElementById("f").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button"); btn.disabled = true;
    try {
      const { id } = await createIncomeRequest(cloud, {
        role: new FormData(e.target).get("role"), minIncome: document.getElementById("min").value, currency: document.getElementById("cur").value,
        months: Number(document.getElementById("months").value), rent: document.getElementById("rent").value,
      });
      remember(id);
      location.hash = id; // → statusView
    } catch (x) {
      document.getElementById("err").textContent = /must|choose|type|rent/.test(x.message || "")
        ? tr("Please {list}.", { list: x.message.split("; ").map((m) => tr(m)).join("; ") })
        : tr("Could not create the request right now. Check your connection and try again.");
      btn.disabled = false;
    }
  };
}

function freelancerLink(id) {
  const u = new URL("index.html", location.href);
  if (cloudMode === "mock") u.search = "?mock=1";
  u.hash = `request/${id}`;
  return u.href;
}

async function statusView(id) {
  document.title = `${tr("Proof of income request")} · Quiet Proof`;
  let t;
  try { t = await loadIncomeRequest(cloud, id); }
  catch { box.innerHTML = `${head(SUB())}<h1>${th("Could not load the request")}</h1><p class="who">${th("Check your connection and try again.")}</p>`; return; }
  if (!t) { box.innerHTML = `${head(SUB())}<h1>${th("Request not found")}</h1><p class="who">${th("The link may be incomplete.")}</p>`; return; }
  const link = freelancerLink(id);
  const refresh = `<button class="btn-like" id="again" type="button">${icon("refresh")} ${th("Check again")}</button>`;
  if (t.status === "open") {
    box.innerHTML = `${head(SUB())}<h1>${th("Waiting for the answer")}</h1>
      <p class="ask">${askText(t)}</p>
      ${mine().includes(id) ? `<p class="who">${th("Send this link or QR code to the freelancer. They open it in Quiet Proof, review the answer and approve it.")}</p>
      <div class="rq-link"><div class="rq-qr">${qrSvg(link, { ecl: "M", title: tr("QR code with the link for the freelancer") })}</div>
        <div style="flex:1 1 240px"><label class="sub" for="lnk">${th("Link for the freelancer")}</label><textarea id="lnk" readonly>${esc(link)}</textarea>
          <div class="rq-actions"><button class="btn-like" id="copy" type="button">${icon("copy")} ${th("Copy link")}</button>${refresh}</div></div></div>
      <p class="sub">${th("Keep this page's address to come back later: {url}", { url: location.href })}</p>`
      : `<p class="who">${th("The freelancer has not answered yet.")}</p><div class="rq-actions">${refresh}</div>`}
      ${method()}`;
  } else if (t.status === "declined") {
    box.innerHTML = `${head(SUB())}<h1>${th("This request was declined")}</h1><p class="ask">${askText(t)}</p>
      <p class="st warn">${icon("info")}<span>${th("Someone with the link chose not to answer it. Nothing else is shared. If you expected an answer, ask the freelancer directly.")}</span></p>${method()}`;
  } else {
    // Answered: show only what the SIGNED answer says, after checking the signature, the expiry and that it answers THIS request.
    const r = t.passport ? await verifyFragment(t.passport) : { ok: false, reason: "The answer is missing." };
    const p = r.passport;
    if (!r.ok || !answersRequest(p, id, t)) {
      box.innerHTML = `${head(SUB())}<h1>${th("Do not rely on this answer")}</h1><p class="ask">${askText(t)}</p>
        <p class="st bad">${icon("error")}<span>${r.ok ? th("The answer stored with this request could not be checked: it is not an answer to this request.")
          : th("The answer stored with this request could not be checked: {reason}", { reason: tr(r.reason || "The signature is not valid.") })}</span></p>${method()}`;
      return;
    }
    const lines = (p.claims || []).map((c) => claimText(c, { t: tr, locale: locale() })).filter(Boolean);
    const main = lines[0];
    const e = p.evidence || {};
    const n = (x) => (Number.isInteger(x) && x >= 0 && x < 1e6 ? x : 0);
    const expired = expiryStatus(p.exp, today()) === "expired";
    const months = n(p.period?.months);
    const ym = (x) => (typeof x === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(x) ? monthName(x) : "?");
    const signed = typeof p.iat === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.iat) ? p.iat : "?";
    // Statements that end well before the answer was signed: the requester should know the answer is about older months.
    const monthsBetween = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
    const stale = /^\d{4}-\d{2}$/.test(p.period?.to || "") && signed !== "?" && monthsBetween(p.period.to, signed.slice(0, 7)) > 2;
    box.innerHTML = `${head(SUB())}<h1>${th("The request was answered")}</h1>
      <p class="ask">${askText(t)}</p>
      ${main?.answer !== undefined ? `<p class="rq-answer ${main.answer ? "yes" : "no"}">${icon(main.answer ? "checkCircle" : "error")} ${main.answer ? th("Yes") : th("No")}<span class="rq-over">${months < t.months ? th("based on {n} of the {of} months asked", { n: months, of: t.months }) : months === 1 ? th("over 1 month") : th("over {n} months", { n: months })}</span></p>` : ""}
      <p class="who">${p.name ? `${th("Name given by the person who answered: **{name}**.", { name: String(p.name).slice(0, 60).replace(/\.$/, "") })} ` : ""}${th("Months covered by their bank statements: **{from} – {to}**. Signed on {date}.", { from: ym(p.period?.from), to: ym(p.period?.to), date: signed })}</p>
      ${strictBlock(p, "-rq")}
      ${stale ? `<p class="st warn">${icon("warning")}<span>${th("Their statements end in {month}, more than two months before the answer was signed. Ask for more recent statements if that matters to you.", { month: ym(p.period.to) })}</span></p>` : ""}
      <ul class="facts">${lines.map((c) => `<li class="fact"><span>${esc(c.label)}</span><b class="${c.answer === true ? "yes" : c.answer === false ? "no" : ""}">${esc(c.value)}</b></li>`).join("")}</ul>
      ${months < t.months ? `<p class="st warn">${icon("warning")}<span>${months === 1 ? th("Their bank statements cover 1 month, not the {of} you asked for. The answer is for that month.", { of: t.months }) : th("Their bank statements cover {n} months, not the {of} you asked for. The answer is for those {n} months.", { n: months, of: t.months })}</span></p>` : ""}
      ${expired ? `<p class="st bad">${icon("alarm")}<span>${th("This answer expired on {date}. Ask for a new one.", { date: p.exp })}</span></p>` : ""}
      <div class="evidence"><h2>${icon("checkCircle")} ${th("How strong is this?")}</h2>
        ${n(e.statements) === 1
          ? th("{n} deposits counted from 1 bank statement: {cc} cross-checked (an invoice matches the deposit), {conf} confirmed through a link the freelancer sent to the client, {doc} documented (seen in a statement only).", { n: n(e.payments), cc: n(e.crossChecked), conf: n(e.clientConfirmed), doc: n(e.documented) })
          : th("{n} deposits counted from {s} bank statements: {cc} cross-checked (an invoice matches the deposit), {conf} confirmed through a link the freelancer sent to the client, {doc} documented (seen in a statement only).", { n: n(e.payments), s: n(e.statements), cc: n(e.crossChecked), conf: n(e.clientConfirmed), doc: n(e.documented) })}
      ${userChosenLine(e)}
        ${th("Signed with key **{key}**: ask the freelancer to confirm this code. This is **not verified by a bank**.", { key: r.fingerprint })}</div>
      <div class="rq-actions"><a class="btn-like" href="verify.html${cloudMode === "mock" ? "?mock=1" : ""}#${esc(t.passport)}" target="_blank" rel="noopener">${icon("open")} ${th("Open the full signed answer")}<span class="sr-only"> ${th("(opens in a new tab)")}</span></a></div>
      ${method()}`;
  }
  document.getElementById("again")?.addEventListener("click", render);
  document.getElementById("copy")?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(link); document.getElementById("copy").innerHTML = `${icon("check")} ${th("Copied")}`; } catch { document.getElementById("lnk").select(); }
  });
}

async function render() {
  const id = location.hash.slice(1);
  if (!id) return formView();
  if (!ID_RE.test(id)) { box.innerHTML = `${head(SUB())}<h1>${th("This link is incomplete")}</h1><p class="who">${th("Open the full link.")}</p>`; return; }
  await statusView(id);
}
window.addEventListener("hashchange", render);
await render();

// Hooks for the automated smoke check (sample data only, kept in this browser).
if (cloudMode === "mock") {
  window.__smokeScreens = [
    { name: "form-zh", show: async () => {
      await useLang("zh"); mountPickerBar(); location.hash = ""; await render();
      const left = englishLeft(await (await fetch("i18n/zh.json")).json(), document.body.innerText);
      if (!/请自由职业者证明其收入/.test(document.body.innerText) || left.length || document.documentElement.lang !== "zh-Hans") throw new Error(`language check: the request form is not all in Chinese (${left.slice(0, 3).join(" | ")})`);
    } },
    { name: "form-en-again", show: async () => { await useLang("en"); mountPickerBar(); await render(); } },
    { name: "created", show: async () => {
      document.getElementById("min").value = "2500"; document.getElementById("rent").value = "800";
      document.querySelector("#f button").click();
      for (let i = 0; i < 20 && !document.getElementById("lnk"); i++) await new Promise((r) => setTimeout(r, 100));
      if (!document.getElementById("lnk")) throw new Error("request check: no link for the freelancer");
    } },
    { name: "answered", show: async () => {
      // Stand-in for the freelancer's answer (the real one is made in Quiet Proof on their device).
      const { signPassport, newId } = await import("./passport/link.js");
      const { requestStamp, answerUpdate } = await import("./request/requests.js");
      const id = location.hash.slice(1), t = await loadIncomeRequest(cloud, id);
      const a = { answer: true, evidence: { statements: 2, payments: 9, crossChecked: 7, clientConfirmed: 0, documented: 2 } };
      const { fragment } = await signPassport({ v: 1, id: newId(), iat: today(), exp: "2099-12-31", name: "Ana R.", revocable: false,
        period: { from: "2026-05", to: "2026-10", months: 6 }, evidence: a.evidence, strict: true, excluded: { selfReported: 1, unconfirmedRepair: 0, uncheckedStatement: 0 }, request: requestStamp(id, t),
        claims: [{ k: "average", mode: "yesno", at: 2500, answer: true, currency: "USD", months: 6 }, { k: "rent", mode: "yesno", multiple: 3, rent: 800, answer: true, currency: "USD" }] });
      await cloud.update("incomeRequests", id, { ...answerUpdate(a, fragment), answeredAt: new Date().toISOString() });
      await render();
      if (!document.querySelector(".rq-answer.yes")) throw new Error("request check: the signed answer is not shown");
      if (!/This passport does not include self-reported items\./.test(document.querySelector(".strict-seal")?.textContent || "") || !/1 item left out: 1 self-reported item\./.test(document.querySelector(".strict-seal").textContent)) throw new Error("request check: the strict statement is not shown");
    } },
    { name: "answered-es", show: async () => {
      await useLang("es"); mountPickerBar(); await render();
      const page = document.body.innerText;
      const left = englishLeft(await (await fetch("i18n/es.json")).json(), page);
      if (!/La solicitud fue respondida/.test(page) || left.length || document.documentElement.lang !== "es") throw new Error(`language check: the requester page is not all in Spanish (${left.slice(0, 3).join(" | ")})`);
    } },
    { name: "answered-en-again", show: async () => { await useLang("en"); mountPickerBar(); await render(); } },
  ];
}
window.__smokeReady = true;
