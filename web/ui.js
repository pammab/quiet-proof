// Small UI helpers shared by every view.
import { icon } from "./icons.js";
import { t, th, locale } from "./i18n/i18n.js";
export { icon };

/** Escape text for HTML. */
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Create an element from an HTML string (first element). */
export function el(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/**
 * Where a task ran. source: "ON_DEVICE" | "IN_CLOUD" | anything else (not run).
 * kind: "plan" (cloud call with data the user approved) | "draft" (short text, no private documents) | other.
 * Returns badge HTML.
 */
export function badge(source, kind = "plan") {
  if (source === "IN_CLOUD" && kind === "draft") return `<span class="badge cloud" title="${esc(t("A short writing request with no documents went to the cloud"))}">${icon("cloud")}${esc(t("Cloud (no documents)"))}</span>`;
  if (source === "IN_CLOUD") return `<span class="badge cloud" title="${esc(t("Sent to the cloud after you approved the exact data"))}">${icon("cloud")}${esc(t("Cloud (approved)"))}</span>`;
  if (source === "ON_DEVICE") return `<span class="badge device" title="${esc(t("Processed on this device; nothing was sent"))}">${icon("lock")}${esc(t("On your device"))}</span>`;
  return `<span class="badge none">${esc(t("Not run yet"))}</span>`;
}

/** Card shown instead of a figure when deposits are in several currencies and a conversion rate is missing. */
export function ratesCard(title, claims, id = "") {
  const list = (claims?.currencies || []).join(", ");
  return `<div class="card wide"${id ? ` id="${id}"` : ""}><h2>${icon("info")} ${esc(title)}</h2>
    <p class="state-msg warn">${icon("info")}<span>${list ? th("Your deposits are in several currencies ({list}). To see this card, add a conversion rate for each currency under “Currencies” on the Passport page.", { list }) : th("Your deposits are in several currencies. To see this card, add a conversion rate for each currency under “Currencies” on the Passport page.")}</span></p></div>`;
}

/** Money for display: whole amounts without cents ($2,400), others with cents ($64.50). Never rounds away cents. */
export function money(n, cur = "USD") {
  const cents = Math.round(n * 100) % 100 !== 0;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: cur, minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 }).format(n);
  } catch { return `${n.toFixed(cents ? 2 : 0)} ${cur}`; }
}

export const timeOf = (iso) => new Date(iso).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** "On your device" chip with a custom label (e.g. work done by code, no AI). */
export const deviceBadge = (label, title = "Processed on this device; nothing was sent") =>
  `<span class="badge device" title="${esc(title)}">${icon("lock")}${esc(label)}</span>`;

/**
 * A status mark: coloured round icon. tone: "ok" | "warn" | "bad" | "wait" | "pause" | "info".
 * Shape differs per tone (check, triangle, exclamation…), so colour is never the only signal.
 */
const TONE_ICON = { ok: "check", warn: "warning", bad: "error", wait: "hourglass", pause: "pause", info: "info", none: "info" };
export const mark = (tone, label = "") =>
  `<span class="mark mark-${tone}"${label ? ` title="${esc(label)}"` : ""} aria-hidden="true">${icon(TONE_ICON[tone] || "info")}</span>`;

/** Snackbar (short confirmation at the bottom of the screen, read by screen readers). */
let snackTimer = null;
export function snackbar(text) {
  // The guided demo (?tour=1) drops distracting notes and shortens the others (tour.js sets the hook).
  const ms = globalThis.__qpTourSnack ? globalThis.__qpTourSnack(text) : 3200;
  if (!ms) return;
  let bar = document.getElementById("snackbar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "snackbar"; bar.className = "snackbar"; bar.setAttribute("role", "status"); bar.setAttribute("aria-live", "polite");
    document.body.append(bar);
  }
  bar.textContent = text;
  bar.classList.add("show");
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => bar.classList.remove("show"), ms);
}
