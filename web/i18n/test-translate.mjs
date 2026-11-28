// Checks for on-device translation (node web/i18n/test-translate.mjs), with a fake Translator API injected.
import assert from "node:assert/strict";
import { setDict } from "./i18n.js";
import { canTranslate, translateText, setTranslatorAPI, mockTranslatorAPI, mayTranslate, setTimeouts } from "./translate.js";
import { entries } from "../privacy-log.js";

function fakeAPI({ availability = "available", failCreate = false, failTranslate = false } = {}) {
  const created = [];
  return {
    created,
    availability: async () => availability,
    create: async ({ targetLanguage }) => {
      created.push(targetLanguage);
      if (failCreate) throw new Error("no model");
      return { translate: async (s) => { if (failTranslate) throw new Error("bad"); return `<${targetLanguage}>${s}`; } };
    },
  };
}

// English → "no", whatever the browser has
setDict("en", {});
setTranslatorAPI(fakeAPI());
assert.equal(await canTranslate(), "no");
assert.equal(mayTranslate(), false);
assert.deepEqual(await translateText("Hello"), { ok: false });

// no Translator API in this runtime → "no"
setDict("pt", {});
setTranslatorAPI(null);
assert.equal("Translator" in globalThis, false, "node has no Translator");
assert.equal(await canTranslate(), "no");
assert.equal(mayTranslate(), false);
assert.deepEqual(await translateText("Hello"), { ok: false });

// unavailable (or an unknown answer, or availability throwing) → "no"
setTranslatorAPI(fakeAPI({ availability: "unavailable" }));
assert.equal(await canTranslate(), "no");
setTranslatorAPI(fakeAPI({ availability: "maybe" }));
assert.equal(await canTranslate(), "no");
setTranslatorAPI({ availability: async () => { throw new Error("x"); }, create: async () => ({}) });
assert.equal(await canTranslate(), "no");
for (const a of ["downloadable", "downloading", "available"]) { setTranslatorAPI(fakeAPI({ availability: a })); assert.equal(await canTranslate(), a); }

// a browser that has the API but never answers: "no" after a short wait, and { ok: false } (no endless "Translating…")
setTimeouts(30, 30);
setTranslatorAPI({ availability: () => new Promise(() => {}), create: () => new Promise(() => {}) });
assert.equal(await canTranslate(), "no");
assert.deepEqual(await translateText("Hello"), { ok: false });
setTranslatorAPI({ availability: async () => "available", create: async () => ({ translate: () => new Promise(() => {}) }) });
assert.deepEqual(await translateText("Hello"), { ok: false });
setTimeouts(4000, 60000);

// failures return { ok: false } and never throw
setTranslatorAPI(fakeAPI({ failCreate: true }));
assert.deepEqual(await translateText("Hello"), { ok: false });
setTranslatorAPI(fakeAPI({ failTranslate: true }));
assert.deepEqual(await translateText("Hello"), { ok: false });
setTranslatorAPI({ availability: async () => "available", create: async () => ({ translate: async () => "" }) });
assert.deepEqual(await translateText("Hello"), { ok: false }, "an empty translation is a failure");
setTranslatorAPI({ availability: async () => "available", create: () => { throw new Error("sync"); } });
assert.deepEqual(await translateText("Hello"), { ok: false });
setTranslatorAPI(fakeAPI());
assert.deepEqual(await translateText("   "), { ok: false }, "nothing to translate");

// a failed create is not cached: the next try creates again
{
  let n = 0;
  setTranslatorAPI({ availability: async () => "available", create: async () => { if (n++ === 0) throw new Error("first"); return { translate: async (s) => `ok ${s}` }; } });
  assert.deepEqual(await translateText("a"), { ok: false });
  assert.deepEqual(await translateText("a"), { ok: true, text: "ok a" });
}

// one translator per language, kept for later calls
{
  const api = fakeAPI();
  setTranslatorAPI(api);
  const before = entries().length;
  assert.deepEqual(await translateText("Hello"), { ok: true, text: "<pt>Hello" });
  assert.deepEqual(await translateText("Bye"), { ok: true, text: "<pt>Bye" });
  await Promise.all([translateText("x"), translateText("y")]);
  assert.deepEqual(api.created, ["pt"]);
  setDict("es", {});
  assert.deepEqual(await translateText("Hello"), { ok: true, text: "<es>Hello" });
  setDict("pt", {});
  await translateText("Again");
  assert.deepEqual(api.created, ["pt", "es"]);
  // each use is in the privacy log, as on this device, in English, without the text itself
  const logged = entries().slice(0, entries().length - before);
  assert.equal(logged.length, 6);
  assert.ok(logged.every((e) => e.source === "ON_DEVICE" && e.sentToCloud === null && /built-in translator on this device/.test(e.text) && !/Hello/.test(e.text)));
}

// the test-mode translator is clearly fake and reports a download the first time
{
  setDict("zh", {});
  setTranslatorAPI(mockTranslatorAPI());
  assert.equal(await canTranslate(), "downloadable");
  const seen = [];
  assert.deepEqual(await translateText("Hi", { onProgress: (f) => seen.push(f) }), { ok: true, text: "[zh] Hi" });
  assert.deepEqual(seen, [0.5, 1]);
  assert.equal(await canTranslate(), "available");
}
// a shared download: its progress restarts the idle timer of every call waiting on it, and a call that times out does
// not drop the create while the download is still moving
{
  setDict("pt", {});
  setTimeouts(4000, 80);
  let finish;
  const api = { created: 0, availability: async () => "downloadable", create: async ({ monitor }) => {
    api.created++;
    const m = new EventTarget(); monitor(m);
    return new Promise((res) => { finish = res; for (let k = 1; k <= 6; k++) setTimeout(() => m.dispatchEvent(Object.assign(new Event("downloadprogress"), { loaded: k / 6 })), k * 40); });
  } };
  setTranslatorAPI(api);
  const seenA = [], seenB = [];
  const pa = translateText("a", { onProgress: (f) => seenA.push(f) });
  const pb = translateText("b", { onProgress: (f) => seenB.push(f) });
  await new Promise((r) => setTimeout(r, 300)); // 300 ms > 80 ms idle: alive only because progress kept coming
  finish({ translate: async (s) => `pt:${s}` });
  assert.deepEqual(await Promise.all([pa, pb]), [{ ok: true, text: "pt:a" }, { ok: true, text: "pt:b" }]);
  assert.equal(seenA.length, 6); assert.equal(seenB.length, 6);
  assert.equal(api.created, 1);
  assert.ok(entries().some((e) => /downloaded its built-in translator from English \(target: pt\)/.test(e.text) && e.source === "ON_DEVICE"), "the download is logged once");
  assert.equal(entries().filter((e) => /downloaded its built-in translator from English \(target: pt\)/.test(e.text)).length, 1);
  // a stalled download times out, and only then is the create dropped (the next click starts again)
  let mon;
  const api2 = { created: 0, availability: async () => "downloadable", create: ({ monitor }) => { api2.created++; mon = new EventTarget(); monitor(mon); return new Promise(() => {}); } };
  setTranslatorAPI(api2);
  const slow = translateText("x");
  const tick = setInterval(() => mon.dispatchEvent(Object.assign(new Event("downloadprogress"), { loaded: 0.1 })), 30);
  const late = new Promise((r) => setTimeout(() => r(translateText("y")), 150)); // joins while the download moves
  await new Promise((r) => setTimeout(r, 250));
  clearInterval(tick);
  assert.deepEqual(await slow, { ok: false });
  assert.deepEqual(await late, { ok: false });
  assert.equal(api2.created, 1, "one shared create, kept while it progressed");
  await translateText("z");
  assert.equal(api2.created, 2, "dropped after it stalled: a new click creates again");
  setTimeouts(4000, 60000);
}
// failed attempts are logged too, in English, without the text
{
  const before = entries().length;
  setTranslatorAPI(fakeAPI({ failTranslate: true }));
  await translateText("Secret words");
  const e = entries().slice(0, entries().length - before);
  assert.equal(e.length, 1);
  assert.match(e[0].text, /^Could not translate a text from English/);
  assert.doesNotMatch(e[0].text, /Secret/);
}
setTranslatorAPI(null);
setDict("en", {});
console.log("translate checks passed");
