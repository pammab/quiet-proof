// "Income by month" card on the Passport tab: one column per covered month, the average as a line, low months hatched
// and labelled (never colour alone), a table view, and one insight sentence. Numbers by code (engine/timeline.js);
// private AI may only re-word the sentence on this device, and the wording is checked (engine/timeline.js checkInsight).
import { esc, icon, badge, ratesCard } from "../ui.js";
import { getSettings } from "../settings.js";
import { computeClaims } from "../engine/proof.js";
import { timeline, niceTicks, shortMonth, longMonth, LOW_SHARE } from "../engine/timeline.js";
import { checkInsight } from "../engine/timeline.js";
import { onChecks, lastResult } from "./checks.js";
// `t` is the timeline in this file, so the translation helper is imported as `tr`.
import { t as tr, th, msg, monthName, locale, currentLang } from "../i18n/i18n.js";
// Axis label: the month alone, short, in the current language ("Jan", "jan.", "1月").
const axisMonth = (ym) => { const [y, m] = String(ym).split("-").map(Number); return new Intl.DateTimeFormat(locale(), { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 15))); };

const money = (n, cur) => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(n); } catch { return `${cur} ${Math.round(n)}`; } };

/** Draws at the card's real width (so 11–12px text stays 11–12px on a phone). */
function chart(t, width) {
  const W = Math.max(300, Math.min(760, Math.round(width))), H = W < 480 ? 220 : 240, L = 44, R = 8, T = 12, B = 42;
  const { max, ticks } = niceTicks(Math.max(...t.months.map((m) => m.amount), t.average));
  const big = max >= 10000; // one style per axis: all compact or all in full
  const tick = (v) => (big ? `${Math.round(v / 1000)}K` : Math.round(v).toLocaleString("en-US"));
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const slot = (W - L - R) / t.months.length;
  const bw = Math.max(6, Math.min(24, slot - 2));
  const thin = slot < 34; // many months on a narrow screen: shorter month labels
  const bars = t.months.map((m, i) => {
    const x = L + i * slot + (slot - bw) / 2, top = y(m.amount), h = Math.max(0, y(0) - top);
    const r = Math.min(4, h);
    // 4px rounded data end, square at the baseline
    const path = h > 0 ? `M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${y(0)} Z` : "";
    const label = `${monthName(m.month)}: ${money(m.amount, t.currency)}${m.low ? tr(", low month (below {pct}% of the average)", { pct: Math.round(LOW_SHARE * 100) }) : ""}`;
    const mx = x + bw / 2;
    // English keeps "Jan 26" ("J" when narrow); Chinese drops 月 when narrow (10月 must not become "1").
    const full = currentLang() === "en" ? shortMonth(m.month) : axisMonth(m.month);
    const ml = !thin ? full : currentLang() === "zh" ? full.replace("月", "") : full.slice(0, 1);
    return `<g class="tl-bar${m.low ? " low" : ""}" tabindex="${i === 0 ? 0 : -1}" role="img" aria-label="${esc(label)}" data-tip="${esc(label)}" data-i="${i}" data-top="${top}">
      <rect x="${L + i * slot}" y="${T}" width="${slot}" height="${H - T - B}" class="tl-hit"/>
      ${path ? `<path d="${path}" class="tl-fill"/>${m.low ? `<path d="${path}" class="tl-hatch" fill="url(#tl-hatch)"/>` : ""}` : ""}
      <text x="${mx}" y="${H - B + 16}" text-anchor="middle" class="tl-axis">${esc(ml)}</text>
      ${m.low ? `<text x="${mx}" y="${H - B + 31}" text-anchor="middle" class="tl-low">${esc(tr("low"))}</text>` : ""}
    </g>`;
  }).join("");
  const grid = ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="tl-grid"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="tl-axis">${tick(v)}</text>`).join("");
  const ay = y(t.average);
  // role=group: the bars inside are reachable (one tab stop, arrow keys); the table below repeats every value.
  return `<svg class="tl-chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(tr("Income by month, {n} months. Use the arrow keys to move between months.", { n: t.months.length }))}">
    <defs><pattern id="tl-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" class="tl-hatch-line"/></pattern></defs>
    ${grid}
    ${bars}
    <line x1="${L}" x2="${W - R}" y1="${ay}" y2="${ay}" class="tl-avg"/>
  </svg>`;
}

export function mount(root, ctx) {
  let worded = new Map(); // insight text → checked AI wording (or null)
  let sample = null; // smoke check only: a fixed fictional series
  const paint = () => {
    if (!root.isConnected) return;
    keepFocus = root.contains(document.activeElement) && document.activeElement.classList?.contains("tl-bar");
    let claims = sample;
    if (!claims) {
      const res = lastResult();
      const statements = (ctx.docs || []).filter((d) => d.kind === "statement" && ["green", "yellow"].includes(d.status) && d.data);
      if (!res || !statements.length) { root.innerHTML = ""; return; }
      // Strict, like every passport: only deposits backed by statements that add up.
      claims = computeClaims({ payments: res.payments, statements, months: 12, fx: getSettings().fx || null, strict: true, statementStatus: Object.fromEntries((res.arithmetic || []).map((a) => [a.docId, a.status])) });
      if (!claims.ok && claims.needsRates) { root.innerHTML = ratesCard(tr("Income by month"), claims, "tl-card"); return; }
    }
    const t = timeline(claims);
    if (!t) { root.innerHTML = ""; return; }
    const open = root.querySelector("details.tl-table")?.open;
    // Re-wording is checked against the English sentence: other languages show the code's translated sentence as it is.
    const en = currentLang() === "en";
    const sentence = (en && worded.get(t.insight.text)) || msg(t.insight.text, t.insight);
    root.innerHTML = `<div class="card wide tl" id="tl-card">
      <h2>${icon("calendar")} ${th("Income by month")} ${badge("ON_DEVICE")}</h2>
      <p class="small muted">${th("Deposits counted in each month with bank statements (up to the last 12). Months without statements are not shown.")}</p>
      <p class="tl-insight" id="tl-insight">${esc(sentence)}</p>
      ${en && worded.get(t.insight.text) ? `<p class="small muted">${th("Sentence worded by private AI on this device; the numbers come from the app's code.")}</p>` : ""}
      <div class="tl-wrap" id="tl-wrap"></div>
      <p class="small muted tl-key"><span class="tl-key-item"><span class="tl-key-avg" aria-hidden="true"></span> ${th("Average: {amount}", { amount: money(t.average, t.currency) })}</span><span class="tl-key-item"><span class="tl-key-low" aria-hidden="true"></span> ${th("Low month: below {pct}% of the average", { pct: Math.round(LOW_SHARE * 100) })}</span></p>
      <details class="tl-table" ${open ? "open" : ""}><summary>${th("Show as a table")}</summary>
        <table><thead><tr><th scope="col">${th("Month")}</th><th scope="col" class="num">${th("Income counted")}</th><th scope="col">${th("Note")}</th></tr></thead><tbody>
        ${t.months.map((m) => `<tr><th scope="row">${esc(monthName(m.month))}</th><td class="num">${esc(money(m.amount, t.currency))}</td><td>${m.low ? th("Low month") : ""}</td></tr>`).join("")}
        <tr><th scope="row">${th("Average")}</th><td class="num">${esc(money(t.average, t.currency))}</td><td></td></tr></tbody></table></details>
    </div>`;
    drawChart(t);
    if (en) wordInsight(t);
  };

  let lastT = null, lastWidth = 0, focusI = null, keepFocus = false;
  function drawChart(t) {
    lastT = t;
    const wrap = root.querySelector("#tl-wrap");
    if (!wrap) return;
    lastWidth = wrap.clientWidth || 640;
    const hadFocus = keepFocus || wrap.contains(document.activeElement);
    keepFocus = false;
    wrap.innerHTML = `${chart(t, lastWidth)}<div class="tl-tip" id="tl-tip" hidden></div>`;
    const tip = wrap.querySelector("#tl-tip");
    const bars = [...wrap.querySelectorAll(".tl-bar")];
    // Tooltip above the bar on hover and keyboard focus (the table carries the same values).
    const show = (g) => {
      tip.textContent = g.dataset.tip; tip.hidden = false;
      const hit = g.querySelector(".tl-hit").getBoundingClientRect(), w = wrap.getBoundingClientRect();
      const left = hit.left - w.left + hit.width / 2 - tip.offsetWidth / 2;
      tip.style.left = `${Math.max(0, Math.min(w.width - tip.offsetWidth, left))}px`;
      tip.style.top = `${Math.max(0, Number(g.dataset.top) - tip.offsetHeight - 10)}px`;
    };
    const hide = () => (tip.hidden = true);
    bars.forEach((g, i) => {
      g.addEventListener("pointerenter", () => show(g)); g.addEventListener("pointerleave", hide);
      g.addEventListener("focus", () => { focusI = i; show(g); }); g.addEventListener("blur", hide);
      // One tab stop for the chart; arrow keys move between months (roving tabindex).
      g.addEventListener("keydown", (e) => {
        const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : e.key === "Home" ? -i : e.key === "End" ? bars.length - 1 - i : 0;
        if (!d) return;
        e.preventDefault();
        const next = bars[Math.max(0, Math.min(bars.length - 1, i + d))];
        bars.forEach((b) => b.setAttribute("tabindex", "-1")); next.setAttribute("tabindex", "0"); next.focus();
      });
    });
    // A redraw (resize, new data) keeps keyboard focus on the same month.
    if (hadFocus && bars[focusI]) { bars.forEach((b) => b.setAttribute("tabindex", "-1")); bars[focusI].setAttribute("tabindex", "0"); bars[focusI].focus(); }
  }
  // Redraw at the new width when the card is resized (phone rotation, window resize).
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
    if (!root.isConnected) return ro.disconnect();
    const w = root.querySelector("#tl-wrap")?.clientWidth || 0;
    if (lastT && Math.abs(w - lastWidth) > 24) drawChart(lastT);
  }) : null;
  ro?.observe(root);

  async function wordInsight(t) {
    const key = t.insight.text;
    if (worded.has(key) || ctx.device?.state !== "ready" || !ctx.ai?.writeOnDevice) return;
    worded.set(key, null);
    try {
      const prompt = `Rewrite this sentence about a freelancer's monthly income in plain, friendly words. Keep every number, amount, percentage and month exactly as written. Do not add advice or new facts. Reply with the sentence only.\nSENTENCE: ${key}`;
      const r = await ctx.ai.writeOnDevice("timeline-insight", prompt);
      const ok = checkInsight(r.text, t.insight);
      if (ok) { worded.set(key, ok); paint(); }
    } catch { /* the code's sentence stays */ }
  }

  const unsub = onChecks(() => (root.isConnected ? paint() : unsub()));
  const onFx = () => (root.isConnected ? paint() : window.removeEventListener("qp-fx-changed", onFx));
  window.addEventListener("qp-fx-changed", onFx);
  paint();
  return { refresh: paint, showSample: (claims) => { sample = claims; paint(); } };
}
