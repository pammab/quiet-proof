// Client page: confirm one payment and the work behind it. No account; the answer is stored once with the request.
import { cloud, cloudMode } from "./cloud-store.js";
import { answerRequest, QUOTE_MAX } from "./confirm/requests.js";
import { icon, logo } from "./icons.js";
import "./sw-register.js";
import { sealedDoc } from "./illustrations.js";
import { initLang, useLang, t, th, locale, monthName, mountPickerBar, englishLeft } from "./i18n/i18n.js";
await initLang();
mountPickerBar();
document.title = `${t("Confirm a payment")} · Quiet Proof`;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const monthLabel = (ym) => (/^\d{4}-\d{2}$/.test(ym) ? monthName(ym) : "");
const money = (n, cur) => {
  if (typeof n !== "number") return "";
  try { return new Intl.NumberFormat(locale(), { style: "currency", currency: /^[A-Z]{3}$/.test(cur) ? cur : "USD", minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(n); }
  catch { return String(n); }
};
const params = new URLSearchParams(location.search);
const ownIds = () => { try { return (JSON.parse(localStorage.getItem("quietproof.settings.v1") || "{}").confirmRequests || []).map((r) => r.id); } catch { return []; } };
const box = document.getElementById("box");
// head/privacy are functions so they follow the current language (the smoke check switches it without a reload).
const headHTML = () => `${cloudMode === "mock" ? `<p class="sample">${icon("flask")}<span>${th("Sample request made with fictional demo data.")}</span></p>` : ""}
  <div class="head"><div><div class="brand">${logo(28)}<span>Quiet Proof</span></div><div class="sub">${th("Payment confirmation")}</div></div><div class="head-art">${sealedDoc()}</div></div>`;
const privacyHTML = () => `<p class="method">${th("The name and work title above were typed by the freelancer. Quiet Proof never asks for money, passwords or bank details. Your answer is stored only with this request: two yes/no answers and your comment, if any. No account and no email address are needed; a Google anti-abuse check protects this form. The freelancer sees your answers and may quote your comment. Quiet Proof is not a bank and does not verify identities.")}</p>`;

async function render() {
  const head = headHTML(), privacy = privacyHTML();
  const id = location.hash.slice(1);
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(id)) { box.innerHTML = `${head}<h1>${th("This link is incomplete")}</h1><p class="who">${th("Open the full link you received by email.")}</p>`; return; }
  let r;
  try { r = await cloud.get("confirmations", id); }
  catch { box.innerHTML = `${head}<h1>${th("Could not load the request")}</h1><p class="who">${th("Check your connection and try again.")}</p>`; return; }
  if (!r) { box.innerHTML = `${head}<h1>${th("Request not found")}</h1><p class="who">${th("The link may be incomplete. Copy the full link from the email.")}</p>`; return; }
  const who = r.fromName ? String(r.fromName) : t("A freelancer you worked with");
  const what = `<p class="ask">${th("{who} asks you to confirm a payment of **{amount}** in **{month}** for **“{work}”**.", { who, amount: money(r.amount, r.currency), month: monthLabel(r.month), work: r.workTitle })}</p>`;
  if (params.has("preview") || ownIds().includes(id)) {
    box.innerHTML = `${head}<h1>${th("Preview")}</h1>${what}<p class="st warn">${icon("info")}<span>${th("This is your own request, so it cannot be answered from this browser. Your client sees two yes/no questions (did they pay this amount in this month, and did you do this work) and an optional one-line comment.")}</span></p>${privacy}`;
    return;
  }
  if (r.status !== "pending") {
    box.innerHTML = `${head}<h1>${th("Thank you")}</h1>${what}<p class="st ok">${icon("checkCircle")}<span>${th("This request was already answered.")}</span></p>${privacy}`;
    return;
  }
  box.innerHTML = `${head}<h1>${th("Can you confirm this?")}</h1>${what}
    <form id="f" novalidate>
      <fieldset><legend>${th("Did you pay this amount in this month?")}</legend>
        <div class="choices"><label><input type="radio" name="paid" value="yes" required> ${th("Yes")}</label><label><input type="radio" name="paid" value="no"> ${th("No")}</label></div></fieldset>
      <fieldset><legend>${th("Did {who} do this work for you?", { who })}</legend>
        <div class="choices"><label><input type="radio" name="work" value="yes" required> ${th("Yes")}</label><label><input type="radio" name="work" value="no"> ${th("No")}</label></div></fieldset>
      <label for="q"><b>${th("A one-line comment")}</b> <span class="sub">${th("(optional; {who} will see it and may quote it)", { who })}</span></label>
      <textarea id="q" maxlength="${QUOTE_MAX}" rows="2" placeholder="${th("e.g. Delivered on time and easy to work with.")}"></textarea>
      <div class="count" id="count">0 / ${QUOTE_MAX}</div>
      <p class="err" id="err" role="alert"></p>
      <button class="send" type="submit">${th("Send my answer")}</button>
    </form>${privacy}`;
  const q = document.getElementById("q");
  q.oninput = () => (document.getElementById("count").textContent = `${q.value.length} / ${QUOTE_MAX}`);
  document.getElementById("f").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    if (!f.get("paid") || !f.get("work")) { document.getElementById("err").textContent = t("Please answer both questions."); return; }
    const btn = e.target.querySelector("button"); btn.disabled = true;
    try {
      const a = await answerRequest(cloud, id, { paid: f.get("paid") === "yes", work: f.get("work") === "yes", quote: q.value });
      const said = a.paid ? (a.work ? th("Your answer was sent: payment confirmed, work confirmed.") : th("Your answer was sent: payment confirmed, work not confirmed."))
        : a.work ? th("Your answer was sent: payment not confirmed, work confirmed.") : th("Your answer was sent: payment not confirmed, work not confirmed.");
      box.innerHTML = `${head}<h1>${th("Thank you")}</h1>${what}<p class="st ok">${icon("checkCircle")}<span>${said}</span></p>${privacy}`;
    } catch (x) {
      // Known messages from confirm/requests.js are translated; anything else stays as it came.
      document.getElementById("err").textContent = x.message ? x.message.split("; ").map((m) => t(m)).join("; ") : t("Could not send right now. Please try again.");
      btn.disabled = false;
    }
  };
}
window.addEventListener("hashchange", render);
await render();

// Hooks for the automated smoke check (sample data only).
if (cloudMode === "mock") {
  const { createRequest } = await import("./confirm/requests.js");
  window.__smokeScreens = [
    { name: "request", show: async () => { const { id } = await createRequest(cloud, { amount: 950, currency: "EUR", month: "2026-02", workTitle: "Packaging design", fromName: "Ana R.", clientEmailType: "company" }); location.hash = id; await render(); } },
    { name: "request-pt", show: async () => {
      await useLang("pt"); mountPickerBar(); await render();
      const left = englishLeft(await (await fetch("i18n/pt.json")).json(), document.body.innerText);
      if (!/Pode confirmar isto\?/.test(document.body.innerText) || left.length || document.documentElement.lang !== "pt") throw new Error(`language check: the client page is not all in Portuguese (${left.slice(0, 3).join(" | ")})`);
    } },
    { name: "request-en-again", show: async () => { await useLang("en"); mountPickerBar(); await render(); } },
    { name: "answered", show: async () => { document.querySelector('input[name=paid][value=yes]').click(); document.querySelector('input[name=work][value=yes]').click(); document.getElementById("q").value = "Delivered on time."; document.querySelector("#f button").click(); await new Promise((r) => setTimeout(r, 300)); } },
  ];
}
window.__smokeReady = true;
