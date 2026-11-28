// "For developers" panel: where each AI call ran, token estimates and the cloud cost saved by running on device.
// All numbers are computed by code from the call log (web/devpanel/costs.js); the price is a stated assumption.
import { esc, icon } from "../ui.js";
import { donut } from "../illustrations.js";
import { summarize, usd } from "../devpanel/costs.js";
import { PRICE, ESTIMATE, CLOUD_MODEL } from "../ai-config.js";
import { FIREBASE_VERSION } from "../firebase-version.js";

export const title = "For developers";
export const lead = "How Quiet Proof uses hybrid AI in this session: what ran on this device, what went to the cloud, and what that would cost.";

const n = (x) => new Intl.NumberFormat("en-US").format(Math.round(x));
const TASKS = {
  "doc-kind": "Tell what kind of document it is", invoice: "Read an invoice", receipt: "Read a receipt", statement: "Read a bank statement", "payer-match": "Match a payer name",
  redact: "Find names in a work sample", reminder: "Write a payment reminder", "scope-check": "Check a message against the scope", "change-order": "Write a change-order reply", "job-screen": "Check job posts", proposal: "Write a proposal", "cover-letter": "Write a cover letter", "case-study": "Write a case study",
};

let current = null, hooked = false;

export function render(root, ctx) {
  const paint = () => {
    if (!root.isConnected) return;
    const s = summarize(ctx.ai.callLog());
    const tasks = Object.entries(s.tasks);
    root.innerHTML = `
      <div class="grid">
        <div class="card wide">
          <h2>${icon("chip")} This session</h2>
          ${ctx.aiMode === "mock" ? `<p class="state-msg warn small">${icon("flask")}<span>Sample mode: answers are simulated, so the token numbers are examples.</span></p>` : ""}
          <div class="dev-top">
            ${donut(s.device.calls, s.cloud.calls)}
            <div class="dev-stats">
              <div class="dev-stat"><span class="small muted">AI calls on this device</span><b>${s.device.calls}</b></div>
              <div class="dev-stat"><span class="small muted">AI calls in the cloud</span><b>${s.cloud.calls}</b></div>
              <div class="dev-stat"><span class="small muted">Tokens processed on device (cloud-equivalent${s.device.estimated ? ", estimate" : ""})</span><b>${n(s.device.input + s.device.output)}</b></div>
              <div class="dev-stat"><span class="small muted">Cloud cost saved${s.device.estimated ? " (estimate)" : ""}</span><b>${usd(s.savedUSD)}</b></div>
              <div class="dev-stat"><span class="small muted">Cloud cost of approved requests${s.cloud.estimated ? " (estimate)" : ""}</span><b>${usd(s.paidUSD)}</b></div>
            </div>
          </div>
          <p class="how">Saved = what the on-device calls would have cost with ${esc(PRICE.model)} in the cloud. At the same mix of tasks as
            these, that is about <b>${s.device.calls ? usd((s.savedUSD / s.device.calls) * 1000) : "$0"}</b> per 1,000 on-device AI calls (estimate), and the content
            of those calls never leaves the device.</p>
        </div>
        <div class="card wide">
          <h2>${icon("log")} Calls by task</h2>
          ${tasks.length ? `<div class="table-wrap"><table class="pay"><thead><tr><th scope="col">Task</th><th scope="col" class="num">On device</th><th scope="col" class="num">Cloud</th></tr></thead>
            <tbody>${tasks.map(([t, c]) => `<tr><td>${esc(TASKS[t] || t)}</td><td class="num" data-label="On device">${c.device}</td><td class="num" data-label="Cloud">${c.cloud}</td></tr>`).join("")}</tbody></table></div>`
            : `<p class="small muted">No AI calls yet in this session. Add documents or a work sample to see them here.</p>`}
        </div>
        <div class="card">
          <h3>${icon("chip")} How each task is routed</h3>
          <ul class="checklist small">
            <li><b>Documents and work samples:</b> on device only (Gemini Nano in Chrome, Firebase AI Logic <code>ONLY_ON_DEVICE</code>). Never sent to the cloud.</li>
            <li><b>Payment reminders and change-order replies:</b> on device only (<code>ONLY_ON_DEVICE</code>); they name clients and amounts. Without private AI, reminders use a template written by code.</li>
            <li><b>Cover letter, case study and job proposal:</b> on device when Gemini Nano is ready, otherwise cloud (<code>PREFER_ON_DEVICE</code>, cloud model <code>${esc(CLOUD_MODEL)}</code>); always after you approve the exact data. If the on-device call fails, the same approved data goes to <code>${esc(CLOUD_MODEL)}</code>.</li>
            <li><b>Every amount, ratio and date</b> is computed by code, not by AI.</li>
          </ul>
          <p class="small muted">Firebase JS SDK ${esc(FIREBASE_VERSION)} · AI layer: ${esc(ctx.aiMode)} · on-device model: ${esc(ctx.device.state)}</p>
        </div>
        <div class="card">
          <h3>${icon("info")} Assumptions</h3>
          <ul class="checklist small">
            <li>Price: ${esc(PRICE.model)}, Gemini Developer API paid tier, $${PRICE.inputPerM.toFixed(2)} per 1M input tokens and $${PRICE.outputPerM.toFixed(2)} per 1M output tokens
              (checked ${esc(PRICE.checked)}). Source: <a href="${esc(PRICE.source)}" target="_blank" rel="noopener">${esc(PRICE.source)} <span class="sr-only">(opens in a new tab)</span></a>. The free tier costs $0.</li>
            <li>When a response does not report its token count, tokens are estimated: about ${ESTIMATE.charsPerToken} characters per token,
              and ${n(ESTIMATE.tokensPerImage)} tokens per picture (pictures are scaled to 1024 px or less: at most 4 tiles of 258 tokens). Source:
              <a href="${esc(ESTIMATE.source)}" target="_blank" rel="noopener">${esc(ESTIMATE.source)} <span class="sr-only">(opens in a new tab)</span></a>.</li>
            <li>Small pictures use fewer tiles, so the picture estimate (and the saving) may be a little high. Calls that failed are not counted.</li>
            <li>The on-device model itself has no per-call cost; Chrome downloads it once.</li>
          </ul>
        </div>
      </div>`;
  };
  current = paint;
  if (!hooked) { ctx.ai.onCallLog?.(() => current?.()); hooked = true; } // one listener for the whole session
  paint();
}
