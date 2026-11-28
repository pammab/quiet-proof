// "Send to my accountant" (Extras tab): a .zip prepared on this device — income and expense tables added up by code,
// the tax estimate sheet, a readable summary and the original receipts/invoices the person ticks. Nothing is uploaded:
// the person downloads the file and sends it themselves.
import { esc, icon, badge, money, snackbar } from "../ui.js";
import { buildPack } from "../engine/accountant.js";
import { makeZip, uniqueNames } from "../lib/zip.js";
import { getSettings } from "../settings.js";
import { logEvent } from "../privacy-log.js";
import { t as tr, th, currentLang, monthName } from "../i18n/i18n.js";
const ym = (m) => (currentLang() === "en" ? m : monthName(m)); // "2026-03" in English, as before

// The files of the pack (their names and contents stay as they are) and what each one is, said on screen.
const TABLES = () => [
  ["income-by-month.csv", tr("Income by month, with how each deposit was checked")],
  ["income-deposits.csv", tr("Every deposit counted (date, payer as written, amount, evidence)")],
  ["expenses-by-category.csv", tr("Expenses by month and category (from the receipts you tick)")],
  ["expenses-receipts.csv", tr("Every receipt you tick, with its category")],
  ["tax-estimate.csv", tr("A quarterly tax estimate in US dollars (the Money area's formula, over all months in the pack)")],
  ["summary.html", tr("A one-page summary your accountant can open in a browser")],
];

export function mountAccountant(slot, ctx, { docs = [], payments = [], months = [], today }) {
  const originals = docs.filter((d) => ["receipt", "invoice"].includes(d.kind) && ["green", "yellow"].includes(d.status) && d.data && d.blob)
    .sort((a, b) => (String(a.data.date) < String(b.data.date) ? -1 : 1));
  const picked = new Set(originals.filter((d) => d.kind === "receipt").map((d) => d.id)); // receipts ticked by default
  let withName = true;

  const folder = (d) => (d.kind === "receipt" ? "receipts" : "invoices");
  // The final path of every file, worked out once (cleaned, unique ignoring case): the review list, the receipts table
  // and the ZIP all use these same names.
  const plan = () => {
    const ticked = originals.filter((d) => picked.has(d.id));
    const names = uniqueNames([...TABLES().map(([n]) => n), ...ticked.map((d) => `${folder(d)}/${d.name}`)]);
    const path = new Map(ticked.map((d, i) => [d.id, names[TABLES().length + i]]));
    return { names, ticked, path };
  };
  const pack = (pl = plan()) => buildPack({
    payments, months, today, incomeTaxRate: (getSettings().money || {}).incomeTaxRate ?? 0.1,
    receipts: pl.ticked.filter((d) => d.kind === "receipt").map((d) => ({ ...d, path: pl.path.get(d.id) })),
    files: pl.ticked.map((d) => pl.path.get(d.id)), name: withName ? ctx.profile?.name || "" : "",
  });
  const contents = () => plan().names;

  const paint = () => {
    if (!months.length) {
      slot.innerHTML = `<div class="card wide" id="ac-card"><h2>${icon("doc")} ${th("Send to my accountant")} ${badge("ON_DEVICE")}</h2>
        <p class="small muted">${th("Add bank statements on the Passport page first: the pack is built from your checked income.")}</p></div>`;
      return;
    }
    const pl = plan(), t = pack(pl).totals; // pl: the final names, shown next to each ticked file
    const row = (d) => `<li><label><input type="checkbox" data-ac="${esc(d.id)}" ${picked.has(d.id) ? "checked" : ""}>
      <span><b>${esc(d.kind === "receipt" ? d.data.merchant || d.name : d.data.number ? tr("Invoice {number}", { number: d.data.number }) : tr("Invoice"))}</b> · ${esc(d.data.date || "")} · ${esc(money(d.data.total || 0, d.data.currency || "USD"))}
      <span class="small muted">${esc(pl.path.get(d.id) || d.name)}</span></span></label></li>`;
    const rec = originals.filter((d) => d.kind === "receipt"), inv = originals.filter((d) => d.kind === "invoice");
    slot.innerHTML = `<div class="card wide" id="ac-card">
      <h2>${icon("doc")} ${th("Send to my accountant")} ${badge("ON_DEVICE")}</h2>
      <p>${months.length === 1 ? th("A folder (.zip) for your accountant, prepared on this device from 1 month with bank statements ({from} to {to}).", { from: ym(months[0]), to: ym(months.at(-1)) })
        : th("A folder (.zip) for your accountant, prepared on this device from {n} months with bank statements ({from} to {to}).", { n: months.length, from: ym(months[0]), to: ym(months.at(-1)) })}
        ${th("Every total is added up by code. **Nothing is uploaded**: you download the file and send it yourself.")}</p>
      <h3 class="sub">${th("Tables")}</h3>
      <ul class="ac-tables small">${TABLES().map(([n, d]) => `<li><code>${esc(n)}</code> ${esc(d)}</li>`).join("")}</ul>
      <p class="small">${th("Average monthly income counted (US dollars, all months in the pack): **{avg}** · receipts ticked: **{receipts}** · estimated tax each quarter: **{quarter}**", { avg: money(t.avg, "USD"), receipts: t.receipts, quarter: money(t.est.quarter, "USD") })}
        <span class="muted">${th("(can differ from the estimate above, which uses your last 3 months and the costs you typed)")}</span></p>
      <h3 class="sub">${th("Original files to include")}</h3>
      ${originals.length ? `<div class="btn-row"><button class="btn ghost small-btn" type="button" id="ac-all">${th("Tick all")}</button><button class="btn ghost small-btn" type="button" id="ac-none">${th("Untick all")}</button></div>
        ${rec.length ? `<fieldset class="ac-files"><legend>${th("Receipts ({n})", { n: rec.length })}</legend><ul>${rec.map(row).join("")}</ul></fieldset>` : ""}
        ${inv.length ? `<fieldset class="ac-files"><legend>${th("Invoices you sent ({n})", { n: inv.length })}</legend><ul>${inv.map(row).join("")}</ul></fieldset>` : ""}`
        : `<p class="small muted">${th("No receipts or invoices read yet. Add them on the Passport page to include the originals.")}</p>`}
      <label class="st-switch"><input type="checkbox" class="switch" role="switch" id="ac-name" ${withName ? "checked" : ""}> ${th("Put my name ({name}) on the summary", { name: ctx.profile?.name || "" })}</label>
      <details class="small" id="ac-review"><summary>${th("Exactly what will be in the file ({n} files)", { n: contents().length })}</summary><ul class="ac-list">${contents().map((n) => `<li><code>${esc(n)}</code></li>`).join("")}</ul></details>
      <p class="state-msg warn small">${icon("info")}<span>${th("The pack contains client names, amounts and your original documents. Check it before you send it, and send it only to your accountant.")}</span></p>
      <div class="btn-row"><button class="btn" id="ac-download" type="button">${icon("download")}${th("Download the pack (.zip)")}</button></div>
      <p class="small muted" id="ac-done" aria-live="polite"></p>
    </div>`;
  };

  slot.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.ac) { if (t.checked) picked.add(t.dataset.ac); else picked.delete(t.dataset.ac); }
    else if (t.id === "ac-name") withName = t.checked;
    else return;
    const focus = t.dataset.ac ? `[data-ac="${CSS.escape(t.dataset.ac)}"]` : "#ac-name";
    const open = slot.querySelector("#ac-review")?.open;
    paint();
    if (open) slot.querySelector("#ac-review").open = true;
    slot.querySelector(focus)?.focus();
  });
  slot.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "ac-all" || b.id === "ac-none") {
      for (const d of originals) (b.id === "ac-all" ? picked.add(d.id) : picked.delete(d.id));
      paint(); slot.querySelector(`#${b.id}`)?.focus(); return;
    }
    if (b.id !== "ac-download") return;
    b.disabled = true;
    try {
      const pl = plan(), p = pack(pl);
      const files = [...p.files.map((f) => ({ name: f.name, data: f.text }))];
      for (const d of pl.ticked) files.push({ name: pl.path.get(d.id), data: new Uint8Array(await d.blob.arrayBuffer()) });
      const zip = makeZip(files);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([zip], { type: "application/zip" }));
      a.download = `accountant-pack-${today}.zip`;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      if (ctx.aiMode === "mock") window.__lastAccountantZip = zip; // the automated check only (test mode); never kept otherwise
      logEvent(`Prepared an accountant pack on this device (${files.length} files); nothing was uploaded`, "device");
      slot.querySelector("#ac-done").textContent = tr("Saved {file} ({n} files) to your downloads. Nothing was uploaded.", { file: `accountant-pack-${today}.zip`, n: files.length });
      snackbar(tr("Accountant pack downloaded"));
    } catch {
      slot.querySelector("#ac-done").textContent = tr("The pack could not be made on this device. Try again with fewer files.");
    } finally { b.disabled = false; }
  });
  paint();
}
