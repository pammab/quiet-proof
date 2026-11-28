// Viewer page for a shared income passport. Everything is read from the link fragment and checked in this browser:
// the signature (WebCrypto), the expiry date and, when online, whether the owner revoked the link.
import { verifyFragment, expiryStatus } from "./passport/link.js";
import { claimText } from "./engine/proof.js";
import { checkRentCard } from "./engine/rentcard.js";
import { rentCardHTML } from "./passport/rentcard-view.js";
import { passportStatusFull, markOpened, cloudMode } from "./cloud-store.js";
import { openDecision } from "./passport/share.js";
import { icon, logo } from "./icons.js";
import "./sw-register.js";
import { passportCard } from "./illustrations.js";
import { initLang, useLang, t, th, num, monthName as month, locale, mountPickerBar, englishLeft } from "./i18n/i18n.js";
await initLang();
document.getElementById("cert").innerHTML = `<p>${th("Checking the passport…")}</p>`;
const BRAND = `<div class="brand">${logo(28)}<span>Quiet Proof</span></div>`;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const $ = (id) => document.getElementById(id);

// Several currencies: the conversion rule signed with the passport (rates typed by the applicant, with date and source).
function fxLine(fx, claims) {
  if (fx == null) return "";
  // Every amount in the passport must be in the conversion's currency.
  const curs = (Array.isArray(claims) ? claims : []).map((c) => c?.currency).filter(Boolean);
  const cur = (c) => typeof c === "string" && /^[A-Z]{3}$/.test(c);
  const ok = fx && cur(fx.base) && Array.isArray(fx.rates) && fx.rates.length > 0 && fx.rates.length <= 10 && fx.rates.every((r) => r && cur(r.c) && r.c !== fx.base
    && typeof r.r === "number" && r.r > 0 && r.r < 1e7 && (r.d == null || /^\d{4}-\d{2}-\d{2}$/.test(r.d)) && (r.s == null || (typeof r.s === "string" && r.s.length <= 60))
    && (r.p == null || (typeof r.p === "string" && /^[0-9a-f]{64}$/.test(r.p))) && (r.v == null || ["found", "not-found", "unread", "date-mismatch", "other-base", "direction-unclear"].includes(r.v)) && (r.k == null || r.k === "treasury"));
  if (!ok || curs.some((c) => c !== fx.base)) return `<p class="st warn">${icon("warning")}<span>${th("This passport mentions a currency conversion that could not be read. Ask the applicant for a new link.")}</span></p>`;
  const list = fx.rates.map((r) => `1 ${esc(r.c)} = ${esc(num(r.r))} ${esc(fx.base)} (${[r.d && th("rate of {date}", { date: r.d }),
    r.k === "treasury" ? th("fetched by the applicant's app from the U.S. Treasury") : r.s ? th("typed by the applicant; source as written by the applicant: “{source}”", { source: r.s }) : th("typed by the applicant")].filter(Boolean).join("; ")})`).join("; ");
  return `<p class="st info">${icon("info")}<span>${th("**Currencies converted.** Some deposits were in {list}. All amounts are shown in {base}, converted by Quiet Proof with these rates:", { list: fx.rates.map((r) => r.c).join(", "), base: fx.base })} ${list}.</span></p>${proofLines(fx)}`;
}

// Rate proofs: the applicant attached a file for each rate; their own device checked the rate is in it (self-reported). The
// file never left their device and Quiet Proof never saw it: the passport carries its SHA-256 fingerprint, and the viewer can
// check a file they receive against it here, on their own device.
function proofLines(fx) {
  const with_ = fx.rates.filter((r) => r.p);
  if (!with_.length) return "";
  const what = { found: th("the rate was found in it"), "not-found": th("the rate was NOT found in it"), unread: th("it could not be read"),
    "date-mismatch": th("the rate is in it, but for a date far from the rate date"), "other-base": th("it does not quote rates against {base}", { base: fx.base }),
    "direction-unclear": th("it shows the number but not which way the rate goes") };
  const fp = (r) => `<code>${esc(r.p.slice(0, 16))}…</code>`;
  const items = with_.map((r) => r.k === "treasury"
    ? `<li><b>${esc(r.c)}</b>: ${th("rate fetched by the applicant's app from the U.S. Treasury's public rates of exchange (saved answer fingerprint {fp}); the app reports {what}. You can look up the same quarterly rate on the Treasury's site.", { fp: "\u0000", what: "\u0001" }).replace("\u0000", fp(r)).replace("\u0001", what[r.v] || what.unread)}</li>`
    : `<li><b>${esc(r.c)}</b>: ${th("proof file fingerprint {fp}; the applicant's app reports {what}.", { fp: "\u0000", what: "\u0001" }).replace("\u0000", fp(r)).replace("\u0001", what[r.v] || what.unread)}</li>`).join("");
  const warn = with_.some((r) => r.v !== "found");
  return `<div class="st ${warn ? "warn" : "info"} fx-proofs">${icon(warn ? "warning" : "info")}<div>${th("**Rate proofs, checked on the applicant's own device (self-reported).**")}
    ${th("For each rate the applicant attached a screenshot or PDF of where it came from, or had the app fetch it from the U.S. Treasury. Quiet Proof never saw these files; they stayed on the applicant's device.")}
    <ul>${items}</ul>
    <label class="fx-check-file">${th("Received a proof file from the applicant? Check it here (it is not uploaded):")}
      <input type="file" id="fx-proof-file" accept="image/png,image/jpeg,application/pdf,application/json,.json"></label>
    <p class="small" id="fx-proof-result" aria-live="polite"></p></div></div>`;
}
/** Compare a file the viewer picked with the fingerprints in the passport (SHA-256 on this device). */
async function checkProofFile(file, fx) {
  const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const hit = (fx?.rates || []).find((r) => r.p === h);
  if (!hit) return t("This file does not match any proof in the passport.");
  const rate = `1 ${hit.c} = ${num(hit.r)} ${fx.base}`;
  return hit.d ? t("This file matches the {c} proof in the passport: look in it for the rate {rate} (or its inverse) dated {date}.", { c: hit.c, rate, date: hit.d })
    : t("This file matches the {c} proof in the passport: look in it for the rate {rate} (or its inverse).", { c: hit.c, rate });
}

// An answer to an income request carries the request terms (signed): say which question it answers.
function requestLine(r) {
  if (!r || typeof r !== "object") return "";
  const ok = typeof r.id === "string" && /^[A-Za-z0-9_-]{20,40}$/.test(r.id) && Number.isInteger(r.minIncome) && r.minIncome > 0 && r.minIncome < 1e7
    && ["USD", "EUR", "GBP"].includes(r.currency) && [3, 6, 12].includes(r.months) && (r.rent == null || (Number.isInteger(r.rent) && r.rent > 0 && r.rent < 1e6));
  if (!ok) return `<p class="st warn">${icon("warning")}<span>${th("This passport mentions a request that could not be read.")}</span></p>`;
  const m = (n) => new Intl.NumberFormat(locale(), { style: "currency", currency: r.currency, maximumFractionDigits: 0 }).format(n);
  return `<p class="st ok">${icon("info")}<span>${r.rent
    ? th("**Answer to a request**: average monthly income of at least {min} over the last {n} months, for a monthly rent of {rent}.", { min: m(r.minIncome), n: r.months, rent: m(r.rent) })
    : th("**Answer to a request**: average monthly income of at least {min} over the last {n} months.", { min: m(r.minIncome), n: r.months })}</span></p>`;
}

const VKEY = "quietproof.viewed.v1";
const viewedHere = () => { try { return JSON.parse(localStorage.getItem(VKEY) || "[]"); } catch { return []; } };
const ownLinks = () => { try { return (JSON.parse(localStorage.getItem("quietproof.settings.v1") || "{}").sharedPassports || []).map((x) => x.id); } catch { return []; } };
const rememberViewed = (id) => { try { localStorage.setItem(VKEY, JSON.stringify([...new Set([...viewedHere(), id])].slice(-50))); } catch { /* private window */ } };

async function render() {
  const cert = $("cert");
  cert.classList.remove("wm"); cert.dataset.watermark = "";
  $("actions").hidden = true; // shown again only when a passport is displayed
  const frag = location.hash.slice(1);
  if (!frag) {
    cert.innerHTML = `<div class="head"><div>${BRAND}<div class="sub">${th("Income passport viewer")}</div></div></div>
      ${passportCard()}<h1>${th("No passport in this link")}</h1><p class="who">${th("Open the full link you received. It ends with a long code after “#”.")}</p>`;
    return;
  }
  const r = await verifyFragment(frag);
  if (!r.passport) {
    cert.innerHTML = `<div class="head"><div>${BRAND}<div class="sub">${th("Income passport viewer")}</div></div></div><h1>${th("This link cannot be read")}</h1><p class="st bad">${icon("error")}<span>${th(r.reason)}</span></p>`;
    return;
  }
  const p = r.passport;
  if (!r.ok) {
    // Nothing from a link whose signature fails is shown: its content cannot be trusted.
    cert.innerHTML = `<div class="head"><div>${BRAND}<div class="sub">${th("Income passport")}</div></div></div>
      <h1>${th("Do not rely on this passport")}</h1>
      <div class="status"><div class="st bad">${icon("error")}<span>${th("**Signature not valid.**")} ${th(r.reason)} ${th("Its content is not shown. Ask the applicant to send the link again.")}</span></div></div>`;
    return;
  }
  const exp = expiryStatus(p.exp, today());
  // Only links signed as revocable are looked up: otherwise anyone holding the id could create a "revoked" record.
  const full = p.revocable === true ? await passportStatusFull(p.id) : { state: "not-registered", oneTime: false, openedAt: null };
  const rev = full.state;
  // First open of a registered link: record the time (the applicant sees "opened"). Said on this page.
  const seenHere = viewedHere().includes(p.id);
  // The applicant opening their own link (same browser that made it) is not counted as "opened".
  const own = ownLinks().includes(p.id);
  let opened = "";
  const oneTime = p.oneTime === true;
  const dec = openDecision({ revocable: p.revocable === true, oneTime, status: full, own, seenHere });
  if (dec.block) {
    cert.innerHTML = `<div class="head"><div>${BRAND}<div class="sub">${th("Income passport")}</div></div></div>
      <h1>${th("This one-time link was already opened")}</h1>
      <p class="st warn">${icon("info")}<span>${th("It was first opened on {when}, in another browser or window. This page shows the figures of a one-time link only where it was first opened. Ask the applicant for a new link.", { when: new Date(full.openedAt).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" }) })}</span></p>`;
    return;
  }
  let markFailed = false;
  if (dec.mark) { try { await markOpened(p.id); } catch { markFailed = true; } }
  if (full.state === "active" && !own) rememberViewed(p.id);
  const courtesy = ` ${th("One-time links are a courtesy check, not copy protection: anyone who has the link can still read what it contains.")}`;
  if (dec.note === "own") opened = `<p class="small muted opened-note">${icon("info")}<span>${th("This is your own link, opened in the browser that made it: it is not counted as opened.")}</span></p>`;
  else if (dec.note === "opening") opened = `<p class="small muted opened-note">${icon("info")}<span>${th("Opening this link lets the applicant see that it was opened, and when (nothing else about you).")}${markFailed ? ` ${th("This time it could not be recorded (you may be offline).")}` : ""}${oneTime ? ` ${th("It is a one-time link: this page shows its figures only in the browser where it was first opened.")}${courtesy}` : ""}</span></p>`;
  else if (dec.note === "unknown-one-time") opened = `<p class="st warn">${icon("warning")}<span>${th("This is a one-time link, but this page could not check whether it was opened before (you may be offline).")}${courtesy}</span></p>`;
  const states = [`<div class="st ok">${icon("checkCircle")}<span>${th("**Not changed since it was signed.** This link was signed with key **{key}**.", { key: r.fingerprint })}
    ${th("A signature cannot show who made a link: ask the applicant to confirm their key code (they see it in Quiet Proof).")}</span></div>`];
  states.push(exp === "expired"
    ? `<div class="st bad">${icon("alarm")}<span>${th("**Expired** on {date}. Ask the applicant for a new link.", { date: p.exp })}</span></div>`
    : `<div class="st ok">${icon("calendar")}<span>${th("Valid until {date}.", { date: p.exp })}</span></div>`);
  if (rev === "revoked") states.push(`<div class="st bad">${icon("error")}<span>${th("**Revoked** by the applicant. Do not rely on this passport.")}</span></div>`);
  else if (rev === "unknown") states.push(`<div class="st warn">${icon("warning")}<span>${th("Could not check whether the applicant revoked this link (you may be offline).")}</span></div>`);
  else if (rev === "not-registered") states.push(`<div class="st warn">${icon("info")}<span>${p.revocable === true ? th("The revocation record for this link was not found.") : th("The applicant chose a link that cannot be revoked; it stays valid until it expires.")}</span></div>`);
  const usable = exp !== "expired" && rev !== "revoked";
  const all = Array.isArray(p.claims) ? p.claims : [];
  // The rent check card is its own block; every other claim is one line of wording from claimText().
  const cardClaims = all.filter((c) => c?.k === "rentCard");
  const card = cardClaims.length === 1 ? checkRentCard(cardClaims[0], p.period) : null;
  const items = all.filter((c) => c?.k !== "rentCard").map((c) => claimText(c, { t, locale: locale() }));
  const unknown = items.filter((x) => !x).length + (cardClaims.length && !card ? cardClaims.length : 0);
  const n = (x) => (Number.isInteger(x) && x >= 0 && x < 1e6 ? x : 0);
  const e = p.evidence || {};
  const months = n(p.period?.months), name = typeof p.name === "string" ? p.name.slice(0, 60) : "";
  const forLabel = typeof p.for === "string" ? p.for.replace(/\s+/g, " ").trim().slice(0, 40) : "";
  // Watermark: the recipient's label repeated behind the page (also when printed), to discourage passing it on.
  cert.dataset.watermark = forLabel ? t("Shared with {name}", { name: forLabel }) : "";
  cert.classList.toggle("wm", !!forLabel);
  if (forLabel) {
    const xml = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));
    const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="240"><text x="280" y="130" text-anchor="middle" transform="rotate(-20 280 120)" font-family="sans-serif" font-size="20" font-weight="600" fill="currentColor">${xml(t("Shared with {name}", { name: forLabel }))}</text></svg>`;
    cert.style.setProperty("--wm", `url("data:image/svg+xml,${encodeURIComponent(tile)}")`);
  } else cert.style.removeProperty("--wm");
  const ym = (x) => (typeof x === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(x) ? month(x) : "?");
  cert.innerHTML = `
    ${cloudMode === "mock" ? `<p class="sample">${icon("flask")}<span>${th("Sample passport made with fictional demo data.")}</span></p>` : ""}
    <div class="head"><div>${BRAND}<div class="sub">${th("Income passport")}</div></div>
      <div class="code">${th("Passport ID")}<b>${esc(String(p.id).slice(0, 8).toUpperCase())}</b>${th("Issued {date}", { date: String(p.iat).slice(0, 10) })}</div></div>
    <h1>${name ? esc(name) : th("Income passport")}</h1>
    <p class="who">${name ? `${th("Name as given by the applicant.")} ` : ""}${months === 1
      ? th("Freelance income between {from} and {to} (1 month with bank statements).", { from: ym(p.period?.from), to: ym(p.period?.to) })
      : th("Freelance income between {from} and {to} ({n} months with bank statements).", { from: ym(p.period?.from), to: ym(p.period?.to), n: months })}</p>
    ${forLabel ? `<p class="for-line">${icon("person")} ${th("Shared with: **{name}**", { name: forLabel })} <span class="small">${th("(as written by the applicant)")}</span></p>` : ""}
    <div class="status">${states.join("")}</div>
    ${opened}
    ${requestLine(p.request)}
    ${fxLine(p.fx, p.claims)}
    ${usable ? "" : `<p class="st bad">${icon("warning")}<span>${th("The figures below are shown for reference only.")}</span></p>`}
    ${card ? rentCardHTML(card, { period: /^\d{4}-(0[1-9]|1[0-2])$/.test(p.period?.from) && /^\d{4}-(0[1-9]|1[0-2])$/.test(p.period?.to) ? p.period : null, void: !usable }) : ""}
    <ul class="facts ${usable ? "" : "void"}">${items.filter(Boolean).map((c) => `
      <li class="fact"><span>${esc(c.label)}</span><b class="${c.answer === true ? "yes" : c.answer === false ? "no" : ""}">${c.answer === true ? icon("check") : c.answer === false ? icon("close") : ""}${esc(c.value)}</b></li>`).join("")}</ul>
    ${unknown ? `<p class="st warn">${icon("warning")}<span>${unknown === 1 ? th("1 item in this link could not be read and is not shown.") : th("{n} items in this link could not be read and are not shown.", { n: unknown })}</span></p>` : ""}
    <div class="evidence"><h2>${icon("checkCircle")} ${th("How strong is this?")}</h2>
      ${n(e.statements) === 1 ? th("Prepared by the applicant with Quiet Proof from 1 bank statement they added.") : th("Prepared by the applicant with Quiet Proof from {n} bank statements they added.", { n: n(e.statements) })}
      ${th("{n} deposits were counted: {cc} cross-checked (an invoice matches the deposit: amount, date and payer), {conf} confirmed through a link the applicant sent to the client, {doc} documented (seen in a statement only).", { n: n(e.payments), cc: n(e.crossChecked), conf: n(e.clientConfirmed), doc: n(e.documented) })}
      ${n(e.clientsConfirmed) === 1 ? th("Client confirmations came from 1 client; Quiet Proof cannot see who opened those links.") : n(e.clientsConfirmed) ? th("Client confirmations came from {n} clients; Quiet Proof cannot see who opened those links.", { n: n(e.clientsConfirmed) }) : ""}
      ${th("Invoices without a matching deposit are not counted.")}</div>
    <p class="method">${th("This passport was **not verified by a bank**. The applicant's documents were read on their own device and never shared; only the claims above were shared, at the level of detail the applicant chose. Amounts were calculated by code, not by AI. All wording on this page is written by Quiet Proof, not taken from the link. Education only, not financial advice.")}</p>
    <footer><span>${th("Checked in your browser on {date}.", { date: today() })}</span><span>Quiet Proof</span></footer>`;
  $("actions").hidden = false;
  const pf = document.getElementById("fx-proof-file");
  if (pf) pf.onchange = async () => { const f = pf.files?.[0]; if (f) document.getElementById("fx-proof-result").textContent = await checkProofFile(f, p.fx); };
}

// Language: the viewer's browser language by default (English, Português, Español, 中文); the choice is kept in this browser.
// The picker sits outside the actions bar, so it is there on error pages too.
function paintChrome() {
  $("print").innerHTML = `${icon("print")}<span>${th("Print or save as PDF")}</span>`;
  document.title = `${t("Income passport")} · Quiet Proof`;
  mountPickerBar();
}
paintChrome();
$("print").onclick = () => window.print();
window.addEventListener("hashchange", render);
await render();

// Hooks for the automated smoke check (sample data only).
if (cloudMode === "mock") {
  const { signPassport, newId } = await import("./passport/link.js");
  const sample = { v: 1, revocable: false, id: newId(), iat: today(), exp: "2099-12-31", name: "Ana R.", period: { from: "2026-01", to: "2026-03", months: 3 },
    // One coherent story: average $3,200 (Jan $3,700, Feb $3,100, Mar $2,800 rounded), 2 of 3 months at $3,000, 7 deposits.
    claims: [{ k: "average", mode: "yesno", at: 3000, answer: true, currency: "USD", months: 3 }, { k: "monthsAbove", mode: "exact", above: 2, of: 3, threshold: 3000, currency: "USD" },
      { k: "rentCard", months: 3, rent: 1000, multiple: 3, currency: "USD", lines: { range: { mode: "show", low: 2800, high: 3700, avg: 3200 },
        ratio: { mode: "show", ratio: 3.2 }, atMultiple: { mode: "show", count: 2 }, client: { mode: "show", lo: 40, hi: 60 },
        evidence: { mode: "show", months: [["2026-01", 2, 0, 1], ["2026-02", 1, 1, 0], ["2026-03", 0, 0, 2]] } } }],
    evidence: { statements: 2, payments: 7, crossChecked: 3, clientConfirmed: 1, documented: 3, clientsConfirmed: 1 } };
  // The same passport in the viewer's language: no English sentence of the page may be left (keys longer than 2 words).
  const langCheck = async (code, expect) => {
    await useLang(code); paintChrome(); await render();
    const dict = await (await fetch(`i18n/${code}.json`)).json();
    const page = document.body.innerText.replace(/\s+/g, " ");
    if (!expect.test(page)) throw new Error(`language check: the page is not in ${code}`);
    const left = englishLeft(dict, page);
    if (left.length) throw new Error(`language check: English left on the ${code} page: ${left.slice(0, 3).join(" | ")}`);
    if (document.documentElement.lang !== (code === "zh" ? "zh-Hans" : code)) throw new Error("language check: html lang not set");
    if (document.getElementById("lang-pick").value !== code) throw new Error("language check: the picker does not show the language");
  };
  window.__smokeScreens = [
    { name: "sample", show: async () => { location.hash = (await signPassport(sample)).fragment; await render(); } },
    { name: "tampered", show: async () => { const [v, , s, k] = location.hash.slice(1).split("."); const t = btoa(JSON.stringify({ ...sample, claims: [{ ...sample.claims[0], at: 9000 }] })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); location.hash = [v, t, s, k].join("."); await render(); } },
    { name: "expired", show: async () => { location.hash = (await signPassport({ ...sample, exp: "2020-01-01" })).fragment; await render(); } },
    { name: "currencies", show: async () => {
      location.hash = (await signPassport({ ...sample, fx: { base: "USD", rates: [{ c: "EUR", r: 1.08, d: "2026-09-30", s: "U.S. Treasury, Sept 30 2026", p: window.__proofHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("fictional proof")))].map((b) => b.toString(16).padStart(2, "0")).join(""), v: "found" }, { c: "MZN", r: 0.02, d: "2026-09-30", s: "typed (fictional)", p: "b".repeat(64), v: "not-found" }, { c: "CNY", r: 0.140449, d: "2026-09-30", s: "U.S. Treasury, 2026-09-30", p: "c".repeat(64), v: "found", k: "treasury" }] } })).fragment; await render();
      const t = document.getElementById("cert").textContent;
      if (!/Currencies converted/.test(t)) throw new Error("currency check: the conversion rule is not shown");
      if (!/EUR: proof file fingerprint [0-9a-f]{16}… ?; the applicant's app reports the rate was found/.test(t.replace(/\s+/g, " ")) || !/NOT found/.test(t) || !/self-reported/.test(t) || !/CNY: rate fetched by the applicant's app from the U\.S\. Treasury/.test(t) || !/1 CNY = 0\.140449 USD \(rate of 2026-09-30; fetched by the applicant's app from the U\.S\. Treasury\)/.test(t.replace(/\s+/g, " "))) throw new Error("currency check: the rate proofs are not shown");
      await new Promise((r) => setTimeout(r, 300)); // let the hashchange render finish first
      const input = document.getElementById("fx-proof-file"), dt = new DataTransfer();
      dt.items.add(new File(["fictional proof"], "proof.png", { type: "image/png" })); input.files = dt.files; input.dispatchEvent(new Event("change"));
      for (let i = 0; i < 20 && !document.getElementById("fx-proof-result").textContent; i++) await new Promise((r) => setTimeout(r, 50));
      if (!/matches the EUR proof/.test(document.getElementById("fx-proof-result").textContent)) throw new Error("currency check: the viewer cannot check a proof file");
    } },
    // The same passport in the viewer's language (Portuguese, Chinese), then back to English.
    { name: "lang-pt", show: async () => { await langCheck("pt", /Não foi alterado desde que foi assinado/); } },
    { name: "lang-zh", show: async () => { await langCheck("zh", /签名后未被更改/); } },
    { name: "lang-en-again", show: async () => { await useLang("en"); paintChrome(); await render(); if (!/Not changed since it was signed/.test(document.getElementById("cert").textContent)) throw new Error("language check: English did not come back"); } },
    { name: "one-time-for", show: async () => {
      // A registered one-time link with a recipient label: the first open records the time and shows the watermark.
      const { registerPassport, passportStatusFull } = await import("./cloud-store.js");
      const p = { ...sample, id: newId(), revocable: true, oneTime: true, for: "Landlord, Elm St (fictional)" };
      await registerPassport(p.id, p.exp, { oneTime: true });
      window.__oneTime = p;
      location.hash = (await signPassport(p)).fragment; await render();
      if (!(await passportStatusFull(p.id)).openedAt) throw new Error("share check: the first open was not recorded");
      if (!document.querySelector(".cert.wm") || !/Elm St/.test(document.querySelector(".for-line")?.textContent || "")) throw new Error("share check: no recipient label / watermark");
    } },
    { name: "one-time-again", show: async () => {
      localStorage.removeItem("quietproof.viewed.v1"); // as if opened in another browser
      await render();
      if (!/already opened/.test(document.getElementById("cert").textContent)) throw new Error("share check: a one-time link showed its figures twice");
    } },
  ];
}
window.__smokeReady = true;
