// "Verify your books": one sheet, opened from the Passport tab, the money card and the tax card. What works today comes
// first (your own accountant in a review room; other places to find one, with a job post written on this device); the
// ideas for later are one small, clearly labelled "Coming next" card.
import { esc, icon, badge, snackbar } from "../ui.js";
import { draftPost, postPrompt, checkPost, SERVICES, LANGS } from "../engine/jobpost.js";
import { logEvent } from "../privacy-log.js";
import { t as tr, th } from "../i18n/i18n.js";

// Site names stay as they are; the descriptions are said in the app's language.
export const PLACES = () => [
  { label: tr("CPA license lookup across state boards (CPAverify)"), url: "https://cpaverify.org/", about: tr("check that a CPA holds an active license") },
  { label: tr("IRS directory of tax return preparers with credentials"), url: "https://irs.treasury.gov/rpo/rpo.jsf", about: tr("find enrolled agents, CPAs and attorneys near you") },
  { label: "Upwork", url: "https://www.upwork.com/talent-marketplace/", about: tr("post a job and choose from proposals"), post: true },
  { label: "Fiverr", url: "https://www.fiverr.com/", about: tr("browse accountants' fixed-price offers (no job posts: contact one directly)") },
];
const newTab = () => `<span class="sr-only"> ${th("(opens in a new tab)")}</span>`;

/** The button that opens the sheet (used on several screens). */
// labelHtml: the button text as safe HTML.
export const booksButton = (id = "books-open", labelHtml = th("Verify your books")) => `<button class="btn tonal" type="button" data-books id="${id}">${icon("checkCircle")}${labelHtml}</button>`;

/** Opens the sheet. `docsCount`: documents the person has, a starting value for the job post. */
export function openBooks(ctx, { docsCount = 0, opener = null } = {}) {
  const d = document.createElement("dialog");
  d.className = "receipt books";
  d.setAttribute("aria-labelledby", "bk-h");
  let post = null, worded = null, leaving = false;
  const year = new Date().getFullYear();
  d.innerHTML = `<div class="bk">
    <div class="bk-top"><h2 id="bk-h">${icon("checkCircle")} ${th("Verify your books")}</h2><button class="icon-btn" type="button" data-x aria-label="${esc(tr("Close"))}">${icon("close")}</button></div>
    <p class="small">${th("Have an accountant check your income and expense records before you file or share them. These options work today.")}</p>

    <section aria-labelledby="bk-own"><h3 class="sub" id="bk-own">${th("Your own accountant")}</h3>
      <p>${th("Invite them to a private, time-limited **review room**: the items you pick are locked on this device, and they mark each one “OK” or ask a question.")}</p>
      <div class="btn-row"><a class="btn" href="#money-accountant" data-room>${icon("person")}${th("Invite my accountant")}</a></div>
      <p class="small muted">${th("You and your accountant settle payment yourselves, outside Quiet Proof.")}</p></section>

    <section aria-labelledby="bk-find"><h3 class="sub" id="bk-find">${th("Other places to find one")}</h3>
      <ul class="bk-places">${PLACES().map((p) => `<li><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.label)}${newTab()}</a> <span class="small muted">— ${esc(p.about)}</span></li>`).join("")}</ul>
      <p class="small muted">${th("Quiet Proof is not affiliated with these sites.")}</p>
      <details class="bk-post" id="bk-post"><summary><b>${th("Create a job post")}</b> ${badge("ON_DEVICE")}</summary>
        <p class="small">${th("Made from your answers below only: no names, no amounts from your documents, nothing is sent. You review it, copy it, then open the site.")}</p>
        <form id="bk-f" class="st-form" novalidate>
          <label>${th("What do you need?")} <select id="bk-service">${Object.entries(SERVICES).map(([k, v]) => `<option value="${k}">${esc(v[0].toUpperCase() + v.slice(1))}</option>`).join("")}</select></label>
          <label>${th("Tax year")} <input id="bk-year" type="number" min="2015" max="2035" value="${year}" inputmode="numeric"></label>
          <label>${th("About how many documents?")} <input id="bk-docs" type="number" min="0" value="${docsCount || ""}" inputmode="numeric"></label>
          <label>${th("Budget (US$, optional)")} <input id="bk-budget" type="number" min="0" step="10" inputmode="numeric"></label>
          <label>${th("Language")} <select id="bk-lang">${LANGS.map((l) => `<option>${l}</option>`).join("")}</select></label>
          <label>${th("Needed by (optional)")} <input id="bk-deadline" type="date"></label>
        </form>
        <div class="btn-row"><button class="btn tonal" type="button" id="bk-write">${icon("doc")}${th("Write the post")}</button></div>
        <div id="bk-out" aria-live="polite"></div>
      </details></section>

    <aside class="bk-next" aria-labelledby="bk-next-h"><p id="bk-next-h"><span class="badge none">${th("Coming next")}</span> ${th("Pay inside Quiet Proof and a network of verified accountants.")}
      <a href="#marketplace" data-market>${th("Try the demo")}</a></p></aside>
  </div>`;
  const out = d.querySelector("#bk-out");
  const paintPost = () => {
    out.innerHTML = `<label class="small" for="bk-text">${th("Your post (edit it freely)")}</label>
      <input id="bk-title" class="bk-title" aria-label="${esc(tr("Post title"))}" value="${esc(post.title)}">
      <textarea id="bk-text" rows="8">${esc(worded || post.body)}</textarea>
      <p class="small muted">${worded ? th("Worded by private AI on this device from the app's draft; the facts were checked.") : th("Written by the app from your answers.")}</p>
      <div class="btn-row"><button class="btn tonal small-btn" type="button" id="bk-copy">${icon("copy")}${th("Copy")}</button>
        ${PLACES().filter((p) => p.post).map((p) => `<a class="btn ghost small-btn" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer" data-site="${esc(p.label)}">${icon("open")}${th("Copy and open {site}", { site: p.label })}${newTab()}</a>`).join("")}</div>`;
  };
  const copyPost = async () => {
    const text = `${d.querySelector("#bk-title").value}\n\n${d.querySelector("#bk-text").value}`;
    try { await navigator.clipboard.writeText(text); return true; } catch { d.querySelector("#bk-text").select(); return false; }
  };
  d.addEventListener("click", async (e) => {
    if (e.target.closest("[data-x]")) return d.close();
    if (e.target.closest("[data-room]")) {
      leaving = true; d.close();
      // Money → Accountant renders after the hash change: wait for the review room card, then land on it.
      const go = (n) => { const c = document.getElementById("rr-card"); if (c) { c.scrollIntoView({ block: "start" }); c.querySelector("h2")?.setAttribute("tabindex", "-1"); c.querySelector("h2")?.focus(); } else if (n > 0) setTimeout(() => go(n - 1), 200); };
      setTimeout(() => go(30), 300);
      return;
    }
    if (e.target.closest("[data-market]")) { leaving = true; d.close(); return; }
    if (e.target.closest("#bk-write")) {
      const v = (id) => d.querySelector(id).value;
      post = draftPost({ service: v("#bk-service"), year: v("#bk-year"), docs: v("#bk-docs"), budget: v("#bk-budget"), language: v("#bk-lang"), deadline: v("#bk-deadline") });
      worded = null;
      if (ctx.device?.state === "ready" && ctx.ai?.writeOnDevice) {
        out.innerHTML = `<p class="small">${th("Wording it on this device…")}</p>`;
        // At most 20 seconds on the device; otherwise the app's own draft is used.
        const slow = new Promise((_, no) => setTimeout(() => no(new Error("slow")), 20000));
        try { worded = checkPost((await Promise.race([ctx.ai.writeOnDevice("job-post", postPrompt(post)), slow])).text, post); } catch { worded = null; }
      }
      logEvent("Wrote a job post for an accountant (on this device; nothing sent)", "device");
      paintPost(); d.querySelector("#bk-text").focus();
      return;
    }
    if (e.target.closest("#bk-copy")) { snackbar((await copyPost()) ? tr("Post copied") : tr("Select the text and copy it")); return; }
    const site = e.target.closest("[data-site]");
    if (site) snackbar((await copyPost()) ? tr("Post copied. Paste it on {site}.", { site: site.dataset.site }) : tr("Copy the post first (select the text), then paste it on {site}.", { site: site.dataset.site }));
  });
  d.addEventListener("close", () => { d.remove(); if (!leaving && opener && document.body.contains(opener)) opener.focus(); }, { once: true });
  document.body.append(d);
  d.showModal();
  d.querySelector("#bk-h").tabIndex = -1; d.querySelector("#bk-h").focus();
  return d;
}

/** One click handler for every "Verify your books" button inside `root`. */
export function wireBooks(root, ctx, docsCount = () => 0) {
  root.addEventListener("click", (e) => { const b = e.target.closest("[data-books]"); if (b) openBooks(ctx, { docsCount: docsCount(), opener: b }); });
}
