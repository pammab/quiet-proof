// "On this page": a small list under each page's lead, one short sentence per feature (each starts with a verb). It can
// be closed; open or closed is remembered per page in this browser (a convenience only: it works without storage).
import { esc } from "../ui.js";
import { t, th } from "../i18n/i18n.js";

const FEATURES = () => ({
  work: [th("Sort client messages into leads, payments, change requests and scam risks."), th("Check a contract for risky clauses before you sign."),
    th("Spot requests outside the agreed scope and price them."), th("Screen a job post for warning signs and draft a proposal.")],
  documents: [th("Add statements, invoices and receipts — read on this device."), th("Find any document by word, date or amount."),
    th("Reconcile statements: check the totals and match invoices to deposits."), th("See how each payment is backed, from self-reported to client-confirmed.")],
  clients: [th("See each client's invoices, payments and on-time record."), th("Add clients found in your documents with one click.")],
  invoices: [th("Make an invoice as a PDF on this device."), th("Mark invoices as sent and record each payment."), th("Give your client a payment receipt.")],
  time: [th("Track hours per project with a timer or by hand."), th("Turn hours not yet billed into an invoice.")],
  passport: [th("Build an income passport from your checked documents."), th("Choose what to share: yes or no, a range or the exact amount."),
    th("Create a signed link, and revoke it at any time."), th("Write a short cover letter from your passport.")],
  portfolio: [th("Add work samples and hide client names, emails and logos."), th("Link a sample to a client's confirmation."),
    th("Write a short case study after you approve the exact text.")],
  confirmations: [th("Ask a client to confirm a payment and the work."), th("Follow each request and its answer.")],
  request: [th("Review what a landlord or lender asks to know."), th("Answer with a signed yes or no, without your documents.")],
  extras: [th("See what is safe to spend this month."), th("Set money aside in rent and tax pots.")],
  "money-taxes": [th("Estimate this quarter's tax from your own figures."), th("Change the rate and see the estimate follow.")],
  "money-reminders": [th("See late invoices with no matching deposit."), th("Draft a friendly or firm reminder to send.")],
  "money-accountant": [th("Download a pack for your accountant, made on this device."), th("Invite your accountant to a private review room."),
    th("Read their questions and answer them here.")],
  marketplace: [th("Browse sample accountant profiles (preview)."), th("Filter by language, rate, rating and specialty."),
    th("Try the demo steps — no real accountant, no real payment.")],
  news: [th("Pick your sectors and the sources you trust."), th("Read news with a sector label on every item."),
    th("Talk to AI about one item, after you approve what is sent.")],
  settings: [th("Change your name, profession and rent."), th("Set what passports share by default."), th("Add the names your bank uses for your clients."),
    th("Lock the app with a passkey."), th("Reset the demo or delete all your data.")],
  model: [th("Set up private AI once; it then works offline."), th("See what runs on this device and what may use the cloud.")],
  trust: [th("See what Quiet Proof does in each area."), th("Check why your documents stay on this device."), th("Lock the app with a passkey.")],
});

const KEY = "quietproof.onpage.v1";
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { return {}; } };
const save = (route, open) => { try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [route]: open })); } catch { /* not remembered */ } };

/** The list for `route` (HTML), or "" when the page has none. Open unless the person closed it on this page. */
export function onPageHTML(route) {
  const items = FEATURES()[route];
  if (!items?.length) return "";
  const open = !globalThis.__qpTourOn && read()[route] !== false; // closed during the guided demo (?tour=1), not saved
  return `<details class="onpage" id="onpage" data-route="${esc(route)}" ${open ? "open" : ""}>
    <summary>${th("On this page")}</summary>
    <ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul></details>`;
}
/** Remember open/closed when the person toggles it. */
export function wireOnPage(root) {
  const d = root.querySelector("#onpage");
  if (d) d.addEventListener("toggle", () => save(d.dataset.route, d.open));
}
export const onPageRoutes = () => Object.keys(FEATURES());
export const onPageLabel = () => t("On this page");
