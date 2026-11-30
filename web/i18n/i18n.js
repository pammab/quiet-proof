// UI languages. English is the source: each English sentence is its own key, and web/i18n/<lang>.json maps it to a
// reviewed translation (static files; no AI writes UI text). Missing keys fall back to English.
//   t('Valid until {date}.', { date })      → plain text (escape it like any text)
//   th('**Bold** text {date}.', { date })    → safe HTML: the translation is escaped, vars are escaped, **x** → <b>x</b>
export const LANGS = [
  { code: "en", label: "English", locale: "en-US" },
  { code: "pt", label: "Português", locale: "pt-PT" },
  { code: "es", label: "Español", locale: "es-ES" },
  { code: "zh", label: "中文（简体）", locale: "zh-CN" },
];
const KEY = "quietproof.lang"; // one choice per browser on purpose: picking a language on a shared page also sets the app's, and back
let lang = "en", dict = {};

/** The language to use: the saved choice, else the browser's first supported language, else English. */
export function pickLang(saved, browser = []) {
  if (LANGS.some((l) => l.code === saved)) return saved;
  for (const b of browser) {
    const x = String(b || "").toLowerCase();
    if (x === "zh" || /^zh-(cn|sg|hans)/.test(x)) return "zh";
    const p = x.split("-")[0];
    if (p !== "zh" && LANGS.some((l) => l.code === p)) return p;
  }
  return "en";
}
export const currentLang = () => lang;
export const locale = () => LANGS.find((l) => l.code === lang)?.locale || "en-US";

/** Load the saved/browser language (call once at start). Never throws: English on any failure. */
export async function initLang(fetchJson = (u) => fetch(u).then((r) => (r.ok ? r.json() : {}))) {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* private window */ }
  const nav = typeof navigator !== "undefined" ? navigator.languages || [navigator.language] : [];
  await useLang(pickLang(saved, nav), fetchJson);
  return lang;
}
/**
 * The app itself (index.html) stays in English unless the person picked a language: it does not follow the browser, so
 * the app is English by default. Pages for other people (verify, confirm, request) use initLang and follow the viewer.
 */
export async function initAppLang(fetchJson) {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* private window */ }
  await useLang(pickLang(saved, []), fetchJson);
  return lang;
}
export async function useLang(code, fetchJson = (u) => fetch(u).then((r) => (r.ok ? r.json() : {}))) {
  lang = LANGS.some((l) => l.code === code) ? code : "en";
  dict = {};
  if (lang !== "en") { try { dict = (await fetchJson(new URL(`./${lang}.json`, import.meta.url).href)) || {}; } catch { dict = {}; } }
  if (typeof document !== "undefined") document.documentElement.lang = locale().split("-")[0] === "zh" ? "zh-Hans" : lang;
  return lang;
}
/** Remember a choice and reload the page in it (simplest way to repaint every view). */
export function chooseLang(code) {
  try { localStorage.setItem(KEY, code); } catch { /* private window */ }
  location.reload();
}
export function setDict(code, d) { lang = code; dict = d || {}; } // tests

const fill = (s, vars, f = (x) => String(x)) => s.replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? f(vars[k]) : m));
export function t(key, vars) { return fill(dict[key] || key, vars); }

// ---------- messages written by the checking code ----------
// The engines return each English sentence with a twin { k: "Template with {holes}", v: { … } } (or a list of twins, one
// per sentence). A value is plain (an amount already formatted by the engine, a name, a number), a nested twin (a word or
// phrase that is itself translated), or { ym: "YYYY-MM" } (a month). fillEn(twin) is the engine's English text exactly.
const LONG_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const enMonth = (ym) => `${LONG_EN[Number(String(ym).slice(5, 7)) - 1]} ${String(ym).slice(0, 4)}`;
const isTwin = (m) => (Array.isArray(m) ? m.length > 0 && m.every(isTwin) : !!m && typeof m === "object" && typeof m.k === "string");
const enVal = (x) => (x && typeof x === "object" ? ("ym" in x ? enMonth(x.ym) : fillEn(x)) : String(x));
/** The English sentence of a twin (or of a list of twins, joined by spaces). */
export function fillEn(m) { return Array.isArray(m) ? m.map(fillEn).join(" ") : fill(m.k, m.v, enVal); }
const trVal = (x) => (x && typeof x === "object" ? ("ym" in x ? monthName(x.ym) : trTwin(x)) : String(x));
const trTwin = (m) => (Array.isArray(m) ? m.map(trTwin).join(lang === "zh" ? "" : " ") : fill(dict[m.k] || m.k, m.v, trVal));
/**
 * A message written by the checking code, in the current language: the twin's translation when there is one and the
 * language is not English; otherwise the English text exactly as the code wrote it (also when there is no twin, or when
 * the twin does not match it). Plain text: escape it like any text.
 */
export function msg(text, twin) {
  // A twin that does not give back exactly the English text is ignored, so a translation never says something else.
  return lang !== "en" && isTwin(twin) && fillEn(twin) === String(text ?? "") ? trTwin(twin) : String(text ?? "");
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Marks are applied to the sentence BEFORE values are filled in, so text typed by a person (a label, a source) is never styled.
export function th(key, vars) { return fill(esc(dict[key] || key).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/__(.+?)__/g, "<i>$1</i>"), vars, esc); }
/** A plain number in the current language (3.2 → "3,2" in Portuguese). */
export const num = (n, max = 6) => new Intl.NumberFormat(locale(), { maximumFractionDigits: max }).format(n);
/**
 * "January 2026" in the current language. { capital: true } starts with a capital letter in every language that has
 * them ("Maio de 2026", "Mayo de 2026"; English is unchanged, Chinese has no case).
 */
export function monthName(ym, month = "long", { capital = false } = {}) {
  const [y, m] = String(ym).split("-").map(Number);
  if (!(y > 1900 && m >= 1 && m <= 12)) return String(ym);
  const d = new Date(Date.UTC(y, m - 1, 15));
  const cap = (s) => (capital ? s.charAt(0).toLocaleUpperCase(locale()) + s.slice(1) : s);
  // Short months: some locales give "01/2026" for {month: "short", year}; build "jan. 2026" instead (Chinese keeps 2026年1月).
  if (month === "short" && lang !== "zh") return cap(`${new Intl.DateTimeFormat(locale(), { month: "short", timeZone: "UTC" }).format(d)} ${y}`);
  return cap(d.toLocaleDateString(locale(), { month, year: "numeric", timeZone: "UTC" }));
}
/** Which of the app's own screens are translated so far (said plainly wherever the app's language is chosen). */
export const appCoverage = () => t("Translated: the whole app except the developer panel. Still in English: what you paste or type, what AI writes back, messages written by the invoice, client and time code, technical details about reading a document, news items, privacy-log lines, and what is sent to other people or to AI. AI answers and news items can be translated on this device when the browser supports it.");
/** A small language picker (select). onPick defaults to chooseLang. */
export function pickerHTML(id = "lang-pick") {
  return `<label class="lang-pick"><span class="sr-only">${th("Language")}</span><select id="${id}">${LANGS.map((l) => `<option value="${l.code}" lang="${l.code === "zh" ? "zh-Hans" : l.code}" ${l.code === lang ? "selected" : ""}>${l.label}</option>`).join("")}</select></label>`;
}
/** Put the language picker at the top of a third-party page (verify, confirm, request). Choosing reloads in that language. */
export function mountPickerBar() {
  let bar = document.getElementById("lang-bar");
  if (!bar) { document.body.insertAdjacentHTML("afterbegin", `<div class="lang-bar" id="lang-bar"></div>`); bar = document.getElementById("lang-bar"); }
  bar.innerHTML = pickerHTML("lang-pick");
  document.getElementById("lang-pick").onchange = (e) => chooseLang(e.target.value);
}
/**
 * Checks only: English sentences (3+ words) of `dict` that are still on a page whose language is the dict's. A key split
 * into several such pieces by {placeholders} counts only when ALL its pieces are on the page, so a short common end
 * ("to an invoice") found in other English text is not taken for this sentence.
 */
export function englishLeft(dict, pageText) {
  const page = String(pageText).replace(/\s+/g, " ");
  const parts = (k) => k.replace(/\*\*|__/g, "").split(/\{\w+\}/).map((x) => x.trim()).filter((x) => x.split(" ").length > 2);
  return Object.entries(dict).filter(([k, v]) => k !== v).flatMap(([k]) => { const p = parts(k); return p.length && p.every((x) => page.includes(x)) ? p : []; });
}
