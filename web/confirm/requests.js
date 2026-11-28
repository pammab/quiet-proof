// Client confirmation requests. The freelancer asks a client to confirm ONE payment and the work behind it.
// Stored in the cloud (confirmations/{id}): only what the freelancer typed or chose — amount, month, work title, an optional
// display name — plus the client's answer. No documents, no bank text, no email address (only whether it is a company
// or a personal address). Pure helpers are exported for tests; the cloud store is passed in.

export const QUOTE_MAX = 140;
export const TITLE_MAX = 80;
// Personal mail providers, matched on any part of the domain (yahoo.co.uk, outlook.de, gmx.de, pm.me, mail.ru, …).
const FREE_MAIL = new Set(("gmail googlemail yahoo ymail rocketmail outlook hotmail live msn windowslive icloud me mac aol proton protonmail pm " +
  "gmx web mail email yandex ya zoho fastmail hey tutanota tuta tutamail qq 163 126 yeah sina sohu naver daum hanmail " +
  "orange free laposte sfr wanadoo t-online freenet libero virgilio tiscali alice comcast verizon att sbcglobal bellsouth " +
  "btinternet sky virginmedia talktalk ntlworld shaw rogers sympatico telus bigpond optusnet xtra seznam wp onet interia o2 " +
  "rambler bk inbox list mailbox posteo runbox mailfence disroot riseup gmx-topmail duck").split(" "));

/** "company" | "personal" | null for an email address typed by the freelancer (the address itself is never stored). */
export function emailType(email) {
  const m = String(email || "").trim().toLowerCase().match(/^[^\s@]+@([a-z0-9.-]+\.[a-z]{2,})$/);
  if (!m) return null;
  const labels = m[1].split(".");
  return labels.slice(0, -1).some((l) => FREE_MAIL.has(l)) ? "personal" : "company";
}

/** The exact record sent to the cloud when a request is created. */
export function requestRecord({ amount, currency = "USD", month, workTitle, fromName, clientEmailType }) {
  const problems = [];
  const amt = Math.round(Number(amount) * 100) / 100;
  if (!(amt > 0 && amt < 10_000_000)) problems.push("amount must be greater than 0");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month))) problems.push("month must be YYYY-MM");
  if (!/^[A-Z]{3}$/.test(String(currency))) problems.push("currency must be a 3-letter code");
  const title = String(workTitle || "").trim().slice(0, TITLE_MAX);
  if (!title) problems.push("work title is required");
  if (!["company", "personal"].includes(clientEmailType)) problems.push("client email type must be company or personal");
  const name = String(fromName || "").trim().slice(0, 40);
  if (problems.length) return { ok: false, problems };
  return { ok: true, record: { amount: amt, currency, month, workTitle: title, fromName: name, clientEmailType, status: "pending", paid: null, work: null, quote: "" } };
}

/** The client's answer → the exact update sent to the cloud. */
export function answerRecord({ paid, work, quote }) {
  if (typeof paid !== "boolean" || typeof work !== "boolean") return { ok: false, problems: ["please answer both questions"] };
  const q = String(quote || "").replace(/\s+/g, " ").trim();
  if (q.length > QUOTE_MAX) return { ok: false, problems: [`the comment can be at most ${QUOTE_MAX} characters`] };
  return { ok: true, update: { paid, work, quote: q, status: paid && work ? "confirmed" : paid ? "payment-only" : "declined" } };
}

/** Evidence from answered requests for crossCheck(): only "confirmed" (payment AND work) raises a payment's level. */
export function confirmationsForChecks(requests) {
  return (requests || []).filter((r) => r.status === "confirmed").map((r) => (String(r.paymentKey || "").startsWith("inv:") ? { invoiceId: r.invoiceId } : { lineKey: r.paymentKey, invoiceId: r.invoiceId || undefined }));
}

const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const newRequestId = () => b64u(crypto.getRandomValues(new Uint8Array(16)));

/** Create a request in the cloud. Returns { id, sent } where `sent` is exactly what left the device. */
export async function createRequest(cloud, fields) {
  const r = requestRecord(fields);
  if (!r.ok) throw new Error(r.problems.join("; "));
  const id = newRequestId();
  const owner = await cloud.uid();
  await cloud.setMany([["confirmations", id, { ...r.record, owner, createdAt: cloud.SERVER_TIME }]]);
  return { id, sent: { [`confirmations/${id}`]: { ...r.record, owner, createdAt: "(server time)" } } };
}

/** Client side: answer once. */
export async function answerRequest(cloud, id, answers) {
  const a = answerRecord(answers);
  if (!a.ok) throw new Error(a.problems.join("; "));
  const cur = await cloud.get("confirmations", id);
  if (!cur) throw new Error("This request was not found.");
  if (cur.status !== "pending") throw new Error("This request was already answered.");
  await cloud.update("confirmations", id, { ...a.update, answeredAt: cloud.SERVER_TIME });
  return a.update;
}

/** Plain message the freelancer sends from their own email (Quiet Proof sends nothing). */
export function emailDraft({ link, amount, monthLabel, workTitle, fromName }) {
  const subject = `Quick confirmation for ${workTitle}`;
  const body = `Hi,\n\nCould you confirm one payment for me? It takes 20 seconds and needs no account:\n${link}\n\n` +
    `It only asks whether you paid ${amount} in ${monthLabel} for "${workTitle}", and whether I did this work for you. ` +
    `You can add a one-line comment if you like.\n\nThank you!\n${fromName || ""}`.trim();
  return { subject, body, mailto: `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` };
}
