// Viewer page for a shared income passport. Everything is read from the link fragment and checked in this browser:
// the signature (WebCrypto), the expiry date and, when online, whether the owner revoked the link.
import { verifyFragment, expiryStatus } from "./passport/link.js";
import { claimText } from "./engine/proof.js";
import { checkRentCard } from "./engine/rentcard.js";
import { rentCardHTML } from "./passport/rentcard-view.js";
import { claimInfo, infoTip, strictBlock } from "./passport/claim-info.js";
import { passportStatusFull, markOpened, cloudMode } from "./cloud-store.js";
import { openDecision } from "./passport/share.js";
import { icon, logo } from "./icons.js";
import "./sw-register.js";
import { passportCard } from "./illustrations.js";
import { initLang, useLang, t, th, num, monthName as month, locale, mountPickerBar, englishLeft, currentLang } from "./i18n/i18n.js";
await initLang();
document.getElementById("cert").innerHTML = `<p>${th("Checking the passport…")}</p>`;
const BRAND = `<div class="brand">${logo(28)}<span>Quiet Proof</span></div>`;

// Deposits the applicant counted by their own choice (self-reported). Older links have no such field: nothing is shown.
const userChosenLine = (e) => {
  const u = Number.isInteger(e?.userChosen) && e.userChosen > 0 && e.userChosen < 1e6 ? e.userChosen : 0;
  return !u ? "" : u === 1 ? th("1 deposit self-reported by the applicant: the statement shows the money arriving, but nothing else shows it is income.") : th("{n} deposits self-reported by the applicant: the statement shows the money arriving, but nothing else shows it is income.", { n: u });
};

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

/** Show the passport in the page, or (target) build the same content into another element (the PDF, in English). */
async function render(target = null) {
  const cert = target || $("cert"), main = !target;
  cert.classList.remove("wm"); cert.dataset.watermark = "";
  if (main) $("actions").hidden = true; // shown again only when a passport is displayed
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
  if (dec.mark && main) { try { await markOpened(p.id); } catch { markFailed = true; } }
  if (full.state === "active" && !own && main) rememberViewed(p.id);
  const courtesy = ` ${th("One-time links are a courtesy check, not copy protection: anyone who has the link can still read what it contains.")}`;
  if (dec.note === "own") opened = `<p class="small muted opened-note">${icon("info")}<span>${th("This is your own link, opened in the browser that made it: it is not counted as opened.")}</span></p>`;
  else if (dec.note === "opening") opened = `<p class="small muted opened-note">${icon("info")}<span>${th("Opening this link lets the applicant see that it was opened, and when (nothing else about you).")}${markFailed ? ` ${th("This time it could not be recorded (you may be offline).")}` : ""}${oneTime ? ` ${th("It is a one-time link: this page shows its figures only in the browser where it was first opened.")}${courtesy}` : ""}</span></p>`;
  else if (dec.note === "unknown-one-time") opened = `<p class="st warn">${icon("warning")}<span>${th("This is a one-time link, but this page could not check whether it was opened before (you may be offline).")}${courtesy}</span></p>`;
  // The status stays short at the top; what the key means is explained at the end of the page.
  const states = [`<div class="st ok">${icon("checkCircle")}<span>${th("**Not changed since it was signed.**")}</span></div>`];
  const keyNote = `<p class="key-note">${icon("key")}<span>${th("This link was signed with key **{key}**.", { key: r.fingerprint })}
    ${th("A signature cannot show who made a link: ask the applicant to confirm their key code (they see it in Quiet Proof).")}</span></p>`;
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
  const n = (x) => (Number.isInteger(x) && x >= 0 && x < 1e6 ? x : 0);
  const e = p.evidence || {};
  const items = all.filter((c) => c?.k !== "rentCard").map((c) => { const x = claimText(c, { t, locale: locale() }); return x && { ...x, info: claimInfo(c, { userChosen: n(e.userChosen) }) }; });
  const unknown = items.filter((x) => !x).length + (cardClaims.length && !card ? cardClaims.length : 0);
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
  const ym = (x) => (typeof x === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(x) ? month(x, "long", { capital: true }) : "?");
  cert.innerHTML = `
    ${cloudMode === "mock" ? `<p class="sample">${icon("flask")}<span>${th("Sample passport made with fictional demo data.")}</span></p>` : ""}
    <div class="head"><div>${BRAND}<div class="sub">${th("Income passport")}</div></div>
      <div class="code">${th("Passport ID")}<b>${esc(String(p.id).slice(0, 8).toUpperCase())}</b>${th("Issued {date}", { date: String(p.iat).slice(0, 10) })}</div></div>
    <h1>${name ? esc(name) : th("Income passport")}</h1>
    <p class="who">${name ? `<span>${th("Name given by the applicant")}</span>` : ""}
      <span>${th("Self-employment income between {from} and {to}", { from: ym(p.period?.from), to: ym(p.period?.to) })}</span>
      <span>${months === 1 ? th("(1 month with bank statements)") : th("({n} months with bank statements)", { n: months })}</span></p>
    ${forLabel ? `<p class="for-line">${icon("person")} ${th("Shared with: **{name}**", { name: forLabel })} <span class="small">${th("(as written by the applicant)")}</span></p>` : ""}
    ${strictBlock(p)}
    <div class="status">${states.join("")}</div>
    ${opened}
    ${requestLine(p.request)}
    ${fxLine(p.fx, p.claims)}
    ${usable ? "" : `<p class="st bad">${icon("warning")}<span>${th("The figures below are shown for reference only.")}</span></p>`}
    ${card ? rentCardHTML(card, { period: /^\d{4}-(0[1-9]|1[0-2])$/.test(p.period?.from) && /^\d{4}-(0[1-9]|1[0-2])$/.test(p.period?.to) ? p.period : null, void: !usable, strict: p.strict === true }) : ""}
    <ul class="facts ${usable ? "" : "void"}">${items.filter(Boolean).map((c, i) => `
      <li class="fact"><span class="fact-name">${esc(c.label)}${infoTip(`fact-i-${i}`, c.label, c.info.lines)}</span><b class="${c.answer === true ? "yes" : c.answer === false ? "no" : ""}">${c.answer === true ? icon("check") : c.answer === false ? icon("close") : ""}${c.info.value ?? esc(c.value)}</b></li>`).join("")}</ul>
    ${unknown ? `<p class="st warn">${icon("warning")}<span>${unknown === 1 ? th("1 item in this link could not be read and is not shown.") : th("{n} items in this link could not be read and are not shown.", { n: unknown })}</span></p>` : ""}
    <div class="evidence"><h2>${icon("checkCircle")} ${th("How strong is this?")}</h2>
      ${n(e.statements) === 1 ? th("Prepared by the applicant with Quiet Proof from 1 bank statement they added.") : th("Prepared by the applicant with Quiet Proof from {n} bank statements they added.", { n: n(e.statements) })}
      ${th("{n} deposits were counted: {cc} cross-checked (an invoice matches the deposit: amount, date and payer), {conf} confirmed through a link the applicant sent to the client, {doc} documented (seen in a statement only).", { n: n(e.payments), cc: n(e.crossChecked), conf: n(e.clientConfirmed), doc: n(e.documented) })}
      ${userChosenLine(e)}
      ${n(e.clientsConfirmed) === 1 ? th("Client confirmations came from 1 client; Quiet Proof cannot see who opened those links.") : n(e.clientsConfirmed) ? th("Client confirmations came from {n} clients; Quiet Proof cannot see who opened those links.", { n: n(e.clientsConfirmed) }) : ""}
      ${th("Invoices without a matching deposit are not counted.")}</div>
    <p class="method">${th("This passport was **not verified by a bank**. The applicant's documents were read on their own device and never shared; only the claims above were shared, at the level of detail the applicant chose. Amounts were calculated by code, not by AI. All wording on this page is written by Quiet Proof, not taken from the link. Education only, not financial advice.")}</p>
    ${keyNote}
    <footer><span>${th("Checked in your browser on {date}.", { date: today() })}</span><span>Quiet Proof</span></footer>`;
  if (!main) return;
  $("actions").hidden = false;
  shownId = String(p.id || "");
  const pf = document.getElementById("fx-proof-file");
  if (pf) pf.onchange = async () => { const f = pf.files?.[0]; if (f) document.getElementById("fx-proof-result").textContent = await checkProofFile(f, p.fx); };
}

// Language: the viewer's browser language by default (English, Português, Español, 中文); the choice is kept in this browser.
// The picker sits outside the actions bar, so it is there on error pages too.
function paintChrome() {
  $("print").innerHTML = `${icon("print")}<span>${phoneLike() ? th("Save as PDF") : th("Print or save as PDF")}</span>`;
  document.title = `${t("Income passport")} · Quiet Proof`;
  mountPickerBar();
}

// ---------- Print, or a PDF made on this device ----------
// Phones: window.print is missing or does nothing in some browsers (iOS Chrome, some Android ones), so on touch devices,
// and wherever printing is unavailable or fails, the page builds a PDF of what it shows (text only, in the language in
// use) with the app's own PDF code, then offers it to share (navigator.share with a file) or downloads it.
// ?pdf=device forces this path (checks).
let shownId = "";
const forcedPdf = () => new URLSearchParams(location.search).get("pdf") === "device";
function phoneLike() {
  const ua = navigator.userAgent || "";
  return forcedPdf() || /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) // iPadOS
    || (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches);
}
/** The page's content as text blocks, in reading order: what the viewer sees (no ⓘ pop-ups, inputs or icons). */
function pdfBlocks(root) {
  const c = root.cloneNode(true);
  c.querySelectorAll(".itip-pop, .sr-only, .fx-check-file, #fx-proof-result, svg, input, button.itip-btn").forEach((x) => x.remove());
  c.querySelectorAll("*").forEach((x) => x.after(" ")); // words of neighbouring elements stay apart
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, " ").replace(/\s+([.,;:!?)%])/g, "$1").replace(/\(\s+/g, "(").trim() : "");
  const out = [], add = (text, o = {}) => { if (text) out.push({ text, ...o }); };
  for (const el of c.children) {
    if (el.matches(".head")) {
      add(txt(el.querySelector(".brand")), { size: 9, bold: true, gap: 0 }); add(txt(el.querySelector(".sub")), { size: 9 });
      const code = el.querySelector(".code");
      const id = code?.querySelector("b");
      if (id) { const v = txt(id); id.replaceWith("\u0001"); const [label, rest] = txt(code).split("\u0001").map((x) => x.trim()); add(`${label} ${v} · ${rest}`, { size: 9, gap: 10 }); }
    } else if (el.matches("h1")) add(txt(el), { size: 18, bold: true, gap: 6 });
    else if (el.matches(".who")) { el.querySelectorAll(":scope > span").forEach((x) => add(txt(x), { gap: 1 })); out.at(-1) && (out.at(-1).gap = 8); }
    else if (el.matches(".status")) { el.querySelectorAll(".st").forEach((x) => add(txt(x), { bold: true, gap: 2 })); out.at(-1) && (out.at(-1).gap = 8); }
    else if (el.matches("ul.facts")) {
      el.querySelectorAll("li.fact").forEach((li) => { const v = txt(li.querySelector(":scope > b")); li.querySelector(":scope > b")?.remove(); add(`${txt(li)}: ${v}`, { size: 11, gap: 5 }); });
      out.at(-1) && (out.at(-1).gap = 10);
    } else if (el.matches(".rc-card")) {
      add(txt(el.querySelector(".rc-h")), { size: 12, bold: true });
      el.querySelectorAll(".rc-row").forEach((li) => {
        const table = li.querySelector("table");
        if (table) {
          table.remove(); add(txt(li), { size: 11, gap: 2 });
          table.querySelectorAll("tbody tr").forEach((tr) => add(`${txt(tr.querySelector("th"))}: ${txt(tr.querySelector("td"))}`, { indent: 14, gap: 1 }));
          out.at(-1) && (out.at(-1).gap = 5);
        } else { const v = txt(li.querySelector(":scope > b, :scope > .yes, :scope > .no")); li.querySelector(":scope > b, :scope > .yes, :scope > .no")?.remove(); add(v ? `${txt(li)}: ${v}` : txt(li), { size: 11, gap: 5 }); }
      });
      add(txt(el.querySelector(".rc-not-shared")), { size: 9, gap: 10 });
    } else if (el.matches(".evidence")) { const h = el.querySelector("h2"); add(txt(h), { size: 12, bold: true }); h?.remove(); add(txt(el), { gap: 10 }); }
    else if (el.matches("footer")) add(txt(el), { size: 9 });
    else add(txt(el), { size: el.matches(".method, .key-note, .sample") ? 9 : 10, gap: 8 });
  }
  return out;
}
async function savePdf() {
  const lang = currentLang();
  // The standard PDF fonts have no Chinese characters: the PDF is then made from the English page (never garbled text).
  const english = lang === "zh";
  let box = $("cert");
  if (english) { await useLang("en"); box = document.createElement("div"); box.className = "cert"; await render(box); }
  const blocks = pdfBlocks(box);
  const u = new URL(location.href); u.searchParams.delete("pdf"); // the link as received (without the check's flag)
  const link = u.href;
  blocks.push({ text: t("Passport link:"), size: 9, bold: true, gap: 1 }, { text: link, size: 7, gap: 6 });
  if (english) { await useLang(lang); paintChrome(); }
  const { textPdf } = await import("./invoices/invoices.js");
  const title = english ? "Income passport" : t("Income passport");
  const pdf = textPdf(`${title} ${shownId.slice(0, 8).toUpperCase()}`, blocks, { footer: english ? "Made by Quiet Proof in the viewer's browser from the signed link above." : t("Made by Quiet Proof in the viewer's browser from the signed link above.") });
  const name = `income-passport-${shownId.slice(0, 8).toUpperCase() || "link"}.pdf`;
  const file = new File([pdf.bytes], name, { type: "application/pdf" });
  if (cloudMode === "mock") window.__lastPdf = { name, english, pages: pdf.pages, replaced: pdf.replaced, text: new TextDecoder("latin1").decode(pdf.bytes) };
  const note = $("pdf-note");
  note.textContent = english ? t("The PDF is in English: its built-in fonts cannot show Chinese characters.") : "";
  note.hidden = !english;
  try {
    if (!forcedPdf() && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title }); return; }
  } catch (e) { if (e?.name === "AbortError") return; /* otherwise: download it */ }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file); a.download = name; a.rel = "noopener";
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function printOrSave() {
  if (!phoneLike() && typeof window.print === "function") {
    try { window.print(); return; } catch { /* printing failed: make the PDF instead */ }
  }
  await savePdf();
}
paintChrome();
$("print").onclick = () => { printOrSave().catch((e) => console.warn("pdf", e)); };
window.addEventListener("hashchange", () => render());
await render();

// Hooks for the automated smoke check (sample data only).
if (cloudMode === "mock") {
  const { signPassport, newId } = await import("./passport/link.js");
  // A strict passport (the default): one coherent story, average $3,200 (Jan $3,700, Feb $3,100, Mar $2,800 rounded),
  // 2 of 3 months at $3,000, 7 deposits; 1 self-reported item and 1 deposit from a statement that does not add up left out.
  const base = { v: 1, revocable: false, id: newId(), iat: today(), exp: "2099-12-31", name: "Ana R.", period: { from: "2026-01", to: "2026-03", months: 3 },
    claims: [{ k: "average", mode: "yesno", at: 3000, answer: true, currency: "USD", months: 3 }, { k: "monthsAbove", mode: "exact", above: 2, of: 3, threshold: 3000, currency: "USD" },
      { k: "rentCard", months: 3, rent: 1000, multiple: 3, currency: "USD", lines: { range: { mode: "show", low: 2800, high: 3700, avg: 3200 },
        ratio: { mode: "show", ratio: 3.2 }, atMultiple: { mode: "show", count: 2 }, client: { mode: "show", lo: 40, hi: 60 },
        evidence: { mode: "show", months: [["2026-01", 2, 0, 1], ["2026-02", 1, 1, 0], ["2026-03", 0, 0, 2]] } } }],
    evidence: { statements: 2, payments: 7, crossChecked: 3, clientConfirmed: 1, documented: 3, userChosen: 0, clientsConfirmed: 1 } };
  const sample = { ...base, strict: true, excluded: { selfReported: 1, unconfirmedRepair: 0, uncheckedStatement: 1 } };
  // Strict turned off: one deposit counted by the applicant's own choice (self-reported), with its own lines.
  const loose = { ...base, strict: false, claims: base.claims.map((c) => (c.k === "rentCard" ? { ...c, lines: { ...c.lines, evidence: { mode: "show", months: [["2026-01", 2, 0, 1, 0], ["2026-02", 1, 1, 0, 0], ["2026-03", 0, 0, 1, 1]] } } } : c)),
    evidence: { ...base.evidence, documented: 2, userChosen: 1 } };
  // A link made before strict passports and deposits counted by choice: no strict, excluded or userChosen fields.
  const older = { ...base, evidence: { statements: 2, payments: 7, crossChecked: 3, clientConfirmed: 1, documented: 3, clientsConfirmed: 1 } };
  // The same passport in the viewer's language: no English sentence of the page may be left (keys longer than 2 words).
  const langCheck = async (code, expect) => {
    await useLang(code); paintChrome(); await render();
    const dict = await (await fetch(`i18n/${code}.json`)).json();
    const page = document.body.innerText.replace(/\s+/g, " ");
    if (!expect.test(page)) throw new Error(`language check: the page is not in ${code}`);
    const tips = [...document.querySelectorAll(".itip-pop")].map((x) => x.textContent).join(" ").replace(/\s+/g, " ");
    if (!tips) throw new Error("language check: no ⓘ explanations on the page");
    const left = [...englishLeft(dict, page), ...englishLeft(dict, tips)];
    if (left.length) throw new Error(`language check: English left on the ${code} page: ${left.slice(0, 3).join(" | ")}`);
    if (document.documentElement.lang !== (code === "zh" ? "zh-Hans" : code)) throw new Error("language check: html lang not set");
    if (document.getElementById("lang-pick").value !== code) throw new Error("language check: the picker does not show the language");
  };
  // Forces the phone path (?pdf=device), makes the PDF, checks its text, then puts the page back as it was.
  const pdfCheck = async (lang, expect) => {
    const before = location.search;
    history.replaceState(null, "", `${before}${before ? "&" : "?"}pdf=device${location.hash}`);
    try {
      paintChrome();
      if (!/^Save as PDF$|^Salvar como PDF$|^Guardar como PDF$|^保存为 PDF$/.test(document.getElementById("print").textContent.trim())) throw new Error(`pdf check: the button is "${document.getElementById("print").textContent.trim()}" on a phone`);
      window.__lastPdf = null;
      await savePdf();
      const pdf = window.__lastPdf;
      if (!pdf || !pdf.text.startsWith("%PDF-") || pdf.replaced) throw new Error(`pdf check: no clean PDF (${pdf ? "characters replaced" : "none"})`);
      if (pdf.english !== (lang === "zh")) throw new Error("pdf check: wrong language choice");
      // The text of the PDF's lines, joined (a sentence may wrap onto the next line).
      const body = [...pdf.text.matchAll(/\((.*)\) Tj/g)].map((m) => m[1]).join(" ").replace(/\\([()\\])/g, "$1");
      for (const re of expect) if (!re.test(body)) throw new Error(`pdf check (${lang}): ${re} is not in the PDF`);
      const note = document.getElementById("pdf-note");
      if ((lang === "zh") === note.hidden) throw new Error("pdf check: the English-PDF note is wrong");
    } finally {
      history.replaceState(null, "", `${before}${location.hash}`);
      paintChrome();
    }
    if (document.getElementById("print").textContent.trim() !== th("Print or save as PDF").replace(/<[^>]+>/g, "")) throw new Error("pdf check: the desktop button name did not come back");
  };
  window.__smokeScreens = [
    { name: "sample", show: async () => { location.hash = (await signPassport(sample)).fragment; await render(); } },
    { name: "sample-info", show: async () => {
      // The ⓘ next to a claim: the order of the page, the explanation on click, Esc closes it.
      const txt = document.getElementById("cert").innerText;
      const at = (s) => txt.indexOf(s);
      if (!(at("Not changed since it was signed") < at("How strong is this?") && at("How strong is this?") < at("not verified by a bank") && at("not verified by a bank") < at("This link was signed with key"))) throw new Error("viewer check: the key explanation is not at the end");
      if (!/Name given by the applicant\s+Self-employment income between January 2026 and March 2026\s+\(3 months with bank statements\)/.test(txt)) throw new Error("viewer check: the header lines are not as expected");
      const tips = document.querySelectorAll(".fact .itip-btn, .rc-row .itip-btn");
      if (tips.length < 5 || [...document.querySelectorAll(".fact")].some((f) => !f.querySelector(".itip-btn"))) throw new Error("viewer check: a claim has no ⓘ");
      const b = document.querySelector(".fact .itip-btn"), pop = document.getElementById(b.getAttribute("aria-controls"));
      if (!pop || b.hasAttribute("aria-describedby") || pop.querySelectorAll("li").length < 2) throw new Error("viewer check: the ⓘ is not a plain disclosure");
      b.focus(); b.click();
      if (b.getAttribute("aria-expanded") !== "true" || getComputedStyle(pop).display === "none") throw new Error("viewer check: the ⓘ does not open on click");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      if (b.getAttribute("aria-expanded") !== "false" || getComputedStyle(pop).display !== "none") throw new Error("viewer check: Esc does not close the ⓘ");
      if (parseFloat(getComputedStyle(document.querySelector(".fact > b")).fontSize) > 16) throw new Error("viewer check: claim values are still large");
      document.querySelector(".itip").classList.remove("quiet"); b.blur(); b.click(); // left open for the screenshot
    } },
    // "Save as PDF" on a phone (forced with ?pdf=device): a PDF of the page's text, made on this device.
    { name: "pdf-device", show: async () => { await pdfCheck("en", [/Not changed since it was signed/, /Average monthly income is at least \$3,000: Yes/, /Rent check/, /How strong is this\?/,
      /not verified by a bank/, /This link was signed with key [0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}/, /Passport ID [0-9A-Z_-]{8} · Issued \d{4}-\d{2}-\d{2}/, /verify\.html\?mock=1/, /Jan 2026: 2 cross-checked, 1 documented/, /not verified by a bank\. The applicant/,
      /This passport does not include self-reported items\. Only deposits backed by bank statements that add up are counted/, /2 items left out: 1 self-reported item; 1 deposit from a statement that does not add up\./, /Mar 2026: 2 documented/]);
      if (/pdf=device/.test(window.__lastPdf.text)) throw new Error("pdf check: the check's flag is in the link"); } },
    // The strict seal near the top, with its ⓘ; no self-reported lines.
    { name: "strict", show: async () => {
      const cert = document.getElementById("cert"), txt = cert.textContent.replace(/\s+/g, " ");
      const seal = cert.querySelector(".strict-seal");
      if (!seal || cert.querySelector(".status").compareDocumentPosition(seal) !== Node.DOCUMENT_POSITION_PRECEDING) throw new Error("strict check: no seal above the status");
      if (!/2 items left out: 1 self-reported item; 1 deposit from a statement that does not add up\./.test(txt) || /self-reported by the applicant|own choice/.test(txt) || cert.querySelector(".strict-old")) throw new Error("strict check: the strict page is wrong");
      if (parseFloat(getComputedStyle(seal.querySelector(".strict-h")).fontSize) < 17 || getComputedStyle(seal).backgroundColor === getComputedStyle(cert).backgroundColor) throw new Error("strict check: the statement is not prominent");
      if (!/Self-reported items are not included/.test(cert.querySelector(".rc-card .rc-strict")?.textContent || "")) throw new Error("strict check: the rent card does not say self-reported items are not included");
      if (seal.querySelectorAll(".itip-pop li").length !== 3) throw new Error("strict check: the seal has no ⓘ");
      seal.querySelector(".itip-btn").click(); // open for the screenshot
    } },
    // A link signed before every passport was strict (strict: false): it still verifies and shows, with a notice.
    { name: "not-strict", show: async () => {
      location.hash = (await signPassport(loose)).fragment; await render();
      const cert = document.getElementById("cert"), txt = cert.textContent.replace(/\s+/g, " ");
      if (cert.querySelector(".strict-seal") || !/This passport was made before Quiet Proof counted only strong evidence\. It may include self-reported items\./.test(txt) || !/Not changed since it was signed/.test(txt)) throw new Error("strict check: an older non-strict link has no notice");
      if (!/1 deposit self-reported by the applicant: the statement shows the money arriving, but nothing else shows it is income\./.test(txt) || !/Mar 2026\s*1 documented, 1 by the applicant's own choice/.test(txt)) throw new Error("strict check: the self-reported lines are missing");
      if (!/This includes 1 deposit the applicant chose to count\./.test(cert.querySelector(".fact .itip-pop")?.textContent || "")) throw new Error("strict check: the average's ⓘ does not mention the chosen deposit");
    } },
    { name: "older-link", show: async () => {
      location.hash = (await signPassport(older)).fragment; await render();
      const txt = document.getElementById("cert").textContent.replace(/\s+/g, " ");
      if (!/Not changed since it was signed/.test(txt) || !/Rent check/.test(txt) || /own choice|does not include self-reported/.test(txt) || !/This passport was made before Quiet Proof counted only strong evidence/.test(txt) || !/Mar 2026\s*2 documented/.test(txt)) throw new Error("older link check: an older link does not read as before");
      location.hash = (await signPassport(sample)).fragment; await render();
    } },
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
    { name: "pdf-pt", show: async () => { await pdfCheck("pt", [/Não foi alterado desde que foi assinado/, /verify\.html\?mock=1/]); } },
    { name: "lang-zh", show: async () => { await langCheck("zh", /签名后未被更改/); } },
    // Chinese: the standard PDF fonts cannot show it, so the PDF is in English and the page says so in one line.
    { name: "pdf-zh", show: async () => { await pdfCheck("zh", [/Not changed since it was signed/, /How strong is this\?/]);
      if (!/签名后未被更改/.test(document.getElementById("cert").textContent)) throw new Error("pdf check: the page did not come back in Chinese"); } },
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
