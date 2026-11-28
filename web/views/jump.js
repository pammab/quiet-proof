// "Jump to" menu for long pages (Passport, Work overview, Money): a native select under the view lead that lists every
// visible card by its heading, in page order. Choosing one scrolls the card into view, moves focus to its heading and
// resets the select. The list is built from the page itself and rebuilt when cards appear, disappear or are repainted
// (the passport cards appear after documents are read), so it always follows the page and its language.
import { t } from "../i18n/i18n.js";
import { esc } from "../ui.js";

const CARD = '.card, [id$="-card"]';
let observer = null, timer = null;

/** Stop watching the page (another route is shown). */
export function stopJump() {
  observer?.disconnect(); observer = null;
  clearTimeout(timer); timer = null;
}

// A heading's text without its icons, badges or buttons.
function label(h) {
  const c = h.cloneNode(true);
  c.querySelectorAll("svg, .badge, .chip, .mark, button, .sr-only").forEach((n) => n.remove());
  return c.textContent.replace(/\s+/g, " ").trim();
}

/** The visible cards of `view` with a heading, in page order: [{ card, h, text }]. */
export function sections(view) {
  const out = [], seen = new Set();
  for (const h of view.querySelectorAll("h2")) {
    const card = h.closest(CARD);
    if (!card || !view.contains(card) || seen.has(card)) continue;
    seen.add(card); // the first heading of a card names it
    if (card.closest("[hidden]") || !card.getClientRects().length) continue;
    const text = label(h);
    if (text) out.push({ card, h, text });
  }
  return out;
}

/** Put the menu right before `view` (under the lead) and keep it in step with the page. */
export function mountJump(view) {
  stopJump();
  if (!view) return;
  const wrap = document.createElement("div");
  wrap.className = "jump"; wrap.id = "jump"; wrap.hidden = true;
  wrap.innerHTML = `<label class="jump-field" for="jump-sel"><span class="jump-label">${esc(t("Jump to"))}</span>
    <select id="jump-sel"><option value="">${esc(t("Choose a section"))}</option></select></label>`;
  view.before(wrap);
  const sel = wrap.querySelector("select");
  let sig = null;
  const build = () => {
    if (!wrap.isConnected || !view.isConnected) return stopJump();
    const list = sections(view);
    const next = list.map((x) => x.text).join("\n");
    wrap.hidden = list.length < 2; // one card needs no menu
    if (next === sig) return; // same sections: leave the select alone (an open list stays open)
    sig = next;
    sel.length = 1;
    list.forEach((x, i) => sel.add(new Option(x.text, String(i))));
  };
  sel.addEventListener("change", () => {
    const v = sel.value, text = sel.selectedOptions[0]?.text;
    sel.value = ""; // back to "Choose a section"
    if (v === "") return;
    const now = sections(view); // the page may have changed since the list was built: the same heading wins
    const x = now[Number(v)]?.text === text ? now[Number(v)] : now.find((s) => s.text === text);
    if (!x) return build();
    if (!x.h.hasAttribute("tabindex")) x.h.setAttribute("tabindex", "-1");
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    x.card.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    x.h.focus({ preventScroll: true });
  });
  observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(build, 200); });
  observer.observe(view, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "style", "open"] });
  build();
}
