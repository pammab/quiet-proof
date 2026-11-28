// Cover letter (Passport tab): written by AI (on this device when private AI is ready, otherwise in the cloud) from the passport claims only, after the user approves the exact
// data in a privacy receipt. The AI writes words only; the claim lines under the letter are written by code, so every
// figure is exactly what the passport shows. Any number the AI still writes is flagged.
import { esc, icon, badge, snackbar } from "../ui.js";
import { coverLetterPayload, unexpectedNumbers, claimsBlock, signOff, INSTRUCTIONS } from "../cloud/payloads.js";
import { cloudWrite } from "../cloud/receipt.js";
import { t, th } from "../i18n/i18n.js";
import { xlBar } from "../i18n/translate-ui.js";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function mount(root, ctx, builder) {
  let last = null; // { text, payload }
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
    root.querySelector("#cl-stale").textContent = last && !same(coverLetterPayload(snap), last.payload)
      ? t("Your passport choices changed since this letter was written. Write it again to match.") : "";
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
      if (payload.applicant) facts.push(`Your name as shown on the passport (“${payload.applicant}”).`);
      const r = await cloudWrite(ctx.ai, { task: "cover-letter", title: "Write a cover letter", purpose: "AI will write a short letter from your passport claims.",
        instructions: INSTRUCTIONS["cover-letter"](payload), payload, facts, busy });
      if (!root.isConnected) return;
      root.querySelector("#cl-write")?.focus();
      const out = root.querySelector("#cl-out");
      if (r.cancelled) { snackbar(t("Cancelled. Nothing was sent.")); return; }
      if (!r.ok) { out.innerHTML = `<p class="state-msg warn small">${icon("warning")}<span>${esc(r.error)}</span></p>`; return; }
      last = { text: r.text, payload };
      const odd = unexpectedNumbers(r.text, payload);
      const tail = `\n\n${claimsBlock(payload)}\n\n${signOff(payload)}`, full = r.text + tail;
      // Display only: "Translate on this device" changes the AI's words in the box (never the figures list or the
      // signature written by code) and not what is stored; Copy copies what the box shows.
      out.innerHTML = `<div class="cl-result" data-xl>
        <div class="row-head"><h3 class="sub" style="margin:0">${th("Your letter")}</h3>${badge(r.source)}</div>
        ${odd.length ? `<p class="state-msg warn small">${icon("warning")}<span>${th("The AI wrote numbers that are not in your passport: **{list}**. Remove them: the exact figures are listed at the end of the letter.", { list: odd.join(", ") })}</span></p>` : ""}
        <label class="sr-only" for="cl-text">${th("Cover letter text (you can edit it)")}</label>
        <textarea id="cl-text" rows="12" data-xl-text lang="en" data-xl-en="${esc(r.text)}" data-xl-tail="${esc(tail)}">${esc(full)}</textarea>
        ${xlBar({ extra: th("Copy letter copies what the box shows: if you translate it, the copy is translated too.") })}
        <div class="btn-row"><button class="btn ghost" id="cl-copy">${icon("copy")}${th("Copy letter")}</button></div>
        <p class="small muted">${th("The figures list and the signature are written by Quiet Proof from your passport, not by AI. Read the letter before sending; Quiet Proof does not send it anywhere.")}</p></div>`;
      // A translation must not bring numbers the English did not have (the translator may also re-write figures).
      const flagged = new Set(odd);
      out.querySelector(".cl-result")._xlCheck = ([words]) => unexpectedNumbers(words, payload).every((n) => flagged.has(n));
      paint();
    }
    if (b.id === "cl-copy") {
      try { await navigator.clipboard.writeText(root.querySelector("#cl-text").value); snackbar(t("Letter copied")); }
      catch { root.querySelector("#cl-text").select(); }
    }
  });
  builder.onChange(paint);
  paint();
  return { last: () => last };
}
