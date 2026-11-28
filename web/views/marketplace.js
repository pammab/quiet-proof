// "Find a verified accountant (preview)": a VISION screen. Sample profiles (invented people, no photos), how vetting and
// payment would work, and a demo booking flow. No real accountants, no payments, nothing sent anywhere.
import { esc, icon } from "../ui.js";
import { logEvent } from "../privacy-log.js";
import { t as tr, th } from "../i18n/i18n.js";

export const title = "Find a verified accountant (preview)";
export const lead = "How Quiet Proof could connect freelancers with vetted accountants. Today you can invite your own accountant to a review room.";

export const FEE_PCT = 10; // platform fee shown in the demo (paid by the accountant out of the price)
export const HOLD_DAYS = 7;
export const PROFILES = [
  { id: "p1", name: "Rosa Almeida (sample)", initials: "RA", credential: "CPA", badges: ["Verified CPA·EA", "Top Rated"], rate: 120, rating: 4.9, reviews: 38, languages: ["English", "Portuguese"], specialties: ["Freelancers", "Self-employment tax", "Rental income"], packages: { review: 90, quarter: 160, annual: 650 } },
  { id: "p2", name: "Daniel Okafor (sample)", initials: "DO", credential: "EA", badges: ["Verified CPA·EA"], rate: 85, rating: 4.7, reviews: 21, languages: ["English"], specialties: ["Freelancers", "Quarterly estimates"], packages: { review: 60, quarter: 120, annual: 420 } },
  { id: "p3", name: "Lucía Herrera (sample)", initials: "LH", credential: "CPA", badges: ["Verified CPA·EA"], rate: 110, rating: 4.8, reviews: 54, languages: ["English", "Spanish"], specialties: ["Creatives", "Foreign income"], packages: { review: 80, quarter: 150, annual: 600 } },
  { id: "p4", name: "Wei Zhang (sample)", initials: "WZ", credential: "Preparer", badges: ["Verified Preparer"], rate: 55, rating: 4.5, reviews: 12, languages: ["English", "Chinese"], specialties: ["Freelancers", "Simple returns"], packages: { review: 40, quarter: 90, annual: 280 } },
  { id: "p5", name: "Amara Mensah (sample)", initials: "AM", credential: "EA", badges: ["Verified CPA·EA", "Top Rated"], rate: 95, rating: 4.9, reviews: 67, languages: ["English", "Portuguese", "Spanish"], specialties: ["Self-employment tax", "Foreign income"], packages: { review: 70, quarter: 140, annual: 520 } },
];
export const PACKAGES = { review: "Quick document review", quarter: "Quarterly estimate review", annual: "Annual return" };
export const LANGUAGES = ["English", "Portuguese", "Spanish", "Chinese"];
export const SPECIALTIES = [...new Set(PROFILES.flatMap((p) => p.specialties))].sort();
export const CREDENTIALS = { "": "Any", CPA: "CPA", EA: "Enrolled agent (EA)", Preparer: "Preparer (PTIN)" };

/** Filters (code): maximum hourly rate, minimum rating, language, specialty, credential. */
export function filterProfiles(list, { maxRate = Infinity, minRating = 0, language = "", specialty = "", credential = "" } = {}) {
  return list.filter((p) => p.rate <= maxRate && p.rating >= minRating && (!language || p.languages.includes(language))
    && (!specialty || p.specialties.includes(specialty)) && (!credential || p.credential === credential));
}
/** What the demo summary shows (code): the price, the platform fee inside it, and what the accountant receives. */
export function priceSummary(price) {
  const fee = Math.round(price * FEE_PCT) / 100;
  return { price, fee, toAccountant: Math.round((price - fee) * 100) / 100 };
}
const usd = (n) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const demo = () => `<p class="mk-demo" role="note">${icon("flask")}<span><b>${th("Demo — no real accountant, no real payment.")}</b></span></p>`;
// The labels on screen in the current language (the sample data, the filters and the tests keep the English above;
// the sample names stay as they are).
const pkgName = (k) => ({ review: tr("Quick document review"), quarter: tr("Quarterly estimate review"), annual: tr("Annual return") }[k] || PACKAGES[k]);
const credName = (k) => ({ "": tr("Any"), CPA: "CPA", EA: tr("Enrolled agent (EA)"), Preparer: tr("Preparer (PTIN)") }[k] ?? CREDENTIALS[k]);
const langName = (l) => ({ English: tr("English"), Portuguese: tr("Portuguese"), Spanish: tr("Spanish"), Chinese: tr("Chinese") }[l] || l);
const specName = (x) => ({ Freelancers: tr("Freelancers"), "Self-employment tax": tr("Self-employment tax"), "Rental income": tr("Rental income"), "Quarterly estimates": tr("Quarterly estimates"),
  Creatives: tr("Creatives"), "Foreign income": tr("Foreign income"), "Simple returns": tr("Simple returns") }[x] || x);
// A fictional profile's name as shown: the name stays, its " (sample)" mark is said in the current language.
const shownName = (p) => (/ \(sample\)$/.test(p.name) ? `${p.name.replace(/ \(sample\)$/, "")} ${tr("(sample)")}` : p.name);
const badgeName = (b) => ({ "Verified CPA·EA": tr("Verified CPA·EA"), "Top Rated": tr("Top Rated"), "Verified Preparer": tr("Verified Preparer") }[b] || b);

export function render(root, ctx) {
  const f = { maxRate: 200, minRating: 0, language: "", specialty: "", credential: "" };
  root.innerHTML = `<p class="mk-banner" role="note">${icon("info")}<span>${th("**Preview — sample profiles, not real accountants.** Nothing here is real: you cannot hire anyone here, and no money moves.")} <a href="#money-accountant" data-room-link>${th("Invite your own accountant instead →")}</a></span></p>
  <div class="grid">
    <section class="card wide" aria-labelledby="mk-vet">
      <h2 id="mk-vet">${icon("shield")} ${th("How accountants would be verified")}</h2>
      <ol class="mk-steps">
        <li>${th("**Identity**: checked by the payment provider's identity check (KYC) before any payout.")}</li>
        <li>${th("**Preparer tax ID**: anyone paid to prepare U.S. federal returns needs an active IRS PTIN, renewed every year.")}</li>
        <li>${th("**Credentials**: CPAs checked against their state board's public license lookup, attorneys against their state bar's lookup, and enrolled agents against the IRS public directory of preparers with credentials (the IRS grants EA status).")}</li>
        <li>${th("**Test review**: a review of sample (fictional) documents before the first real client.")}</li>
        <li>${th("**Trial**: the first 5 clients are followed closely; then ratings from real reviews.")}</li>
      </ol>
      <p class="small"><span class="mk-badge">${th("Verified Preparer")}</span> ${th("passed identity, PTIN and test review")} ·
        <span class="mk-badge">${th("Verified CPA·EA")}</span> ${th("also has a checked CPA license or EA status")} ·
        <span class="mk-badge">${th("Top Rated")}</span> ${th("high ratings after the trial.")}</p>
      <p class="small muted">${th("Only CPAs, enrolled agents and attorneys can represent a taxpayer before the IRS in every matter; a preparer with a PTIN alone cannot.")}</p>
    </section>

    <section class="card wide" aria-labelledby="mk-find">
      <h2 id="mk-find">${icon("search")} ${th("Sample accountants")}</h2>
      <form class="mk-filters" id="mk-f" novalidate>
        <label>${th("Up to ($/hour)")} <input type="number" id="mk-rate" min="0" step="5" value="${f.maxRate}" inputmode="numeric"></label>
        <label>${th("Rating at least")} <select id="mk-rating">${[0, 4.5, 4.8].map((r) => `<option value="${r}">${r ? `${r}★` : th("Any")}</option>`).join("")}</select></label>
        <label>${th("Language")} <select id="mk-lang"><option value="">${th("Any")}</option>${LANGUAGES.map((l) => `<option value="${esc(l)}">${esc(langName(l))}</option>`).join("")}</select></label>
        <label>${th("Specialty")} <select id="mk-spec"><option value="">${th("Any")}</option>${SPECIALTIES.map((s) => `<option value="${esc(s)}">${esc(specName(s))}</option>`).join("")}</select></label>
        <label>${th("Credential")} <select id="mk-cred">${Object.keys(CREDENTIALS).map((k) => `<option value="${k}">${esc(credName(k))}</option>`).join("")}</select></label>
      </form>
      <p class="small" id="mk-count" aria-live="polite"></p>
      <ul class="mk-list" id="mk-list"></ul>
    </section>

    <section class="card wide" aria-labelledby="mk-pay">
      <h2 id="mk-pay">${icon("wallet")} ${th("How payment would work")}</h2>
      <ul>
        <li>${th("You pay the package price up front, through a payment provider (Quiet Proof never sees card numbers).")}</li>
        <li>${th("The money is held until you approve the review, or for {days} days after the accountant marks it done.", { days: HOLD_DAYS })}</li>
        <li>${th("The platform fee ({pct}% in this preview) comes out of the accountant's price; you pay the price shown.", { pct: FEE_PCT })}</li>
        <li>${th("If something goes wrong, you can open a dispute before the money is released.")}</li>
      </ul>
      <h3 class="sub">${th("Premium ideas")}</h3>
      <ul>
        <li>${th("**Quiet Proof Plus** for freelancers: replies within 24 hours, a video call, more review rooms.")}</li>
        <li>${th("**Featured listing** for accountants, clearly marked as featured.")}</li>
      </ul>
    </section>
  </div>`;
  root.querySelector("[data-room-link]")?.addEventListener("click", () => { // land on the review room (Money → Accountant)
    const go = (n) => { const c = document.getElementById("rr-card"); if (c) { c.scrollIntoView({ block: "start" }); const h = c.querySelector("h2"); h?.setAttribute("tabindex", "-1"); h?.focus(); } else if (n > 0) setTimeout(() => go(n - 1), 200); };
    setTimeout(() => go(30), 100);
  });

  const paint = () => {
    const list = filterProfiles(PROFILES, f);
    root.querySelector("#mk-count").textContent = list.length === 1 ? tr("1 sample profile matches.") : tr("{n} sample profiles match.", { n: list.length });
    root.querySelector("#mk-list").innerHTML = list.map((p) => `<li class="mk-card">
      <div class="mk-avatar" aria-hidden="true">${esc(p.initials)}</div>
      <div class="mk-body"><h3>${esc(shownName(p))}</h3>
        <p class="small">${p.badges.map((b) => `<span class="mk-badge">${esc(badgeName(b))}</span>`).join(" ")} · ${p.rating}★ ${th("({n} sample reviews)", { n: p.reviews })} · ${th("{amount}/hour", { amount: usd(p.rate) })}</p>
        <p class="small muted">${esc(p.languages.map(langName).join(", "))} · ${esc(p.specialties.map(specName).join(", "))}</p>
        <ul class="mk-pk small">${Object.keys(PACKAGES).map((k) => `<li>${esc(pkgName(k))}: <b>${usd(p.packages[k])}</b></li>`).join("")}</ul>
        <button class="btn tonal small-btn" type="button" data-book="${p.id}">${th("Choose this accountant (demo)")}<span class="sr-only">: ${esc(shownName(p))}</span></button></div></li>`).join("") || `<li class="small muted">${th("No sample profile matches. Try fewer filters.")}</li>`;
  };
  root.querySelector("#mk-f").addEventListener("input", () => {
    const rate = root.querySelector("#mk-rate").value; f.maxRate = rate === "" ? Infinity : Math.max(0, Number(rate) || 0); // empty = no limit f.minRating = Number(root.querySelector("#mk-rating").value);
    f.language = root.querySelector("#mk-lang").value; f.specialty = root.querySelector("#mk-spec").value; f.credential = root.querySelector("#mk-cred").value;
    paint();
  });
  root.addEventListener("click", (e) => { const b = e.target.closest("[data-book]"); if (b) book(PROFILES.find((p) => p.id === b.dataset.book), b); });
  paint();
}

/** The demo booking flow, in a dialog. Every step carries the demo banner; nothing is charged or sent. */
function book(p, opener) {
  const d = document.createElement("dialog");
  d.className = "receipt mk-dialog";
  d.setAttribute("aria-labelledby", "mk-dh");
  let step = 1, pkg = "review";
  const close = () => d.close();
  const paint = () => {
    const s = priceSummary(p.packages[pkg]);
    const body = {
      1: `<h2 id="mk-dh">${th("Choose {name}", { name: shownName(p) })}</h2>${demo()}
        <fieldset class="mk-pkgs"><legend>${th("Choose a package")}</legend>${Object.keys(PACKAGES).map((k) => `<label><input type="radio" name="mk-pkg" value="${k}" ${k === pkg ? "checked" : ""}> ${esc(pkgName(k))} — <b>${usd(p.packages[k])}</b></label>`).join("")}</fieldset>
        <div class="btn-row"><button class="btn ghost" type="button" data-x>${th("Cancel")}</button><button class="btn" type="button" data-next>${th("Continue")}</button></div>`,
      2: `<h2 id="mk-dh">${th("Summary")}</h2>${demo()}
        <table class="mk-sum"><tbody><tr><th scope="row">${th("{package} with {name}", { package: pkgName(pkg), name: shownName(p) })}</th><td>${usd(s.price)}</td></tr>
          <tr><th scope="row">${th("Platform fee (inside the price, paid by the accountant)")}</th><td>${usd(s.fee)}</td></tr>
          <tr><th scope="row">${th("The accountant receives")}</th><td>${usd(s.toAccountant)}</td></tr></tbody></table>
        <p class="small">${th("You would pay {price}. It is held until you approve the review, or for {days} days after the accountant marks it done.", { price: usd(s.price), days: HOLD_DAYS })}</p>
        <div class="btn-row"><button class="btn ghost" type="button" data-x>${th("Close")}</button><button class="btn ghost" type="button" data-back>${th("Back")}</button><button class="btn" type="button" data-next>${th("Pay (demo)")}</button></div>`,
      3: `<h2 id="mk-dh">${th("No payment taken (demo)")}</h2>${demo()}
        <p>${th("Nothing was charged: there is no card field in this preview. In the real app a payment provider would hold {price}.", { price: usd(s.price) })}</p>
        <div class="btn-row"><button class="btn ghost" type="button" data-x>${th("Close")}</button><button class="btn" type="button" data-next>${th("Open the review room (demo)")}</button></div>`,
      4: `<h2 id="mk-dh">${th("Review room (demo)")}</h2>${demo()}
        <ul class="rv-chat"><li><span class="who">${th("{name} · sample message", { name: shownName(p) })}</span>${th("Hi! I'm a sample accountant. In the real app I would look at the items you share here and mark each one OK or ask a question.")}</li></ul>
        <div class="btn-row"><button class="btn ghost" type="button" data-x>${th("Close")}</button><button class="btn" type="button" data-next>${th("Continue")}</button></div>`,
      5: `<h2 id="mk-dh">${th("That is the idea")}</h2>${demo()}
        <p>${th("In the real app a verified accountant joins here. Today you can invite **your own** accountant to a review room: the items are locked on your device and you choose how long it stays open.")}</p>
        <div class="btn-row"><button class="btn ghost" type="button" data-x>${th("Close")}</button><a class="btn" href="#money-accountant" data-room>${th("Invite your own accountant →")}</a></div>`,
    }[step];
    d.innerHTML = `<div class="mk-step">${body}<p class="small muted">${th("Step {n} of 5", { n: step })}</p></div>`;
    // A new step: its heading takes focus, so a screen reader reads where you are.
    const h = d.querySelector("#mk-dh"); h.tabIndex = -1; h.focus();
  };
  d.addEventListener("click", (e) => {
    if (e.target.closest("[data-x]")) return close();
    if (e.target.closest("[data-back]")) { step--; return paint(); }
    if (e.target.closest("[data-next]")) { step++; if (step === 3) logEvent("Chose a sample accountant in the preview (demo: nothing charged or sent)", "note"); return paint(); }
    if (e.target.closest("[data-room]")) { leaving = true; close(); const go = (n) => { const c = document.getElementById("rr-card"); if (c) c.scrollIntoView({ block: "start" }); else if (n > 0) setTimeout(() => go(n - 1), 200); }; setTimeout(() => go(30), 300); }
  });
  d.addEventListener("change", (e) => { if (e.target.name === "mk-pkg") pkg = e.target.value; });
  let leaving = false;
  d.addEventListener("close", () => { d.remove(); if (!leaving && document.body.contains(opener)) opener.focus(); }, { once: true });
  document.body.append(d);
  paint();
  d.showModal();
}
