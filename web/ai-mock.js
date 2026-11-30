// Mock of the hybrid AI layer (`ai.js`) for development and automated checks.
//
// Same exports and the same contract as `ai.js`, but no model and no network:
// - answers are deterministic fixtures per task, derived from the input, so
//   checks are stable;
// - `inferenceSource` is faked (ON_DEVICE for documents, IN_CLOUD for plans);
// - validation and the single retry work exactly as in `ai.js`.
//
// URL switches (browser only):
//   ?mock=1              device model "downloads" quickly, then is ready
//   ?mock=unavailable    device model is unavailable (tests the consent path)
//   &mockfail=<task>     the first answer for <task> is invalid JSON (tests the retry)
//   &mockfail=<task>:all every answer for <task> is invalid (tests yellow/red)
//   &mockfail=<task>:device  writeApproved fails on device (tests the cloud fallback with the approved data)
//   &mockfail=direction  every statement answer has its first money-in line read as money out (tests the repair by code:
//                        the lines no longer add up to the balances, the hint retry gives the same answer, one flip fits)
//   &mockfail=direction:retry  only the first statement answer is wrong (the retry with the hint fixes it)
//   &mockfail=balances   statement answers have no opening or closing balance and no period (tests "could not be checked")

import { buildCloudPrompt } from "./cloud/payloads.js";
import { DEMO } from "./data/demo/truth.js";

const params = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
const settings = {
  unavailable: params.get("mock") === "unavailable",
  fail: Object.fromEntries((params.getAll("mockfail")).map((v) => { const [t, m] = v.split(":"); return [t, m || "once"]; })),
  delay: 120,
};
/** Node/test hook only: change the simulated conditions. Not used by the app. */
export function _configureMock(opts = {}) {
  Object.assign(settings, opts);
  deviceState = "unknown";
  listeners.clear();
  logListeners.clear();
  log.length = 0;
  failedOnce.clear();
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- deterministic helpers ----------
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const inputKey = (prompt, parts) =>
  prompt + "|" + parts.map((p) => p?.inlineData?.data?.slice(0, 2048) || p?.text || "").join("|");
const norm = (s) => String(s || "").toLowerCase().replace(/\b(llc|inc|ltd|co|corp|ach|wire|deposit|payment|from)\b/g, "")
  .replace(/[^a-z]/g, "");

// ---------- fixtures (fake model answers, as JSON text) ----------
// Each fixture receives { prompt, parts, key } and returns an object (serialised to JSON like a model would).
const INVOICES = [
  { kind: "invoice", number: "INV-1041", issuer: "Ana Reyes Design", client: "Bloom Studio", date: "2026-01-08", dueDate: "2026-02-07", total: 2400, currency: "USD" },
  { kind: "invoice", number: "INV-1042", issuer: "Ana Reyes Design", client: "Northwind Ltd", date: "2026-01-20", dueDate: "2026-02-19", total: 1800, currency: "USD" },
  { kind: "invoice", number: "INV-1043", issuer: "Ana Reyes Design", client: "Juniper Lane", date: "2026-02-11", dueDate: "2026-03-13", total: 950, currency: "USD" },
];
const RECEIPTS = [
  { kind: "receipt", merchant: "Paper & Pixel Supply", date: "2026-02-03", total: 64.5, currency: "USD", category: "supplies" },
  { kind: "receipt", merchant: "Cloud Fonts Co", date: "2026-03-01", total: 19, currency: "USD", category: "software" },
];
const pick = (list, key) => list[hash(key) % list.length];

// The wrong statement answers seen with a real model (?mockfail=direction / balances; see the top of this file).
function statementVariant(st) {
  const dir = settings.fail.direction, bal = settings.fail.balances;
  let out = st;
  if (dir && (dir !== "retry" || !failedOnce.has("direction"))) {
    failedOnce.add("direction");
    const i = st.lines.findIndex((l) => l.direction === "credit");
    out = { ...out, lines: st.lines.map((l, j) => (j === i ? { ...l, direction: "debit" } : l)) };
  }
  if (bal) out = { ...out, openingBalance: null, closingBalance: null, period: { from: null, to: null } };
  return out;
}
const fileNameOf = (prompt) => ((prompt.match(/FILE NAME:\s*(.+)/) || [])[1] || "").toLowerCase();

const FIXTURES = {
  // A rate proof: the rows of the fictional rate table the smoke check draws (units per 1 USD, like the Treasury lists them).
  "rate-proof": () => ({ against: "U.S. Dollar", direction: "per-against", rows: [
    { currency: "Euro Zone-Euro", value: 0.926, date: "2026-09-30" }, { currency: "Mozambique-Metical", value: 63.88, date: "2026-09-30" },
    { currency: "China-Renminbi", value: 7.12, date: "2026-09-30" }, { currency: "United Kingdom-Pound", value: 0.787, date: "2026-09-30" },
  ], source: "Sample rate table (fictional)" }),
  // Visual look for signs of editing: the sample pages look fine (the warning state is shown with fictional findings).
  "tamper-look": () => ({ edited: false, reasons: [] }),
  // Document kind, from the file name the app includes in the prompt (falls back to a stable pick).
  "doc-kind": ({ prompt, key }) => {
    const n = fileNameOf(prompt);
    if (/invoice|inv-/.test(n)) return { kind: "invoice" };
    if (/receipt/.test(n)) return { kind: "receipt" };
    if (/statement|bank/.test(n)) return { kind: "statement" };
    if (/photo|selfie|cat/.test(n)) return { kind: "other" };
    return { kind: pick(["invoice", "receipt", "statement"], key) };
  },
  // An invoice number in the file name selects that fixture (e.g. "invoice-INV-1043.png").
  invoice: ({ prompt, key }) => DEMO.invoices.find((i) => fileNameOf(prompt).includes(`invoice-${i.number.toLowerCase()}.`)) || INVOICES.find((i) => fileNameOf(prompt).includes(i.number.toLowerCase())) || pick(INVOICES, key),
  receipt: ({ prompt, key }) => RECEIPTS.find((r) => fileNameOf(prompt).includes(r.merchant.toLowerCase().split(" ")[0])) || pick(RECEIPTS, key),
  statement: ({ prompt }) => statementVariant(DEMO.statements[Object.keys(DEMO.statements).find((f) => fileNameOf(prompt).includes(f))] || ({
    kind: "statement", bank: "Sample Community Bank", period: { from: "2026-01-01", to: "2026-01-31" }, currency: "USD",
    openingBalance: 1200, closingBalance: 3100,
    lines: [
      { date: "2026-01-12", description: "BLOOM STUDIO LLC ACH 4471", amount: 2400, direction: "credit" },
      { date: "2026-01-15", description: "RENT PAYMENT", amount: 1500, direction: "debit" },
      { date: "2026-01-28", description: "NORTHWIND LTD WIRE", amount: 1000, direction: "credit" },
    ],
  })),
  // Payer-name equivalence: "is this bank line from this client?"
  "payer-match": ({ prompt }) => {
    const a = (prompt.match(/BANK_LINE:\s*(.+)/) || [])[1] || "";
    const b = (prompt.match(/CLIENT:\s*(.+)/) || [])[1] || "";
    const na = norm(a), nb = norm(b);
    const words = String(b).toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4);
    const same = !!nb && (na.includes(nb) || nb.includes(na) || words.some((w) => String(a).toLowerCase().includes(w)));
    return { same, confidence: same ? 0.92 : 0.85, reason: same ? "Names match after removing bank words." : "Names differ." };
  },
  // Confidential words in OCR output: returns word indexes to hide.
  redact: ({ prompt }) => {
    const words = ((prompt.match(/WORDS:\s*([\s\S]+)/) || [])[1] || "").split(/\s+/).filter(Boolean);
    const hide = [];
    words.forEach((w, i) => {
      const bare = w.replace(/^\d+:/, "");
      if (/@|\d{3}[-.)]\d{3}|\$\d|^[A-Z][a-z]+(Co|Labs|Studio|Corp)$/.test(bare) || /^[A-Z]{2,}$/.test(bare)
        || /^(bloom|studio|maya|okafor|llc|juniper|lane|sampletown|leo|brandt)[,.:]?$/i.test(bare)) hide.push(i);
    });
    return { hide, reasons: hide.map(() => "looks like a name, contact or amount") };
  },
  // Scope guard: quotes each request from the message; revisions are covered by a scope line about revisions.
  "scope-check": ({ prompt }) => {
    const scope = (prompt.match(/SCOPE:\n([\s\S]*?)\nMESSAGE:/) || [])[1] || "";
    const message = (prompt.match(/MESSAGE:\n([\s\S]*)$/) || [])[1] || "";
    const scopeLines = scope.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
    const parts = message.split(/(?<=[.!?])\s+|\n+/).map((x) => x.replace(/^(hi|hello)[^!.,]*[!.,]\s*/i, "").replace(/^(also|and|plus),?\s*/i, "").replace(/[?.!]+$/, "").trim())
      .filter((x) => /\b(could you|can you|can we|please|we'd love|would love|add|need|want)\b/i.test(x));
    return { requests: parts.map((request) => {
      const revision = /\b(tweak|change|adjust|fix|colou?rs?|revise)\b/i.test(request);
      const line = revision ? scopeLines.find((l) => /revision/i.test(l)) : null;
      return { request, inScope: line ? "yes" : "no", why: line ? "This is a small change, which the revision rounds cover." : "The agreed scope does not include this.", scopeQuote: line ? line.replace(/[.]$/, "") : null };
    }) };
  },
  // News: labels each headline with every chosen sector whose name appears in it, plus one sector that is not chosen (dropped by code).
  "news-labels": ({ prompt }) => {
    const ids = ((prompt.match(/sector ids: ([^\n]+)\./) || [])[1] || "").split(/,\s*/).filter(Boolean);
    const lines = [...prompt.matchAll(/^(\d+)\. (.+)$/gm)];
    return { items: lines.map(([, n, t]) => ({ index: Number(n), sectors: [...ids.filter((k) => (k === "tourism" && /tourism/i.test(t)) || (k === "design" && /illustrat/i.test(t))), ...(n === "1" ? ["health"] : [])] })) };
  },
  "news-sources": ({ prompt }) => {
    const ids = [...prompt.matchAll(/^([a-z0-9-]+): /gm)].map((m) => m[1]);
    return { ids: ids.filter((x) => x !== "gdelt").slice(0, 3).reverse(), others: [{ name: "Sample Design Weekly", url: "https://design-weekly.example.org/" }, { name: "Bad", url: "javascript:alert(1)" }] };
  },
  // Inbox triage: labels the last message (a thank-you) "other" and the rest by simple words; one wrong quote (dropped by code).
  "inbox-triage": ({ prompt }) => {
    const msgs = [...prompt.matchAll(/MESSAGE (\d+):\n([\s\S]*?)(?=\n\nMESSAGE \d+:|$)/g)].map((x) => [Number(x[1]), x[2]]);
    return { messages: msgs.map(([index, text]) => {
      const sents = text.split(/(?<=[.!?])\s+/);
      const first = (sents.find((x) => x.split(/\s+/).length >= 4) || sents[0] || "").replace(/[.!?]$/, "");
      if (/telegram|fee/i.test(text)) return { index, label: "lead", quote: first };
      if (/thanks|thank you/i.test(text)) return { index, label: "lead", quote: "we would love to hire you for a project" };
      if (/available|rates/i.test(text)) return { index, label: "lead", quote: first };
      return { index, label: /paid|payment/i.test(text) ? "payment" : "change", quote: first };
    }) };
  },
  // Contract check: quotes the sentence about revisions and the one about ownership; plus one made-up quote (dropped by code).
  "contract-check": ({ prompt }) => {
    const text = (prompt.match(/CONTRACT:\n([\s\S]*)$/) || [])[1] || "";
    const sents = text.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
    const pick = (re) => sents.find((x) => re.test(x));
    const flags = [];
    const rev = pick(/revision/i); if (rev) flags.push({ kind: "unlimited-revisions", quote: rev });
    const own = pick(/\b(rights|ownership)\b/i); if (own) flags.push({ kind: "ip-before-payment", quote: own });
    flags.push({ kind: "non-compete", quote: "The Designer agrees never to work for anyone else" });
    return { flags };
  },
  // Job posts: fit = share of the freelancer's skill words found in the post; quotes a vague or pushy sentence.
  "job-screen": ({ prompt }) => {
    const skills = ((prompt.match(/skills: (.+)/) || [])[1] || "").toLowerCase().match(/[a-z]{4,}/g) || [];
    const posts = [...prompt.matchAll(/POST (\d+):\n([\s\S]*?)(?=\n\nPOST \d+:|$)/g)].map((x) => [Number(x[1]), x[2]]);
    return { posts: posts.map(([index, text]) => {
      const hits = skills.filter((w) => text.toLowerCase().includes(w.slice(0, 6)));
      const vague = (text.match(/[^.!?]*\b(easy|quick money|asap|no questions)\b[^.!?]*/i) || [])[0];
      return { index, fit: Math.round(Math.min(1, hits.length / Math.max(2, skills.length / 2)) * 100) / 100,
        warnings: vague ? [{ quote: vague.trim(), why: "Vague or pushy wording." }] : [] };
    }) };
  },
};

// Text written on device from the facts in the prompt (writeOnDevice).
const field = (prompt, name) => ((prompt.match(new RegExp(`^${name}:\\s*(.+)$`, "m")) || [])[1] || "").trim();
const WRITE = {
  "news-chat": (prompt) => { const t = (prompt.match(/"title":"([^"]+)"/) || [])[1] || "this item"; return `The item “${t}” is a short headline, so it does not give the details. In general, news like this can matter to freelancers who work in that sector. Read the full article to see who it affects.`; },
  // Job post: the same facts as the app's draft, lightly re-worded (the app checks the facts are unchanged).
  "job-post": (prompt) => prompt.split("\n\n").slice(1).join("\n\n").replace(/^Freelancer looking for/, "Freelancer seeking").replace("already organised", "organised"),
  "change-order": (prompt) => {
    const items = [...prompt.matchAll(/^- (.+)$/gm)].map((m) => m[1]);
    const price = (prompt.match(/price for the extra work exactly as: ([^\n]+?)\.\n/) || [])[1];
    const days = (prompt.match(/extra time exactly as: (\d+) working days/) || [])[1];
    return `Hi,\n\nThank you, I love these ideas! They go a little beyond what we agreed (${items.join("; ")}), so I'd treat them as extra work.`
      + ` ${price ? `The price would be ${price}` : "I'll send you a quote"}${days ? `, with ${days} more working days` : ""}. The current work stays on schedule.\n\nBest,`;
  },
  "month-summary": (prompt) => [...prompt.matchAll(/^LINE \d+: (.+)$/gm)].map((m) => m[1].replace(" you received ", " you got ").replace(/^That is /, "That's ")).join("\n"),
  "timeline-insight": (prompt) => `Quick look: ${field(prompt, "SENTENCE").replace(/^./, (c) => c.toLowerCase())}`,
  "strength-tip": (prompt) => `Quick win: ${field(prompt, "TIP").replace(/^./, (c) => c.toLowerCase())}.`,
  reminder: (prompt) => {
    const firm = /TONE:\s*firm/i.test(prompt);
    const who = field(prompt, "CLIENT_GREETING") || "there";
    return `Hi ${who},\n\n${firm ? "I'm following up on" : "I hope you're well! A quick reminder about"} invoice ${field(prompt, "INVOICE")} for ${field(prompt, "AMOUNT")}, which was due on ${field(prompt, "DUE")}.`
      + `\n\n${firm ? "Please let me know by the end of this week when the payment will be made." : "Could you let me know when the payment is planned?"}\n\nThank you,`;
  },
};

// Text answers for `draft` and `planInCloud` (not JSON).
const TEXT = {
  "news-chat": () => "The headline does not give the details. Read the full article to see who it affects and when.",
  "contract-counter": () => "Thank you for sending the contract, I'm looking forward to this project. Before I sign, could we adjust a few points?\n---\nI'm happy to talk them through whenever suits you.",
  "cover-letter": () => "To whom it may concern,\n\nI am a freelance designer. I prepared the figures below myself, from my own bank statements and invoices, with an income passport you can check through the link I sent.",
  "case-study": () => "Challenge: a young brand needed a calm, recognisable identity.\nApproach: three rounds of sketches, one clear mark.\nResult: a full identity delivered on time. Client details are confidential.",
  proposal: () => "Hello! I read your post and I would love to help. Here is how I would approach it in three steps…",
};
const textFor = (task) => (TEXT[task] || (() => `[mock ${task}] Sample text.`))();

// ---------- model readiness ----------
let deviceState = "unknown"; // unknown | downloading | ready | unavailable
const listeners = new Set();
export const onDeviceState = (fn) => (listeners.add(fn), fn(deviceState));
const setState = (s, extra) => { deviceState = s; listeners.forEach((fn) => fn(s, extra)); };

export async function prepareDeviceModel() {
  if (settings.unavailable) {
    setState("unavailable", "The on-device model is not available on this browser (mock).");
    return deviceState;
  }
  for (const p of [0, 0.25, 0.5, 0.75, 1]) { setState("downloading", p); await wait(settings.delay / 4); }
  setState("ready");
  return deviceState;
}
export const deviceReady = () => deviceState === "ready";

// ---------- log ----------
const log = [];
const logListeners = new Set();
export const callLog = () => [...log];
export const onCallLog = (fn) => logListeners.add(fn);
function record(task, kind, source, cloudPayload, size = {}) {
  log.push({ task, kind, source, at: new Date().toISOString(), sentToCloud: source === "IN_CLOUD" ? cloudPayload || null : null, mock: true,
    inChars: size.inChars || 0, outChars: size.outChars || 0, images: size.images || 0, inTokens: null, outTokens: null });
  logListeners.forEach((fn) => fn());
  return source;
}

// ---------- helpers ----------
const parseJSON = (text) => {
  const t = String(text || "").replace(/^```(json)?/i, "").replace(/```$/, "").trim();
  return JSON.parse(t);
};
const failedOnce = new Set();
function fakeModelText(task, prompt, parts) { // prompt = the ORIGINAL prompt (retry notes excluded)
  const mode = settings.fail[task];
  if (mode === "all" || (mode === "once" && !failedOnce.has(task))) {
    failedOnce.add(task);
    return "Sure! Here is the data: {not json";
  }
  const fx = FIXTURES[task];
  const obj = fx ? fx({ prompt, parts, key: inputKey(prompt, parts) }) : { note: `no mock fixture for task "${task}"` };
  return "```json\n" + JSON.stringify(obj) + "\n```";
}

/** Same contract as ai.js readOnDevice. */
export async function readOnDevice({ task, prompt, parts = [], validate, tries = 2 }) {
  if (!deviceReady()) return { ok: false, needsConsent: true, problems: ["on-device model not ready"] };
  let problems = [];
  for (let i = 0; i < tries; i++) {
    try {
      await wait(settings.delay);
      const out = fakeModelText(task, prompt, parts);
      const data = parseJSON(out);
      problems = validate ? validate(data) : [];
      const source = record(task, "read", "ON_DEVICE", null, { inChars: prompt.length, outChars: out.length, images: parts.filter((p) => p?.inlineData).length });
      if (!problems.length) return { ok: true, data, source };
    } catch (e) {
      problems = [e?.message || "could not read"];
    }
  }
  return { ok: false, problems, needsConsent: true };
}

/** Same contract as ai.js writeOnDevice: on device only, throws when not ready. */
export async function writeOnDevice(task, prompt) {
  if (!deviceReady()) throw Object.assign(new Error("on-device model not ready"), { notReady: true });
  await wait(settings.delay);
  const text = (WRITE[task] || (() => `[mock ${task}] Sample text.`))(prompt);
  const source = record(task, "write", "ON_DEVICE", null, { inChars: prompt.length, outChars: text.length });
  return { text, source };
}

/** Same contract as ai.js draft: device when ready, otherwise cloud. */
export async function draft(task, prompt) {
  await wait(settings.delay);
  const text = textFor(task, prompt);
  const source = record(task, "draft", deviceReady() ? "ON_DEVICE" : "IN_CLOUD", { prompt }, { inChars: prompt.length, outChars: text.length });
  return { text, source };
}

/** Same contract as ai.js writeApproved: on device when ready, otherwise the (simulated) cloud. */
export async function writeApproved(task, instructions, approvedPayload) {
  await wait(settings.delay);
  const text = textFor(task, instructions);
  if (deviceReady() && settings.fail?.[task] === "device") throw new Error("simulated on-device failure");
  const source = record(task, "approved", deviceReady() ? "ON_DEVICE" : "IN_CLOUD", approvedPayload, { inChars: buildCloudPrompt(instructions, approvedPayload).length, outChars: text.length });
  return { text, source };
}

/** Same contract as ai.js planInCloud. */
export async function planInCloud(task, instructions, approvedPayload) {
  await wait(settings.delay);
  const text = textFor(task, instructions);
  record(task, "plan", "IN_CLOUD", approvedPayload, { inChars: buildCloudPrompt(instructions, approvedPayload).length, outChars: text.length });
  return text;
}
