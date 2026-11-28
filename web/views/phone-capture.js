// "Take a photo with your phone": shows a QR code for capture.html on the phone. Photos come back locked (AES-GCM, key
// only in the QR code), are unlocked here and added like any other document (read on this device).
import { esc, icon, snackbar } from "../ui.js";
import { qrSvg } from "../lib/qr.js";
import { logEvent } from "../privacy-log.js";
import { cloudMode } from "../cloud-store.js";
import { t as tr, th } from "../i18n/i18n.js";
import { newRelay, openRelay, collect, closeRelay, RELAY_MINUTES } from "../capture/relay.js";

const base = () => new URL(".", location.href).href;

/** Opens the dialog. `add(files)` is the documents card's own add (same checks and reading as a file picker). */
export async function openPhoneCapture(add, { onRelay } = {}) {
  const dlg = document.createElement("dialog");
  dlg.className = "receipt phone-dlg";
  dlg.setAttribute("aria-labelledby", "pc-title");
  dlg.innerHTML = `<h2 id="pc-title">${icon("camera")} ${th("Take a photo with your phone")}</h2>
    <div id="pc-body"><p class="muted">${th("Preparing a private link…")}</p></div>
    <div class="btn-row end"><button class="btn ghost" id="pc-close">${th("Done")}</button></div>`;
  document.body.append(dlg);
  dlg.showModal();
  let relay = null, timer = null, closed = false, received = 0;
  const seen = new Set();
  const body = dlg.querySelector("#pc-body");
  const status = (html) => { const s = dlg.querySelector("#pc-status"); if (s) s.innerHTML = html; };
  const finish = async () => {
    if (closed) return; closed = true; clearInterval(timer);
    if (dlg.open) dlg.close();
    dlg.remove();
    if (relay) { await closeRelay(relay).catch(() => {}); logEvent("Closed the phone relay and deleted it from the server", "note"); }
  };
  dlg.querySelector("#pc-close").onclick = finish;
  const onHide = () => { if (relay && !closed) closeRelay(relay).catch(() => {}); };
  window.addEventListener("pagehide", onHide, { once: true });
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(); });

  try {
    relay = await newRelay(base());
    const sent = await openRelay(relay.id);
    logEvent("Opened a phone relay: a random id and your anonymous account id (no photo, no key)", "cloud", sent);
  } catch (e) {
    body.innerHTML = `<p class="state-msg warn small">${icon("warning")}<span>${esc(e.message || tr("The phone link could not be prepared."))} ${th("Nothing was sent. You can still add files from this computer.")}</span></p>`;
    relay = null;
    return dlg;
  }
  if (closed) { closeRelay(relay).catch(() => {}); return dlg; }
  const deadline = Date.now() + RELAY_MINUTES * 60_000;
  body.innerHTML = `<div class="pc-grid">
      <div class="pc-qr">${qrSvg(relay.link, { ecl: "M", title: tr("QR code that opens the photo page on your phone") })}</div>
      <ol class="pc-steps small">
        <li>${th("Scan this code with your phone's camera (iPhone Safari or Android Chrome).")}</li>
        <li>${th("Take a photo of an invoice or receipt and tap **Send to my computer**.")}</li>
        <li>${th("It appears in your documents here and is read on this computer.")}</li>
      </ol>
    </div>
    <p class="how">${th("The photo is locked on your phone with a key that is only inside this code.")} ${th("The server passes on scrambled data it cannot open, and Quiet Proof deletes it as soon as it arrives.")}
      ${th("The code works for {n} minutes; anyone who scans it can send you photos, so do not share it.", { n: RELAY_MINUTES })} ${th("Already on your phone? Close this and use “choose files” to pick a photo.")}</p>
    <p class="small" id="pc-status" role="status">${icon("hourglass")} ${th("Waiting for photos…")}</p>`;
  onRelay?.(relay);

  let busy = false;
  const poll = async () => {
    if (busy || closed) return; // a check already running still adds what it unlocked (add does not depend on the dialog)
    if (Date.now() > deadline) { clearInterval(timer); dlg.querySelector(".pc-qr")?.classList.add("expired"); status(`${icon("info")} ${th("The code has expired. Close and open this again for a new one.")}`); await closeRelay(relay).catch(() => {}); return; }
    busy = true;
    try {
      const files = await collect(relay, seen);
      if (files.length && !closed) {
        // Add first (the photo was already deleted from the server), then say so.
        await add(files);
        received += files.length;
        logEvent(`Received ${files.length} locked photo${files.length === 1 ? "" : "s"} from your phone; unlocked on this device and deleted from the server`, "device");
        status(`${icon("checkCircle")} ${received === 1 ? th("Received 1 photo. It is in your documents. Take another, or close this.") : th("Received {n} photos. They are in your documents. Take another, or close this.", { n: received })}`);
        snackbar(files.length === 1 ? tr("Photo from your phone added") : tr("{n} photos from your phone added", { n: files.length }));
      }
    } catch (e) {
      status(`${icon("warning")} ${esc(e.message || tr("Could not check for photos."))} ${th("Still trying…")}`);
    } finally { busy = false; }
  };
  timer = setInterval(poll, 2500);
  dlg._poll = poll;
  if (cloudMode === "mock") dlg._relay = relay; // for the automated check only
  return dlg;
}
