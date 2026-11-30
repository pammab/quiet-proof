// Industry news tab: pick your sectors, choose sources (suggested by the app from a curated list, by private AI from the
// same list, or added by you), and read a feed with a sector label on every item. Only public news APIs that a browser can
// read are fetched, after the user agrees once to what is sent (search words only); every other source is a link.
import { esc, icon, badge, deviceBadge, snackbar } from "../ui.js";
import { SECTORS, suggestSources, customSource, feedRequests, plannedRequests, needsConsent, relabel, HOSTS, readFeed, mergeItems, labelPrompt, validateLabels, addAILabels, filterItems, isStale, UPDATES, PERIODS, DEFAULT_PERIOD } from "../news/news.js";
import { SAMPLE } from "../news/sample.js";
import { openChat } from "./news-chat.js";
import { getSettings, setSetting } from "../settings.js";
import { logEvent } from "../privacy-log.js";
import { t as tr, th, locale } from "../i18n/i18n.js";
import { xlText, xlBar } from "../i18n/translate-ui.js";

const CACHE = "quietproof.news.cache.v1";
const DEFAULTS = { sectors: [], excluded: [], own: [], aiPicks: [], aiOthers: [], updates: "off", agreed: null, period: DEFAULT_PERIOD }; // agreed: { hosts, words }
const conf = () => ({ ...DEFAULTS, ...(getSettings().news || {}) });
const save = (patch) => setSetting("news", { ...conf(), ...patch });
const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE) || "null"); } catch { return null; } };
const writeCache = (c) => { try { localStorage.setItem(CACHE, JSON.stringify(c)); } catch { /* private window: memory only */ } };
let allSources = null;
async function loadSources() {
  if (!allSources) allSources = (await (await fetch(new URL("../news/sources.json", import.meta.url))).json()).sources;
  return allSources;
}
const day = (iso) => !iso ? tr("date unknown") : /^\d{4}-\d{2}-\d{2}$/.test(iso) // a day without a time: show that day, in any time zone
  ? new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale(), { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
  : new Date(iso).toLocaleDateString(locale(), { month: "short", day: "numeric", year: "numeric" });
// The sector names on screen, by id, in the current language (the stored choice and the AI prompt keep news/news.js's English).
const SECTOR_NAMES = () => ({
  design: tr("Design"), software: tr("Software"), marketing: tr("Marketing"), writing: tr("Writing & media"), photo: tr("Photo & video"),
  consulting: tr("Consulting"), finance: tr("Finance & accounting"), education: tr("Education"), health: tr("Health & wellness"), legal: tr("Legal"),
  architecture: tr("Architecture & construction"), agriculture: tr("Agriculture"), tourism: tr("Tourism & hospitality"),
  retail: tr("Retail & e-commerce"), gig: tr("Gig & delivery"), creative: tr("Creative arts"), nonprofit: tr("Non-profit"), other: tr("Other"),
});
const sectorName = (k) => SECTOR_NAMES()[k] || SECTORS[k] || k;
const PERIOD_NAMES = () => ({ "1m": tr("Last month"), "3m": tr("Last 3 months"), "12m": tr("Last 12 months"), all: tr("All") });
const UPDATE_NAMES = () => ({ off: tr("When I open this tab (at most every 3 hours)"), daily: tr("At most once a day, when I open this tab"), weekly: tr("At most once a week, when I open this tab") });
export const title = "Industry news";
export const lead = "News for the work you do, not only finance. Pick your sectors and sources; every item says which sector it is about.";

export async function render(root, ctx) {
  root.innerHTML = `<div class="grid"><div class="wide-slot" id="nw-sectors"></div><div class="wide-slot" id="nw-sources"></div><div class="wide-slot" id="nw-feed"></div></div>`;
  let sources;
  try { sources = await loadSources(); } catch { root.querySelector("#nw-feed").innerHTML = `<p class="state-msg warn small">${icon("warning")}<span>${th("The list of sources could not load. Try again.")}</span></p>`; return; }
  const $ = (s) => root.querySelector(s);
  let filter = { sector: "all", source: "all" }, items = (readCache()?.items) || [], busy = false, note = "";

  const chosenSources = () => {
    const c = conf();
    const list = suggestSources(sources, c.sectors, c.excluded);
    const picks = new Set(c.aiPicks);
    list.sort((a, b) => (picks.has(b.id) - picks.has(a.id)));
    return [...list, ...c.own.filter((s) => !c.excluded.includes(s.id))];
  };

  function paintSectors() {
    const c = conf();
    $("#nw-sectors").innerHTML = `<div class="card wide" id="nw-sec-card"><h2 tabindex="-1">${icon("compass")} ${th("Your sectors")}</h2>
      <fieldset class="nw-sectors"><legend class="small">${th("Choose one or more")}</legend>
        ${Object.entries(SECTORS).map(([k, v]) => `<label class="nw-chip"><input type="checkbox" value="${k}" ${c.sectors.includes(k) ? "checked" : ""}> ${esc(sectorName(k))}</label>`).join("")}
      </fieldset>
      <label class="small nw-upd">${th("Look for new items")} <select id="nw-upd">${Object.keys(UPDATES).map((k) => `<option value="${k}" ${c.updates === k ? "selected" : ""}>${esc(UPDATE_NAMES()[k] || UPDATES[k])}</option>`).join("")}</select></label></div>`;
  }
  function paintSources() {
    const c = conf();
    if (!c.sectors.length) { $("#nw-sources").innerHTML = ""; return; }
    const list = chosenSources(), picks = new Set(c.aiPicks);
    const ex = [...sources, ...c.own].filter((s) => c.excluded.includes(s.id));
    $("#nw-sources").innerHTML = `<div class="card wide" id="nw-src-card"><h2 tabindex="-1">${icon("doc")} ${th("Sources")}</h2>
      <p class="small muted">${th("Suggested from a list of reputable outlets and official bodies for your sectors. **Read here** sources are public news indexes your browser can read; the others open their own website.")}</p>
      <ul class="nw-src">${list.map((s) => `<li><div><b>${esc(s.name)}</b> <span class="small muted">${s.kind === "link" ? th("Link to the site") : th("Read here")}${s.own ? ` · ${th("added by you")}` : ""}${picks.has(s.id) ? ` · ${th("suggested by private AI")}` : ""}</span>
          <div class="small"><a href="${esc(s.homepage)}" target="_blank" rel="noopener noreferrer">${esc(s.homepage.replace(/^https?:\/\//, "").replace(/\/$/, ""))}<span class="sr-only"> ${th("(opens in a new tab)")}</span></a></div></div>
        <button class="btn ghost small-btn" type="button" data-exclude="${esc(s.id)}" aria-label="${esc(tr("Exclude {name}", { name: s.name }))}">${th("Exclude")}</button></li>`).join("")}</ul>
      ${ex.length ? `<details class="small"><summary>${th("Excluded ({n})", { n: ex.length })}</summary><ul class="nw-src">${ex.map((s) => `<li><span>${esc(s.name)}</span><button class="btn ghost small-btn" type="button" data-include="${esc(s.id)}">${th("Bring back")}</button></li>`).join("")}</ul></details>` : ""}
      ${c.aiOthers.length ? `<div class="nw-ai-others"><p class="small"><b>${th("Other sources private AI suggested")}</b> <span class="lvl lvl-self-reported">${th("Suggested by AI, check it")}</span></p>
        <ul class="nw-src">${c.aiOthers.map((o, i) => `<li><div>${esc(o.name)} <span class="small muted">${esc(o.url)}</span></div><button class="btn ghost small-btn" type="button" data-addai="${i}">${th("Add as a link")}</button></li>`).join("")}</ul></div>` : ""}
      <div class="btn-row"><button class="btn tonal small-btn" type="button" id="nw-ai-sug">${icon("lock")}${th("Ask private AI to suggest sources")}</button></div>
      <form id="nw-own" class="nw-own" novalidate><p class="small">${th("**Add your own source** (a link to its website)")}</p>
        <label class="small">${th("Name")} <input id="nw-own-name" maxlength="60"></label>
        <label class="small">${th("Web address")} <input id="nw-own-url" type="text" placeholder="https://" inputmode="url" autocomplete="url"></label>
        <button class="btn ghost small-btn" type="submit">${th("Add")}</button><p class="small" id="nw-own-msg" role="status"></p></form></div>`;
  }
  function paintFeed() {
    const c = conf();
    if (!c.sectors.length) { $("#nw-feed").innerHTML = `<p class="state-msg small" style="margin-top:12px">${icon("info")}<span>${th("Choose at least one sector to see news.")}</span></p>`; return; }
    const list = chosenSources(), readable = list.filter((s) => feedRequests(s, c.sectors).length);
    if (filter.source !== "all" && !readable.some((s) => s.id === filter.source)) filter.source = "all";
    const plan = plannedRequests(readable, c.sectors), ask = needsConsent(plan, c.agreed);
    const period = c.period in PERIODS ? c.period : DEFAULT_PERIOD;
    const shown = filterItems(items.filter((it) => list.some((s) => s.id === it.sourceId)), { ...filter, period });
    // Every source the person has: those with a live feed can be picked; the others only open their site (list above).
    const linkOnly = list.filter((s) => !readable.some((r) => r.id === s.id));
    const cache = readCache();
    const consent = ask ? `<div class="pp-fx-ask" role="group" aria-labelledby="nw-ask-h"><p id="nw-ask-h"><b>${c.agreed ? th("Your sectors or sources changed. Get news with these searches?") : th("Get news from public news services?")}</b></p>
      <p class="small">${th("Your browser will send only these search words:")}</p>
      <ul class="small">${plan.map((r) => `<li><b>${esc(r.host)}</b>: “${r.words.map(esc).join("”, “")}”</li>`).join("")}</ul>
      <p class="small">${th("No documents, figures or names are sent. Like any website, these servers see your internet (IP) address and browser type.")}</p>
      <div class="btn-row"><button class="btn" type="button" id="nw-agree">${icon("cloud")}${th("Get news")}</button></div></div>` : "";
    $("#nw-feed").innerHTML = `<div class="card wide" id="nw-feed-card"><div class="row-head"><h2 style="margin:0" tabindex="-1">${icon("search")} ${th("News")}</h2>
        ${c.agreed && !ask && readable.length ? `<button class="btn ghost small-btn" type="button" id="nw-refresh" ${busy ? "disabled" : ""}>${icon("refresh")}${busy ? th("Getting news…") : th("Refresh")}</button>` : ""}</div>
      <p class="small muted">${readable.length
        ? (ctx.aiMode === "mock" ? th("From {sources} (test mode: sample headlines, nothing is fetched).", { sources: readable.map((s) => s.name).join(", ") }) : th("From {sources}.", { sources: readable.map((s) => s.name).join(", ") }))
        : (ctx.aiMode === "mock" ? th("From no source that can be read here (test mode: sample headlines, nothing is fetched).") : th("From no source that can be read here."))} ${th("Other sources are links in the list above.")} ${cache?.at ? th("Last updated {date}.", { date: new Date(cache.at).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" }) }) : ""}</p>
      ${note ? `<p class="small" role="status">${note}</p>` : ""}
      ${consent}
      ${items.length ? `<div class="nw-filters"><label class="small">${th("Sector")} <select id="nw-f-sector"><option value="all">${th("All my sectors")}</option>${c.sectors.map((k) => `<option value="${k}" ${filter.sector === k ? "selected" : ""}>${esc(sectorName(k))}</option>`).join("")}</select></label>
        <label class="small">${th("News source")} <select id="nw-f-source"><option value="all">${th("All sources")}</option>${readable.map((s) => `<option value="${esc(s.id)}" ${filter.source === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}
          ${linkOnly.length ? `<optgroup label="${esc(tr("No live feed: open them from Sources above"))}">${linkOnly.map((s) => `<option value="${esc(s.id)}" disabled>${esc(tr("{name} (link only)", { name: s.name }))}</option>`).join("")}</optgroup>` : ""}</select></label>
        <label class="small">${th("Period")} <select id="nw-f-period">${Object.keys(PERIODS).map((k) => `<option value="${k}" ${period === k ? "selected" : ""}>${esc(PERIOD_NAMES()[k])}</option>`).join("")}</select></label></div>
      ${linkOnly.length ? `<p class="small muted" id="nw-link-note">${linkOnly.length === 1 ? th("1 source has no live feed, so it is listed as “(link only)”: open it from Sources above.") : th("{n} sources have no live feed, so they are listed as “(link only)”: open them from Sources above.", { n: linkOnly.length })}</p>` : ""}
      <ul class="nw-items">${shown.map((it, i) => `<li data-xl><a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${xlText(it.title, "span", "", `nw-title-${i}`)}<span class="sr-only"> ${th("(opens in a new tab)")}</span></a>
        <div class="small muted">${esc(it.source)}${it.via && it.via !== it.source ? ` · ${esc(it.via)}` : ""} · ${esc(day(it.date))}</div>
        <div class="nw-tags">${it.sectors.map((k) => `<span class="nw-tag">${esc(sectorName(k))}</span>`).join("")}${it.aiSectors.map((k) => `<span class="nw-tag ai" title="${esc(tr("Label from private AI on this device"))}">${esc(sectorName(k))} · AI</span>`).join("")}${!it.sectors.length && !it.aiSectors.length ? `<span class="nw-tag none">${th("No sector matched")}</span>` : ""}</div>
        <button class="btn ghost small-btn nw-talk" type="button" data-chat="${esc(it.id)}" aria-label="${esc(tr("Talk to AI about: {title}", { title: it.title }))}">${icon("chip")}${th("Talk to AI")}</button>${xlBar({ describedBy: `nw-title-${i}` })}</li>`).join("") || `<li class="small">${period !== "all" && filterItems(items.filter((it) => list.some((s) => s.id === it.sourceId)), { ...filter, period: "all" }).length ? th("No items for this filter in this period. Choose “All” under Period to see older items.") : th("No items for this filter.")}</li>`}</ul>
      <p class="small muted">${items.some((i) => i.aiSectors.length) ? th("Sector labels: words in the headline matched by the app, and labels marked “AI” from private AI on this device. Headlines are the publishers' own; Quiet Proof does not check them.") : th("Sector labels: words in the headline matched by the app. Headlines are the publishers' own; Quiet Proof does not check them.")}</p>` : c.agreed ? `<p class="small">${th("No news yet.")} ${navigator.onLine ? (ask ? "" : th("Press Refresh.")) : th("You are offline: news shows here once you are back online.")}</p>` : ""}</div>`;
  }
  const paintAll = () => { paintSectors(); paintSources(); paintFeed(); };

  async function refresh({ quiet = false } = {}) {
    const c = conf();
    const readable = chosenSources().filter((s) => feedRequests(s, c.sectors).length);
    if (busy || !c.agreed || needsConsent(plannedRequests(readable, c.sectors), c.agreed)) return;
    const reqs = readable.flatMap((s) => feedRequests(s, c.sectors).map((u) => [s, u]));
    if (!reqs.length) return;
    if (!navigator.onLine && ctx.aiMode !== "mock") { note = th("You are offline: showing the last news saved on this device."); paintFeed(); return; }
    busy = true; note = ""; paintFeed();
    const lists = [], failed = [];
    const seenMock = new Set();
    for (const [s, url] of reqs) {
      try {
        let data;
        if (ctx.aiMode === "mock") { if (seenMock.has(s.kind)) continue; seenMock.add(s.kind); data = SAMPLE[s.kind]; }
        else {
          logEvent(`Asked ${HOSTS[s.kind]} for news for your sectors (search words only; the server also sees your IP address)`, "cloud", { to: HOSTS[s.kind], request: url });
          const r = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", headers: { Accept: "application/json" } });
          if (!r.ok) throw new Error(String(r.status));
          data = await r.json();
        }
        lists.push(readFeed(s, data));
      } catch { if (!failed.includes(s.name)) failed.push(s.name); }
    }
    // A source that could not be read now keeps its last items.
    const failedIds = new Set(readable.filter((s) => failed.includes(s.name)).map((s) => s.id));
    let next = mergeItems([...lists, items.filter((it) => failedIds.has(it.sourceId))], c.sectors);
    let aiNote = "";
    if (next.length && ctx.ai.deviceReady?.()) {
      const r = await ctx.ai.readOnDevice({ task: "news-labels", prompt: labelPrompt(next.slice(0, 30), c.sectors), validate: validateLabels });
      if (r.ok) { const d = addAILabels(next, r.data.items, c.sectors); if (d) aiNote = ` ${d === 1 ? tr("{n} AI label was left out (not one of your sectors).", { n: d }) : tr("{n} AI labels were left out (not one of your sectors).", { n: d })}`; }
    }
    busy = false;
    if (!root.isConnected) return;
    if (next.length || !failed.length) { items = next; writeCache({ at: new Date().toISOString(), items }); }
    note = failed.length ? `${th("{sources} could not be read (offline, blocked by the browser, or the service is down).", { sources: failed.join(", ") })} ${items.length ? th("Showing what could be read.") : ""}` : "";
    if (aiNote) note += esc(aiNote);
    if (!quiet) snackbar(failed.length && !next.length ? tr("No news could be read now") : tr("News updated"));
    paintFeed();
    if (!quiet) $("#nw-feed-card h2")?.focus();
  }

  root.addEventListener("change", (e) => {
    if (e.target.closest(".nw-sectors")) {
      const sectors = [...root.querySelectorAll(".nw-sectors input:checked")].map((x) => x.value);
      save({ sectors, aiPicks: [], aiOthers: [] }); filter = { sector: "all", source: "all" };
      items = relabel(items, sectors); writeCache({ ...(readCache() || {}), items });
      note = items.length ? th("Your sectors changed: the labels were updated. Get news for the new sectors below.") : "";
      paintSources(); paintFeed();
    }
    if (e.target.id === "nw-upd") save({ updates: e.target.value });
    if (e.target.id === "nw-f-sector") { filter.sector = e.target.value; paintFeed(); $("#nw-f-sector")?.focus(); }
    if (e.target.id === "nw-f-source") { filter.source = e.target.value; paintFeed(); $("#nw-f-source")?.focus(); }
    if (e.target.id === "nw-f-period") { save({ period: e.target.value in PERIODS ? e.target.value : DEFAULT_PERIOD }); paintFeed(); $("#nw-f-period")?.focus(); }
  });
  root.addEventListener("click", async (e) => {
    const t = e.target;
    const exId = t.closest("[data-exclude]")?.dataset.exclude;
    if (exId) { save({ excluded: [...conf().excluded, exId] }); paintSources(); paintFeed(); $("#nw-src-card h2")?.focus(); snackbar(tr("Source excluded")); return; }
    const inId = t.closest("[data-include]")?.dataset.include;
    if (inId) { save({ excluded: conf().excluded.filter((x) => x !== inId) }); paintSources(); paintFeed(); $("#nw-src-card h2")?.focus(); snackbar(tr("Source brought back")); return; }
    const ai = t.closest("[data-addai]")?.dataset.addai;
    if (ai != null) {
      const o = conf().aiOthers[Number(ai)], r = o && customSource(o.name, o.url);
      if (r?.ok) save({ own: [...conf().own.filter((s) => s.id !== r.source.id), r.source], aiOthers: conf().aiOthers.filter((_, i) => i !== Number(ai)) });
      paintSources(); paintFeed(); $("#nw-src-card h2")?.focus(); snackbar(tr("Added as a link")); return;
    }
    if (t.closest("#nw-agree")) {
      const c = conf(), plan = plannedRequests(chosenSources().filter((s) => feedRequests(s, c.sectors).length), c.sectors);
      const prev = c.agreed || { hosts: [], words: [] };
      save({ agreed: { hosts: [...new Set([...prev.hosts, ...plan.map((r) => r.host)])], words: [...new Set([...prev.words, ...plan.flatMap((r) => r.words)])] } });
      note = ""; refresh(); return;
    }
    if (t.closest("#nw-refresh")) { refresh(); return; }
    const chatId = t.closest("[data-chat]")?.dataset.chat;
    if (chatId) { const it = items.find((x) => x.id === chatId); if (it) openChat(ctx, it, t.closest("[data-chat]")); return; }
    if (t.closest("#nw-ai-sug")) {
      if (!ctx.ai.deviceReady?.()) { snackbar(tr("Private AI is not set up on this device.")); return; }
      const c = conf(), b = t.closest("#nw-ai-sug"); b.disabled = true; b.innerHTML = `${icon("hourglass")}${th("Thinking on this device…")}`;
      const cands = suggestSources(sources, c.sectors, c.excluded);
      const prompt = `A freelancer works in these sectors: ${c.sectors.map((k) => SECTORS[k]).join(", ")}. Pick the most useful news sources for them from this list (by id), best first. You may also suggest up to 3 other reputable sources (name and https web address).
Return JSON only: {"ids":["id", ...], "others":[{"name":"...","url":"https://..."}]}
LIST:
${cands.map((s) => `${s.id}: ${s.name}`).join("\n")}`;
      const r = await ctx.ai.readOnDevice({ task: "news-sources", prompt, validate: (d) => (d && Array.isArray(d.ids) ? [] : ['"ids" must be a list']) });
      if (!root.isConnected) return;
      if (!r.ok) { snackbar(tr("Private AI could not suggest sources now.")); paintSources(); return; }
      const known = new Set(cands.map((s) => s.id));
      const others = (Array.isArray(r.data.others) ? r.data.others : []).map((o) => customSource(o?.name, o?.url)).filter((x) => x.ok && x.source.homepage.startsWith("https://")).slice(0, 3)
        .map((x) => ({ name: x.source.name, url: x.source.homepage })).filter((o) => !sources.some((s) => new URL(s.homepage).hostname === new URL(o.url).hostname));
      save({ aiPicks: r.data.ids.filter((id) => known.has(id)).slice(0, 8), aiOthers: others });
      logEvent("Private AI suggested news sources on this device (nothing sent)", "device");
      paintSources(); $("#nw-ai-sug")?.focus(); snackbar(tr("Suggestions from private AI added"));
    }
  });
  root.addEventListener("submit", (e) => {
    if (e.target.id !== "nw-own") return;
    e.preventDefault();
    const r = customSource($("#nw-own-name").value, $("#nw-own-url").value);
    if (!r.ok) { $("#nw-own-msg").textContent = r.error; $("#nw-own-url").focus(); return; }
    save({ own: [...conf().own.filter((s) => s.id !== r.source.id), r.source], excluded: conf().excluded.filter((x) => x !== r.source.id) });
    paintSources(); paintFeed(); $("#nw-own-msg").textContent = tr("{name} added as a link.", { name: r.source.name });
  });
  paintAll();
  const c = conf();
  if (c.agreed && isStale(readCache()?.at, c.updates)) refresh({ quiet: true });
}
