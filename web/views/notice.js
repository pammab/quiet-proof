// Compact notices after an action: one short line (e.g. "30 files skipped (already added)") with a small "Details"
// disclosure listing each item, and a close button. Used instead of one big coloured block per skipped file.
import { esc, icon } from "../ui.js";
import { t, th } from "../i18n/i18n.js";

/**
 * items: [{ name, why }] (why already in the current language). dupWhy: the reason that means "already added", summed up
 * in the line itself. Returns "" when there is nothing to say.
 */
export function skippedNotice(items, { dupWhy = null } = {}) {
  if (!items?.length) return "";
  const n = items.length, allDup = dupWhy && items.every((s) => s.why === dupWhy);
  const line = allDup
    ? (n === 1 ? th("1 file skipped (already added)") : th("{n} files skipped (already added)", { n }))
    : (n === 1 ? th("1 file skipped") : th("{n} files skipped", { n }));
  return compactNotice(line, items.map((s) => `<li><b>${esc(s.name)}</b>: ${esc(s.why)}</li>`), { tone: allDup ? "info" : "warn" });
}

/** One compact line with an optional "Details" list (items: HTML strings) and a close button. */
export function compactNotice(lineHTML, items = [], { tone = "info" } = {}) {
  return `<div class="notice ${tone}" role="status">
    <span class="notice-ic">${icon(tone === "warn" ? "warning" : "info")}</span>
    <div class="notice-body"><span class="notice-line">${lineHTML}</span>
      ${items.length ? `<details class="notice-more"><summary>${th("Details")}</summary><ul>${items.join("")}</ul></details>` : ""}</div>
    <button class="icon-btn notice-x" type="button" data-notice-close aria-label="${esc(t("Close"))}">${icon("close")}</button>
  </div>`;
}

// One listener for every notice's close button.
if (typeof document !== "undefined") document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-notice-close]");
  if (b) b.closest(".notice")?.remove();
});
