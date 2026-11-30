// Checks for industry news (node web/news/test-news.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SECTORS, codeSectors, suggestSources, customSource, feedRequests, sourceWords, plannedRequests, needsConsent, relabel, readFeed, mergeItems, addAILabels, filterItems, isStale, labelPrompt, monthsAgo, PERIODS } from "./news.js";

const { sources } = JSON.parse(readFileSync(new URL("./sources.json", import.meta.url)));
// every source: a known kind, https homepage, known sectors, unique id
const ids = new Set();
for (const s of sources) {
  assert.ok(["link", "gdelt", "fedreg", "hn"].includes(s.kind), s.id);
  assert.ok(s.homepage.startsWith("https://"), s.id);
  assert.ok(s.sectors.every((x) => x === "*" || SECTORS[x]), s.id);
  assert.ok(!ids.has(s.id)); ids.add(s.id);
}
// every sector but "other" has at least one source of its own
for (const k of Object.keys(SECTORS).filter((k) => k !== "other")) assert.ok(sources.some((s) => s.sectors.includes(k)), k);
// suggestions: specific first, excluded left out
const sug = suggestSources(sources, ["design", "software"], ["dezeen"]);
assert.ok(!sug.some((s) => s.id === "dezeen"));
assert.equal(sug[0].id, "hn", "a source for both sectors (and fetchable) comes first");
assert.ok(sug.some((s) => s.id === "gdelt"));
assert.ok(!sug.some((s) => s.id === "stat"));
// labels by code: whole words only
assert.deepEqual(codeSectors("New IRS rules for self-employed designers", ["design", "finance", "health"]), ["design", "finance"]);
assert.deepEqual(codeSectors("A logo redesign and the tax season", ["design", "finance"]), ["design", "finance"]);
assert.deepEqual(codeSectors("Artificial intelligence in apps", ["creative"]), [], "'art' is not found inside 'Artificial'");
// own sources: web links only
assert.equal(customSource("", "javascript:alert(1)").ok, false);
assert.equal(customSource("", "not a url").ok, false);
assert.equal(customSource("", "https://www.example.org/news").source.name, "example.org");
// requests
const src = (id) => sources.find((s) => s.id === id);
const [g] = feedRequests(src("gdelt"), ["design"]);
assert.match(g, /^https:\/\/api\.gdeltproject\.org\/api\/v2\/doc\/doc\?query=/); assert.ok(!g.includes(" "));
assert.deepEqual(feedRequests(src("hn"), ["health"]), [], "HN only for its sectors");
assert.match(feedRequests(src("fedreg"), ["finance"])[0], /federalregister\.gov\/api\/v1\/documents\.json/);
assert.deepEqual(feedRequests(src("dezeen"), ["design"]), []);
// every chosen sector gets a word, for each source (no cut before the source picks its own)
const six = ["design", "software", "marketing", "writing", "photo", "finance"];
const gw = sourceWords(src("gdelt"), six);
assert.ok(six.every((k) => gw.some((w) => ({ design: "graphic design", software: "software developers", marketing: "marketing", writing: "journalism", photo: "photography", finance: "small business tax" })[k] === w)));
assert.ok(feedRequests(src("fedreg"), six).length === 1 && decodeURIComponent(feedRequests(src("fedreg"), six)[0]).includes("small business tax"));
{ const h = feedRequests(src("hn"), ["design", "software"]).map(decodeURIComponent).join(" "); assert.ok(h.includes("graphic design") && h.includes("software developers"), "HN: one request per word, every sector searched"); }
// consent: a new host or a new word needs a new yes
const p1 = plannedRequests([src("gdelt")], ["design"]);
const agreed = { hosts: p1.map((r) => r.host), words: p1.flatMap((r) => r.words) };
assert.equal(needsConsent(p1, agreed), false);
assert.equal(needsConsent(plannedRequests([src("gdelt"), src("fedreg")], ["design", "finance"]), agreed), true);
// sector words: no false matches from short or general words
for (const [t, k] of [["Graphic violence on TV", "design"], ["Amazon rainforest fires", "retail"], ["A political campaign begins", "marketing"], ["Management shake-up at a bank", "consulting"], ["New building code for wiring", "software"], ["Food delivery app expands", "agriculture"], ["Grant Thornton results", "nonprofit"], ["Gene editing advances", "photo"]]) assert.deepEqual(codeSectors(t, [k]), [], t);
assert.deepEqual(codeSectors("City boards hire illustrators", ["design"]), ["design"]);
// reading answers: bad links and empty titles skipped, markup removed
const gd = readFeed({ id: "gdelt", name: "GDELT", kind: "gdelt" }, { articles: [
  { title: "Designers <b>adapt</b> to AI tools", url: "https://news.example.com/a", seendate: "20261120T101500Z", domain: "news.example.com" },
  { title: "Bad", url: "javascript:alert(1)", seendate: "20261120T101500Z" }, { title: "", url: "https://x.example/b" }] });
assert.equal(gd.length, 1); assert.equal(gd[0].title, "Designers adapt to AI tools"); assert.equal(gd[0].date, "2026-11-20T10:15:00Z");
const fr = readFeed({ id: "fedreg", name: "Federal Register", kind: "fedreg" }, { results: [{ title: "Independent contractor status", html_url: "https://www.federalregister.gov/d/1", publication_date: "2026-11-02", abstract: "A rule on <i>contractors</i>.", agencies: [{ name: "Labor Department" }] }] });
assert.equal(fr[0].via, "Labor Department"); assert.equal(fr[0].snippet, "A rule on contractors.");
const hn = readFeed({ id: "hn", name: "Hacker News", kind: "hn" }, { hits: [{ title: "Show HN: a font tool", url: null, objectID: "123", created_at: "2026-11-21T08:00:00Z" }] });
assert.equal(hn[0].url, "https://news.ycombinator.com/item?id=123");
const hn2 = readFeed({ id: "hn", name: "Hacker News", kind: "hn" }, { hits: [{ title: "Ask HN: one", objectID: "1" }, { title: "Ask HN: two", objectID: "2" }] });
assert.equal(mergeItems([hn2], ["software"]).length, 2, "HN posts without a link are not merged into one");
assert.equal(fr[0].date, "2026-11-02", "a day without a time stays that day");
// merge: no repeats, newest first, code labels
const all = mergeItems([gd, fr, hn, gd], ["design", "legal", "finance"]);
assert.equal(all.length, 3); assert.equal(all[0].sourceId, "hn"); assert.deepEqual(all.find((x) => x.sourceId === "gdelt").sectors, ["design"]);
// AI labels: only chosen sectors
const dropped = addAILabels(all, [{ index: 1, sectors: ["design", "health"] }, { index: 9, sectors: ["design"] }], ["design", "legal", "finance"]);
assert.equal(dropped, 2); assert.deepEqual(all[0].aiSectors, ["design"]);
const NOW = Date.parse("2026-11-29T12:00:00Z");
assert.equal(filterItems(all, { sector: "design" }, NOW).length, 2);
assert.equal(filterItems(all, { source: "fedreg" }, NOW).length, 1);
// period: the last 12 months by default, newest first; items without a date only under "All"
assert.deepEqual([monthsAgo(1, NOW), monthsAgo(3, NOW), monthsAgo(12, NOW), monthsAgo(1, Date.parse("2026-03-31T00:00:00Z"))], ["2026-10-29", "2026-08-29", "2025-11-29", "2026-02-28"]);
{
  const it = (id, date) => ({ id, url: `https://x.example/${id}`, title: id, date, sectors: [], aiSectors: [], sourceId: "fedreg" });
  const list = [it("old", "2025-06-01"), it("aug", "2026-08-15"), it("nodate", null), it("nov", "2026-11-20T08:00:00Z"), it("edge", "2025-11-29"), it("oct", "2026-10-30")];
  const ids = (o) => filterItems(list, o, NOW).map((x) => x.id);
  assert.deepEqual(ids({}), ["nov", "oct", "aug", "edge"]);
  assert.deepEqual(ids({ period: "12m" }), ["nov", "oct", "aug", "edge"]);
  assert.deepEqual(ids({ period: "3m" }), ["nov", "oct"]);
  assert.deepEqual(ids({ period: "1m" }), ["nov", "oct"]);
  assert.deepEqual(ids({ period: "all" }), ["nov", "oct", "aug", "edge", "old", "nodate"]);
  assert.deepEqual(ids({ period: "bogus" }), ids({}), "an unknown period is the default");
  assert.deepEqual(Object.keys(PERIODS), ["1m", "3m", "12m", "all"]);
}
// the services are asked for recent items, newest first
{
  const f = new URL(feedRequests(src("fedreg"), ["finance"], { now: NOW })[0]);
  assert.equal(f.searchParams.get("order"), "newest");
  assert.equal(f.searchParams.get("conditions[publication_date][gte]"), "2025-11-29");
  assert.match(f.searchParams.get("conditions[term]"), /small business tax/);
  const h = new URL(feedRequests(src("hn"), ["design"], { now: NOW })[0]);
  assert.ok(h.pathname.endsWith("/search_by_date") && h.searchParams.get("numericFilters") === `created_at_i>${Date.parse("2025-11-29T00:00:00Z") / 1000}`);
  assert.match(feedRequests(src("gdelt"), ["design"], { now: NOW })[0], /sort=datedesc/);
}
const rl = relabel(all, ["legal"]);
assert.ok(rl.every((x) => !x.sectors.includes("design") && !x.aiSectors.includes("design")));
assert.match(labelPrompt(all, ["design"]), /Use only these sector ids: design/);
// refresh rhythm
const now = Date.parse("2026-11-23T12:00:00Z");
assert.equal(isStale("2026-11-23T10:00:00Z", "off", now), false); assert.equal(isStale("2026-11-23T08:00:00Z", "off", now), true);
assert.equal(isStale("2026-11-20T12:00:00Z", "weekly", now), false); assert.equal(isStale(null, "daily", now), true);
console.log("news checks passed");
{
  const { chatPayload, newFigures, CHAT_INSTRUCTIONS } = await import("./news.js");
  const it = { title: "Freelancers and the 2027 deduction rules", snippet: "A summary.", source: "GDELT", date: "2026-11-20T08:00:00Z", url: "https://news.example.org/a", sectors: ["finance"], id: "x" };
  const p = chatPayload(it, "  What changes   for me? ".repeat(1), Array.from({ length: 6 }, (_, i) => ({ q: `q${i}`, a: `a${i}` })));
  assert.deepEqual(Object.keys(p), ["item", "question", "history"]);
  assert.deepEqual(Object.keys(p.item), ["title", "summary", "source", "date", "link"], "only the item's public fields");
  assert.equal(p.question, "What changes for me?"); assert.equal(p.history.length, 4); assert.equal(p.history[0].q, "q2");
  assert.equal(p.item.date, "2026-11-20");
  assert.equal(chatPayload(it, "x".repeat(900)).question.length, 400);
  assert.deepEqual(newFigures("The 2027 rules raise it by 15% to $5,000.", it), ["15%", "$5,000"]);
  assert.match(CHAT_INSTRUCTIONS, /not give legal, tax or financial advice/);
  console.log("news chat checks passed");
}
