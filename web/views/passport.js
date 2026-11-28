// Passport tab. The shell shows the empty state; later items add intake, cross-checks and the passport itself.
import { esc, icon, snackbar } from "../ui.js";
import { t, th } from "../i18n/i18n.js";
import { logEvent } from "../privacy-log.js";
import { passportCard } from "../illustrations.js";
import { mount as mountDocs } from "./documents.js";
import { mount as mountChecks } from "./checks.js";
import { mount as mountStrength } from "./strength.js";
import { mount as mountTimeline } from "./timeline.js";
import { mount as mountMonth } from "./month.js";
import { mount as mountTamper } from "./tamper.js";
import { mount as mountBuilder } from "./passport-builder.js";
import { mount as mountLetter } from "./cover-letter.js";

export const title = "Income passport";
export const lead = "Prove what you earn without handing over your statements. Your documents are read on this device; you choose what to share.";

function aiCard({ state, extra }) {
  if (state === "ready") return "";
  if (state === "downloading") {
    const pct = typeof extra === "number" ? Math.round(extra * 100) : 0;
    return `<h2>${icon("lock")} ${th("Preparing private AI… {pct}%", { pct })}</h2><div class="progress" aria-hidden="true"><i style="width:${pct}%"></i></div><p class="muted">${th("This happens once. You can keep using the app.")}</p>`;
  }
  if (state === "unavailable") return `<h2>${icon("info")} ${th("Private AI is not available in this browser")}</h2>
    <p class="muted">${th("Nothing has been sent anywhere. Your documents wait on this device; CSV statements are still read by code.")}</p>
    <div class="btn-row"><a class="btn ghost" href="#model">${th("What can I do?")}</a></div>`;
  return `<h2>${icon("lock")} ${th("Private AI is not set up yet")}</h2>
    <p class="muted">${th("Quiet Proof reads your documents with an AI model that runs inside this browser. Set it up once; it then works offline.")}</p>
    <div class="btn-row"><a class="btn" href="#model">${th("Set up private AI")}</a></div>`;
}

/** Called by the app when the on-device model state changes (no full re-render). */
export function onDevice(root, ctx) {
  const card = root.querySelector("#ai-cta");
  if (!card) return;
  card.innerHTML = aiCard(ctx.device);
  card.hidden = !card.innerHTML.trim();
  // Documents saved while the model was not ready are read as soon as it is.
  if (ctx.device.state === "ready" && root._docs) root._docs.readWaiting().then(() => root._docs.refresh?.());
}

export function render(root, ctx) {
  const first = (ctx.demoProfile || ctx.profile).first;
  root.innerHTML = `
    <div class="grid">
      <div class="card wide" id="ai-cta" aria-live="polite"></div>
      <div class="card wide empty" id="no-docs">
        ${passportCard()}
        <h2>${th("No documents yet")}</h2>
        <p>${th("Add bank statements and invoices. {name}'s documents never leave this device.", { name: first })}</p>
        <div class="btn-row" style="justify-content:center">
          <button class="btn" id="start-demo">${icon("passport")}${th("See it with {name}'s sample", { name: first })}</button>
        </div>
        <p class="small muted" id="start-demo-note">${th("Loads 12 months of fictional statements and 18 invoices, checks them on this device and builds a passport. If private AI is not set up yet, Chrome starts its one-time download.")}</p>
      </div>
      <div class="wide-slot" id="docs-slot"></div>
      <div class="wide-slot" id="checks-slot"></div>
      <div class="wide-slot" id="month-slot"></div>
      <div class="wide-slot" id="timeline-slot"></div>
      <div class="wide-slot" id="strength-slot"></div>
      <div class="wide-slot" id="tamper-slot"></div>
      <div class="wide-slot" id="builder-slot"></div>
      <div class="wide-slot" id="letter-slot"></div>
      <div class="card"><div class="card-icon">${icon("passport")}</div><h3>${th("What you can prove")}</h3>
        <p class="small muted">${th("Average monthly income, months above an amount, income compared with a rent, and how much comes from your largest clients.")}</p></div>
      <div class="card"><div class="card-icon">${icon("checkCircle")}</div><h3>${th("How strong is each proof?")}</h3>
        <p class="small muted">${th("Each payment is **self-reported**, **documented**, **cross-checked** (invoice matches a deposit) or **client-confirmed**.")}</p></div>
    </div>`;
  const checks = mountChecks(root.querySelector("#checks-slot"), ctx);
  root._month = mountMonth(root.querySelector("#month-slot"), ctx);
  root._timeline = mountTimeline(root.querySelector("#timeline-slot"), ctx);
  root._strength = mountStrength(root.querySelector("#strength-slot"), ctx);
  root._tamper = mountTamper(root.querySelector("#tamper-slot"), ctx);
  root._builder = mountBuilder(root.querySelector("#builder-slot"), ctx);
  root._letter = mountLetter(root.querySelector("#letter-slot"), ctx, root._builder);
  ctx.onDocs = (docs) => {
    ctx.docs = docs;
    const e = root.querySelector("#no-docs"); if (e) e.hidden = docs.length > 0;
    checks.update(docs);
    root._tamper?.refresh(); // documents changed: an old result no longer applies
  };
  root._docs = mountDocs(root.querySelector("#docs-slot"), ctx);
  root.querySelector("#start-demo").onclick = () => startDemo(root, ctx);
  onDevice(root, ctx);
  if (ctx.sampleOnOpen) { ctx.sampleOnOpen = false; startDemo(root, ctx); } // asked for from the welcome screen
}

/** "See it with Ana's sample" from another screen (the welcome screen): open the passport and run the same sample flow. */
export function openSample(ctx) {
  ctx.sampleOnOpen = true;
  ctx.go("passport");
}

/**
 * One click from an empty passport to a finished one, with Ana's fictional sample: prepare private AI (this click is the
 * user gesture Chrome needs), add the sample documents, wait for the checks, then show the passport.
 */
async function startDemo(root, ctx) {
  const btn = root.querySelector("#start-demo");
  const first = (ctx.demoProfile || ctx.profile).first;
  const label = `${icon("passport")}${th("See it with {name}'s sample", { name: first })}`;
  if (btn.disabled) return;
  btn.disabled = true; btn.innerHTML = `${icon("hourglass")}${th("Loading the sample…")}`;
  try {
    if (!["ready", "downloading", "unavailable"].includes(ctx.device.state)) {
      logEvent("Started preparing private AI (one-time download by Chrome)", "note"); // log entries stay in English
      ctx.ai.prepareDeviceModel().catch(() => {});
    }
    snackbar(t("Loading {name}'s fictional sample. Checking it on this device…", { name: first }));
    const { demoDocuments } = await import("../demo.js");
    await root._docs.add(await demoDocuments());
    // Wait (up to 20 s) for the passport card; documents read by private AI keep arriving after that.
    for (let t = 0; t < 80 && root.isConnected; t++) {
      const card = root.querySelector("#pp-card");
      if (card && !card.hidden) {
        card.scrollIntoView({ behavior: "smooth", block: "start" });
        const h = card.querySelector("h2"); h?.setAttribute("tabindex", "-1"); h?.focus({ preventScroll: true });
        snackbar(t("This is the passport {name} could share. Choose what to show, then create a signed link.", { name: first }));
        return;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!root.isConnected) return; // the user left this screen: say nothing there
    const docs = root.querySelector("#docs-card");
    docs?.scrollIntoView({ behavior: "smooth" });
    const h = docs?.querySelector("h2"); h?.setAttribute("tabindex", "-1"); h?.focus({ preventScroll: true });
    snackbar(t("Sample added. Some documents need a look; see the list."));
  } catch {
    snackbar(t("The sample files could not be loaded."));
  } finally {
    // Ready again if the user later removes the sample and the empty screen comes back.
    btn.disabled = false; btn.innerHTML = label;
  }
}
