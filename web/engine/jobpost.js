// "Create a job post" (Verify your books): a short post asking for an accountant, made from Ana's needs only — no names,
// no amounts from her documents, no documents. Code writes it; private AI may re-word it on the device, and the re-worded
// post is kept only if it passes checkPost (same facts, nothing added). Pure (browser + Node).
export const SERVICES = { review: "a review of my income and expense records", quarterly: "a check of my quarterly estimated tax", annual: "preparing my annual tax return", setup: "setting up simple bookkeeping" };
export const LANGS = ["English", "Portuguese", "Spanish", "Chinese"];

const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export function cleanNeeds(n = {}, today = localToday()) {
  const int = (v, lo, hi) => { const x = Math.round(Number(v)); return Number.isFinite(x) && x >= lo && x <= hi ? x : null; }; // round first, then check
  const d = String(n.deadline || "");
  const real = /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + "T00:00:00Z").toISOString().slice(0, 10) === d; // no 2027-02-30
  return {
    service: SERVICES[n.service] ? n.service : "review",
    year: int(n.year, 2015, 2035),
    docs: int(n.docs, 1, 9999),
    budget: int(n.budget, 1, 99999),
    language: LANGS.includes(n.language) ? n.language : "English",
    deadline: real && d >= today ? d : null,
  };
}
const dateText = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
/** The post, written by code from the needs only. */
export function draftPost(needs) {
  const n = cleanNeeds(needs);
  const lines = [
    `Freelancer looking for a CPA or enrolled agent for ${SERVICES[n.service]}${n.year ? ` (tax year ${n.year})` : ""}.`,
    n.docs ? `About ${n.docs} documents (bank statements, invoices and receipts), already organised by month.` : "Documents (bank statements, invoices and receipts) are already organised by month.",
    `I can share them in a private, time-limited review room.`,
    n.budget ? `Budget: up to $${n.budget.toLocaleString("en-US")}.` : "",
    n.deadline ? `Needed by ${dateText(n.deadline)}.` : "",
    n.language !== "English" ? `I would prefer to work in ${n.language} (English is fine too).` : "",
    `Please mention your credential (CPA, EA or attorney) and your PTIN.`,
  ].filter(Boolean);
  return { title: `Accountant needed: ${SERVICES[n.service]}`.slice(0, 90), body: lines.join("\n"), needs: n };
}
/** Prompt for re-wording on the device (no private data in it). */
export const postPrompt = (post) => `Rewrite this job post so it reads naturally. Keep every fact (numbers, dates, language, credentials) exactly; add nothing; no greeting or sign-off; plain text, at most 8 lines.\n\n${post.body}`;
// Words the AI may add to the code's post (everything else must come from the post itself).
const NEUTRAL = new Set(("a an the and or for with my i i'm am is are to of in by on at it can will be please include your you " +
  "seeking looking need needs needed help who which that also about around approximately roughly up organized organised sorted " +
  "prefer preferred preference fine too ok okay well share shared them these those all each this would like want hire hiring " +
  "find work working via through within before due deadline have has experienced experience st nd rd th").split(" "));
const words = (s) => String(s).toLowerCase().replace(/[’']/g, "'").match(/[a-z][a-z']*/g) || [];
/**
 * Keep the AI wording only when it uses the post's own words (plus a few neutral ones), keeps every number, the full
 * deadline, the tax year, the language and the service, and adds no contact details. Otherwise the code's post is used.
 */
export function checkPost(text, post) {
  const t = String(text || "").trim();
  if (!t || t.length > 1200 || t.split("\n").filter((l) => l.trim()).length > 8) return null;
  const allowed = new Set([...words(post.title), ...words(post.body)]);
  if (words(t).some((w) => !allowed.has(w) && !NEUTRAL.has(w))) return null; // other languages, "per hour", "WhatsApp", "no EAs"…
  const nums = (s) => (s.match(/\d[\d,.]*/g) || []).map((x) => x.replace(/[,.]$/, ""));
  const want = nums(post.body), got = nums(t);
  if (!want.every((x) => got.includes(x)) || got.some((x) => !want.includes(x))) return null;
  const n = post.needs || {};
  const must = [
    n.year && `tax year ${n.year}`, n.budget && `$${n.budget.toLocaleString("en-US")}`,
    n.deadline && dateText(n.deadline), n.language !== "English" && n.language, SERVICES[n.service], "CPA", "PTIN",
  ].filter(Boolean);
  if (!must.every((m) => t.toLowerCase().includes(String(m).toLowerCase()))) return null;
  if (/@|https?:|www\.|\+?\d{3}[\s-]\d{3}/i.test(t)) return null;
  // The budget stays a one-off amount; the language preference names the chosen language first; both credentials stay.
  if (/\$[\d,]+\s*(a|per|by|each|every)\s+(month|hour|week|year|day)/i.test(t)) return null;
  if (n.language && n.language !== "English") {
    const s = t.split(/[.\n]/).find((x) => /prefer/i.test(x)) || "";
    const L = s.toLowerCase().indexOf(n.language.toLowerCase()), E = s.toLowerCase().indexOf("english");
    if (L < 0 || (E >= 0 && E < L)) return null; // the chosen language must be the preferred one
  }
  if (!/\b(EA|enrolled agent)\b/i.test(t)) return null;
  return t;
}
