// Optional translation, on this device, of English text that came from AI or from outside the app (AI answers, news
// items), with the browser's built-in Translator API. The API runs on this device: no text is sent anywhere. The app's own
// screens keep their reviewed dictionaries (i18n.js); this is only for text those dictionaries cannot cover.
//   canTranslate()      → "no" | "downloadable" | "downloading" | "available" for the current language
//   translateText(text) → { ok: true, text } or { ok: false } (never throws; the caller keeps the English)
// Mock mode (?mock=1, or useMockTranslator()) uses a clearly fake translator that adds "[pt] " etc. Tests only, like ai-mock.js.
import { currentLang } from "./i18n.js";
import { logEvent } from "../privacy-log.js";

/** A clearly fake translator: "[pt] " + the English. First use "downloads" (two progress steps), like a real model. */
export function mockTranslatorAPI() {
  const ready = new Set();
  return {
    availability: async ({ targetLanguage }) => (ready.has(targetLanguage) ? "available" : "downloadable"),
    create: async ({ targetLanguage, monitor }) => {
      if (!ready.has(targetLanguage)) {
        const m = new EventTarget();
        monitor?.(m);
        for (const loaded of [0.5, 1]) { await new Promise((r) => setTimeout(r, 60)); m.dispatchEvent(Object.assign(new Event("downloadprogress"), { loaded })); }
        ready.add(targetLanguage);
      }
      return { translate: async (s) => `[${targetLanguage}] ${s}` };
    },
  };
}

const wantMock = typeof location !== "undefined" && (() => { const p = new URLSearchParams(location.search); return p.has("mock") && p.get("mock") !== "0"; })();
let injected = wantMock ? mockTranslatorAPI() : null;
const cache = new Map(); // language → the shared create (see shared())

/** Tests: use this object in place of the browser's Translator (null = the browser's own, if any). Clears the cache. */
export function setTranslatorAPI(api) { injected = api || null; cache.clear(); }
/** Mock mode (aiMode === "mock"): the fake translator. */
export function useMockTranslator() { if (!injected) setTranslatorAPI(mockTranslatorAPI()); }
const api = () => injected || (typeof self !== "undefined" && "Translator" in self ? self.Translator : null);
/** Quick check without asking the browser anything: false when the language is English or there is no translator. */
export const mayTranslate = () => currentLang() !== "en" && !!api();

const ASK_MS = 4000, IDLE_MS = 60000;
const within = (p, ms) => new Promise((res, rej) => { const id = setTimeout(() => rej(new Error("timeout")), ms); p.then((v) => { clearTimeout(id); res(v); }, (e) => { clearTimeout(id); rej(e); }); });
/** Test hook: shorter waits. */
export function setTimeouts(ask, idle) { ASK = ask; IDLE = idle; }
let ASK = ASK_MS, IDLE = IDLE_MS;

/** Whether text can be translated into the current language on this device: "no", "downloadable", "downloading" or "available". */
export async function canTranslate() {
  const lang = currentLang(), T = api();
  if (lang === "en" || !T) return "no";
  try {
    // Some browsers have the API but never answer (no model service): after a few seconds that counts as "no".
    const a = await within(Promise.resolve(T.availability({ sourceLanguage: "en", targetLanguage: lang })), ASK);
    return ["downloadable", "downloading", "available"].includes(a) ? a : "no";
  } catch { return "no"; }
}

// One shared create per language: { p, waiters, seq (download progress events so far), downloaded }. Every call waiting on it hears its download
// progress (which also restarts each call's idle timer).
const LOG_FAIL = (lang) => logEvent(`Could not translate a text from English with the browser's built-in translator on this device (target: ${lang}; the English was kept; nothing sent)`, "device");
function shared(T, lang) {
  let e = cache.get(lang);
  if (e) return e;
  e = { waiters: new Set(), seq: 0, downloaded: false };
  // created right away (no await before it), so the click still counts as the person's gesture
  e.p = Promise.resolve(T.create({ sourceLanguage: "en", targetLanguage: lang, monitor(m) {
    m.addEventListener("downloadprogress", (ev) => {
      e.seq++; e.downloaded = true;
      for (const w of e.waiters) { w.poke(); try { w.onProgress?.(Number(ev.loaded) || 0); } catch { /* the UI is gone */ } }
    });
  } })).then((tr) => {
    if (e.downloaded) logEvent(`The browser downloaded its built-in translator from English (target: ${lang}) for use on this device (no text was sent)`, "device");
    return tr;
  });
  e.p.catch(() => {});
  cache.set(lang, e);
  return e;
}

/**
 * Translate English text into the current language on this device. Call it from a click: a first use may download the
 * language model. onProgress(fraction 0–1) is called while it downloads. Never throws: { ok: false } on any failure.
 * Each failed attempt and the one-time download are in the privacy log (in English, never the text itself).
 */
export async function translateText(text, { onProgress } = {}) {
  const lang = currentLang(), T = api(), s = String(text ?? "");
  if (lang === "en" || !T || !s.trim()) return { ok: false };
  // Gives up after IDLE ms without an answer or download progress (the caller then keeps the English).
  let id = 0, fail = () => {}, e = null;
  const idle = new Promise((_, rej) => { fail = rej; });
  idle.catch(() => {});
  const w = { onProgress, seen: 0 };
  // w.seen: the shared create's progress count at the last restart of this call's timer (compared exactly on a timeout,
  // not with clock times: a timer and Date.now() can disagree by a millisecond).
  const poke = () => { clearTimeout(id); w.seen = e ? e.seq : 0; id = setTimeout(() => fail(new Error("timeout")), IDLE); };
  w.poke = poke;
  poke();
  try {
    e = shared(T, lang);
    w.seen = e.seq;
    e.waiters.add(w);
    let tr;
    try { tr = await Promise.race([e.p, idle]); } catch (err) {
      // A failed create is dropped so the next click tries again; an idle timeout drops it only when its download has
      // not moved since this call's timer last restarted, i.e. for IDLE ms (another call may still be watching it progress).
      if (cache.get(lang) === e && (err?.message !== "timeout" || e.seq === w.seen)) cache.delete(lang);
      throw err;
    } finally { e.waiters.delete(w); }
    poke();
    const out = await Promise.race([tr.translate(s), idle]);
    if (typeof out !== "string" || !out.trim()) throw new Error("empty");
    logEvent(`Translated a text from English with the browser's built-in translator on this device (target: ${lang}; nothing sent)`, "device");
    return { ok: true, text: out };
  } catch { LOG_FAIL(lang); return { ok: false }; } finally { clearTimeout(id); }
}
