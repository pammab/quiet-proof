// Projects and time entries, kept with the documents (one record "qp-time", status "data": never listed as a document;
// sealed like the documents when the app lock is on).
import { getDoc, putDoc } from "../intake/store.js";
import { getSettings } from "../settings.js";
import { vaultKey } from "../lock/state.js";
import { emptyTime } from "./time.js";
const ID = "qp-time";
export async function loadTime() {
  // Locked: refuse rather than start from an empty list (a save would then overwrite the real one).
  if (getSettings().appLock && !vaultKey()) throw new Error("locked");
  const r = await getDoc(ID);
  return r?.data ? { ...emptyTime(), ...r.data } : emptyTime();
}
export async function saveTime(data) {
  await putDoc({ id: ID, name: "Projects and time", status: "data", kind: "time", addedAt: new Date().toISOString(), data });
  return data;
}
export const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
