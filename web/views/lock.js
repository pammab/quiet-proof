// App lock UI: the "Lock the app with a passkey" card (Trust screen) and the lock screen shown at start when the lock is on.
import { esc, icon } from "../ui.js";
import { logo } from "../icons.js";
import { logEvent } from "../privacy-log.js";
import {
  isLockOn, isUnlocked, lockSupported, startSetup, finishSetup, unlockWithPasskey, unlockWithRecovery, lockNow, turnOff,
  eraseLocalData, passkeyError, passkeyLabel, AUTO_LOCK_MINUTES,
} from "../lock/lock.js";
import { t, th } from "../i18n/i18n.js";

const WHAT = () => `${th("Encrypted: your documents (statements, invoices, receipts, what was read from them) and your work samples.")}
  ${th("Not encrypted: the app's settings in this browser (your client list and the bank names you added, the links and keys of your review rooms, confirmation requests you sent, the Money figures, rent, currency rates, income choices, theme, language, shared-link list, news choices, the name and business name remembered for invoices and the last invoice and payment receipt numbers), the key that signs your passports, and each file's fingerprint, type and size.")}`;

/** The card on the Trust screen and in settings. `level`: the heading level that fits the page's outline. */
export function mountLockCard(root, { level = 2 } = {}) {
  const h = `h${level}`;
  let pending = null, busy = false, msg = null, confirmOff = false;

  const paint = async () => {
    if (!root.isConnected) return;
    if (pending) return paintCode();
    const head = `<${h} id="lk-h">${icon("lock")} ${th("Lock the app with a passkey")} <span class="small muted">${th("(optional)")}</span></${h}>`;
    const note = msg ? `<p class="state-msg ${msg.kind}" role="status">${icon(msg.kind === "ok" ? "check" : "warning")}<span>${esc(msg.text)}</span></p>` : "";
    if (isLockOn()) {
      root.innerHTML = `${head}
        <p class="lk-state">${icon("checkCircle")} ${th("**On.** Opening Quiet Proof asks for your {label} (Windows Hello, Touch ID, your phone or a security key). It locks again when you close the tab, or after {min} minutes in the background.", { label: passkeyLabel(), min: AUTO_LOCK_MINUTES })}</p>
        <p class="small muted">${WHAT()}</p>${note}
        <div class="btn-row">
          <button class="btn" id="lk-now" type="button">${icon("lock")} ${th("Lock now")}</button>
          <button class="btn ghost" id="lk-off" type="button" aria-expanded="${confirmOff}">${th("Turn off the lock")}</button>
        </div>
        ${confirmOff ? `<div class="lk-confirm"><p>${th("Turning the lock off stores your documents unencrypted in this browser again, as before.")}</p>
          <div class="btn-row"><button class="btn" id="lk-off-yes" type="button" ${busy ? "disabled" : ""}>${th("Turn off and decrypt")}</button>
          <button class="btn ghost" id="lk-off-no" type="button">${th("Keep the lock")}</button></div></div>` : ""}`;
      return;
    }
    const sup = await lockSupported();
    if (!root.isConnected) return;
    root.innerHTML = `${head}
      <p>${th("Your documents are already only in this browser. With the lock on, they are also **encrypted** here, and opening Quiet Proof asks for your passkey: Windows Hello, Touch ID, your phone or a security key.")}</p>
      <ul class="lk-benefits">
        <li>${icon("check")}<span>${th("Your documents are encrypted in this browser.")}</span></li>
        <li>${icon("check")}<span>${th("Someone using your computer cannot open them.")}</span></li>
        <li>${icon("check")}<span>${th("Unlock with Windows Hello, Touch ID or your phone — no new password.")}</span></li>
      </ul>
      <p class="small muted">${WHAT()} ${th("The key is made and kept on this device; nothing is sent anywhere.")}</p>
      ${sup.ok ? (sup.note ? `<p class="small muted">${esc(sup.note)}</p>` : "") : `<p class="state-msg warn">${icon("info")}<span>${esc(sup.reason)} ${th("The app works the same without the lock.")}</span></p>`}
      ${note}
      <div class="btn-row"><button class="btn" id="lk-on" type="button" ${sup.ok && !busy ? "" : "disabled"}>${icon("key")} ${busy ? th("Waiting for your passkey…") : th("Set up the lock")}</button></div>`;
  };

  const paintCode = () => {
    root.innerHTML = `<${h} id="lk-h">${icon("key")} ${th("Save your recovery code")}</${h}>
      <p>${th("If you lose this passkey (new computer, reset phone), this code is the **only** other way to open your documents. Nobody, including us, can recover them without it.")}</p>
      <p class="lk-code" id="lk-code" aria-label="${esc(t("Recovery code"))}">${esc(pending.code)}</p>
      <div class="btn-row">
        <button class="btn ghost" id="lk-copy" type="button">${icon("copy")} ${th("Copy")}</button>
        <button class="btn ghost" id="lk-dl" type="button">${icon("download")} ${th("Save as a text file")}</button>
      </div>
      <p class="small muted">${th("Keep it away from this device: in a password manager, or printed in a safe place.")}</p>
      <label class="lk-ack"><input type="checkbox" id="lk-ack"> ${th("I saved the recovery code somewhere safe")}</label>
      <div class="btn-row">
        <button class="btn" id="lk-finish" type="button" disabled>${icon("lock")} ${th("Turn on the lock")}</button>
        <button class="btn ghost" id="lk-cancel" type="button">${th("Cancel")}</button>
      </div>
      <p class="small" id="lk-progress" aria-live="polite"></p>`;
    root.querySelector("#lk-ack").focus();
  };

  root.addEventListener("change", (e) => { if (e.target.id === "lk-ack") root.querySelector("#lk-finish").disabled = !e.target.checked; });
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b || busy) return;
    if (b.id === "lk-on") {
      busy = true; msg = null; paint();
      try { pending = await startSetup(); }
      catch (err) { msg = { kind: "warn", text: passkeyError(err) }; }
      busy = false; paint();
    } else if (b.id === "lk-copy") {
      try { await navigator.clipboard.writeText(pending.code); b.innerHTML = `${icon("check")} ${th("Copied")}`; } catch { b.textContent = t("Select the code and copy it"); }
    } else if (b.id === "lk-dl") {
      const text = `${t("Quiet Proof recovery code")}\n\n${pending.code}\n\n${t("Use it to open Quiet Proof on this device if your passkey is lost.")}\n${t("Keep it private.")}\n`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
      a.download = "quiet-proof-recovery-code.txt"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } else if (b.id === "lk-cancel") {
      pending.prf.fill(0); pending = null; msg = { kind: "ok", text: t("Cancelled. The lock is off; nothing changed.") }; paint();
      root.querySelector("#lk-on")?.focus();
    } else if (b.id === "lk-finish") {
      busy = true; b.disabled = true;
      const prog = root.querySelector("#lk-progress");
      try {
        const n = await finishSetup(pending, (done, all) => { prog.textContent = t("Encrypting {done} of {all}…", { done, all }); });
        pending = null;
        msg = { kind: "ok", text: t("The lock is on. {docs} and {pieces} are encrypted on this device.", { docs: n.documents === 1 ? t("1 document") : t("{n} documents", { n: n.documents }), pieces: n.pieces === 1 ? t("1 work sample") : t("{n} work samples", { n: n.pieces }) }) };
        logEvent("Turned on the app lock (on this device)", "note");
      } catch { msg = { kind: "warn", text: t("Something went wrong while encrypting. Reload the page; your documents open with your passkey or code.") }; pending = null; }
      busy = false; paint(); root.querySelector("#lk-now")?.focus();
    } else if (b.id === "lk-now") lockNow();
    else if (b.id === "lk-off") { confirmOff = !confirmOff; paint(); }
    else if (b.id === "lk-off-no") { confirmOff = false; paint(); root.querySelector("#lk-off")?.focus(); }
    else if (b.id === "lk-off-yes") {
      busy = true; paint();
      try { await turnOff(); msg = { kind: "ok", text: t("The lock is off. Your documents are stored unencrypted in this browser again.") }; logEvent("Turned off the app lock", "note"); }
      catch (err) { msg = { kind: "warn", text: err?.message === "unreadable" ? t("Some stored items could not be opened with this key, so the lock stays on and nothing was decrypted.") : t("The lock could not be turned off. Reload and try again.") }; }
      busy = false; confirmOff = false; paint(); root.querySelector("#lk-on")?.focus();
    }
  });
  paint();
  return { paint };
}

/** Lock screen: resolves once unlocked. The app shell's tabs and buttons are hidden meanwhile (body[data-locked]). */
export function lockScreen(main) {
  document.body.dataset.locked = "1";
  return new Promise((resolve) => {
    let busy = false, erase = false;
    main.innerHTML = `<section class="lk-screen card" aria-labelledby="lk-title">
      <div class="lk-logo" aria-hidden="true">${logo(48)}</div>
      <h2 id="lk-title">${th("Quiet Proof is locked")}</h2>
      <p>${th("Your documents are encrypted on this device. Unlock with your {label}.", { label: passkeyLabel() })}</p>
      <button class="btn" id="lk-unlock" type="button">${icon("key")} ${th("Unlock")}</button>
      <p class="state-msg warn" id="lk-err" role="alert" hidden></p>
      <details class="lk-more" id="lk-rec"><summary>${th("Use my recovery code")}</summary>
        <form id="lk-rec-form" class="lk-rec-form">
          <label for="lk-rec-in">${th("Recovery code")}</label>
          <input id="lk-rec-in" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX">
          <button class="btn ghost" type="submit">${th("Unlock with the code")}</button>
        </form></details>
      <details class="lk-more" id="lk-lost"><summary>${th("Lost both?")}</summary>
        <p class="small">${th("Without the passkey or the recovery code nobody can open these documents. You can erase everything Quiet Proof keeps in this browser and start again: documents, work samples, settings and the key that signs your passports. Links you already shared keep their expiry date, but you may not be able to revoke them from here.")}</p>
        <label class="lk-ack"><input type="checkbox" id="lk-erase-ack"> ${th("I understand everything Quiet Proof keeps in this browser will be deleted")}</label>
        <button class="btn ghost danger" id="lk-erase" type="button" disabled>${th("Erase and start again")}</button>
      </details>
    </section>`;
    const err = main.querySelector("#lk-err");
    const fail = (text) => { err.hidden = false; err.innerHTML = `${icon("warning")}<span>${esc(text)}</span>`; };
    const done = () => { delete document.body.dataset.locked; resolve(); };
    main.querySelector("#lk-unlock").onclick = async () => {
      if (busy) return; busy = true; err.hidden = true;
      try { await unlockWithPasskey(); done(); }
      catch (e) { fail(e?.name === "OperationError" ? t("This passkey does not open these documents. Use your recovery code.") : passkeyError(e, { atUnlock: true })); }
      busy = false;
    };
    main.querySelector("#lk-rec-form").onsubmit = async (ev) => {
      ev.preventDefault(); if (busy) return; busy = true; err.hidden = true;
      try { await unlockWithRecovery(main.querySelector("#lk-rec-in").value); done(); }
      catch (e) { fail(e?.message === "not-a-code" ? t("A recovery code has 32 letters and digits (dashes and spaces are fine).") : t("That recovery code does not open these documents. Check it and try again.")); main.querySelector("#lk-rec-in").focus(); }
      busy = false;
    };
    main.querySelector("#lk-erase-ack").onchange = (e) => { erase = e.target.checked; main.querySelector("#lk-erase").disabled = !erase; };
    main.querySelector("#lk-erase").onclick = async () => { if (!erase) return; await eraseLocalData(); location.replace(location.pathname + location.search); };
    main.querySelector("#lk-unlock").focus();
  });
}

export { isLockOn, isUnlocked };
