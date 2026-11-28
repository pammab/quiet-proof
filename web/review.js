// Review room, accountant side: see ONLY the items the freelancer shared, view-only, with your name and the time over
// every item; mark each item "OK" or "Question"; chat with the freelancer. Everything is unlocked in this browser with the
// key from the link (after "#", never sent to a server). No download or print button; copying and printing are
// discouraged — but nobody can stop a screenshot or a phone photo, and this page says so.
import { cloudMode } from "./cloud-store.js";
import { roomFromHash, getRoom, isOpen, readItems, readNotes, addNote, roomState, NOTE_MAX } from "./room/room.js";
const wmText = () => `${who} · ${new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} · confidential`;
/** The watermark drawn into a canvas too (it stays on the picture even when the page's overlay is not visible). */
function stamp(c) {
  const g = c.getContext("2d"), t = wmText(), size = Math.max(14, Math.round(c.width / 40));
  g.save(); g.globalAlpha = 0.22; g.fillStyle = "#6b6b6b"; g.font = `600 ${size}px sans-serif`;
  for (let y = size * 3; y < c.height + size * 4; y += size * 8) for (let x = -c.width; x < c.width; x += g.measureText(t).width + size * 4) {
    g.save(); g.translate(x, y); g.rotate(-0.3); g.fillText(t, 0, 0); g.restore();
  }
  g.restore();
}
import { icon, logo } from "./icons.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const box = document.getElementById("box");
const NAME_KEY = "quietproof.reviewer";
const head = `${cloudMode === "mock" ? `<p class="sample">${icon("flask")}<span>Sample room for testing: nothing leaves this browser.</span></p>` : ""}
  <div class="head"><div><div class="brand">${logo(28)}<span>Quiet Proof</span></div><div class="sub">Review room</div></div></div>`;
const honest = `<p class="method">This room shows only what the freelancer chose to share, unlocked in your browser with the key in your link; the server
  holds only scrambled data. There is no download or print button, copying is blocked where the browser allows it, and your name and the time
  are shown over every item. Nobody can stop a screenshot or a phone photo, so please treat what you see as confidential. When the room
  closes or the freelancer ends it, the items are deleted and this link stops working. Messages here are tied to the link: anyone who has it
  can read and write them; notes marked “Freelancer” can only come from the freelancer's own device.</p>`;

let room = null, items = [], notes = [], who = "", timer = null;

/** A small CSV reader (quoted cells, doubled quotes) for the tables in the room. */
export function parseCSV(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x !== ""));
}
const strip = (s) => s.replace(/^'(?=[=+\-@])/, ""); // the pack's guard against spreadsheet formulas

function watermark() {
  const text = wmText();
  const xml = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));
  const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="80"><text x="210" y="48" text-anchor="middle" transform="rotate(-8 210 40)" font-family="sans-serif" font-size="16" font-weight="600" fill="#7a7a7a">${xml(text)}</text></svg>`;
  document.documentElement.style.setProperty("--wm", `url("data:image/svg+xml,${encodeURIComponent(tile)}")`);
}

async function start() {
  room = await roomFromHash(location.hash);
  if (!room) { box.innerHTML = `${head}<h1>This link is incomplete</h1><p class="who">Open the full link the freelancer sent you. It ends with a long code after “#”.</p>${honest}`; return; }
  let rec = null;
  try { rec = await getRoom(room.id); } catch { box.innerHTML = `${head}<h1>Could not open the room</h1><p class="who">Check your connection and try again.</p>`; return; }
  if (!isOpen(rec)) { box.innerHTML = `${head}<h1>This review room is closed</h1><p class="who">It expired or the freelancer ended it, and its items were deleted. Ask the freelancer for a new link if you still need to look.</p>${honest}`; return; }
  room.expireAt = new Date(rec.expireAt?.toDate ? rec.expireAt.toDate() : rec.expireAt);
  try { who = sessionStorage.getItem(NAME_KEY) || ""; } catch { /* private window */ }
  if (!who) return askName();
  await enter();
}

function askName(msg = "") {
  box.innerHTML = `${head}<h1>You were invited to review some documents</h1>
    <p class="who">A freelancer asked you, their accountant, to look at a few items before anything is filed. Type your name: it is shown
      over every item while you look, and the freelancer sees when you opened the room.</p>
    <form id="nf" class="rv-form" novalidate><label for="nm" class="sr-only">Your name</label>
      <input id="nm" maxlength="60" autocomplete="name" placeholder="Your name"><button class="rv-btn primary" type="submit">Open the room</button></form>
    <p class="err" id="err" role="alert">${esc(msg)}</p>${honest}`;
  document.getElementById("nm").focus();
  document.getElementById("nf").onsubmit = async (e) => {
    e.preventDefault();
    const v = document.getElementById("nm").value.trim().slice(0, 60);
    if (!v) { document.getElementById("err").textContent = "Please type your name."; return; }
    who = v; try { sessionStorage.setItem(NAME_KEY, v); } catch { /* memory only */ }
    await addNote(room.id, room.key, { type: "opened", who }).catch(() => {});
    await enter();
  };
}

async function enter() {
  watermark();
  box.innerHTML = `${head}<p>Loading the shared items…</p>`;
  try { [items, notes] = await Promise.all([readItems(room.id, room.key), readNotes(room.id, room.key)]); }
  catch { box.innerHTML = `${head}<h1>Could not open the room</h1><p class="who">Check your connection and try again.</p>`; return; }
  render();
  clearInterval(timer);
  timer = setInterval(refreshNotes, 15000);
}
async function refreshNotes() {
  try {
    // The room may have closed meanwhile: then nothing stays on screen.
    if (!isOpen(await getRoom(room.id))) { clearInterval(timer); items = []; notes = []; box.innerHTML = `${head}<h1>This review room is closed</h1><p class="who">The freelancer ended it or it expired, and its items were deleted.</p>${honest}`; return; }
    notes = await readNotes(room.id, room.key); paintNotes();
  } catch { /* offline: try again later */ }
}

function render() {
  const left = Math.max(0, Math.round((room.expireAt - Date.now()) / 3600000));
  box.innerHTML = `${head}<h1>Review room</h1>
    <p class="who">You are signed in as <b>${esc(who)}</b> (only in this browser). The room closes in about ${left} hour${left === 1 ? "" : "s"}
      (${esc(room.expireAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }))}).</p>
    ${items.length ? items.map((it, i) => `<section class="rv-item" aria-labelledby="rv-h-${i}">
      <h2 id="rv-h-${i}">${esc(it.title || it.name)}</h2>
      <div class="rv-view" tabindex="0" aria-label="${esc(it.title || it.name)} (view only)"><div class="rv-inner" id="rv-view-${i}"></div></div>
      <div class="rv-mark"><span class="rv-state" id="rv-state-${i}"></span>
        <button class="rv-btn" type="button" data-ok="${i}">${icon("check")} OK</button>
        <label class="sr-only" for="rv-q-${i}">Question about ${esc(it.title || it.name)}</label>
        <input type="text" id="rv-q-${i}" maxlength="${NOTE_MAX}" placeholder="A question about this item">
        <button class="rv-btn" type="button" data-q="${i}">Ask</button></div>
    </section>`).join("") : `<p class="st warn">${icon("info")}<span>No items could be opened with this link.</span></p>`}
    <section class="rv-item" aria-labelledby="rv-chat-h"><h2 id="rv-chat-h">${icon("mail")} Messages with the freelancer</h2>
      <ul class="rv-chat" id="rv-chat" aria-live="polite"></ul>
      <form id="cf" class="rv-form" novalidate><label class="sr-only" for="cm">Message</label>
        <textarea id="cm" rows="2" maxlength="${NOTE_MAX}" placeholder="Write to the freelancer"></textarea>
        <button class="rv-btn primary" type="submit">Send</button><button class="rv-btn" type="button" id="rf">${icon("refresh")} Check for replies</button></form>
      <p class="err" id="cerr" role="alert"></p></section>
    ${honest}`;
  items.forEach((it, i) => show(it, document.getElementById(`rv-view-${i}`)));
  paintNotes();
  box.querySelectorAll(".rv-view").forEach((v) => {
    v.addEventListener("selectstart", (e) => e.preventDefault()); v.addEventListener("contextmenu", (e) => e.preventDefault()); v.addEventListener("copy", (e) => e.preventDefault()); v.addEventListener("dragstart", (e) => e.preventDefault()); });
}

function paintNotes() {
  const st = roomState(notes);
  items.forEach((it, i) => {
    const m = st.marks.get(it.id), el = document.getElementById(`rv-state-${i}`);
    if (el) { el.className = `rv-state ${m ? m.mark : ""}`; el.textContent = m ? (m.mark === "ok" ? "Marked OK" : `Question: ${m.text}`) : "Not reviewed yet"; }
  });
  const chat = document.getElementById("rv-chat");
  if (chat) chat.innerHTML = st.chat.length ? st.chat.map((c) => `<li class="${c.from === "accountant" ? "mine" : ""}"><span class="who">${esc(c.from === "owner" ? "Freelancer" : c.who || "Someone with the link")} · ${esc((c.serverAt || c.at) ? new Date(c.serverAt || c.at).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" }) : "")}</span>${esc(c.text)}</li>`).join("") : `<li>No messages yet.</li>`;
}

async function show(it, el) {
  try {
    if (it.kind === "table") {
      const rows = parseCSV(new TextDecoder().decode(it.bytes));
      el.innerHTML = rows.length ? `<table><thead><tr>${rows[0].map((h) => `<th scope="col">${esc(strip(h))}</th>`).join("")}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${esc(strip(c))}</td>`).join("")}</tr>`).join("")}</tbody></table>` : "<p>(empty)</p>";
    } else if (it.kind === "html") {
      // The summary page is rebuilt here as plain text: its headings, paragraphs and tables only (no frame, no links,
      // no scripts, nothing that could be saved apart from this page).
      const doc = new DOMParser().parseFromString(new TextDecoder().decode(it.bytes), "text/html");
      el.innerHTML = [...doc.body.children].map((n) => {
        const tag = n.tagName.toLowerCase();
        if (tag === "h1" || tag === "h2") return `<h3 class="rv-sub">${esc(n.textContent)}</h3>`;
        if (tag === "p") return `<p class="small">${esc(n.textContent)}</p>`;
        if (tag === "table") return `<table>${[...n.querySelectorAll("tr")].map((tr) => `<tr>${[...tr.children].map((c) => `<${c.tagName === "TH" ? "th" : "td"}>${esc(c.textContent)}</${c.tagName === "TH" ? "th" : "td"}>`).join("")}</tr>`).join("")}</table>`;
        return "";
      }).join("");
    } else if (it.kind === "image") {
      const bmp = await createImageBitmap(new Blob([it.bytes], { type: it.mime }));
      const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
      c.getContext("2d").drawImage(bmp, 0, 0); stamp(c); c.setAttribute("role", "img"); c.setAttribute("aria-label", it.title || it.name);
      el.append(c);
    } else if (it.kind === "pdf") {
      const lib = await import("./vendor/pdfjs/pdf.min.mjs");
      lib.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
      const task = lib.getDocument({ data: it.bytes.slice(), isEvalSupported: false });
      try {
        const pdf = await task.promise;
        for (let p = 1; p <= Math.min(pdf.numPages, 10); p++) {
          const page = await pdf.getPage(p), vp = page.getViewport({ scale: 1.3 });
          const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
          await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
          stamp(c);
          c.setAttribute("role", "img"); c.setAttribute("aria-label", `${it.title || it.name}, page ${p}`);
          el.append(c);
        }
        if (pdf.numPages > 10) el.insertAdjacentHTML("beforeend", `<p class="small">Showing the first 10 of ${pdf.numPages} pages. Ask the freelancer for the rest.</p>`);
      } finally { task.destroy(); }
    }
  } catch { el.innerHTML = `<p class="small">This item could not be shown in this browser.</p>`; }
}

box.addEventListener("click", async (e) => {
  const ok = e.target.closest("[data-ok]"), q = e.target.closest("[data-q]");
  if (e.target.closest("#rf")) return refreshNotes();
  if (!ok && !q) return;
  const i = Number((ok || q).dataset.ok ?? (ok || q).dataset.q), it = items[i];
  const text = q ? document.getElementById(`rv-q-${i}`).value.trim() : "";
  if (q && !text) { document.getElementById(`rv-q-${i}`).focus(); return; }
  try {
    await addNote(room.id, room.key, { type: "mark", item: it.id, mark: ok ? "ok" : "question", text, who });
    notes = await readNotes(room.id, room.key); // read back: the server's order decides the latest mark
    if (q) document.getElementById(`rv-q-${i}`).value = "";
    paintNotes();
  } catch (x) { document.getElementById(`rv-state-${i}`).textContent = x?.message === "too-long" ? "That question is too long. Please shorten it." : "Could not save. Check your connection."; }
});
box.addEventListener("submit", async (e) => {
  if (e.target.id !== "cf") return;
  e.preventDefault();
  const t = document.getElementById("cm").value.trim();
  if (!t) return;
  try { notes.push(await addNote(room.id, room.key, { type: "chat", text: t, who })); document.getElementById("cm").value = ""; paintNotes(); }
  catch (x) { document.getElementById("cerr").textContent = x?.message === "too-long" ? "That message is too long. Please shorten it or send it in two parts." : "Could not send. Check your connection and try again."; }
});

await start();

// Hooks for the automated smoke check (sample data only, kept in this browser).
if (cloudMode === "mock") {
  window.__smokeScreens = [
    { name: "room", show: async () => {
      const { createRoom, packItem } = await import("./room/room.js");
      const enc = new TextEncoder();
      const c = document.createElement("canvas"); c.width = 400; c.height = 160; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 400, 160); g.fillStyle = "#222"; g.font = "20px sans-serif"; g.fillText("RECEIPT (fictional) $54.99", 20, 80);
      const png = new Uint8Array(await (await new Promise((r) => c.toBlob(r, "image/png"))).arrayBuffer());
      const r = await createRoom([
        { header: { kind: "table", title: "Income by month", name: "income-by-month.csv", id: "t1" }, bytes: enc.encode("Month,Currency,Income counted\r\n2026-05,USD,3000.00\r\n2026-06,USD,'=2+2\r\n") },
        { header: { kind: "image", mime: "image/png", title: "Receipt · Adobe (fictional)", name: "r.png", id: "i1" }, bytes: png },
      ], { hours: 24 });
      try { sessionStorage.setItem(NAME_KEY, "Maria Costa (fictional)"); } catch { /* ignore */ }
      location.hash = `r=${r.id}&k=${r.keyText}`;
      await start();
      for (let i = 0; i < 30 && !box.querySelector(".rv-view canvas"); i++) await new Promise((res) => setTimeout(res, 100));
      if (!/Income by month/.test(box.textContent) || !box.querySelector(".rv-view canvas")) throw new Error("room check: the items are not shown");
      if (/=2\+2/.test(box.querySelector(".rv-inner table").textContent) === false) throw new Error("room check: the table cell was changed");
      if (box.querySelector("a[download], button#print")) throw new Error("room check: a download or print control is shown");
    } },
    { name: "room-marked", show: async () => {
      document.querySelector('[data-ok="0"]').click();
      document.getElementById("rv-q-1").value = "Is this a business expense?"; document.querySelector('[data-q="1"]').click();
      document.getElementById("cm").value = "Thanks, I will look at the rest tomorrow."; document.querySelector("#cf button[type=submit]").click();
      await new Promise((r) => setTimeout(r, 400));
      if (!/Marked OK/.test(document.getElementById("rv-state-0").textContent) || !/Question: Is this a business expense\?/.test(document.getElementById("rv-state-1").textContent)) throw new Error("room check: marks not shown");
      const again = await readNotes(room.id, room.key);
      if (again.filter((n) => n.type === "mark").length !== 2 || !again.some((n) => n.type === "chat")) throw new Error("room check: notes not stored");
      const { cloud } = await import("./cloud-store.js");
      const raw = JSON.stringify(await cloud.listOpen(`reviewRooms/${room.id}/notes`)) + JSON.stringify(await cloud.listOpen(`reviewRooms/${room.id}/items`));
      if (/business expense|Income by month|Maria|RECEIPT/.test(raw)) throw new Error("room check: readable text on the server");
    } },
    { name: "room-closed", show: async () => {
      const { closeRoom } = await import("./room/room.js");
      await closeRoom(room.id);
      await start();
      if (!/This review room is closed/.test(box.textContent)) throw new Error("room check: a closed room still opens");
    } },
  ];
}
window.__smokeReady = true;
