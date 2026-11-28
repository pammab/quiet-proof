// Projects and time: projects with an hourly rate or a fixed price, a timer and manual entries, a weekly view, and the
// invoice lines for hours not invoiced yet. Code does every sum (whole minutes and cents). Kept on this device. Pure.

export const MAX_PROJECTS = 50, MAX_ENTRIES = 2000, MAX_DAY_MINUTES = 24 * 60;
const t = (x, n) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && new Date(`${s}T00:00:00Z`).toISOString?.().slice(0, 10) === s;
const isDaySafe = (s) => { try { return isDay(s); } catch { return false; } };
const hundredths = (s) => { const [a, b = ""] = String(s).split("."); return Number(a || 0) * 100 + Number((b + "00").slice(0, 2)); };
export const emptyTime = () => ({ projects: [], entries: [], timer: null, seq: 0 });

/** "1:30", "1h 30m", "90m", "1.5" (hours) → whole minutes, or null. */
export function parseDuration(s) {
  const x = String(s ?? "").trim().toLowerCase();
  let m;
  if ((m = x.match(/^(\d{1,2}):([0-5]\d)$/))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = x.match(/^(?:(\d{1,2})\s*h)?\s*(?:(\d{1,4})\s*m?(?:in)?)?$/)) && m[1] && m[2] !== undefined) return Number(m[1]) * 60 + Number(m[2]); // "1h30", "1h 30m"
  if ((m = x.match(/^(?:(\d{1,2})\s*h)$/))) return Number(m[1]) * 60;
  if ((m = x.match(/^(\d{1,4})\s*m(?:in)?$/))) return Number(m[1]);
  const dec = x.replace(",", ".");
  if (/^(\d{1,2}(\.\d{1,2})?|\.\d{1,2})$/.test(dec)) return Math.round((hundredths(dec) * 60) / 100);
  return null;
}
/** Hours as the invoice shows them (2 decimals), and the value worked out from those hours, exactly as the invoice does. */
export const billedHours100 = (minutes) => Math.round((minutes * 100) / 60);
export const billedValueCents = (minutes, rateCents) => Math.round((billedHours100(minutes) * rateCents) / 100);
export const showDuration = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;

/** Check a project from the form. Returns { ok, project } or { ok: false, problems }. */
export function makeProject(f, { projects = [], id }) {
  const problems = [];
  const name = t(f.name, 80), client = t(f.client, 80), kind = f.kind === "fixed" ? "fixed" : "hourly";
  if (!name) problems.push("Type the project's name.");
  if (projects.some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase())) problems.push("You already have a project with this name.");
  const amount = String(f.amount ?? "").trim();
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(amount) || hundredths(amount) <= 0) problems.push(kind === "hourly" ? "Type the hourly rate, like 60 or 62.50." : "Type the fixed price, like 1200.");
  const currency = /^[A-Z]{3}$/.test(String(f.currency || "")) ? f.currency : null;
  if (!currency) problems.push("Choose a currency.");
  if (!id && projects.length >= MAX_PROJECTS) problems.push(`You can have up to ${MAX_PROJECTS} projects.`);
  if (problems.length) return { ok: false, problems };
  return { ok: true, project: { id, name, client, kind, rateCents: kind === "hourly" ? hundredths(amount) : null, priceCents: kind === "fixed" ? hundredths(amount) : null, currency, archived: false } };
}

/** Check a time entry. Returns { ok, entry } or { ok: false, problems }. Entries on one day may not pass 24 hours. */
export function makeEntry(f, { data, id, today }) {
  const problems = [];
  const project = data.projects.find((p) => p.id === f.projectId);
  if (!project) problems.push("Choose a project.");
  if (!isDaySafe(f.date)) problems.push("Choose the date.");
  else if (today && f.date > today) problems.push("The date is in the future.");
  const minutes = parseDuration(f.duration);
  if (minutes == null || minutes <= 0) problems.push("Type the time, like 1:30 or 1.5 (hours) or 45m.");
  else if (minutes > MAX_DAY_MINUTES) problems.push("One entry can be at most 24 hours.");
  if (!problems.length) {
    const sameDay = data.entries.filter((e) => e.date === f.date && e.id !== id).reduce((a, e) => a + e.minutes, 0);
    if (sameDay + minutes > MAX_DAY_MINUTES) problems.push(`That day would have more than 24 hours (${showDuration(sameDay)} already).`);
  }
  if (data.entries.length >= MAX_ENTRIES && !id) problems.push("Too many entries: archive old projects first.");
  if (problems.length) return { ok: false, problems };
  return { ok: true, entry: { id, projectId: project.id, date: f.date, minutes, note: t(f.note, 140), invoicedIn: null } };
}

/** Minutes a running timer has counted (rounded up to a whole minute; at most 24 hours). */
export function timerMinutes(timer, now = Date.now()) {
  if (!timer?.startedAt) return 0;
  return Math.min(MAX_DAY_MINUTES, Math.max(1, Math.ceil((now - Date.parse(timer.startedAt)) / 60000)));
}
/** Local calendar day of a time ("YYYY-MM-DD"). */
export const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Monday of the week that holds `day`, and the 7 days. */
export function weekOf(day) {
  const d = new Date(`${day}T12:00:00Z`);
  const mon = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 864e5);
  return Array.from({ length: 7 }, (_, i) => new Date(mon.getTime() + i * 864e5).toISOString().slice(0, 10));
}
/** The weekly view: per project, minutes per day, the week's total and (hourly) its value in cents. */
export function weekView(data, day) {
  const days = weekOf(day);
  const rows = data.projects.map((p) => {
    const per = days.map((d) => data.entries.filter((e) => e.projectId === p.id && e.date === d).reduce((a, e) => a + e.minutes, 0));
    const total = per.reduce((a, b) => a + b, 0);
    return { project: p, per, total, valueCents: p.kind === "hourly" ? billedValueCents(total, p.rateCents) : null };
  }).filter((r) => r.total || !r.project.archived);
  const perDay = days.map((_, i) => rows.reduce((a, r) => a + r.per[i], 0));
  return { days, rows, perDay, total: perDay.reduce((a, b) => a + b, 0) };
}

/** Hours of one project not invoiced yet. */
export const uninvoiced = (data, projectId) => data.entries.filter((e) => e.projectId === projectId && !e.invoicedIn);
/**
 * Invoice lines for a project's hours not invoiced yet. Hourly: one line, quantity = hours to 2 decimals (the amount is
 * worked out from that quantity, as the invoice shows it). Fixed price: one line at the price (the hours are listed in the
 * description only). Returns { items, entryIds, minutes, client, currency } or null when there is nothing to invoice.
 */
export function invoiceLines(data, projectId) {
  const p = data.projects.find((x) => x.id === projectId);
  const list = uninvoiced(data, projectId);
  if (!p || (!list.length && p.kind === "hourly") || (p.kind === "fixed" && p.billedIn)) return null; // a fixed price is billed once
  const minutes = list.reduce((a, e) => a + e.minutes, 0);
  const dates = list.map((e) => e.date).sort();
  const span = dates.length ? (dates[0] === dates.at(-1) ? dates[0] : `${dates[0]} to ${dates.at(-1)}`) : "";
  const qty = (billedHours100(minutes) / 100).toFixed(2).replace(/\.?0+$/, "");
  const items = p.kind === "hourly"
    ? [{ description: `${p.name}: ${qty} hours (${span})`.slice(0, 120), qty, price: (p.rateCents / 100).toFixed(2) }]
    : [{ description: `${p.name} (fixed price)${minutes ? `, ${showDuration(minutes)} hours logged` : ""}`.slice(0, 120), qty: "1", price: (p.priceCents / 100).toFixed(2) }];
  return { items, entryIds: list.map((e) => e.id), minutes, client: p.client, currency: p.currency };
}
/** Mark entries as invoiced in an invoice number (after the invoice was made). */
export const markInvoiced = (data, ids, number, projectId) => ({
  ...data,
  entries: data.entries.map((e) => (ids.includes(e.id) && !e.invoicedIn ? { ...e, invoicedIn: number } : e)), // never re-marks billed hours
  projects: data.projects.map((p) => (p.id === projectId && p.kind === "fixed" && !p.billedIn ? { ...p, billedIn: number } : p)),
});
/** A timer's time split at local midnights: [{ date, minutes }] (so no day gets time from another day). */
export function splitTimer(startedAt, now = Date.now()) {
  const total = timerMinutes({ startedAt }, now), out = [];
  let t = Date.parse(startedAt), left = total;
  while (left > 0) {
    const d = new Date(t), next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    const m = Math.min(left, Math.max(1, Math.ceil((next - t) / 60000)));
    out.push({ date: localDay(d), minutes: m }); left -= m; t = next;
  }
  return out;
}
