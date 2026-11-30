// Checks for UI translations (node web/i18n/test-i18n.mjs): every English key used with t()/th() has a translation in
// each language file, with the same {placeholders} and the same number of **bold** marks; and the helpers work.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { LANGS, pickLang, setDict, t, th, monthName, useLang } from "./i18n.js";
import { TEXT as TAMPER_TEXT } from "../checks/tamper.js";

const here = dirname(fileURLToPath(import.meta.url)), web = join(here, "..");
// Files whose text is translated: the third-party pages (viewer, client confirmation, income request), the rent check card
// and the claim wording.
// The app's own screens (languages-3, first slice): the shell, the shared status badges, the Passport page's own cards,
// the trust screen, the app lock and the language line of the settings page.
export const TRANSLATED = ["verify.js", "confirm.js", "request.js", "passport/rentcard-view.js", "passport/claim-info.js", "engine/proof.js", "i18n/i18n.js",
  "app.js", "ui.js", "views/passport.js", "views/trust.js", "views/lock.js", "lock/lock.js", "views/settings.js",
  // languages-4: the Passport page's cards (the messages written by the checking code: see CODED below)
  "views/documents.js", "views/checks.js", "views/month.js", "views/timeline.js", "views/strength.js", "views/tamper.js",
  // languages-4b: the passport builder and the cover letter (the claim wording comes from engine/proof.js)
  "views/passport-builder.js", "views/cover-letter.js",
  // languages-5: the Portfolio, Client confirmations and the main Money card (cards mounted from other files stay English;
  // the email draft to the client, privacy-log lines and AI prompts stay English on purpose)
  "views/portfolio.js", "views/confirmations.js", "views/extras.js",
  // languages-5b: the rest of the Money page (payment reminders, the accountant pack, the review room) and the "Verify your
  // books" sheet (the reminder text for the client, the files in the pack, the room's items and chat, the job post and
  // privacy-log lines stay English on purpose)
  "views/reminders.js", "views/accountant.js", "views/room.js", "views/books.js",
  // languages-6: the Work area's overview, Clients, Invoices and Projects & time (the cards mounted on the overview from
  // other files, messages written by the invoice, client and time code, invoice states, payment methods, the invoice and
  // receipt PDFs, file names, the email text for the client and privacy-log lines stay English on purpose)
  "views/work.js", "views/clients.js", "views/invoices.js", "views/time.js",
  // languages-7: the Grow area (Industry news and its chat, the accountant preview), the rest of Profile & settings, the
  // Private AI page and the in-app answer to an income request (news items, sector names stored in settings, the AI prompts
  // and the chat payload, privacy-log lines, the sample profiles' names, messages written by other modules and what is
  // stored with the request stay English on purpose)
  "views/news.js", "views/news-chat.js", "views/marketplace.js", "views/model.js", "views/request.js",
  // languages-8: the Work area's tools (inbox triage, contract check, scope guard, job post check), the phone photo window
  // and the privacy receipt's frame (text pasted or typed by the person, AI prompts and the labels the AI returns, quotes and
  // reasons written by the AI or by other modules, drafts for clients, privacy-log lines, the QR code's content, and the
  // receipt's data, request text and the title, purpose and facts passed in by callers stay English on purpose)
  "views/triage.js", "views/contract.js", "views/scope.js", "views/jobs.js", "views/phone-capture.js", "cloud/receipt.js",
  // languages-6: "Translate on this device" for English text from AI or from outside (the translated text itself comes
  // from the browser's translator on this device, never from these dictionaries)
  "i18n/translate.js", "i18n/translate-ui.js",
  // the "Go to" menu of the long pages (its options are the cards' own headings, already translated)
  "views/jump.js",
  // compact notices after an action, "On this page" under each lead, and the "Reset demo" confirmation
  "views/notice.js", "views/onpage.js", "views/reset.js"];
// languages-9: messages written by the checking code itself. Each English message has a twin whose template is written
// as say("…") in these files (views show it with msg()); i18n/test-messages.mjs checks that each twin gives the English back.
export const CODED = ["checks/crosscheck.js", "checks/tamper.js", "engine/month.js", "engine/strength.js", "engine/timeline.js", "intake/messages.js"];
// App views whose title and lead (export const title / lead) are translated; the shell shows them with t().
export const TITLED = ["views/passport.js", "views/trust.js", "views/portfolio.js", "views/confirmations.js", "views/extras.js",
  "views/work.js", "views/clients.js", "views/invoices.js", "views/time.js",
  "views/news.js", "views/marketplace.js", "views/settings.js", "views/model.js", "views/request.js",
  // the Money area's sub-pages (Taxes, Reminders, Accountant; their cards come from views/extras.js)
  "views/money-taxes.js", "views/money-reminders.js", "views/money-accountant.js",
  // Work → Documents (its cards come from views/documents.js and views/checks.js)
  "views/work-documents.js"];
// Keys passed through a variable (link reasons from passport/link.js).
export const EXTRA = ["This link is incomplete or damaged.", "The passport data in this link cannot be read.", "The signature does not match: the content was changed after it was signed.",
  "The answer is missing.", "The signature is not valid.",
  // request/requests.js ROLE_LABEL and form problems; confirm/requests.js answer problems
  "Landlord", "Lender", "Client", "Someone else",
  "choose who is asking", "type the monthly income to prove (a whole amount greater than 0)", "choose a currency", "choose 3, 6 or 12 months",
  "the rent must be a whole amount greater than 0, or empty", "please answer both questions", "This request was not found.", "This request was already answered.",
  // The title, purpose and facts each caller passes to the privacy receipt (cloud/receipt.js shows them with tr() on screen;
  // the data and the request text stay English, and so does the title in the privacy log). A fact with a value is a
  // keyed sentence with a {placeholder} (the cover letter's fact with the person's name).
  "Write a case study", "Write a proposal", "Re-word the reply", "Ask AI about this news item", "Write a cover letter",
  "Your name as shown on the passport (“{name}”).",
  "AI will write a short case study from the text you checked.", "The picture is not sent. Words hidden in the picture (by word, box or brush) are replaced by [hidden], also in text you typed.",
  "Check the text for anything else private before approving.",
  "AI will write a short proposal for this job post.", "The job post (Quiet Proof tried to remove emails, phone numbers, links and handles: check the data above), your skills and your note. Nothing from your documents.",
  "AI will write a friendly opening and closing for your reply. The changes you ask for are written by the app. AI gets only that list, not your contract.", "Your contract text is not included: only the list of changes above.",
  "AI will answer your question about this news item.", "Only the news item, your question and this chat's last answers are included: none of your documents.",
  "AI will write a short letter from your passport claims.", "No documents, bank lines or payer names: only the claims exactly as your passport shows them, the period and the evidence counts."];
export function usedKeys() {
  const keys = new Set(EXTRA);
  for (const f of TRANSLATED) {
    const src = readFileSync(join(web, f), "utf8");
    for (const m of src.replace(/^\s*\/\/.*$/gm, "").matchAll(/\b(?:th?|tr)\(\s*"((?:[^"\\]|\\.)*)"/g)) keys.add(JSON.parse(`"${m[1]}"`));
  }
  for (const f of CODED) {
    const src = readFileSync(join(web, f), "utf8");
    for (const m of src.replace(/^\s*\/\/.*$/gm, "").matchAll(/\bsay\(\s*"((?:[^"\\]|\\.)*)"/g)) keys.add(JSON.parse(`"${m[1]}"`));
  }
  for (const f of TITLED) {
    const src = readFileSync(join(web, f), "utf8");
    for (const m of src.matchAll(/^export const (?:title|lead) = "((?:[^"\\]|\\.)*)";/gm)) keys.add(JSON.parse(`"${m[1]}"`));
  }
  for (const v of Object.values(TAMPER_TEXT)) keys.add(v); // shown with t(TEXT.x) in views/tamper.js
  return [...keys];
}
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
const bolds = (s) => `${(s.match(/\*\*/g) || []).length}/${(s.match(/__/g) || []).length}`;

const keys = usedKeys();
assert.ok(keys.length > 80, "the scan finds the keys");
for (const { code } of LANGS.filter((l) => l.code !== "en")) {
  const dict = JSON.parse(readFileSync(join(here, `${code}.json`), "utf8"));
  const missing = keys.filter((k) => !(k in dict));
  assert.deepEqual(missing, [], `${code}.json is missing ${missing.length} key(s): ${missing.slice(0, 5).join(" | ")}`);
  for (const k of keys) {
    assert.equal(holes(dict[k]), holes(k), `${code}: placeholders differ for "${k}"`);
    assert.equal(bolds(dict[k]), bolds(k), `${code}: bold marks differ for "${k}"`);
    assert.ok(dict[k].trim().length, `${code}: empty translation for "${k}"`);
  }
  const unused = Object.keys(dict).filter((k) => !keys.includes(k));
  assert.deepEqual(unused, [], `${code}.json has keys no code uses: ${unused.slice(0, 3).join(" | ")}`);
}
// helpers
assert.equal(pickLang(null, ["pt-BR", "en"]), "pt");
assert.equal(pickLang(null, ["zh-TW"]), "en", "traditional Chinese is not offered");
assert.equal(pickLang(null, ["zh-CN"]), "zh");
assert.equal(pickLang("es", ["pt-PT"]), "es");
assert.equal(pickLang("xx", ["fr-FR"]), "en");
setDict("pt", { "Valid until {date}.": "Válido até {date}.", "**Expired** on {date}.": "**Expirado** em {date}." });
assert.equal(t("Valid until {date}.", { date: "2026-12-01" }), "Válido até 2026-12-01.");
assert.equal(th("**Expired** on {date}.", { date: "<x>" }), "<b>Expirado</b> em &lt;x&gt;.");
assert.equal(th("**Expired** on {date}.", { date: "**typed**" }), "<b>Expirado</b> em **typed**.", "marks typed by a person are not styled");
assert.equal(t("Not translated {n}", { n: 2 }), "Not translated 2");
// Month names with a capital initial (the viewer page's header); English unchanged, Chinese has no case.
setDict("en", {});
assert.equal(monthName("2026-05", "long", { capital: true }), "May 2026");
setDict("pt", {}); await useLang("pt", async () => ({}));
assert.equal(monthName("2026-05", "long", { capital: true }), "Maio de 2026");
assert.equal(monthName("2026-05"), "maio de 2026", "without the option the language's own case stays");
await useLang("es", async () => ({}));
assert.equal(monthName("2026-05", "long", { capital: true }), "Mayo de 2026");
await useLang("zh", async () => ({}));
assert.equal(monthName("2026-05", "long", { capital: true }), "2026年5月");
await useLang("en", async () => ({}));
setDict("en", {});
console.log("translation checks passed");
