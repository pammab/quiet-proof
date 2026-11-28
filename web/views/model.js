// "Private AI" screen: prepares the on-device model (needs a click) and explains what happens if it is unavailable.
import { esc, icon } from "../ui.js";
import { laptopLock } from "../illustrations.js";

import { logEvent } from "../privacy-log.js";
import { t as tr, th } from "../i18n/i18n.js";

export const title = "Private AI";
export const lead = "Quiet Proof reads your documents with Gemini Nano, an AI model that runs inside Chrome on this computer. Your documents are not uploaded.";

export function render(root, ctx) {
  root.innerHTML = `
    <div class="model">
      <div class="card">
        ${laptopLock()}
        <h2 id="m-head">${th("Set up private AI on this device")}</h2>
        <p class="muted">${th("The model is downloaded once by Chrome, then works offline. Nothing you add is sent anywhere while it runs.")}</p>
        <div id="m-body" aria-live="polite"></div>
      </div>
    </div>`;
  root.dataset.painted = "";
  onDevice(root, ctx);
}

/** Called by the app when the on-device model state changes: repaint only the status part. */
export function onDevice(root, ctx) {
  const body = root.querySelector("#m-body");
  if (!body) return;
  const { state, extra } = ctx.device;
  const firstPaint = !root.dataset.painted;
  const changed = root.dataset.painted !== state;
  root.dataset.painted = state;
  // While downloading, only move the bar (keeps focus and avoids re-announcing).
  if (state === "downloading" && !changed) {
    const pct = typeof extra === "number" ? Math.round(extra * 100) : 0;
    const bar = body.querySelector(".progress");
    bar?.setAttribute("aria-valuenow", pct);
    if (bar) bar.firstElementChild.style.width = pct + "%";
    const t = body.querySelector(".pct"); if (t) t.textContent = pct + "%";
    return;
  }
  const head = body.parentElement.querySelector("#m-head");
  if (head) head.textContent = state === "ready" ? tr("Private AI is on this device") : tr("Set up private AI on this device");
  paint(body, state, extra, ctx);
  if (!firstPaint) body.querySelector("[data-focus]")?.focus();
}

function paint(body, state, extra, ctx) {
    if (state === "ready") {
      body.innerHTML = `<div class="state-msg ok" tabindex="-1" data-focus>${icon("checkCircle")}<span>${th("Private AI is ready on this device. Documents you add are read here and stay here.")}</span></div>
        <div class="btn-row"><a class="btn" href="#passport">${th("Go to my passport")}</a></div>`;
    } else if (state === "downloading") {
      const pct = typeof extra === "number" ? Math.round(extra * 100) : 0;
      body.innerHTML = `<div class="progress" role="progressbar" aria-label="${esc(tr("Preparing private AI"))}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
        <p class="small muted" tabindex="-1" data-focus>${th("Preparing… {pct}. You can keep using the app; this only happens once.", { pct: "\u0001" }).replace("\u0001", `<span class="pct">${pct}%</span>`)}</p>`;
    } else if (state === "unavailable") {
      const why = ctx.aiError || (typeof extra === "string" && extra) || tr("Chrome did not make the on-device model available.");
      body.innerHTML = `<div class="state-msg warn block" tabindex="-1" data-focus><b>${th("Private AI is not available in this browser.")}</b><br>
          <span class="small">${esc(why)}</span>
          ${ctx.aiErrorDetail ? `<details class="small"><summary>${th("Details")}</summary><code>${esc(ctx.aiErrorDetail)}</code></details>` : ""}</div>
        <p>${th("**Nothing has been sent anywhere.** Your documents are never sent to the cloud instead: reading stays paused until private AI is available. CSV statements are still read by code, and you can type amounts yourself.")}
          ${ctx.aiMode === "unavailable" ? "" : th("Writing a cover letter, case study or proposal still works with cloud AI, after you approve the exact data.")}</p>
        <details class="help"><summary>${th("How to turn on private AI")}</summary>
          <ul class="checklist">
            <li>${th("Use Chrome on a desktop or laptop computer (Windows, macOS, Linux or ChromeOS), kept up to date.")}</li>
            <li>${th("Chrome needs free disk space for a one-time download, and enough graphics memory.")}</li>
            <li>${th("Then come back here and press **Try again**.")}</li>
          </ul></details>
        <div class="btn-row"><button class="btn ghost" id="m-retry">${th("Try again")}</button></div>`;
      body.querySelector("#m-retry").onclick = () => ctx.ai.prepareDeviceModel();
    } else {
      body.innerHTML = `<ul class="checklist small muted">
          <li>${th("Runs inside Chrome on this computer: your documents are not uploaded.")}</li>
          <li>${th("One-time download handled by Chrome; it may take a few minutes.")}</li>
          <li>${th("Works offline afterwards.")}</li></ul>
        <div class="btn-row"><button class="btn" id="m-prep">${th("Prepare private AI")}</button></div>`;
      body.querySelector("#m-prep").onclick = () => { logEvent("Started preparing private AI", "note"); ctx.ai.prepareDeviceModel(); };
    }
  }
