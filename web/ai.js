// Hybrid AI layer: Firebase AI Logic with Gemini Nano on device and Gemini in the cloud.
//
// Rules this module enforces:
// - Documents (receipts, statements, contracts, emails) are read ON DEVICE only.
//   If the on-device model is not ready, nothing is sent to the cloud unless the
//   user approves the exact payload first (the "privacy receipt").
// - The cloud model only receives anonymized totals (plans, explanations, letters).
// - Every answer is validated by code; the AI never computes money amounts.
// - Every call is logged with where it ran (inferenceSource), for the privacy
//   counter shown to the user and the cost panel shown to developers.

import { app, CDN } from "./firebase-app.js";
import { buildCloudPrompt } from "./cloud/payloads.js";
import { CLOUD_MODEL } from "./ai-config.js";

const { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } = await import(`${CDN}/firebase-ai.js`);

const ai = getAI(app, { backend: new GoogleAIBackend() });

// Documents: on device only. The app catches the error and asks the user before
// using `cloudReader` with an anonymized version of the content.
const deviceReader = getGenerativeModel(ai, {
  mode: InferenceMode.ONLY_ON_DEVICE,
  onDeviceParams: {
    createOptions: {
      expectedInputs: [{ type: "text", languages: ["en"] }, { type: "image" }],
      expectedOutputs: [{ type: "text", languages: ["en"] }],
    },
  },
});

// Writing from data the user already approved in the privacy receipt (cover letter, case study, proposal):
// on this device when Gemini Nano is ready, otherwise Gemini in the cloud. See writeApproved().
const drafter = getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE, inCloudParams: { model: CLOUD_MODEL } });

// Plans and explanations from anonymized totals: cloud.
const planner = getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams: { model: CLOUD_MODEL } });

// ---------- model readiness ----------
let deviceState = "unknown"; // unknown | downloading | ready | unavailable
const listeners = new Set();
export const onDeviceState = (fn) => (listeners.add(fn), fn(deviceState));
const setState = (s, extra) => { deviceState = s; listeners.forEach((fn) => fn(s, extra)); };

// Must be called from a user gesture (button click), per the Chrome Prompt API.
export async function prepareDeviceModel() {
  try {
    setState("downloading", 0);
    await deviceReader.initializeDeviceModel((p) => setState("downloading", p));
    setState("ready");
  } catch (e) {
    setState("unavailable", e?.message);
  }
  return deviceState;
}
export const deviceReady = () => deviceState === "ready";

// After a reload: if Chrome already has the model, get ready without a click (no download, so no user gesture needed).
(async () => {
  try {
    const LM = globalThis.LanguageModel;
    if (!LM?.availability) return;
    const a = await LM.availability({ expectedInputs: [{ type: "text", languages: ["en"] }, { type: "image" }], expectedOutputs: [{ type: "text", languages: ["en"] }] });
    if (a !== "available" || deviceState !== "unknown") return;
    await deviceReader.initializeDeviceModel?.(() => {});
    if (deviceState === "unknown") setState("ready");
  } catch { /* stay "unknown": the user can press Prepare private AI */ }
})();

// ---------- log for the privacy counter and the cost panel ----------
// Each entry: { task, kind: "read" | "write" | "draft" | "approved" | "plan", source: "ON_DEVICE" | "IN_CLOUD", at, sentToCloud }.
// sentToCloud is exactly what left the device (null when the task ran on device).
const log = [];
const logListeners = new Set();
export const callLog = () => [...log];
export const onCallLog = (fn) => logListeners.add(fn);
// size = { inChars, outChars, images } for the developer panel's token estimate; real token counts are used when the
// response reports them (usageMetadata).
function record(task, kind, response, cloudPayload, size = {}) {
  // The SDK reports e.g. "on_device" / "in_cloud"; normalise to "ON_DEVICE" / "IN_CLOUD" for the badges and the log.
  // If the SDK does not say, assume the cloud for anything that may run there (never claim "on device" by guess).
  const raw = response?.inferenceSource || (["plan", "draft", "approved"].includes(kind) ? "IN_CLOUD" : "ON_DEVICE");
  const source = /cloud/i.test(String(raw)) ? "IN_CLOUD" : "ON_DEVICE";
  const u = response?.usageMetadata || {};
  log.push({ task, kind, source, at: new Date().toISOString(), sentToCloud: source === "IN_CLOUD" ? cloudPayload || null : null,
    inChars: size.inChars || 0, outChars: size.outChars || 0, images: size.images || 0,
    inTokens: Number.isFinite(u.promptTokenCount) ? u.promptTokenCount : null, outTokens: Number.isFinite(u.candidatesTokenCount) ? u.candidatesTokenCount + (u.thoughtsTokenCount || 0) : null }); // thinking tokens are billed as output
  logListeners.forEach((fn) => fn());
  return source;
}

// ---------- helpers ----------
const parseJSON = (text) => {
  const t = String(text || "").replace(/^```(json)?/i, "").replace(/```$/, "").trim();
  return JSON.parse(t);
};

/**
 * Read a document on device and return validated JSON.
 * @param {object} p
 * @param {string} p.task       label for the log, e.g. "receipt"
 * @param {string} p.prompt     instructions + JSON shape
 * @param {Array}  p.parts      extra parts, e.g. [{ inlineData: { mimeType, data } }]
 * @param {(obj) => string[]} p.validate  returns a list of problems ([] = ok)
 * @param {number} [p.tries=2]
 * @returns {{ ok: boolean, data?: object, problems?: string[], source?: string, needsConsent?: boolean }}
 */
export async function readOnDevice({ task, prompt, parts = [], validate, tries = 2 }) {
  if (!deviceReady()) return { ok: false, needsConsent: true, problems: ["on-device model not ready"] };
  let problems = [];
  for (let i = 0; i < tries; i++) {
    try {
      const fix = problems.length ? `\nYour last answer had problems: ${problems.join("; ")}. Return valid JSON only.` : "";
      const res = await deviceReader.generateContent([prompt + fix, ...parts]);
      const out = res.response.text();
      const data = parseJSON(out);
      problems = validate ? validate(data) : [];
      const source = record(task, "read", res.response, null, { inChars: (prompt + fix).length, outChars: out.length, images: parts.filter((p) => p?.inlineData).length });
      if (!problems.length) return { ok: true, data, source };
    } catch (e) {
      problems = [e?.message || "could not read"];
    }
  }
  return { ok: false, problems, needsConsent: true };
}

/**
 * Text written ON DEVICE ONLY (never falls back to the cloud): for drafts that contain private details such as a
 * client's name or an amount. Throws when the on-device model is not ready; the app then uses its own template.
 */
export async function writeOnDevice(task, prompt) {
  if (!deviceReady()) throw Object.assign(new Error("on-device model not ready"), { notReady: true });
  const res = await deviceReader.generateContent(prompt);
  const text = res.response.text().trim();
  const source = record(task, "write", res.response, null, { inChars: prompt.length, outChars: text.length });
  return { text, source };
}

/** Short text draft; may run on device or in the cloud (no private documents here). */
export async function draft(task, prompt) {
  const res = await drafter.generateContent(prompt);
  const source = record(task, "draft", res.response, { prompt }, { inChars: prompt.length, outChars: res.response.text().length });
  return { text: res.response.text().trim(), source };
}

/**
 * Hybrid writing with a payload the user has already approved in the privacy receipt: Firebase AI Logic runs it on this
 * device when Gemini Nano is available and falls back to the cloud when it is not (PREFER_ON_DEVICE). The log records
 * where it really ran (inferenceSource), and lists the payload as sent only when it ran in the cloud.
 */
export async function writeApproved(task, instructions, approvedPayload) {
  const sent = buildCloudPrompt(instructions, approvedPayload);
  const res = await drafter.generateContent(sent);
  const text = res.response.text().trim();
  const source = record(task, "approved", res.response, approvedPayload, { inChars: sent.length, outChars: text.length });
  return { text, source };
}

/**
 * Cloud call with a payload the user has already approved.
 * `approvedPayload` is exactly what was shown in the privacy receipt.
 */
export async function planInCloud(task, instructions, approvedPayload) {
  const sent = buildCloudPrompt(instructions, approvedPayload);
  const res = await planner.generateContent(sent);
  record(task, "plan", res.response, approvedPayload, { inChars: sent.length, outChars: res.response.text().length });
  return res.response.text().trim();
}
