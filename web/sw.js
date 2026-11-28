// Service worker: keeps the app working offline. Private features (reading documents on this device, checks, passport
// signing, the portfolio) need no network; cloud features show their own "offline" message.
// Same-origin files: network first (always fresh when online), the saved copy when offline. Every app file is saved at
// install time (list in sw-files.js). The Firebase SDK from its CDN is saved the first time it loads, so it also works
// offline later. The portfolio word finder's worker scripts cannot be saved this way (a worker loads them itself), so
// offline the portfolio falls back to the brush and boxes. Nothing the user adds is ever stored here: only app code.
// Hosting should serve sw.js and sw-files.js with "Cache-Control: no-cache" so updates are seen quickly.
importScripts("sw-files.js");
const CACHE = `qp-app-${self.QP_VERSION}`;
// Library code we keep for offline use: exact versioned paths only (never reCAPTCHA, never API calls).
const LIBS = "qp-libs-firebase12.5.0-tesseract5.1.1";
const LIB_PREFIXES = [
  "https://www.gstatic.com/firebasejs/12.5.0/",
  "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/",
  "https://cdn.jsdelivr.net/npm/tesseract.js@v5.1.1/", // the word finder's own worker path
  "https://cdn.jsdelivr.net/npm/tesseract.js-core@",
  "https://tessdata.projectnaptha.com/4.0.0/eng.traineddata",
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(self.QP_FILES.map((f) => new Request(f, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if ((k.startsWith("qp-app-") && k !== CACHE) || (k.startsWith("qp-libs-") && k !== LIBS)) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms));

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) { e.respondWith(sameOrigin(req, url, e)); return; }
  if (LIB_PREFIXES.some((p) => req.url.startsWith(p))) e.respondWith(library(req, e));
});

async function sameOrigin(req, url, e) {
  const c = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(req), timeout(6000)]);
    if (res.ok && !url.search) e.waitUntil(c.put(req, res.clone()).catch(() => {})); // keep the saved copy fresh
    return res;
  } catch {
    // Offline: the saved copy (query strings such as ?mock=1 are ignored for app files).
    const hit = await c.match(req, { ignoreSearch: true }) || (req.mode === "navigate" ? await c.match("./index.html") : null);
    return hit || new Response("Offline and this file is not saved.", { status: 503, headers: { "content-type": "text/plain" } });
  }
}

async function library(req, e) {
  const c = await caches.open(LIBS);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) e.waitUntil(c.put(req, res.clone()).catch(() => {})); // only good answers (never an error page)
  return res;
}
