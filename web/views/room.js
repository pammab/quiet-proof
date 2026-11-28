// "Invite your accountant to a review room" (Extras): pick items, check them, see exactly what goes to the server, then
// share a link with your OWN accountant. The room page (review.html) shows only those items, view-only, for the time you
// choose; you see their marks and messages here, answer, and can close the room at any time (everything is deleted).
import { esc, icon, badge, snackbar } from "../ui.js";
import { buildPack } from "../engine/accountant.js";
import { createRoom, addItems, closeRoom, readNotes, addNote, roomState, keyFromText, roomLink, getRoom, isOpen, packItem, DURATIONS, MAX_ITEM_BYTES, NOTE_MAX } from "../room/room.js";
import { getSettings, setSetting } from "../settings.js";
import { logEvent } from "../privacy-log.js";
import { qrSvg } from "../lib/qr.js";
import { t as tr, th, locale, currentLang, monthName } from "../i18n/i18n.js";

const TABLE_ITEMS = [
  ["income-by-month.csv", "Income by month", "table"],
  ["expenses-by-category.csv", "Expenses by category", "table"],
  ["tax-estimate.csv", "Tax estimate", "table"],
  ["summary.html", "Summary", "html"],
];
// The titles above go into the locked items (the accountant sees them) and stay as they are; on screen, each table is named
// in the app's language.
const tableLabel = (n) => ({ "income-by-month.csv": tr("Income by month"), "expenses-by-category.csv": tr("Expenses by category"), "tax-estimate.csv": tr("Tax estimate"), "summary.html": tr("Summary") })[n];
// On screen only: the room's durations and "2026-03" months in the app's language (English shows them as before).
const durationLabel = (d) => ({ 24: tr("24 hours"), 72: tr("3 days"), 168: tr("7 days") })[d.hours] || d.label;
const ym = (m) => (currentLang() === "en" ? m : monthName(m));
const withLinks = (html, links) => html.replace(/\{(\w+)\}/g, (m, k) => (k in links ? links[k] : m));
const kindOf = (d) => (d.type === "pdf" ? "pdf" : "image");
const rooms = () => (getSettings().reviewRooms || []).filter((r) => r && r.id && r.keyText);
// whenEn: in the email to the accountant (English, like the room itself); when: on screen.
const whenEn = (iso) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
const when = (iso) => new Date(iso).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });

/** Months between the first and last covered month that have no statements (code pre-check). */
export function missingMonths(months) {
  if (months.length < 2) return [];
  const out = [], have = new Set(months);
  let [y, m] = months[0].split("-").map(Number);
  const [ly, lm] = months.at(-1).split("-").map(Number);
  while (y < ly || (y === ly && m < lm)) { m++; if (m > 12) { m = 1; y++; } const k = `${y}-${String(m).padStart(2, "0")}`; if (!have.has(k)) out.push(k); }
  return out;
}

export function mountRoom(slot, ctx, { docs = [], payments = [], months = [], today }) {
  const originals = docs.filter((d) => ["receipt", "invoice"].includes(d.kind) && d.data && d.blob && ["image", "pdf"].includes(d.type))
    .sort((a, b) => (String(a.data.date) < String(b.data.date) ? -1 : 1));
  const pickedTables = new Set(["income-by-month.csv", "tax-estimate.csv", "summary.html"]);
  const pickedFiles = new Set();
  let hours = 72, label = "", created = null, busy = false, msg = "";

  const tooBig = (d) => (d.size || d.blob?.size || 0) > MAX_ITEM_BYTES;
  const precheck = () => {
    const out = [];
    const gap = missingMonths(months);
    if (gap.length) out.push(tr("No bank statement for {months}: your accountant will see a gap.", { months: gap.map(ym).join(", ") }));
    const unread = originals.filter((d) => pickedFiles.has(d.id) && d.status === "red");
    if (unread.length) out.push(unread.length === 1 ? tr("1 picked file was not read well: check it before sharing.") : tr("{n} picked files were not read well: check them before sharing.", { n: unread.length }));
    if (!pickedTables.size && !pickedFiles.size) out.push(tr("Pick at least one item."));
    return out;
  };

  const paint = () => {
    const list = rooms();
    slot.innerHTML = `<div class="card wide" id="rr-card">
      <h2>${icon("person")} ${th("Invite your accountant to a review room")} ${badge("ON_DEVICE")}</h2>
      <p class="small">${withLinks(th("{link} — a look at what could come next; today you invite your own."), { link: `<a href="#marketplace" id="rr-market">${icon("search")} ${th("Find a verified accountant (preview)")}</a>` })}</p>
      <p>${th("Before you file anything, your own accountant can look at the items you pick, for a time you choose, and mark each one “OK” or ask a question.")}
        ${th("Each item is **locked on this device**; the server only keeps scrambled data, and the key travels in the link you send.")}</p>
      ${months.length ? `
      <fieldset class="ac-files"><legend>${th("Tables (made by code from your checked documents)")}</legend><ul>
        ${TABLE_ITEMS.map(([n]) => `<li><label><input type="checkbox" data-rt="${n}" ${pickedTables.has(n) ? "checked" : ""}> <span>${esc(tableLabel(n))}</span></label></li>`).join("")}</ul></fieldset>
      ${originals.length ? `<fieldset class="ac-files"><legend>${th("Original files")}</legend><ul>${originals.map((d) => `<li><label><input type="checkbox" data-rf="${esc(d.id)}" ${pickedFiles.has(d.id) ? "checked" : ""} ${tooBig(d) ? "disabled" : ""}>
          <span>${esc(d.kind === "receipt" ? d.data.merchant || d.name : d.data.number ? tr("Invoice {number}", { number: d.data.number }) : `${tr("Invoice")} `)} · ${esc(d.data.date || "")} <span class="small muted">${esc(d.name)}${tooBig(d) ? ` ${th("— too large for the room (send it in the accountant pack)")}` : ""}</span></span></label></li>`).join("")}</ul></fieldset>` : ""}
      <div class="st-form">
        <label>${th("Who is it for?")} <span class="small muted">${th("(only you see this, to tell rooms apart)")}</span><input id="rr-label" maxlength="40" value="${esc(label)}" placeholder="${esc(tr("e.g. Maria, my accountant"))}"></label>
        <label>${th("Open for")} <select id="rr-hours">${DURATIONS.map((d) => `<option value="${d.hours}" ${d.hours === hours ? "selected" : ""}>${esc(durationLabel(d))}</option>`).join("")}</select></label>
      </div>
      ${precheck().length ? `<div class="state-msg warn small" id="rr-check">${icon("info")}<div><b>${th("Before you share")}</b><ul>${precheck().map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div></div>` : `<p class="state-msg ok small" id="rr-check">${icon("check")}<span>${th("Checked on this device: every month between your first and last statement is covered.")}</span></p>`}
      <div class="btn-row"><button class="btn" id="rr-create" type="button" ${busy || (!pickedTables.size && !pickedFiles.size) ? "disabled" : ""}>${icon("lock")}${th("Review what will be shared…")}</button></div>
      <p class="small" id="rr-msg" role="status">${esc(msg)}</p>
      ${created ? `<div class="rr-link" id="rr-new"><h3 class="sub">${th("Send this link to your accountant")}</h3>
        <div class="rq-link"><div class="rq-qr">${qrSvg(created.link, { ecl: "M", title: tr("QR code with the review room link") })}</div>
        <div style="flex:1 1 240px"><label class="small muted" for="rr-lnk">${th("Review room link (open until {date})", { date: when(created.expireAt) })}</label><textarea id="rr-lnk" readonly rows="3">${esc(created.link)}</textarea>
        <div class="btn-row"><button class="btn tonal small-btn" id="rr-copy" type="button">${icon("copy")}${th("Copy link")}</button>
          <a class="btn ghost small-btn" href="mailto:?subject=${encodeURIComponent("Review room")}&body=${encodeURIComponent(`Please review these items before I file:\n${created.link}\n\nThe link works until ${whenEn(created.expireAt)}.`)}">${icon("mail")}${th("Email it")}</a></div></div></div>
        <p class="small muted">${th("Anyone with this link can open the room until it closes, so send it only to your accountant.")}</p></div>` : ""}`
      : `<p class="small muted">${th("Add bank statements on the Passport page first.")}</p>`}
      <p class="small muted">${th("Your accountant sees the items view-only, with their name and the time over every page; there is no download or print button.")}
        ${th("Nobody can stop a screenshot or a phone photo, and someone determined can still save what they see with the browser's developer tools, so share only what they need.")}
        ${th("Anyone with the link can open the room and write in it; your own answers are marked as yours.")}
        ${th("If you email the link, the key goes through your email provider too.")}</p>
      ${list.length ? `<h3 class="sub">${th("Your review rooms")}</h3><div id="rr-rooms">${list.map((r) => `<div class="rr-room" data-room="${esc(r.id)}" id="rr-room-${esc(r.id)}"><p>${r.items.length === 1
        ? th("**{label}** · 1 item · until {date}", { label: r.label || tr("Review room"), date: when(r.expireAt) })
        : th("**{label}** · {n} items · until {date}", { label: r.label || tr("Review room"), n: r.items.length, date: when(r.expireAt) })}</p><div class="rr-state small muted">${th("Checking…")}</div></div>`).join("")}</div>` : ""}
    </div>`;
    for (const r of list) paintRoom(r);
  };

  async function paintRoom(r) {
    const el = slot.querySelector(`#rr-room-${CSS.escape(r.id)} .rr-state`);
    if (!el) return;
    let rec = null, notes = [];
    try { rec = await getRoom(r.id); if (isOpen(rec)) notes = await readNotes(r.id, await keyFromText(r.keyText)); } catch { el.textContent = tr("Could not check this room (offline?)."); return; }
    if (!isOpen(rec)) {
      el.innerHTML = `${th("This room is closed or expired.")} <button class="btn ghost small-btn" type="button" data-rforget="${esc(r.id)}">${th("Delete what is left and remove it from this list")}</button>`;
      return;
    }
    const st = roomState(notes);
    el.classList.remove("muted");
    // Every opening, so a second person using the link shows up.
    const who = st.opened.map((o) => `${o.who || tr("someone")} (${when(o.serverAt || o.at)})`).join(", ");
    el.innerHTML = `<p>${st.opened.length ? (st.opened.length === 1 ? th("Opened 1 time: {who}.", { who }) : th("Opened {n} times: {who}.", { n: st.opened.length, who })) : th("Not opened yet.")}</p>
      <ul class="rr-marks">${r.items.map((it) => { const m = st.marks.get(it.id); return `<li>${esc(tableLabel(it.id) || it.title)}: ${m ? (m.mark === "ok" ? `<span class="rv-state ok">${th("OK")}</span>` : `<span class="rv-state question">${th("Question")}</span> “${esc(m.text)}”`) : `<span class="muted">${th("not reviewed yet")}</span>`}</li>`; }).join("")}</ul>
      <ul class="rv-chat">${st.chat.map((c) => `<li class="${c.from === "owner" ? "mine" : ""}"><span class="who">${c.from === "owner" ? th("You") : th("{who} (with the link)", { who: c.who || tr("Someone") })} · ${esc(when(c.serverAt || c.at))}</span>${esc(c.text)}</li>`).join("")}</ul>
      <form class="rv-form" data-rchat="${esc(r.id)}"><label class="sr-only" for="rr-m-${esc(r.id)}">${r.label ? th("Message to {name}", { name: r.label }) : th("Message to your accountant")}</label>
        <textarea id="rr-m-${esc(r.id)}" rows="2" maxlength="${NOTE_MAX}" placeholder="${esc(tr("Answer your accountant"))}"></textarea>
        <button class="btn tonal small-btn" type="submit">${th("Send")}</button>
        <button class="btn ghost small-btn" type="button" data-rcheck="${esc(r.id)}">${icon("refresh")}${th("Check for replies")}</button>
        <button class="btn ghost small-btn" type="button" data-radd="${esc(r.id)}" ${pickedTables.size || pickedFiles.size ? "" : "disabled"}>${icon("add")}${th("Add the items ticked above")}</button>
        <button class="btn ghost small-btn danger" type="button" data-rclose="${esc(r.id)}">${th("Close the room now")}</button></form>`;
  }

  /** The items, packed on this device (tables by code; originals as they are). */
  async function items() {
    const p = buildPack({ payments, months, today, incomeTaxRate: (getSettings().money || {}).incomeTaxRate ?? 0.1, receipts: [], name: ctx.profile?.name || "" });
    const enc = new TextEncoder(), out = [];
    for (const [n, title, kind] of TABLE_ITEMS) if (pickedTables.has(n)) out.push({ header: { kind, title, name: n, id: n }, bytes: enc.encode(p.files.find((f) => f.name === n).text) });
    for (const d of originals.filter((x) => pickedFiles.has(x.id) && !tooBig(x))) {
      const title = d.kind === "receipt" ? `Receipt · ${d.data.merchant || d.name}` : `Invoice ${d.data.number || d.name}`;
      out.push({ header: { kind: kindOf(d), mime: d.blob.type || (d.type === "pdf" ? "application/pdf" : "image/jpeg"), title, name: d.name, id: d.id.slice(0, 40) }, bytes: new Uint8Array(await d.blob.arrayBuffer()) });
    }
    return out;
  }

  /** The privacy receipt for a room: exactly what reaches the server, and what the link gives your accountant. */
  function approve(list, addTo = null) {
    return new Promise((resolve) => {
      const d = document.createElement("dialog");
      d.className = "receipt";
      d.setAttribute("aria-labelledby", "rr-title");
      const bytes = list.reduce((n, x) => n + x.bytes.length, 0), kb = Math.round(bytes / 1024);
      const closes = when(new Date(Date.now() + hours * 3600000).toISOString());
      d.innerHTML = `<form method="dialog">
        <div class="rc-head">${icon("lock", "icon lg")}<div><h2 id="rr-title">${addTo ? th("Add to a review room") : th("Open a review room")}</h2><p class="small muted">${th("Privacy receipt · nothing has been sent yet")}</p></div></div>
        <p>${addTo
          ? (list.length === 1 ? th("**To the server** (Quiet Proof's database): 1 more item for the room “{label}”, which closes {date}, **locked on this device** (about {kb} KB of scrambled data). The server cannot read them.", { label: addTo.label || tr("Review room"), date: when(addTo.expireAt), kb })
            : th("**To the server** (Quiet Proof's database): {n} more items for the room “{label}”, which closes {date}, **locked on this device** (about {kb} KB of scrambled data). The server cannot read them.", { n: list.length, label: addTo.label || tr("Review room"), date: when(addTo.expireAt), kb }))
          : (list.length === 1 ? th("**To the server** (Quiet Proof's database): one room record with an anonymous ID, the closing time ({date}) and 1 item **locked on this device** (about {kb} KB of scrambled data). The server cannot read them.", { date: closes, kb })
            : th("**To the server** (Quiet Proof's database): one room record with an anonymous ID, the closing time ({date}) and {n} items **locked on this device** (about {kb} KB of scrambled data). The server cannot read them.", { date: closes, n: list.length, kb }))}</p>
        <p>${th("**To your accountant**, through the link you send (the key is in the link and never reaches the server):")}</p>
        ${currentLang() === "en" ? "" : `<p class="small">${th("Names as your accountant will see them (in English):")}</p>`}
        <ul class="small">${list.map((x) => `<li>${esc(x.header.title)}</li>`).join("")}</ul>
        <ul class="rc-facts small"><li>${icon("info")}<span>${th("Anyone with the link can open the room until it closes. Close it at any time here; everything is deleted.")}</span></li>
          <li>${icon("log")}<span>${th("Listed in your privacy log.")}</span></li></ul>
        <div class="btn-row rc-actions"><button class="btn ghost" value="cancel" id="rr-cancel">${th("Cancel")}</button><button class="btn" value="approve" id="rr-approve">${icon("lock")}${addTo ? th("Lock and add") : th("Lock and open the room")}</button></div>
      </form>`;
      document.body.append(d);
      d.addEventListener("close", () => { const ok = d.returnValue === "approve"; d.remove(); resolve(ok); }, { once: true });
      d.showModal(); d.querySelector("#rr-cancel").focus();
    });
  }

  slot.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.rt) (t.checked ? pickedTables.add(t.dataset.rt) : pickedTables.delete(t.dataset.rt));
    else if (t.dataset.rf) (t.checked ? pickedFiles.add(t.dataset.rf) : pickedFiles.delete(t.dataset.rf));
    else if (t.id === "rr-hours") { hours = Number(t.value); return; }
    else return;
    const sel = t.dataset.rt ? `[data-rt="${CSS.escape(t.dataset.rt)}"]` : `[data-rf="${CSS.escape(t.dataset.rf)}"]`;
    paint(); slot.querySelector(sel)?.focus();
  });
  slot.addEventListener("input", (e) => { if (e.target.id === "rr-label") label = e.target.value.slice(0, 40); });
  slot.addEventListener("submit", async (e) => {
    const f = e.target.closest("[data-rchat]"); if (!f) return;
    e.preventDefault();
    const r = rooms().find((x) => x.id === f.dataset.rchat), ta = f.querySelector("textarea");
    if (!r || !ta.value.trim()) return;
    try { await addNote(r.id, await keyFromText(r.keyText), { type: "chat", text: ta.value }, { asOwner: true }); ta.value = ""; await paintRoom(r); slot.querySelector(`#rr-m-${CSS.escape(r.id)}`)?.focus(); }
    catch (x) { snackbar(x?.message === "too-long" ? tr("That message is too long. Please shorten it.") : tr("Could not send. Check your connection.")); }
  });
  slot.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "rr-copy") { try { await navigator.clipboard.writeText(created.link); b.innerHTML = `${icon("check")}${th("Copied")}`; } catch { slot.querySelector("#rr-lnk").select(); } return; }
    if (b.dataset.rcheck) { const r = rooms().find((x) => x.id === b.dataset.rcheck); if (r) await paintRoom(r); slot.querySelector(`[data-rcheck="${CSS.escape(b.dataset.rcheck)}"]`)?.focus(); return; }
    if (b.dataset.radd) {
      const r = rooms().find((x) => x.id === b.dataset.radd); if (!r) return;
      b.disabled = true;
      try {
        const list = (await items()).filter((x) => !r.items.some((i) => i.id === x.header.id));
        if (!list.length) { snackbar(tr("Those items are already in this room.")); return; }
        if (!(await approve(list, r))) { snackbar(tr("Cancelled. Nothing was sent.")); return; }
        const sent = await addItems(r.id, r.keyText, list);
        logEvent(`Added ${list.length} locked item${list.length === 1 ? "" : "s"} to a review room`, "cloud", { room: "anonymous ID", items: sent });
        setSetting("reviewRooms", rooms().map((x) => (x.id === r.id ? { ...x, items: [...x.items, ...list.map((i) => ({ id: i.header.id, title: i.header.title }))] } : x)));
        paint(); slot.querySelector(`[data-radd="${CSS.escape(r.id)}"]`)?.focus();
      } catch (x) { snackbar(x?.message || tr("Could not add the items. Check your connection.")); }
      finally { const nb = slot.querySelector(`[data-radd="${CSS.escape(r.id)}"]`); if (nb) nb.disabled = false; }
      return;
    }
    if (b.dataset.rclose || b.dataset.rforget) {
      const id = b.dataset.rclose || b.dataset.rforget;
      // Closing, or forgetting an expired room: delete whatever is still on the server first (the expiry policy can lag).
      b.disabled = true;
      if (!(await closeRoom(id))) {
        // Keep the room (and its key) so the person can try again.
        msg = tr("Could not delete everything in the room (offline?). Nothing was removed from this list: try again.");
        paint(); slot.querySelector(`[data-rclose="${CSS.escape(id)}"], [data-rforget="${CSS.escape(id)}"]`)?.focus(); return;
      }
      logEvent("Closed a review room: its items and messages were deleted from the server", "note");
      setSetting("reviewRooms", rooms().filter((x) => x.id !== id));
      if (created?.id === id) created = null;
      msg = tr("The room is closed and everything in it was deleted.");
      paint(); slot.querySelector("#rr-create")?.focus(); return;
    }
    if (b.id !== "rr-create") return;
    busy = true; msg = ""; b.disabled = true;
    try {
      const list = await items();
      if (!list.length || !(await approve(list))) { msg = list.length ? tr("Cancelled. Nothing was sent.") : tr("Pick at least one item."); return; }
      const r = await createRoom(list, { hours });
      const link = roomLink(new URL(".", location.href).href, r.id, r.keyText);
      logEvent(`Opened a review room for your accountant (${list.length} locked item${list.length === 1 ? "" : "s"})`, "cloud", { room: "anonymous ID", closes: r.expireAt, items: r.sent });
      setSetting("reviewRooms", [...rooms(), { id: r.id, keyText: r.keyText, expireAt: r.expireAt, label: label.trim(), items: list.map((x) => ({ id: x.header.id, title: x.header.title })), createdAt: new Date().toISOString() }]);
      created = { id: r.id, link, expireAt: r.expireAt };
      msg = tr("The room is open.");
    } catch (x) { msg = x?.message || tr("Could not open the room. Check your connection and try again."); }
    finally { busy = false; paint(); (slot.querySelector("#rr-lnk") || slot.querySelector("#rr-create"))?.focus(); }
  });
  paint();
}
