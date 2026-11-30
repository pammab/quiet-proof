// Industry news: sectors, sources, fetching and labels. Pure (browser + Node): fetching is done by the caller with the
// URLs built here, and the answers are read here. Only public APIs that a browser can read are fetched (GDELT, Federal
// Register, Hacker News search); every other source is a link to its site. Each item gets sector labels: code's keyword
// match, plus private AI's labels on this device, kept only when they are among the sectors the user picked.

export const SECTORS = {
  design: "Design", software: "Software", marketing: "Marketing", writing: "Writing & media", photo: "Photo & video",
  consulting: "Consulting", finance: "Finance & accounting", education: "Education", health: "Health & wellness", legal: "Legal",
  architecture: "Architecture & construction", agriculture: "Agriculture", tourism: "Tourism & hospitality",
  retail: "Retail & e-commerce", gig: "Gig & delivery", creative: "Creative arts", nonprofit: "Non-profit", other: "Other",
};
/** Words that tie a headline to a sector (whole words, lower case). */
const KEYWORDS = {
  design: ["graphic design", "web design", "product design", "designer", "designers", "branding", "typography", "logo", "logos", "ux design", "graphic designer", "graphic designers", "illustration", "illustrator", "illustrators", "packaging", "figma", "adobe"],
  software: ["software", "developer", "developers", "programming", "programmer", "coding", "javascript", "python", "open source", "github", "web development", "app developers"],
  marketing: ["marketing", "advertising", "ads", "seo", "brand strategy", "ad campaign", "marketing campaign", "social media", "influencer", "influencers", "content marketing"],
  writing: ["journalism", "journalist", "writer", "writers", "publishing", "newsroom", "editors", "copywriting", "copywriter", "podcast", "podcasts", "newsletter", "newsletters"],
  photo: ["photography", "photographer", "camera", "cameras", "videographer", "film", "filmmaker", "filmmakers", "filmmaking", "lens", "video editing"],
  consulting: ["consulting", "consultant", "consultants", "management consulting", "advisory firm"],
  finance: ["tax", "taxes", "irs", "accounting", "accountant", "accountants", "cpa", "bookkeeping", "invoice", "invoicing", "1099", "small business", "self-employed", "deduction", "audit"],
  education: ["education", "school", "schools", "teacher", "teachers", "tutor", "tutors", "tutoring", "students", "university", "universities", "edtech", "online courses"],
  health: ["health", "healthcare", "wellness", "fitness", "nutrition", "therapy", "therapist", "clinic", "medical", "nurse", "nurses"],
  legal: ["law", "laws", "legal", "lawyer", "lawyers", "court", "courts", "regulation", "regulations", "lawsuit", "contracts", "copyright", "compliance", "classification rule"],
  architecture: ["architecture", "architect", "architects", "construction", "housing", "interior design", "building permits"],
  agriculture: ["agriculture", "agricultural", "farm", "farms", "farmer", "farmers", "crop", "crops", "usda", "livestock"],
  tourism: ["tourism", "tourist", "tourists", "travel", "hotel", "hotels", "hospitality", "airline", "airlines", "restaurant", "restaurants"],
  retail: ["retail", "retailer", "retailers", "ecommerce", "e-commerce", "online store", "online stores", "etsy", "shopify", "amazon sellers", "consumer spending"],
  gig: ["gig", "gig workers", "gig economy", "freelance", "freelancer", "freelancers", "independent contractor", "independent contractors", "uber", "doordash", "delivery", "rideshare", "platform workers"],
  creative: ["art", "artist", "artists", "museum", "museums", "gallery", "galleries", "music", "musician", "musicians", "theater", "theatre", "creative", "creatives"],
  nonprofit: ["nonprofit", "non-profit", "charity", "charities", "philanthropy", "donor", "donors", "grantmaking", "fundraising"],
  other: [],
};
/** Search words per sector, for the public news APIs. */
const QUERY = {
  design: ["graphic design", "designers"], software: ["software developers", "programming"], marketing: ["marketing", "advertising"],
  writing: ["journalism", "publishing"], photo: ["photography", "filmmaking"], consulting: ["consulting"], finance: ["small business tax", "self-employed tax"],
  education: ["education", "tutoring"], health: ["healthcare", "wellness"], legal: ["independent contractor law", "copyright"],
  architecture: ["architecture", "construction"], agriculture: ["agriculture", "farmers"], tourism: ["tourism", "hospitality"],
  retail: ["retail", "ecommerce"], gig: ["gig workers", "freelancers"], creative: ["artists", "creative industry"], nonprofit: ["nonprofit"], other: ["freelancers"],
};
export const MAX_ITEMS = 60;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = new Map(Object.entries(KEYWORDS).map(([k, ws]) => [k, ws.length ? new RegExp(`(^|[^a-z0-9])(${ws.map(esc).join("|")})(?=$|[^a-z0-9])`, "i") : null]));
/** The sectors (from `chosen`) whose words are in the text. */
export function codeSectors(text, chosen) {
  const t = String(text || "").toLowerCase();
  return chosen.filter((k) => wordRe.get(k)?.test(t));
}

/** Sources for the chosen sectors, most specific first (sources for many sectors last), minus the excluded ones. */
export function suggestSources(all, chosen, excluded = []) {
  const ex = new Set(excluded);
  return all.filter((s) => !ex.has(s.id) && (s.sectors.includes("*") || s.sectors.some((x) => chosen.includes(x))))
    .map((s) => ({ ...s, hits: s.sectors.includes("*") ? 0.5 : s.sectors.filter((x) => chosen.includes(x)).length }))
    .sort((a, b) => b.hits - a.hits || (a.kind === "link") - (b.kind === "link") || a.name.localeCompare(b.name));
}

/** A source the user adds: a website link only (it is not fetched). Returns { ok, source } or { ok: false, error }. */
export function customSource(name, url) {
  let u;
  try { u = new URL(String(url).trim()); } catch { return { ok: false, error: "Type a full web address, starting with https://" }; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, error: "Only web addresses (https://) can be added." };
  const n = String(name || "").trim().slice(0, 60) || u.hostname.replace(/^www\./, "");
  return { ok: true, source: { id: `own-${u.hostname.replace(/[^a-z0-9]/gi, "-").toLowerCase()}`, name: n, homepage: u.href, kind: "link", sectors: [], own: true } };
}

/** The search words for one source: one per chosen sector it covers (the first), then the second ones, up to `max`. */
export function sourceWords(source, chosen, max = 10) {
  const secs = chosen.filter((k) => source.sectors?.includes("*") || source.sectors?.includes(k));
  const out = [];
  for (let round = 0; round < 2; round++) for (const k of secs) { const w = (QUERY[k] || [])[round]; if (w && !out.includes(w)) out.push(w); }
  return out.slice(0, max);
}
export const HOSTS = { gdelt: "api.gdeltproject.org", fedreg: "www.federalregister.gov", hn: "hn.algolia.com" };
/** What would be sent for these sources and sectors: [{ host, words }] (shown before anything is sent). */
export function plannedRequests(sources, chosen) {
  return sources.filter((s) => HOSTS[s.kind]).map((s) => ({ id: s.id, host: HOSTS[s.kind], words: feedRequests(s, chosen).length ? sourceWords(s, chosen, s.kind === "hn" ? 3 : 10) : [] })).filter((r) => r.words.length);
}
/** Whether a plan has a host or a search word the user has not agreed to yet. */
export function needsConsent(plan, agreed) {
  const hosts = new Set(agreed?.hosts || []), words = new Set(agreed?.words || []);
  return plan.some((r) => !hosts.has(r.host) || r.words.some((w) => !words.has(w)));
}
/** How far back the services are asked to look: the last 12 months (the widest "Period" below "All" too). */
export const FETCH_MONTHS = 12;
/** The day `months` calendar months before `now` (YYYY-MM-DD, UTC; the 31st of a shorter month becomes its last day). */
export function monthsAgo(months, now = Date.now()) {
  const d = new Date(now), y = d.getUTCFullYear(), m = d.getUTCMonth() - months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last))).toISOString().slice(0, 10);
}
/**
 * The requests for one fetchable source and the chosen sectors ([] for a link-only source). Every request asks for recent
 * items, newest first: the Federal Register by publication date (order=newest, publication_date ≥ 12 months ago), Hacker
 * News by date (created after that day), GDELT sorted by date (its index only keeps recent months).
 */
export function feedRequests(source, chosen, { now = Date.now() } = {}) {
  const words = sourceWords(source, chosen);
  if (!words.length || !HOSTS[source.kind]) return [];
  const q = (w) => (w.includes(" ") ? `"${w}"` : w);
  if (source.kind === "gdelt") {
    const query = `${words.length > 1 ? `(${words.map(q).join(" OR ")})` : q(words[0])} sourcelang:english`;
    return [`https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(query)}&mode=artlist&format=json&maxrecords=40&sort=datedesc`];
  }
  const since = monthsAgo(FETCH_MONTHS, now);
  if (source.kind === "fedreg") return [`https://www.federalregister.gov/api/v1/documents.json?per_page=20&order=newest&conditions%5Bpublication_date%5D%5Bgte%5D=${since}&conditions%5Bterm%5D=${encodeURIComponent(words.map((w) => `"${w}"`).join(" | "))}`];
  // Hacker News search has no OR: one request per word (at most 3).
  const after = Math.floor(Date.parse(`${since}T00:00:00Z`) / 1000);
  return words.slice(0, 3).map((w) => `https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=15&numericFilters=${encodeURIComponent(`created_at_i>${after}`)}&query=${encodeURIComponent(w)}`);
}

const httpUrl = (u) => { try { const x = new URL(String(u)); return x.protocol === "https:" || x.protocol === "http:" ? x.href : null; } catch { return null; } };
const clean = (s, n) => String(s || "").replace(/<[^>]*>/g, " ").replace(/&(amp|lt|gt|quot|#39);/g, (m, x) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[x]).replace(/\s+/g, " ").replace(/\s+([.,;:!?])/g, "$1").trim().slice(0, n);
const gdeltDate = (s) => { const m = String(s || "").match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/); return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : null; };
const isoDay = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !isNaN(Date.parse(s)) ? String(s) /* a day, no time */ : /^\d{4}-\d{2}-\d{2}T/.test(String(s || "")) && !isNaN(Date.parse(s)) ? new Date(s).toISOString() : null);
/** News items from one API answer: [{ id, title, url, date, snippet, source, sourceId, via }]. Bad entries are skipped. */
export function readFeed(source, data) {
  const out = [];
  const push = (title, url, date, snippet, via) => {
    const u = httpUrl(url), t = clean(title, 200);
    if (!u || !t) return;
    out.push({ id: u, title: t, url: u, date, snippet: clean(snippet, 300), source: source.name, sourceId: source.id, via: clean(via, 80) });
  };
  if (source.kind === "gdelt") for (const a of data?.articles || []) push(a.title, a.url, gdeltDate(a.seendate), "", a.domain);
  if (source.kind === "fedreg") for (const r of data?.results || []) push(r.title, r.html_url, isoDay(r.publication_date), r.abstract, (r.agencies || []).map((a) => a.name).filter(Boolean).join(", "));
  if (source.kind === "hn") for (const h of data?.hits || []) push(h.title, h.url || `https://news.ycombinator.com/item?id=${encodeURIComponent(h.objectID)}`, isoDay(h.created_at), h.story_text, h.url ? new URL(httpUrl(h.url) || "https://x.invalid").hostname.replace(/^www\./, "") : "news.ycombinator.com");
  return out;
}

/** One list, newest first, no repeats (same link), each with code's sector labels. */
export function mergeItems(lists, chosen) {
  const seen = new Set(), out = [];
  for (const it of lists.flat()) {
    const u = new URL(it.url);
    u.hash = ""; for (const k of [...u.searchParams.keys()]) if (/^utm_|^fbclid$|^gclid$/.test(k)) u.searchParams.delete(k);
    const key = u.href.replace(/\/$/, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...it, sectors: codeSectors(`${it.title} ${it.snippet}`, chosen), aiSectors: (it.aiSectors || []).filter((k) => chosen.includes(k)) });
  }
  return out.sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, MAX_ITEMS);
}

export function labelPrompt(items, chosen) {
  return `Label each news headline with the sectors it relates to. Use only these sector ids: ${chosen.join(", ")}.
Return JSON only: {"items":[{"index": number, "sectors": [sector ids]}]}. Use [] when none fits.
${items.map((it, i) => `${i + 1}. ${it.title}${it.snippet ? ` — ${it.snippet.slice(0, 160)}` : ""}`).join("\n")}`;
}
export const validateLabels = (d) => (d && Array.isArray(d.items) ? [] : ['"items" must be a list']);
/** Adds private AI's labels (only the chosen sector ids) to the items. Returns how many labels were left out. */
export function addAILabels(items, ai, chosen) {
  let dropped = 0;
  const ok = new Set(chosen);
  for (const a of ai || []) {
    const it = items[Number(a?.index) - 1];
    if (!it || !Array.isArray(a.sectors)) { dropped++; continue; }
    for (const s of a.sectors) {
      if (!ok.has(s)) { dropped++; continue; }
      if (!it.sectors.includes(s) && !it.aiSectors.includes(s)) it.aiSectors.push(s);
    }
  }
  return dropped;
}
/** The same items labelled again for new sectors (code's labels redone; AI labels kept only for sectors still chosen). */
export const relabel = (items, chosen) => items.map((it) => ({ ...it, sectors: codeSectors(`${it.title} ${it.snippet}`, chosen), aiSectors: (it.aiSectors || []).filter((k) => chosen.includes(k)) }));
/** The "Period" choices: months back from today (null = all). */
export const PERIODS = { "1m": 1, "3m": 3, "12m": 12, all: null };
export const DEFAULT_PERIOD = "12m";
/**
 * Items shown for a sector filter ("all" or an id), a source filter ("all" or a source id) and a period (PERIODS key;
 * default the last 12 months), newest first. Items without a date are shown only under "all".
 */
export function filterItems(items, { sector = "all", source = "all", period = DEFAULT_PERIOD } = {}, now = Date.now()) {
  const months = period in PERIODS ? PERIODS[period] : PERIODS[DEFAULT_PERIOD];
  const since = months ? monthsAgo(months, now) : null;
  return items.filter((it) => (sector === "all" || it.sectors.includes(sector) || it.aiSectors.includes(sector)) && (source === "all" || it.sourceId === source)
    && (!since || (it.date && String(it.date).slice(0, 10) >= since)))
    .sort((a, b) => (Date.parse(b.date || 0) || 0) - (Date.parse(a.date || 0) || 0));
}
export const UPDATES = { off: "When I open this tab (at most every 3 hours)", daily: "At most once a day, when I open this tab", weekly: "At most once a week, when I open this tab" };
/** Whether the cache is old for the chosen update rhythm (the tab refreshes then). */
export function isStale(cachedAt, freq, now = Date.now()) {
  if (!cachedAt) return true;
  const age = now - Date.parse(cachedAt);
  return freq === "weekly" ? age > 7 * 864e5 : freq === "daily" ? age > 864e5 : age > 3 * 3600e3;
}

// ---------- Talk to AI about one item ----------
export const CHAT_MAX_Q = 400, CHAT_TURNS = 4;
export const CHAT_INSTRUCTIONS = `A freelancer is reading one news item (in DATA.item) and asks a question about it (DATA.question).
Earlier questions and answers in this chat are in DATA.history (it may be empty). Answer in plain English, in under 120 words.
Use only what the news item says plus general background knowledge; say clearly when the item does not say. Suggest reading the
full article for details. Do not give legal, tax or financial advice, and do not invent figures, dates or quotes. Plain text, no markdown.`;
/** What the AI gets: the item (title, short summary, source, date, link), the question and the last few turns. Nothing else. */
export function chatPayload(item, question, history = []) {
  const cut = (x, n) => String(x || "").replace(/\s+/g, " ").trim().slice(0, n);
  return {
    item: { title: cut(item.title, 200), summary: cut(item.snippet, 300), source: cut(item.source, 80), date: item.date ? String(item.date).slice(0, 10) : null, link: item.url },
    question: cut(question, CHAT_MAX_Q),
    history: history.slice(-CHAT_TURNS).map((t) => ({ q: cut(t.q, 200), a: cut(t.a, 400) })),
  };
}
/** Words in an answer that look like a figure the item does not have (shown as a warning, not removed). */
export function newFigures(answer, item) {
  const known = new Set((`${item.title} ${item.snippet || ""} ${item.date || ""}`.match(/\d[\d,.]*/g) || []).map((x) => x.replace(/[.,]$/, "")));
  return [...new Set((String(answer).match(/[$€£]?\d[\d,.]*%?/g) || []).map((x) => x.replace(/[.,]$/, "")).filter((x) => !known.has(x.replace(/^[$€£]|%$/g, ""))))];
}
