// Work → Documents: add statements, invoices and receipts, find any of them, and see the checks and the payments.
// The documents and the checks live at app level (views/documents.js startDocs, views/checks.js startChecks), so they keep
// being read and checked whichever page is open; this page only shows them.
import { mount as mountDocs } from "./documents.js";
import { mount as mountChecks } from "./checks.js";
import { aiCard } from "./passport.js";

export const title = "Documents";
export const lead = "Your bank statements, invoices and receipts, read on this device. Find any document, and see how each payment is backed.";

/** Called by the app when the on-device model state changes (no full re-render). */
export function onDevice(root, ctx) {
  const card = root.querySelector("#ai-cta");
  if (!card) return;
  card.innerHTML = aiCard(ctx.device);
  card.hidden = !card.innerHTML.trim();
}

export function render(root, ctx) {
  root.innerHTML = `<div class="grid">
    <div class="card wide" id="ai-cta" aria-live="polite" hidden></div>
    <div class="wide-slot" id="docs-slot"></div>
    <div class="wide-slot" id="checks-slot"></div>
  </div>`;
  root._docs = mountDocs(root.querySelector("#docs-slot"), ctx);
  root._checks = mountChecks(root.querySelector("#checks-slot"), ctx);
  onDevice(root, ctx);
}
