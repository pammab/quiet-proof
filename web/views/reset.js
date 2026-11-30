// "Reset demo" (Profile & settings, and a small link in the footer): after a confirmation, delete everything Quiet Proof
// keeps in this browser (documents, work samples, settings, the shared-link list, confirmation requests, review rooms and
// the key that signs passports; in ?mock=1 also the fake passkey), keep the language and the theme, and start again on
// the welcome screen as a first visit.
import { el, icon } from "../ui.js";
import { th } from "../i18n/i18n.js";
import { eraseLocalData } from "../lock/lock.js";

// Kept: the person's language and theme; and, in test mode, the local stand-in for the server (what other people open).
export const KEEP = ["quietproof.lang", "quietproof.theme", "quietproof.mockcloud.v1"];

/** Erase and reload on the welcome screen. `delay` (ms) lets the caller finish first (the smoke check); `keep`: more keys to keep. */
export async function resetDemo({ delay = 150, keep = [] } = {}) {
  await eraseLocalData({ keep: [...KEEP, ...keep] });
  history.replaceState(null, "", `${location.pathname}${location.search}#trust`);
  setTimeout(() => location.reload(), delay);
}

/** The confirmation dialog. Resolves true when the reset started. */
export function openResetDialog({ mock = false } = {}) {
  document.querySelector("dialog.reset-dlg")?.remove();
  const d = el(`<dialog class="reset-dlg" aria-labelledby="rs-h">
    <h2 id="rs-h">${icon("refresh")} ${th("Reset the demo?")}</h2>
    <p>${th("This deletes every document, work sample, setting, shared-link list, confirmation request and review room kept in this browser, and the key that signs your passports. Your language and theme stay.")}</p>
    <p class="small muted">${th("Links you already shared keep working until they expire, but you can no longer revoke them from here.")}</p>
    ${mock ? `<p class="small muted">${th("Test mode: the fake passkey is cleared too.")}</p>` : ""}
    <p class="small" id="rs-status" role="status" aria-live="polite"></p>
    <div class="btn-row"><button class="btn danger-fill" type="button" id="rs-yes">${icon("refresh")}${th("Reset demo")}</button>
      <button class="btn ghost" type="button" id="rs-no">${th("Cancel")}</button></div>
  </dialog>`);
  document.body.append(d);
  const from = document.activeElement;
  return new Promise((resolve) => {
    d.addEventListener("close", () => { if (!d._started) { d.remove(); from?.focus?.(); resolve(false); } });
    d.querySelector("#rs-no").onclick = () => d.close();
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.querySelector("#rs-yes").onclick = async () => {
      d._started = true;
      d.querySelectorAll("button").forEach((b) => (b.disabled = true));
      d.querySelector("#rs-status").innerHTML = th("Resetting…");
      await resetDemo();
      resolve(true);
    };
    d.showModal();
    d.querySelector("#rs-no").focus();
  });
}
