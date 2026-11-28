// Work area: clients, invoices, projects & time, and the helpers for client messages and contracts. Everything here runs
// on this device (the contract re-wording and job proposals ask first, with the privacy receipt).
import { icon } from "../ui.js";
import { th } from "../i18n/i18n.js";
import { mountTriage } from "./triage.js";
import { mountContract } from "./contract.js";
import { mountScope } from "./scope.js";
import { mountJobs } from "./jobs.js";

export const title = "Work";
export const lead = "Your clients, invoices and hours, and help with client messages, contracts and new jobs.";

export function render(root, ctx) {
  root.innerHTML = `<div class="grid">
    <div class="card wide" id="wk-links"><h2>${icon("person")} ${th("Clients, invoices and time")}</h2>
      <p class="small muted">${th("Each client's invoices, payments and on-time record; invoices and payment receipts with a PDF made on this device; hours per project, ready to invoice.")}</p>
      <div class="btn-row"><a class="btn tonal small-btn" href="#clients">${th("Clients")}</a><a class="btn tonal small-btn" href="#invoices">${th("Invoices")}</a><a class="btn tonal small-btn" href="#time">${th("Projects & time")}</a></div></div>
    <div class="wide-slot" id="tr-slot"></div><div class="wide-slot" id="ct-slot"></div><div class="wide-slot" id="sg-slot"></div><div class="wide-slot" id="jb-slot"></div></div>`;
  mountTriage(root.querySelector("#tr-slot"), ctx);
  mountContract(root.querySelector("#ct-slot"), ctx);
  mountScope(root.querySelector("#sg-slot"), ctx);
  mountJobs(root.querySelector("#jb-slot"), ctx);
}
