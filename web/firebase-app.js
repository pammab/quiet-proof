// One Firebase app for the whole page (AI Logic, App Check, Firestore, Auth), loaded from the official CDN.
// Importing this module fails when the CDN cannot be reached; callers handle that (see ai-loader.js, cloud-store.js).
import { firebaseConfig, appCheckSiteKey } from "./firebase-config.js";

// Firebase JS SDK version (AI Logic hybrid inference needs >= 12.5).
import { FIREBASE_VERSION } from "./firebase-version.js";
export { FIREBASE_VERSION };
export const CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;

const { initializeApp } = await import(`${CDN}/firebase-app.js`);
const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import(`${CDN}/firebase-app-check.js`);

export const app = initializeApp(firebaseConfig);

// App Check protects AI Logic and Firestore. On localhost we use a debug token.
if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
  self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
}
initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
