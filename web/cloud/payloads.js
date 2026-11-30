// What may go to the cloud, built by code (pure functions, tested in test-cloud.mjs).
// Cover letter: only the passport claims exactly as a viewer would see them, plus evidence counts. Never payer names,
// statement lines, documents or exact amounts the user did not choose to share.
// Case study: only the words of a work sample that are NOT hidden, with "[hidden]" in place of hidden ones, plus what
// the user typed. Never the picture. The user sees this exact JSON in a privacy receipt and must approve it.

export const HIDDEN = "[hidden]";

/** The exact text sent to the cloud model: instructions, then the approved data (shown in full in the receipt). */
export function buildCloudPrompt(instructions, payload) {
  return `${instructions}\n\nDATA (approved by the user):\n${JSON.stringify(payload)}`;
}

/** How strong the evidence is, in honest words built from the counts (never "cross-checked" when none were). */
export function evidenceSentence(ev = {}) {
  const parts = [];
  if (ev.crossChecked) parts.push(`${ev.crossChecked} deposit${ev.crossChecked === 1 ? " was" : "s were"} cross-checked against an invoice`);
  if (ev.clientConfirmed) parts.push(`${ev.clientConfirmed} confirmed through a link sent to the client`);
  if (ev.documentedOnly) parts.push(`${ev.documentedOnly} ${ev.documentedOnly === 1 ? "is" : "are"} documented by a bank statement only`);
  if (ev.userChosen) parts.push(`${ev.userChosen} ${ev.userChosen === 1 ? "was" : "were"} counted by the applicant's own choice (not from an invoice match)`);
  return parts.length ? `Of the deposits counted, ${parts.join("; ")}.` : "The figures come from bank statements the applicant added.";
}

export const INSTRUCTIONS = {
  "cover-letter": (payload) => `Write a short, plain cover letter (under 150 words) that a freelancer can attach to a rental or loan application.
Use ONLY the facts in DATA. Do not write any number, amount, percentage or date: the exact claims are added under your letter by the app.
Refer to them in words (for example "the figures below"). Do not invent employers or clients.
Say the figures were prepared by the applicant with their own documents. ${evidenceSentence(payload?.evidence)} Never say they were verified by a bank.
Do not add a closing line or a signature: the app adds the figures, the closing and the name. Plain text, no markdown.`,
  "case-study": () => `Write a short portfolio case study for this piece of work, with three parts: Challenge, Approach, Result (under 150 words in total).
Use ONLY DATA. Client details are confidential: "[hidden]" marks removed words; never guess or reveal names, brands, places, contacts or amounts.
If clientConfirmed is true you may say the client confirmed the work through a confirmation link. Plain text, no markdown.`,
};

/** Claim lines written by code (added under the AI letter, so every figure is exactly what the passport shows). */
export function claimsBlock(payload) {
  const lines = (payload.claims || []).map((c) => `- ${c.claim}: ${c.value}`);
  return lines.length ? `From my income passport (${payload.period?.from} to ${payload.period?.to}):\n${lines.join("\n")}` : "";
}

/** Closing and signature, written by code. */
export const signOff = (payload) => `Kind regards,\n${payload.applicant || "The applicant"}`;

/**
 * Cover-letter payload from the passport preview. `shown` = [{ label, value }] exactly as the viewer page words them.
 */
export function coverLetterPayload({ name, period, shown, evidence }) {
  const n = (x) => (Number.isInteger(x) && x >= 0 ? x : 0);
  return {
    purpose: "income cover letter for a rental or loan application",
    applicant: name || null,
    period: { from: String(period?.from || ""), to: String(period?.to || ""), months: n(period?.months) },
    claims: (shown || []).filter(Boolean).map((c) => ({ claim: String(c.label), value: String(c.value) })),
    evidence: {
      bankStatements: n(evidence?.statements), depositsCounted: n(evidence?.payments), crossChecked: n(evidence?.crossChecked),
      clientConfirmed: n(evidence?.clientConfirmed), documentedOnly: n(evidence?.documented), userChosen: n(evidence?.userChosen),
    },
    preparedBy: "the applicant, with Quiet Proof (not verified by a bank)",
  };
}

/** Reading-order text of a work sample with hidden words replaced (runs of hidden words collapse to one marker). */
export function redactedText(words, hidden) {
  const hide = new Set(hidden || []);
  const order = (words || []).map((w, i) => ({ ...w, i })).sort((a, b) => {
    const line = Math.abs((a.y + a.h / 2) - (b.y + b.h / 2)) < Math.max(a.h, b.h) * 0.5;
    return line ? a.x - b.x : a.y - b.y;
  });
  const out = [];
  let lastY = null;
  for (const w of order) {
    if (lastY !== null && Math.abs(w.y - lastY) > w.h * 0.6) out.push("\n");
    lastY = w.y;
    const t = hide.has(w.i) ? HIDDEN : String(w.text);
    if (t === HIDDEN && out.at(-1) === HIDDEN) continue;
    out.push(t);
  }
  return out.join(" ").replace(/ ?\n ?/g, "\n").trim();
}

export function caseStudyPayload({ role, workTitle, clientConfirmed, visibleText, note }) {
  return {
    purpose: "short portfolio case study",
    freelancerRole: String(role || "freelancer"),
    workTitle: workTitle ? String(workTitle).slice(0, 80) : null,
    clientConfirmed: !!clientConfirmed,
    visibleText: String(visibleText || "").slice(0, 2000),
    note: note ? String(note).slice(0, 300) : null,
  };
}

/**
 * Numbers in an AI text that do not appear in the approved payload, written as they appear ("3.2", "45%", "8").
 * Every number counts, decimals included; "$3,000" and "3000" are the same number.
 */
export function unexpectedNumbers(text, payload) {
  const norm = (x) => String(x).replace(/,(?=\d{3}\b)/g, "").replace(/\.0+$/, "").replace(/[.,]$/, "");
  const known = new Set((JSON.stringify(payload).match(/\d[\d,]*(\.\d+)?/g) || []).map(norm));
  const found = (String(text).match(/\d[\d,]*(\.\d+)?/g) || []).map(norm).filter(Boolean);
  return [...new Set(found.filter((x) => !known.has(x)))];
}
