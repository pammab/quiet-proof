// Privacy receipt: before any cloud call, show the exact data and request text that would leave this device.
// Nothing is sent unless the user presses "Approve and send" (or "Approve and write" when private AI is ready). Uses <dialog> (focus stays inside; Esc = cancel).
import { esc, icon } from "../ui.js";
import { logEvent } from "../privacy-log.js";
import { buildCloudPrompt } from "./payloads.js";
import { getSettings } from "../settings.js";
import { t as tr, th, currentLang } from "../i18n/i18n.js";
// On screen, every line of the receipt is in the person's language: its frame, and the title, purpose and facts passed in by
// callers (their keys are listed in EXTRA in i18n/test-i18n.mjs). A fact with a value is { k: "Sentence with {holes}",
// v: { … } } (display only). The data, the instructions and the request text are shown exactly as they are sent, in
// English; the title stays English in the privacy log.

/** Resolves true (approved) or false (cancelled). */
export function askApproval({ title, purpose, instructions, payload, facts = [], onDevice = false, deviceOnly = false }) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "receipt";
    d.setAttribute("aria-labelledby", "rc-title");
    d.innerHTML = `
      <form method="dialog">
        <div class="rc-head">${icon(onDevice ? "lock" : "cloud", "icon lg")}<div><h2 id="rc-title">${esc(tr(title))}</h2>
          <p class="small muted">${deviceOnly ? th("Privacy receipt · runs on this device only") : th("Privacy receipt · nothing has been sent yet")}</p></div></div>
        ${deviceOnly ? `<p class="state-msg ok small">${icon("lock")}<span>${th("**Written on this device only.** Cloud AI is off in Profile & settings, so this data never leaves this device. If private AI cannot write it, nothing is sent.")}</span></p>`
          : onDevice ? `<p class="state-msg ok small">${icon("lock")}<span>${th("**Private AI is ready, so this is written on this device first.** Only if it cannot run here does this exact data go to cloud AI. The result shows where it ran.")}</span></p>` : ""}
        <p>${esc(tr(purpose))} ${deviceOnly ? th("This is **exactly** the data private AI on this device will use:") : onDevice ? th("This is **exactly** the data that could leave this device if you approve:") : th("This is **exactly** the data that will leave this device if you approve:")}</p>
        ${currentLang() === "en" ? "" : `<p class="small muted">${deviceOnly ? th("Shown exactly as private AI will receive it (not translated):") : onDevice ? th("Shown exactly as it would be sent (not translated):") : th("Shown exactly as it will be sent (not translated):")}</p>`}
        <pre class="rc-json" tabindex="0" aria-label="${deviceOnly ? th("Data private AI on this device will use") : th("Data that would be sent")}">${esc(JSON.stringify(payload, null, 2))}</pre>
        ${typeof payload.visibleText === "string" && payload.visibleText ? `<details class="small"><summary>${th("Read the text part as plain text")}</summary>
          <pre class="rc-json rc-plain" tabindex="0">${esc(payload.visibleText)}</pre></details>` : ""}
        <details class="small"><summary>${deviceOnly ? th("The exact text private AI receives (instructions + this data)") : th("The exact request text (instructions + this data)")}</summary><pre class="rc-json" tabindex="0">${esc(buildCloudPrompt(instructions, payload))}</pre></details>
        <ul class="rc-facts small">
          ${facts.map((f) => `<li>${icon("lock")}<span>${esc(typeof f === "string" ? tr(f) : tr(f.k, f.v))}</span></li>`).join("")}
          <li>${icon("info")}<span>${th("Your documents stay on this device: this request uses only the data above.")}</span></li>
          <li>${icon("log")}<span>${deviceOnly ? th("The on-device run is listed in your privacy log; nothing is sent.") : th("The request is listed in your privacy log with this same data.")}</span></li>
        </ul>
        <div class="btn-row rc-actions">
          <button class="btn ghost" value="cancel" id="rc-cancel">${th("Cancel")}</button>
          <button class="btn" value="approve" id="rc-approve">${icon(onDevice ? "lock" : "cloud")}${onDevice ? th("Approve and write") : th("Approve and send")}</button>
        </div>
      </form>`;
    document.body.append(d);
    const away = () => d.open && d.close("cancel"); // leaving the screen cancels
    window.addEventListener("hashchange", away);
    d.addEventListener("close", () => {
      window.removeEventListener("hashchange", away);
      const ok = d.returnValue === "approve";
      if (!ok) logEvent(`Cancelled (${title.toLowerCase()}); nothing was sent`, "note");
      d.remove();
      resolve(ok);
    }, { once: true });
    d.showModal();
    d.querySelector("#rc-cancel").focus();
  });
}

/**
 * Ask, then write with the approved data: on this device when private AI is ready, otherwise in the cloud (Firebase AI
 * Logic PREFER_ON_DEVICE). Returns { ok: true, text, source: "ON_DEVICE" | "IN_CLOUD" } | { ok: false, cancelled: true }
 * | { ok: false, error }.
 * `busy(true|false)` is called while the request runs (disable the button, show progress).
 */
export async function cloudWrite(ai, { task, title, purpose, instructions, payload, facts, busy = () => {} }) {
  const simulated = typeof ai._configureMock === "function"; // sample mode: the cloud is simulated in this browser
  const onDevice = !!ai.deviceReady?.();
  // "On this device only" (Profile & settings): never the cloud. Written with the on-device model only, or not at all.
  if (getSettings().aiPrivacy === "device") {
    if (!onDevice || !ai.writeOnDevice) return { ok: false, error: tr("Cloud AI is off in Profile & settings, and private AI is not ready on this device, so this cannot be written now. Nothing was sent.") };
    if (!(await askApproval({ title, purpose, instructions, payload, facts, onDevice, deviceOnly: true }))) return { ok: false, cancelled: true };
    busy(true);
    try {
      const r = await ai.writeOnDevice(task, buildCloudPrompt(instructions, payload));
      if (String(r?.text || "").trim()) return { ok: true, text: String(r.text).trim(), source: "ON_DEVICE" };
      return { ok: false, error: tr("Private AI on this device gave an empty answer. Nothing was sent. Try again.") };
    } catch { return { ok: false, error: tr("Private AI on this device could not write this. Cloud AI is off, so nothing was sent.") }; }
    finally { busy(false); }
  }
  if (!navigator.onLine && !simulated && !onDevice) return { ok: false, error: tr("You are offline and private AI is not ready on this device, so this cannot be written now. Nothing was sent.") };
  if (!(await askApproval({ title, purpose, instructions, payload, facts, onDevice }))) return { ok: false, cancelled: true };
  busy(true);
  try {
    const done = (r) => ({ ok: true, text: String(r.text).trim(), source: r.source === "ON_DEVICE" ? "ON_DEVICE" : "IN_CLOUD" });
    let r = null;
    try {
      r = ai.writeApproved ? await ai.writeApproved(task, instructions, payload) : { text: await ai.planInCloud(task, instructions, payload), source: "IN_CLOUD" };
      if (String(r?.text || "").trim()) return done(r);
    } catch (e) {
      if (e?.notSent) { return { ok: false, error: tr("AI is not available here, so nothing was sent.") }; }
      // With private AI ready, the SDK runs on this device and does not fall back by itself when that call fails:
      // nothing was sent, so fall back to the cloud now with the data the user already approved.
      if (!onDevice) {
        logEvent(`Tried to send a cloud request (${title.toLowerCase()}); no answer came back`, "cloud", payload);
        return { ok: false, error: tr("Could not get an answer from cloud AI (offline, or not set up). Try again later.") };
      }
      logEvent(`The first try (${title.toLowerCase()}) gave no answer (it ran on this device, or reached cloud AI with the approved data above); trying cloud AI with the same data`, "note");
    }
    if (r && !onDevice) { return { ok: false, error: tr("Cloud AI gave an empty answer. Try again.") }; }
    if (!navigator.onLine && !simulated) { return { ok: false, error: tr("Private AI could not write this, and you are offline, so cloud AI cannot either. Nothing was sent.") }; }
    try {
      const text = await ai.planInCloud(task, instructions, payload);
      if (!String(text || "").trim()) throw Object.assign(new Error("empty answer"), { logged: true });
      return done({ text, source: "IN_CLOUD" });
    } catch (e) {
      if (!e?.notSent && !e?.logged) logEvent(`Tried to send a cloud request (${title.toLowerCase()}); no answer came back`, "cloud", payload);
      return { ok: false, error: e?.notSent ? tr("AI is not available here, so nothing was sent.") : tr("Could not get an answer from cloud AI (offline, or not set up). Try again later.") };
    }
  } finally { busy(false); }
}
