// Registers the service worker (offline support). Skipped with ?nosw=1 and where service workers are not available.
export const swSupported = "serviceWorker" in navigator && !new URLSearchParams(location.search).has("nosw");
export const swReady = swSupported
  ? navigator.serviceWorker.register(new URL("sw.js", import.meta.url), { scope: new URL("./", import.meta.url).pathname, updateViaCache: "none" })
    .then(() => navigator.serviceWorker.ready).catch(() => null)
  : Promise.resolve(null);

/** Calls fn when a new version of the app took over this tab (so the page can offer a reload). */
export function onNewVersion(fn) {
  if (!swSupported) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had) fn(); });
}
