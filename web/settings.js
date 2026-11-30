// Per-device settings (a few small choices). Stored in localStorage when available; works without it.
const KEY = "quietproof.settings.v1";
const defaults = {
  // Deposits the user chose to count as income although they look like transfers, refunds or interest (line keys).
  countAsIncome: [],
  // Lines whose direction code corrected (debit read as credit or back) that the user confirmed as money in (line keys).
  confirmedRepairs: [],
};
let cache = null, frozen = false;
export function getSettings() {
  if (cache) return cache;
  try { cache = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { cache = { ...defaults }; }
  return cache;
}
export function setSetting(key, value) {
  getSettings()[key] = value;
  if (frozen) return; // after "delete all my data": nothing is written back before the reload
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* private window: keep in memory */ }
}
/** After deleting all data: forget the cached settings and stop writing them until the page reloads. */
export function resetSettings() { cache = { ...defaults }; frozen = true; }
