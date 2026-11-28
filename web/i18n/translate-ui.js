// "Translate on this device": a small text button next to English text that came from AI or from outside the app.
// Display only: the English stays in data-xl-en and stored data is never changed. Never blocks and never shows an error:
// when translation fails the English stays, with a short note.
//
//   <li data-xl>${xlText(answer, "p")} ${xlBar()}</li>
//
// Every [data-xl-text] inside the nearest [data-xl] box is translated together. A <textarea> may hold text after the
// translated part that is not translated (data-xl-tail, e.g. figures written by code); it is not touched once the person
// has edited it.
import { esc } from "../ui.js";
import { icon } from "../icons.js";
import { t as tr, th, currentLang } from "./i18n.js";
import { canTranslate, translateText, mayTranslate } from "./translate.js";

const known = new Map(); // language → canTranslate() result, asked once per language
const asking = new Set();
const htmlLang = (l) => (l === "zh" ? "zh-Hans" : l);

function ask(lang) {
  if (asking.has(lang)) return;
  asking.add(lang);
  canTranslate().then((s) => {
    known.set(lang, s);
    asking.delete(lang);
    if (typeof document === "undefined") return;
    for (const b of document.querySelectorAll(`[data-xl-bar][data-xl-lang="${lang}"]`)) { if (s === "no") b.remove(); else b.hidden = false; }
  });
}

/** English text that may be translated on this device (plain text; escaped here). `id` lets a button point at it. */
export function xlText(text, tag = "span", cls = "", id = "") {
  const s = String(text ?? "");
  return `<${tag}${id ? ` id="${esc(id)}"` : ""}${cls ? ` class="${cls}"` : ""} data-xl-text lang="en" data-xl-en="${esc(s)}">${esc(s)}</${tag}>`;
}

/**
 * The "Translate on this device" button and its note, or "" when the UI is in English or this browser has no translator.
 * Hidden until the browser says the current language can be translated. `extra` = safe HTML shown with the button;
 * `describedBy` = the id of the text the button is about (e.g. a news title in a list of many).
 * A box may set `box._xlCheck = (translated[]) => boolean`; false keeps the English (with the usual failure note).
 */
export function xlBar({ extra = "", describedBy = "" } = {}) {
  if (!mayTranslate()) return "";
  const lang = currentLang(), s = known.get(lang);
  if (s === "no") return "";
  if (s === undefined) ask(lang);
  return `<span class="xl-bar" data-xl-bar data-xl-lang="${lang}"${s === undefined ? " hidden" : ""}>
    <button type="button" class="xl-btn" data-xl-go${describedBy ? ` aria-describedby="${esc(describedBy)}"` : ""}>${icon("globe")}${th("Translate on this device")}</button>
    <button type="button" class="xl-btn" data-xl-orig hidden>${th("Show original")}</button>
    <span class="xl-note" data-xl-note role="status"></span>${extra ? `<span class="xl-note">${extra}</span>` : ""}</span>`;
}

const texts = (box) => [...box.querySelectorAll("[data-xl-text]")].filter((el) => el.closest("[data-xl]") === box);
const shown = (el) => el.dataset.xlShown ?? el.dataset.xlEn ?? "";
const nl = (s) => String(s).replace(/\r\n?/g, "\n");
const untouched = (el) => el.tagName !== "TEXTAREA" || nl(el.value) === nl(shown(el) + (el.dataset.xlTail || ""));
function put(el, text, lang) {
  if (el.tagName === "TEXTAREA") el.value = text + (el.dataset.xlTail || ""); else el.textContent = text;
  el.lang = htmlLang(lang);
}
const say = (note, text) => { if (note.textContent !== text) note.textContent = text; }; // the live region stays; only its text changes

async function translateBox(bar) {
  const box = bar.closest("[data-xl]"), go = bar.querySelector("[data-xl-go]"), orig = bar.querySelector("[data-xl-orig]"), note = bar.querySelector("[data-xl-note]");
  if (!box || !go || bar.dataset.xlBusy) return; // busy: the button keeps focus but does nothing
  const els = texts(box), lang = currentLang();
  if (!els.length) return;
  if (!els.every(untouched)) { say(note, tr("You changed this text, so it was not translated: what you typed stays as you wrote it.")); return; }
  bar.dataset.xlBusy = "1";
  go.setAttribute("aria-disabled", "true");
  say(note, tr("Translating on this device…"));
  // Download progress is announced at most once a second or every 10 points.
  let lastAt = 0, lastPct = -100;
  const onProgress = (f) => {
    const pct = Math.round(Math.min(Math.max(f, 0), 1) * 100), now = Date.now();
    if (pct - lastPct < 10 && now - lastAt < 1000 && pct !== 100) return;
    lastAt = now; lastPct = pct;
    say(note, tr("Downloading the translator for this language on this device: {pct}%", { pct }));
  };
  const out = [];
  try {
    for (const el of els) {
      const r = await translateText(el.dataset.xlEn, { onProgress });
      if (!r.ok) break;
      out.push(r.text);
    }
  } finally { delete bar.dataset.xlBusy; go.removeAttribute("aria-disabled"); }
  if (!bar.isConnected) return;
  let fine = out.length === els.length && currentLang() === lang && els.every(untouched);
  if (fine && typeof box._xlCheck === "function") { try { fine = box._xlCheck(out) !== false; } catch { fine = false; } }
  if (!fine) { say(note, tr("Could not translate on this device; showing the original English.")); return; } // focus stays on the button
  els.forEach((el, i) => { put(el, out[i], lang); el.dataset.xlShown = out[i]; });
  const hadFocus = document.activeElement === go;
  orig.hidden = false;
  go.hidden = true;
  say(note, tr("Translated on this device (the browser's built-in translator); the original English is kept."));
  if (hadFocus || document.activeElement === document.body) orig.focus(); // the hidden button's focus moves on; elsewhere it is left alone
}

function showOriginal(bar) {
  const box = bar.closest("[data-xl]"), go = bar.querySelector("[data-xl-go]"), orig = bar.querySelector("[data-xl-orig]"), note = bar.querySelector("[data-xl-note]");
  if (!box) return;
  const els = texts(box);
  if (!els.every(untouched)) { say(note, tr("You changed this text, so it was not replaced: what you typed stays as you wrote it.")); return; }
  for (const el of els) { put(el, el.dataset.xlEn || "", "en"); delete el.dataset.xlShown; }
  say(note, "");
  go.hidden = false;
  orig.hidden = true;
  go.focus();
}

if (typeof document !== "undefined") {
  document.addEventListener("click", (e) => {
    const bar = e.target.closest?.("[data-xl-bar]");
    if (!bar) return;
    if (e.target.closest("[data-xl-go]")) translateBox(bar);
    else if (e.target.closest("[data-xl-orig]")) showOriginal(bar);
  });
}
