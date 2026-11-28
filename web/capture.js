// Phone page (iPhone Safari, Android Chrome): take a photo of an invoice or receipt and send it, locked with the key from
// the QR code, to the computer that showed the code. This page never reads the photo; the computer does, on its device.
import { cloudMode } from "./cloud-store.js";
import { relayFromHash, shrinkPhoto, sendPhoto } from "./capture/relay.js";
import { icon, logo } from "./icons.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const box = document.getElementById("box");
const head = `${cloudMode === "mock" ? `<p class="sample">${icon("flask")}<span>Sample page for testing: nothing leaves this browser.</span></p>` : ""}
  <div class="head"><div><div class="brand">${logo(28)}<span>Quiet Proof</span></div><div class="sub">Send a photo to your computer</div></div></div>`;
const privacy = `<p class="method">Before it leaves this phone, the photo is made smaller, its hidden details (such as location) are removed, and it is
  locked with a key that came in the QR code. The server only passes on scrambled data; your computer unlocks it, deletes it from the
  server and reads it on that computer. This page does not read the photo and needs no account.</p>`;

let relay = null, photo = null, sent = 0;

async function start() {
  relay = await relayFromHash(location.hash);
  // The key stays in memory only: remove it from the address bar and the browser history.
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  render();
}

function render(msg = "") {
  if (!relay) {
    box.innerHTML = `${head}<h1>Scan the code first</h1><p class="who">Open Quiet Proof on your computer, choose <b>Take a photo with your phone…</b>
      and scan the code it shows with this phone's camera.</p>${privacy}`;
    return;
  }
  box.innerHTML = `${head}<h1>${photo ? "Send this photo?" : sent ? "Take another photo" : "Take a photo"}</h1>
    <p class="who">Invoices, receipts or a page of a bank statement. Lay it flat in good light.</p>
    ${photo ? `<figure class="cap-preview"><img id="prev" alt="The photo you took"><figcaption>${esc(Math.round(photo.size / 1024))} KB after making it smaller</figcaption></figure>
      <div class="cap-row"><button class="send" id="send">${icon("lock")} Send to my computer</button>
        <button class="send alt" id="retake">Take it again</button></div>`
      : `<div class="cap-pick">
        <label class="main">${icon("camera")}<span>Take a photo</span><input type="file" accept="image/*" capture="environment" class="sr-only" id="cam"></label>
        <label class="alt">${icon("upload")}<span>Choose from my photos</span><input type="file" accept="image/*" class="sr-only" id="lib"></label></div>`}
    <p class="st ${msg.startsWith("ok:") ? "ok" : msg ? "warn" : ""}" id="msg" role="status" ${msg ? "" : "hidden"}>${msg ? `${icon(msg.startsWith("ok:") ? "checkCircle" : "warning")}<span>${esc(msg.replace(/^(ok|warn):/, ""))}</span>` : ""}</p>
    ${privacy}`;
  if (photo) {
    const img = document.getElementById("prev"), url = URL.createObjectURL(photo);
    img.onload = () => URL.revokeObjectURL(url); img.src = url;
    document.getElementById("retake").onclick = () => { photo = null; render(); };
    document.getElementById("send").onclick = send;
  } else {
    for (const id of ["cam", "lib"]) document.getElementById(id).onchange = (e) => pick(e.target.files[0]);
  }
}

async function pick(file) {
  if (!file) return;
  try { photo = await shrinkPhoto(file); render(); }
  catch (e) { render(`warn:${e.message && /large/.test(e.message) ? e.message : "This file could not be opened as a photo. Try another one."}`); }
}

async function send() {
  const btn = document.getElementById("send");
  btn.disabled = true; btn.innerHTML = `${icon("hourglass")} Sending…`;
  try {
    await sendPhoto(relay, photo);
    photo = null; sent++;
    render(`ok:Sent, locked. Only your computer can open it. ${sent === 1 ? "" : `${sent} photos sent so far.`}`);
  } catch (e) {
    btn.disabled = false; btn.innerHTML = `${icon("lock")} Send to my computer`;
    const m = document.getElementById("msg");
    m.hidden = false; m.className = "st warn";
    m.innerHTML = `${icon("warning")}<span>${esc(/offline/i.test(e.message || "") ? e.message : "Could not send. The code may have expired (15 minutes): open a new one on your computer and scan it again.")}</span>`;
  }
}

await start();

// Hooks for the automated smoke check (fictional sample photo only).
if (cloudMode === "mock") {
  const { newRelay, openRelay } = await import("./capture/relay.js");
  const samplePhoto = () => {
    const c = document.createElement("canvas"); c.width = 1200; c.height = 1600;
    const g = c.getContext("2d"); g.fillStyle = "#f4f1ea"; g.fillRect(0, 0, 1200, 1600); g.fillStyle = "#222"; g.font = "56px sans-serif";
    ["RECEIPT (fictional)", "Paper & Pixel Supply", "2026-02-03", "Total $64.50"].forEach((t, i) => g.fillText(t, 90, 200 + i * 90));
    return new Promise((r) => c.toBlob((b) => r(new File([b], "IMG_0001.png", { type: "image/png" })), "image/png"));
  };
  window.__smokeScreens = [
    { name: "ready", show: async () => { const r = await newRelay(new URL(".", location.href).href); await openRelay(r.id); location.hash = r.link.split("#")[1]; await start(); } },
    { name: "preview", show: async () => { await pick(await samplePhoto()); if (!photo) throw new Error("sample photo not prepared"); } },
    { name: "sent", show: async () => { await send(); if (sent !== 1) throw new Error("sample photo not sent"); } },
  ];
}
window.__smokeReady = true;
