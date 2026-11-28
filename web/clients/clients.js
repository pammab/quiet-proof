// Clients (mini CRM): one card per client, built by code from what is already on this device — invoices read from the
// user's documents, payments found by the cross-check, and client confirmations. Nothing is sent. Pure.
import { normName, aliasMatch, daysBetween, usableAlias } from "../checks/crosscheck.js";

export const MAX_CLIENTS = 50, MAX_ALIASES = 8, DEFAULT_TERMS = 30, ON_TIME_GRACE = 3;

/** Index of the listed client whose name or an alias is this name (same words), or -1. */
export function clientIndex(name, clients) {
  const n = normName(name);
  if (!n) return -1;
  return clients.findIndex((c) => normName(c.name) === n || (c.aliases || []).some((a) => normName(a) === n));
}
/** Which listed client a payment belongs to: its matched invoice's client, else a bank line that fits exactly one client. */
function paymentClient(p, clients) {
  if (p.client) return clientIndex(p.client, clients); // matched to an invoice: that invoice's client decides (unlisted → not linked)
  if (p.unpaid) return -1;
  const hits = clients.map((c, i) => (aliasMatch(p.payer || p.description || "", c.name, clients) === "same" ? i : -1)).filter((i) => i >= 0);
  return hits.length === 1 ? hits[0] : -1;
}
const add = (o, cur, v) => { o[cur] = Math.round(((o[cur] || 0) + v) * 100) / 100; };

/**
 * The client book. `invoices`: invoice docs ({ id, name, data: { number, client, date, dueDate, total, currency } });
 * `check`: the cross-check result ({ payments, matches }); `requests`: client confirmation requests ({ status, paymentKey,
 * invoiceId, workTitle }). Returns { rows, unlisted, mainCurrency, totalReceived, unassigned: deposits not tied to a listed client }.
 */
export function clientBook({ invoices = [], check = { payments: [], matches: [] }, requests = [], clients = [], today }) {
  const rows = clients.map((c, index) => ({ index, name: c.name, aliases: c.aliases || [], invoices: [], received: {}, payments: 0, onTime: 0, late: 0, paidDays: [], open: [], overdue: [], confirmed: 0, paymentOnly: 0, pending: 0, work: [], unsure: [] }));
  const dupIds = new Set((check.duplicates || []).filter((d) => d.kind === "invoice").map((d) => d.docId));
  const unlisted = new Map();
  const paidDaysByInv = new Map((check.matches || []).filter((m) => m.name === "same").map((m) => [m.invoiceId, m.days]));
  const invById = new Map(invoices.map((d) => [d.id, d]));
  const unsure = new Set((check.matches || []).filter((m) => m.name !== "same").map((m) => m.invoiceId)); // deposit found, payer name not checked
  for (const d of invoices) {
    if (dupIds.has(d.id)) continue; // a copy of an invoice already counted
    const x = d.data || {};
    const i = clientIndex(x.client, clients);
    const inv = { id: d.id, number: x.number || d.name, date: x.date || null, dueDate: x.dueDate || null, total: Number(x.total) || 0, currency: x.currency || "USD", paidDays: paidDaysByInv.has(d.id) ? paidDaysByInv.get(d.id) : null };
    inv.paid = inv.paidDays != null;
    inv.terms = inv.date && inv.dueDate && inv.dueDate >= inv.date ? daysBetween(inv.date, inv.dueDate) : DEFAULT_TERMS;
    if (i < 0) {
      const key = normName(x.client);
      if (!key) continue;
      const u = unlisted.get(key) || { name: String(x.client).trim().slice(0, 60), invoices: 0 };
      u.invoices++; unlisted.set(key, u);
      continue;
    }
    const r = rows[i];
    r.invoices.push(inv);
    inv.unsure = !inv.paid && unsure.has(d.id);
    // An invoice made in the app and marked fully paid by hand: not open or overdue (self-reported; no evidence count changes).
    inv.handPaid = !inv.paid && !inv.unsure && d.source === "made" && (d.made?.payments || []).reduce((a, x) => a + x.amountCents, 0) >= (d.made?.totalCents || Infinity);
    const handCents = d.source === "made" ? (d.made?.payments || []).reduce((a, x) => a + x.amountCents, 0) : 0;
    if (!inv.handPaid && handCents && !inv.paid) inv.stillDue = Math.max(0, (d.made.totalCents - handCents) / 100); // partly paid (self-reported)
    if (inv.handPaid) {
      r.handPaid = (r.handPaid || 0) + 1;
      // Self-reported payments can only make the on-time record worse: paid by hand after the terms counts as late; never as on time.
      const lastPaid = (d.made.payments || []).map((x) => x.date).sort().at(-1);
      const due = inv.dueDate && inv.date && inv.dueDate >= inv.date ? inv.dueDate : inv.date ? new Date(Date.parse(inv.date + "T00:00:00Z") + DEFAULT_TERMS * 864e5).toISOString().slice(0, 10) : null;
      if (due && lastPaid && daysBetween(due, lastPaid) > ON_TIME_GRACE) r.late++;
      continue;
    }
    if (inv.unsure) { r.unsure.push(inv); continue; } // neither paid nor overdue until the payer name is checked
    if (inv.paid) { r.paidDays.push(inv.paidDays); if (inv.paidDays <= inv.terms + ON_TIME_GRACE) r.onTime++; else r.late++; }
    else {
      r.open.push(inv);
      const due = (inv.dueDate && inv.date && inv.dueDate >= inv.date ? inv.dueDate : null) || (inv.date ? new Date(Date.parse(inv.date + "T00:00:00Z") + DEFAULT_TERMS * 864e5).toISOString().slice(0, 10) : null);
      // An overdue invoice is late too: it counts in the on-time record (as not on time).
      if (due && today && due < today) { r.overdue.push({ ...inv, due, daysOver: daysBetween(due, today) }); r.late++; }
    }
  }
  const received = (check.payments || []).filter((p) => !p.unpaid);
  const totals = {};
  for (const p of received) add(totals, p.currency || "USD", p.amount);
  const mainCurrency = Object.entries(totals).sort((a, b) => b[1] - a[1])[0]?.[0] || "USD";
  const payClient = new Map(), unassigned = {};
  for (const p of received) {
    const i = paymentClient(p, clients);
    payClient.set(p.key, i);
    if (i < 0) { add(unassigned, p.currency || "USD", p.amount); continue; }
    rows[i].payments++; add(rows[i].received, p.currency || "USD", p.amount);
  }
  for (const q of requests) {
    let i = -1;
    if (q.invoiceId && invById.has(q.invoiceId)) i = clientIndex(invById.get(q.invoiceId).data?.client, clients);
    if (i < 0 && q.paymentKey && payClient.has(q.paymentKey)) i = payClient.get(q.paymentKey);
    if (i < 0) continue;
    if (q.status === "confirmed") rows[i].confirmed++; else if (q.status === "payment-only") rows[i].paymentOnly++; else if (q.status === "pending") rows[i].pending++;
    const w = String(q.workTitle || "").trim();
    if (q.status === "confirmed" && w && !rows[i].work.includes(w)) rows[i].work.push(w); // only work the client confirmed
  }
  const total = totals[mainCurrency] || 0;
  for (const r of rows) {
    // Share of income in each currency the client paid in (a client paid only in EUR has a share of your EUR income).
    r.shares = Object.fromEntries(Object.entries(r.received).map(([c, v]) => [c, totals[c] ? Math.round((v / totals[c]) * 100) : 0]));
    r.share = r.shares[mainCurrency] ?? 0;
    r.avgPaidDays = r.paidDays.length ? Math.round(r.paidDays.reduce((a, b) => a + b, 0) / r.paidDays.length) : null;
    r.invoices.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }
  rows.sort((a, b) => (b.received[mainCurrency] || 0) - (a.received[mainCurrency] || 0) || a.name.localeCompare(b.name));
  return { rows, unlisted: [...unlisted.values()], mainCurrency, totalReceived: total, totals, unassigned };
}

// ---------- editing the list (returns a new list, or { error }) ----------
const cleanAliases = (a) => {
  const seen = new Set(), out = [];
  for (const x of (Array.isArray(a) ? a : String(a || "").split(",")).map((y) => String(y).trim().slice(0, 60))) { const k = normName(x); if (k && !seen.has(k)) { seen.add(k); out.push(x); } }
  return out.slice(0, MAX_ALIASES);
};
/** Add or edit (index = -1 to add). Names must be unique by their words; aliases may not be another client's name. */
export function saveClient(list, index, { name, aliases }) {
  const n = String(name || "").trim().slice(0, 60);
  if (!n) return { error: "Type the client's name." };
  const al = cleanAliases(aliases).filter((a) => normName(a) !== normName(n));
  const others = list.filter((_, i) => i !== index);
  if (others.some((c) => normName(c.name) === normName(n) || (c.aliases || []).some((a) => normName(a) === normName(n)))) return { error: `“${n}” is already in your list (as a name or another name). Merge the two instead.` };
  const clash = al.find((a) => others.some((c) => normName(c.name) === normName(a) || (c.aliases || []).some((b) => normName(b) === normName(a))));
  if (clash) return { error: `“${clash}” already belongs to another client.` };
  const weak = [...(usableAlias(n) ? [] : [n]), ...al.filter((a) => !usableAlias(a))];
  if (index < 0 && list.length >= MAX_CLIENTS) return { error: `You can list up to ${MAX_CLIENTS} clients.` };
  const entry = { name: n, aliases: al };
  const next = index < 0 ? [...list, entry] : list.map((c, i) => (i === index ? entry : c));
  return { list: next, weak };
}
/** Merge client `from` into client `into`: its name and other names become other names of `into`. */
export function mergeClients(list, into, from) {
  if (into === from || !list[into] || !list[from]) return { error: "Choose two different clients." };
  const a = list[into], b = list[from];
  const seen = new Set([normName(a.name)]), all = [];
  // The merged client's own name first: it is never the one left out.
  for (const x of [b.name, ...(a.aliases || []), ...(b.aliases || [])]) { const k = normName(x); if (k && !seen.has(k)) { seen.add(k); all.push(String(x).trim().slice(0, 60)); } }
  const aliases = all.slice(0, MAX_ALIASES);
  return { list: list.filter((_, i) => i !== from).map((c) => (c === a ? { name: a.name, aliases } : c)), lost: all.slice(MAX_ALIASES) };
}
export const removeClient = (list, index) => list.filter((_, i) => i !== index);
