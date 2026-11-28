// Picks the AI layer for the app: the real one (`ai.js`), or the mock (`ai-mock.js`) when the URL has ?mock=1.
// If the real layer cannot load (offline, CDN blocked, bad config), the app still loads with a stub that
// explains why private AI is unavailable. App code imports from here, never from ai.js directly.
//
//   import { ai, aiMode, aiError } from "./ai-loader.js";
//   aiMode: "mock" | "live" | "unavailable"; aiError = plain message, aiErrorDetail = technical detail

const params = new URLSearchParams(location.search);
const wantMock = params.has("mock") && params.get("mock") !== "0";

function unavailableLayer(reason) {
  let state = "unavailable";
  const listeners = new Set();
  const log = [];
  return {
    onDeviceState: (fn) => (listeners.add(fn), fn(state, reason)),
    prepareDeviceModel: async () => { listeners.forEach((fn) => fn(state, reason)); return state; },
    deviceReady: () => false,
    readOnDevice: async () => ({ ok: false, needsConsent: true, problems: [reason] }),
    draft: async () => { throw new Error(reason); },
    writeOnDevice: async () => { throw Object.assign(new Error(reason), { notReady: true }); },
    planInCloud: async () => { throw Object.assign(new Error(reason), { notSent: true }); }, // nothing reached a network
    writeApproved: async () => { throw Object.assign(new Error(reason), { notSent: true }); },
    callLog: () => [...log],
    onCallLog: () => {},
  };
}

let ai, aiMode, aiError = null, aiErrorDetail = null;
if (wantMock) {
  ai = await import("./ai-mock.js");
  aiMode = "mock";
} else {
  try {
    ai = await import("./ai.js");
    aiMode = "live";
  } catch (e) {
    aiError = "Private AI could not load. You may be offline, or a network filter may block it. " +
      "Your documents stay on this device; reading is paused.";
    aiErrorDetail = String(e?.message || e);
    ai = unavailableLayer(aiError);
    aiMode = "unavailable";
  }
}

export { ai, aiMode, aiError, aiErrorDetail };
