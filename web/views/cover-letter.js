// Cover letter (Passport tab): written by AI (on this device when private AI is ready, otherwise in the cloud) from the passport claims only, after the user approves the exact
// data in a privacy receipt. The AI writes words only; the claim lines under the letter are written by code, so every
// figure is exactly what the passport shows. Any number the AI still writes is flagged.
// The figures are a read-only block, added only when a signed link has exactly these choices (then with a line naming
// the link); they cannot be edited. Without such a link the letter has no figures.
import { esc, icon, badge, snackbar } from "../ui.js";
import { coverLetterPayload, unexpectedNumbers, claimsBlock, signOff, INSTRUCTIONS } from "../cloud/payloads.js";
import { cloudWrite } from "../cloud/receipt.js";
import { t, th } from "../i18n/i18n.js";
import { getSettings } from "../settings.js";
import { xlBar } from "../i18n/translate-ui.js";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const nl = (s) => String(s).replace(/\r\n?/g, "\n").trim();
// The seal line is part of the letter (English, like the rest of what is sent). It is used only when one of the person's
// current links was signed with exactly these choices (same claims payload fingerprint); otherwise there is no seal line.
export const SEAL = "These figures are the ones in my signed passport link below; open it to check them. This letter itself is not signed.";
/** The newest shared link (not revoked, not expired) whose signed claims match `hash`, or null. */
export function matchingLink(hash, shared = getSettings().sharedPassports || [], today = new Date().toISOString().slice(0, 10)) {
  if (!hash) return null;
  return [...shared].reverse().find((p) => p.link && !p.revoked && !(p.exp < today) && p.claimsHash === hash) || null;
}
export const sealLine = (link) => (link ? `${SEAL}\n${link.link}` : "");

export function mount(root, ctx, builder) {
  let last = null; // { text, payload }
  let letter = null; // { code: the figures as code wrote them, linkId: the signed link they come from (or null) }
  // The figures go into the letter only from a signed link with exactly these choices (same claims fingerprint) and
  // while the choices still match the letter; they cannot be edited. Otherwise the letter has no figures.
  const current = () => { const snap = builder.snapshot(); return !!snap && !!last && same(coverLetterPayload(snap), last.payload); };
  const link = () => matchingLink(builder.choicesHash?.());
  const sealed = () => !!letter && current() && !!link();
  /** The letter exactly as shown: the person's text, the figures and the link line (when sealed), and the closing. */
  const letterText = () => {
    const body = root.querySelector("#cl-text")?.value ?? "", sign = root.querySelector("#cl-sign")?.value ?? "";
    return [nl(body), sealed() ? `${nl(letter.code)}\n${sealLine(link())}` : "", nl(sign)].filter(Boolean).join("\n\n");
  };
  const paintFigs = () => {
    const box = root.querySelector("#cl-figs-box");
    if (!box || !letter) return;
    const l = sealed() ? link() : null;
    letter.linkId = l?.id || null;
    box.classList.toggle("edited", !l);
    box.innerHTML = l ? `<p class="cl-seal-status" role="status">${icon("shield")}<span>${th("Figures from your signed link ({name})", { name: l.for || l.iat })}</span></p>
      <pre class="cl-figs" id="cl-figs" lang="en">${esc(letter.code)}<span class="cl-seal-line">${esc(sealLine(l))}</span></pre>`
      : `<p class="cl-seal-status" role="status">${icon("info")}<span>${th("Create a signed link first to add your figures.")}</span></p>`;
  };
  const paint = () => {
    const snap = builder.snapshot();
    if (!snap || !snap.shown.length) { root.innerHTML = ""; last = null; return; }
    if (!root.querySelector("#cl-card")) {
      root.innerHTML = `<div class="card wide" id="cl-card">
        <h2>${icon("mail")} ${th("Cover letter")} <span class="small muted">${th("(optional)")}</span></h2>
        <p class="small muted">${th("A short letter to send with your passport link. It is written by AI (on this device when private AI is ready, otherwise in the cloud unless cloud AI is off in Profile & settings) from the claims you chose to share and the evidence counts, nothing else. You see the exact data before anything is sent.")}</p>
        <div class="btn-row"><button class="btn tonal" id="cl-write">${icon("doc")}${th("Write a cover letter…")}</button></div>
        <p class="small muted" id="cl-stale" role="status"></p>
        <div id="cl-out" aria-live="polite"></div></div>`;
    }
    // The letter stays while claims change, with a note when it no longer matches the passport.
    const stale = last && !same(coverLetterPayload(snap), last.payload);
    root.querySelector("#cl-stale").textContent = stale ? t("Your passport choices changed since this letter was written. Write it again to match.") : "";
    if (letter && (sealed() ? link().id : null) !== (letter.linkId ?? null)) paintFigs();
  };
  const busy = (on) => {
    const b = root.querySelector("#cl-write");
    if (b) { b.disabled = on; b.innerHTML = on ? `${icon("hourglass")}${th("Writing…")}` : `${icon("doc")}${th("Write a cover letter…")}`; }
  };
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.id === "cl-write") {
      const snap = builder.snapshot();
      if (!snap) return;
      const payload = coverLetterPayload(snap);
      const facts = ["No documents, bank lines or payer names: only the claims exactly as your passport shows them, the period and the evidence counts."];
      if (payload.applicant) facts.push({ k: "Your name as shown on the passport (“{name}”).", v: { name: payload.applicant } }); // translated on screen only
      const r = await cloudWrite(ctx.ai, { task: "cover-letter", title: "Write a cover letter", purpose: "AI will write a short letter from your passport claims.",
        instructions: INSTRUCTIONS["cover-letter"](payload), payload, facts, busy });
      if (!root.isConnected) return;
      root.querySelector("#cl-write")?.focus();
      const out = root.querySelector("#cl-out");
      if (r.cancelled) { snackbar(t("Cancelled. Nothing was sent.")); return; }
      if (!r.ok) { out.innerHTML = `<p class="state-msg warn small">${icon("warning")}<span>${esc(r.error)}</span></p>`; return; }
      last = { text: r.text, payload };
      const odd = unexpectedNumbers(r.text, payload);
      letter = { code: claimsBlock(payload), linkId: undefined };
      // Display only: "Translate on this device" changes the AI's words in the box (never the figures, the seal line or the
      // closing written by code) and not what is stored; Copy copies what is shown.
      out.innerHTML = `<div class="cl-result" data-xl>
        <div class="row-head"><h3 class="sub" style="margin:0">${th("Your letter")}</h3>${badge(r.source)}</div>
        ${odd.length ? `<p class="state-msg warn small">${icon("warning")}<span>${th("The AI wrote numbers that are not in your passport: **{list}**. Remove them: the exact figures are listed at the end of the letter.", { list: odd.join(", ") })}</span></p>` : ""}
        <label class="sr-only" for="cl-text">${th("Cover letter text (you can edit it)")}</label>
        <textarea id="cl-text" rows="9" data-xl-text lang="en" data-xl-en="${esc(r.text)}">${esc(r.text)}</textarea>
        <div class="cl-figs-box" id="cl-figs-box"></div>
        <label class="sr-only" for="cl-sign">${th("Closing (you can edit it)")}</label>
        <textarea id="cl-sign" rows="2" lang="en">${esc(signOff(payload))}</textarea>
        ${xlBar({ extra: th("Copy letter copies what is shown: if you translate your text, the copy is translated too. The figures, the link line and the closing stay as written.") })}
        <div class="btn-row"><button class="btn ghost" id="cl-copy">${icon("copy")}${th("Copy letter")}</button></div>
        <p class="small muted">${th("The figures, the link line and the closing are written by Quiet Proof from your passport choices, not by AI. The link line is added only when one of your signed links has exactly these figures; the letter itself is not signed. Read the letter before sending; Quiet Proof does not send it anywhere.")}</p></div>`;
      // A translation must not bring numbers the English did not have (the translator may also re-write figures).
      const flagged = new Set(odd);
      out.querySelector(".cl-result")._xlCheck = ([words]) => unexpectedNumbers(words, payload).every((n) => flagged.has(n));
      paintFigs();
      paint();
    }
    if (b.id === "cl-copy") {
      try { await navigator.clipboard.writeText(letterText()); snackbar(t("Letter copied")); }
      catch { root.querySelector("#cl-text").select(); }
    }
  });
  builder.onChange(paint);
  paint();
  return { last: () => last, text: () => (letter ? letterText() : ""), sealed, link: () => (sealed() ? link() : null) };
}
