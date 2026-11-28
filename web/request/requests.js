// Income requests: a landlord, lender or client asks "prove monthly income of at least X over N months"; the freelancer
// reviews exactly what will be answered and approves. Cloud record incomeRequests/{id} holds ONLY the request terms, then the
// yes/no answer, evidence counts and the signed answer (a passport link fragment). No documents; no amounts unless the
// freelancer chooses "exact". Pure helpers (browser + Node); the cloud store is passed in.
import { discloseClaim } from "../engine/proof.js";

export const ROLES = ["landlord", "lender", "client", "other"];
export const ROLE_LABEL = { landlord: "Landlord", lender: "Lender", client: "Client", other: "Someone else" };
export const MONTH_CHOICES = [3, 6, 12];
export const CURRENCIES = ["USD", "EUR", "GBP"];
export const ID_RE = /^[A-Za-z0-9_-]{20,40}$/;
export const PASSPORT_MAX = 6000; // characters of the signed answer kept with the request (a link fragment)

const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const newRequestId = () => b64u(crypto.getRandomValues(new Uint8Array(16)));

/** The request terms typed by the requester → the exact record created in the cloud (owner/createdAt added on send). */
export function termsRecord({ role, minIncome, currency = "USD", months, rent }) {
  const problems = [];
  const min = Math.round(Number(minIncome));
  const r = rent === "" || rent == null ? null : Math.round(Number(rent));
  if (!ROLES.includes(role)) problems.push("choose who is asking");
  if (!(min > 0 && min < 10_000_000)) problems.push("type the monthly income to prove (a whole amount greater than 0)");
  if (!CURRENCIES.includes(currency)) problems.push("choose a currency");
  if (!MONTH_CHOICES.includes(Number(months))) problems.push("choose 3, 6 or 12 months");
  if (r !== null && !(r > 0 && r < 1_000_000)) problems.push("the rent must be a whole amount greater than 0, or empty");
  if (problems.length) return { ok: false, problems };
  return { ok: true, record: { role, minIncome: min, currency, months: Number(months), rent: r, status: "open", answer: null, evidence: null, passport: null } };
}

/** Validates terms read back from the cloud (anyone with the id can read them, so treat them as untrusted). */
export function checkTerms(d) {
  if (!d || typeof d !== "object") return null;
  const t = termsRecord({ role: d.role, minIncome: d.minIncome, currency: d.currency, months: d.months, rent: d.rent });
  if (!t.ok || t.record.minIncome !== d.minIncome || (d.rent ?? null) !== t.record.rent) return null;
  if (!["open", "answered", "declined"].includes(d.status)) return null;
  return { ...t.record, status: d.status, answer: typeof d.answer === "boolean" ? d.answer : null,
    passport: typeof d.passport === "string" && d.passport.length <= PASSPORT_MAX ? d.passport : null };
}

/** The request as it is written into the signed answer, so the requester can check the answer is for THEIR request. */
export const requestStamp = (id, t) => ({ id, minIncome: t.minIncome, currency: t.currency, months: t.months, rent: t.rent ?? null });

/** True when a verified passport answers exactly this request (same id and terms). */
export function answersRequest(passport, id, t) {
  const r = passport?.request;
  return !!r && r.id === id && r.minIncome === t.minIncome && r.currency === t.currency && r.months === t.months && (r.rent ?? null) === (t.rent ?? null);
}

/**
 * What the freelancer would answer, from computeClaims({ months: t.months, rent: t.rent }).
 * mode "yesno" (default) shares only yes/no; "exact" also shares the exact average.
 * @returns {{ ok: false, reason } | { ok: true, answer, claims, evidence, period, short }}
 */
export function buildAnswer(res, t, { mode = "yesno" } = {}) {
  if (!res?.ok) return { ok: false, reason: res?.reason || "Add your bank statements first." };
  const avg = res.claims.average;
  if (avg.currency !== t.currency) return { ok: false, reason: `This request is in ${t.currency}, but your deposits are in ${avg.currency}. Ask the requester for a request in ${avg.currency}.` };
  const claims = [discloseClaim("average", avg, mode === "exact" ? "exact" : "yesno", { at: t.minIncome })];
  if (t.rent) claims.push(discloseClaim("rent", res.claims.rent, "yesno"));
  const ev = res.evidence;
  return {
    ok: true,
    answer: avg.value >= t.minIncome,
    claims: claims.filter(Boolean),
    evidence: { statements: ev.statements, payments: ev.payments, crossChecked: ev["cross-checked"], clientConfirmed: ev["client-confirmed"], documented: ev.documented },
    period: res.period,
    short: res.period.months < t.months, // the statements cover fewer months than asked
  };
}

/** The exact update sent when the freelancer approves. */
export const answerUpdate = (a, fragment) => ({ status: "answered", answer: a.answer, evidence: a.evidence, passport: fragment });
export const declineUpdate = () => ({ status: "declined", answer: null, evidence: null, passport: null });

// ---------- cloud ----------
/** Requester: create a request. Returns { id, sent } (`sent` = exactly what left the device). */
export async function createIncomeRequest(cloud, fields) {
  const t = termsRecord(fields);
  if (!t.ok) throw new Error(t.problems.join("; "));
  const id = newRequestId();
  const owner = await cloud.uid();
  await cloud.setMany([["incomeRequests", id, { ...t.record, owner, createdAt: cloud.SERVER_TIME }]]);
  return { id, sent: { [`incomeRequests/${id}`]: { ...t.record, owner, createdAt: "(server time)" } } };
}
export async function loadIncomeRequest(cloud, id) {
  if (!ID_RE.test(id)) return null;
  const d = await cloud.get("incomeRequests", id);
  return d ? checkTerms(d) : null;
}
/** Freelancer: send the approved answer (no account needed). Returns exactly what was sent. */
export async function sendAnswer(cloud, id, update) {
  await cloud.update("incomeRequests", id, { ...update, answeredAt: cloud.SERVER_TIME });
  return { [`incomeRequests/${id}`]: { ...update, answeredAt: "(server time)" } };
}
