// Money area: small money helpers built on the checked payments. Every number is computed by code (engine/money.js).
// Education only, not tax, legal or financial advice. One render for the four sub-pages: render(root, ctx, section)
// shows only that section's cards (overview: safe to spend and pots; taxes; reminders; accountant).
import { esc, icon, money } from "../ui.js";
import { crossCheck, localToday } from "../checks/crosscheck.js";
import { listDocs } from "../intake/intake.js";
import { confirmationsForChecks } from "../confirm/requests.js";
import { getSettings, setSetting } from "../settings.js";
import { clientsOf } from "./settings.js";
import { mountReminders } from "./reminders.js";
import { mountAccountant } from "./accountant.js";
import { mountRoom } from "./room.js";
import { booksButton, wireBooks } from "./books.js";
import { t as tr, th, num, locale, currentLang, monthName } from "../i18n/i18n.js";
import { coveredMonths, monthlyIncome, safeToSpend, taxEstimate, nextDue, averageMonthlyOut, pots, SE, SOURCES } from "../engine/money.js";

export const title = "Money";
export const lead = "Safe to spend this month and set-aside pots for the rent and taxes. Education only, not tax, legal or financial advice.";
/** The Money area's sub-pages: section → route. */
export const SECTIONS = { overview: "extras", taxes: "money-taxes", reminders: "money-reminders", accountant: "money-accountant" };

const LATER = [];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const mLabel = (m) => (currentLang() === "en" ? `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : monthName(m, "short"));
const dLabel = (d) => new Date(d + "T00:00:00Z").toLocaleDateString(locale(), { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
// The four 2026 periods of engine/money.js (PERIODS_2026 labels), in the app's language.
const period = (label) => ({ "January to March": tr("January to March"), "April and May": tr("April and May"), "June to August": tr("June to August"), "September to December": tr("September to December") }[label] || label);
// A link inside a translated sentence (link texts are HTML; "IRS Topic 554" and "Form 1040-ES" are names): the sentence keeps {link} (th leaves unknown placeholders) and the link is put in after.
const withLinks = (html, links) => html.replace(/\{(\w+)\}/g, (m, k) => (k in links ? links[k] : m));
const srcLink = (href, html) => `<a href="${href}" target="_blank" rel="noopener">${html} <span class="sr-only">${th("(opens in a new tab)")}</span></a>`;

export async function render(root, ctx, section = "overview") {
  if (!(section in SECTIONS)) section = "overview";
  root.innerHTML = `<div class="grid"><div class="card wide"><p class="muted">${th("Loading your checked income…")}</p></div></div>`;
  const docs = await listDocs();
  // Always recompute with code (no AI): totals do not depend on the name check, and the last on-screen result may be
  // from before documents were added or removed.
  const res = await crossCheck(docs, { today: localToday(), confirmations: confirmationsForChecks(getSettings().confirmRequests || []), countAsIncome: getSettings().countAsIncome || [], confirmedRepairs: getSettings().confirmedRepairs || [], clients: clientsOf(getSettings().clients) });
  if (!root.isConnected) return;
  const statements = docs.filter((d) => d.kind === "statement" && ["green", "yellow"].includes(d.status) && d.data);
  const months = coveredMonths(statements);
  const inc = monthlyIncome(res.payments, months);
  const saved = getSettings().money || {};
  const rentStart = Number(saved.rent ?? getSettings().rent) || 0; // the rent typed in the passport, if any
  const outAvg = Math.round(averageMonthlyOut(statements, months.slice(-3)));
  // Bills the user never typed follow the rent (all money out minus the rent). Older saved bills may include the rent.
  const billsAuto = saved.monthlyBills == null || saved.billsAuto === true;
  const oldBills = saved.monthlyBills != null && saved.rent === undefined && saved.billsAuto === undefined;
  const opts = {
    incomeTaxRate: saved.incomeTaxRate ?? 0.1,
    rent: rentStart, rentSaved: saved.rentSaved ?? 0, taxSaved: saved.taxSaved ?? 0, billsAuto, potsMonth: saved.potsMonth || null,
    monthlyBills: billsAuto ? Math.max(0, outAvg - rentStart) : saved.monthlyBills,
    monthlyBusinessCosts: saved.monthlyBusinessCosts ?? 0,
    savePct: saved.savePct ?? 0.1,
  };
  const later = LATER.map(([i, t, d]) => `<div class="card"><div class="card-icon">${icon(i)}</div><h3>${t} <span class="badge none">${th("Not available yet")}</span></h3><p class="small muted">${d}</p></div>`).join("");
  // The reminders and accountant sub-pages do not need statements: their cards say what is missing themselves.
  const mountOthers = () => {
    if (section === "reminders") {
      if (getSettings().remindersOn !== false) mountReminders(root.querySelector("#rm-slot"), ctx, { docs, payments: res.payments, today: localToday() });
      else root.querySelector("#rm-slot").innerHTML = `<div class="card wide" id="rm-off"><h2>${icon("alarm")} ${th("Payment reminders")}</h2><p>${th("Payment reminders are off. Turn them on in Profile & settings.")} <a href="#settings">${th("Profile & settings")}</a></p></div>`;
    }
    if (section === "accountant") {
      mountAccountant(root.querySelector("#ac-slot"), ctx, { docs, payments: res.payments, months, today: localToday() });
      mountRoom(root.querySelector("#rr-slot"), ctx, { docs, payments: res.payments, months, today: localToday() });
    }
    if (!root._books) { root._books = true; wireBooks(root, ctx, () => root._docsCount || 0); }
    root._docsCount = docs.length;
  };
  const booksEntry = `<div class="card wide bk-entry"><h2>${icon("checkCircle")} ${th("Have an accountant check your books")}</h2><p class="small">${th("Before you file or share anything.")}</p>${booksButton("books-open-empty", th("Verify your books"))}</div>`;
  if (section === "reminders" || section === "accountant") {
    root.innerHTML = `<div class="grid">${section === "reminders" ? `<div class="wide-slot" id="rm-slot"></div>`
      : `${booksEntry}<div class="wide-slot" id="ac-slot"></div><div class="wide-slot" id="rr-slot"></div>`}${later}</div>`;
    mountOthers();
    return;
  }
  if (!months.length) {
    root.innerHTML = `<div class="grid">
      <div class="card wide empty"><div class="card-icon">${icon("wallet")}</div><h2>${th("Add bank statements first")}</h2>
        <p>${th("Safe to spend and the quarterly tax estimate use the income checked on your Passport page.")} <a href="#passport">${th("Go to the Passport")}</a>.</p></div>
      ${booksEntry}${later}</div>`;
    mountOthers();
    return;
  }
  const field = (id, label, value, attrs, help) => `<label>${label}<input id="${id}" type="number" inputmode="decimal" value="${esc(value)}" ${attrs}${help ? ` aria-describedby="${id}-help"` : ""}>${help ? `<span class="small muted" id="${id}-help">${help}</span>` : ""}</label>`;
  const overview = section === "overview";
  root.innerHTML = `<div class="grid">${overview ? `
    <div class="card wide">
      <h2>${icon("wallet")} ${th("Safe to spend this month")}</h2>
      <div class="money-form pp-form">
        ${field("mx-rent", th("Monthly rent ($)"), opts.rent || "", 'min="0" step="50"', th("It has its own pot below, so leave it out of the other bills."))}
        ${field("mx-bills", th("Other monthly bills ($)"), opts.monthlyBills, 'min="0" step="50"', oldBills ? th("You saved this before the rent had its own pot: if it includes the rent, take the rent out.") : th("Started from all money out on your statements (bills and everyday spending) minus the rent. Change it to your real bills."))}
        ${field("mx-costs", th("Business costs per month ($)"), opts.monthlyBusinessCosts, 'min="0" step="25"', th("Leave out anything already counted in Other monthly bills."))}
        ${field("mx-tax", th("Your income tax rate (%)"), Math.round(opts.incomeTaxRate * 1000) / 10, 'min="0" max="50" step="0.5"', th("Your own estimate."))}
        ${field("mx-save", th("Save each month (%)"), Math.round(opts.savePct * 100), 'min="0" max="90" step="1"', "")}
      </div>
      <h3 class="sub">${th("Set-aside pots")}</h3>
      <p class="small muted">${th("Money you keep apart for the rent and for the next tax payment. Put it in a separate account or envelope; Quiet Proof only does the math.")}
        ${th("Type what was in each pot at the start of this month: putting this month's amount in does not change the advice. After you pay the rent or a tax payment, set that pot back to what is left.")}</p>
      ${saved.potsMonth && saved.potsMonth !== localToday().slice(0, 7) ? `<p class="state-msg warn small" id="pots-new-month">${icon("calendar")}<span>${th("New month: update what is in each pot now, at the start of {month}.", { month: new Date(localToday() + "T00:00:00Z").toLocaleDateString(locale(), { month: "long", timeZone: "UTC" }) })}</span></p>` : ""}
      <div class="pots">
        <div class="pot" id="pot-rent"><h4>${icon("home")} ${th("Rent pot")}</h4>
          ${field("mx-rent-saved", th("In the Rent pot at the start of this month ($)"), opts.rentSaved, 'min="0" step="50"', "")}<div class="pot-out" id="pot-rent-out" aria-live="polite"></div></div>
        <div class="pot" id="pot-tax"><h4>${icon("calendar")} ${th("Taxes pot")}</h4>
          <div id="mx-tax-saved-wrap">${field("mx-tax-saved", th("In the Taxes pot at the start of this month ($)"), opts.taxSaved, 'min="0" step="50"', "")}</div><div class="pot-out" id="pot-tax-out" aria-live="polite"></div></div>
      </div>
      <div id="mx-safe" aria-live="polite"></div>
      <div class="btn-row">${booksButton("books-open-money", th("Verify your books"))}</div>
    </div>` : `
    <div class="card wide" id="mx-tax-card">
      <h2>${icon("calendar")} ${th("Quarterly tax estimate")}</h2>
      <div id="mx-tax-out" aria-live="polite"></div>
      <p class="small muted">${withLinks(th("Uses the income tax rate and business costs you typed on the {link} page."), { link: `<a href="#extras">${th("Overview")}</a>` })}</p>
      <div class="btn-row">${booksButton("books-open-tax", th("Verify your books"))}</div>
    </div>`}${later}</div>`;
  mountOthers();

  const read = () => {
    const num = (id) => Math.max(0, Number(root.querySelector(id).value) || 0);
    opts.monthlyBills = num("#mx-bills"); opts.monthlyBusinessCosts = num("#mx-costs");
    opts.rent = num("#mx-rent"); opts.rentSaved = num("#mx-rent-saved"); opts.taxSaved = num("#mx-tax-saved");
    opts.incomeTaxRate = Math.min(num("#mx-tax"), 50) / 100; opts.savePct = Math.min(num("#mx-save"), 90) / 100;
    setSetting("money", { ...opts });
  };
  const paint = () => {
    // The pots need the tax estimate, which needs the average: compute it first, then the pots, then safe to spend.
    const first = safeToSpend({ months: inc.months, ...opts });
    const t0 = taxEstimate({ avgMonthlyIncome: first.avg, monthlyBusinessCosts: opts.monthlyBusinessCosts, incomeTaxRate: opts.incomeTaxRate });
    const due0 = nextDue(localToday());
    const pt = pots({ rent: opts.rent, rentSaved: opts.rentSaved, taxQuarter: due0 ? t0.quarter : 0, taxSaved: opts.taxSaved, today: localToday(), due: due0?.due });
    const s = safeToSpend({ months: inc.months, ...opts, rentThisMonth: pt.rent.thisMonth, taxThisMonth: due0 ? pt.tax.thisMonth : null });
    const meter = (saved, target, label) => {
      const pct = target > 0 ? Math.round((saved / target) * 100) : 0;
      return `<div class="pot-meter" role="img" aria-label="${th("{label}: {pct}% full", { label, pct })}"><i style="width:${Math.min(100, pct)}%"></i></div>`;
    };
    const monthNames = (n) => { const d = new Date(localToday() + "T00:00:00Z"); return [...Array(n)].map((_, i) => { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + i, 1)); return t.toLocaleDateString(locale(), { month: "long", timeZone: "UTC" }); }); };
    const list = (a) => (currentLang() !== "en" ? new Intl.ListFormat(locale(), { style: "long", type: "conjunction" }).format(a) : a.length <= 1 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
    // "$300 of $1,500." or "$300 of $1,500 ($50 more than needed)." (with " for the payment due …" for the Taxes pot)
    const ofTarget = (x, due) => {
      const v = { saved: money(x.saved), target: money(x.target), extra: money(x.extra), date: due ? dLabel(due) : "" };
      if (due) return x.extra > 0 ? th("{saved} of {target} ({extra} more than needed) for the payment due {date}.", v) : th("{saved} of {target} for the payment due {date}.", v);
      return x.extra > 0 ? th("{saved} of {target} ({extra} more than needed).", v) : th("{saved} of {target}.", v);
    };
    if (overview) paintOverview();
    else paintTax();
    function paintOverview() {
    root.querySelector("#pot-rent-out").innerHTML = opts.rent > 0
      ? `${meter(pt.rent.saved, pt.rent.target, tr("Rent pot"))}<p class="small">${ofTarget(pt.rent)} ${th("**This month: put {amount} in.**", { amount: money(pt.rent.thisMonth) })}</p>`
      : `<p class="small muted">${th("Type your monthly rent above to use this pot.")}</p>`;
    root.querySelector("#mx-tax-saved-wrap").hidden = !due0;
    root.querySelector("#pot-tax-out").innerHTML = due0
      ? (pt.tax.target > 0
        ? `${meter(pt.tax.saved, pt.tax.target, tr("Taxes pot"))}<p class="small">${ofTarget(pt.tax, due0.due)}
          ${pt.tax.monthsLeft > 1 ? th("**This month: put {amount} in** (spread over {months}).", { amount: money(pt.tax.thisMonth), months: list(monthNames(pt.tax.monthsLeft)) }) : th("**This month: put {amount} in** (it is due this month).", { amount: money(pt.tax.thisMonth) })}${due0.due === "2027-01-15" ? ` ${th("You can skip this payment if you file your 2026 return and pay in full by February 1, 2027.")}` : ""}</p>`
        : `<p class="small muted">${th("No tax is estimated for the next payment, so nothing needs to go in.")}</p>`)
      : `<p class="small">${th("The 2026 payment dates have passed. **This month: put {amount} in** (1/12 of the yearly estimate) until the new dates are known.", { amount: money(s.tax) })}</p>`;
    const row = (label, v, sign = "−") => `<tr><td>${label}</td><td class="num">${sign} ${money(v)}</td></tr>`;
    const signed = (v) => (v < 0 ? `− ${money(-v)}` : money(v));
    root.querySelector("#mx-safe").innerHTML = `
      <p class="stat ${s.safe < 0 ? "bad-text" : ""}">${s.safe < 0 ? th("No room this month") : money(s.safe)}</p>
      <p class="how">${th("From {months}: average income {amount}.", { months: s.months.map(mLabel).join(", "), amount: money(s.avg) })}${s.base < s.avg ? ` ${th("To be careful we plan with {amount}: it leans towards your weakest month, but never below 75% of your average.", { amount: money(s.base) })}` : ""}
        ${withLinks(th("The tax set aside comes from the Taxes pot, which is based on the quarterly estimate on the {link} page."), { link: `<a href="#money-taxes">${th("Taxes")}</a>` })}</p>
      <div class="table-wrap"><table class="pay money-table"><tbody>
        ${row(th("Income to plan with"), s.base, "")}
        ${row(due0 ? th("Taxes pot (this month)") : th("Tax to set aside"), s.tax)}${s.rent ? row(th("Rent pot (this month)"), s.rent) : ""}${row(th("Other bills"), s.bills)}${s.costs ? row(th("Business costs"), s.costs) : ""}${row(th("Savings"), s.savings)}
        <tr class="total"><td><b>${th("Safe to spend")}</b></td><td class="num"><b>${signed(s.safe)}</b></td></tr></tbody></table></div>
      ${s.safe < 0 ? `<p class="small muted">${th("Nothing is left after tax, bills and savings. Check that “Other monthly bills” holds only what you really must pay; it started from all money out, including everyday spending.")}</p>` : ""}
      ${inc.otherCurrency ? `<p class="small muted">${(inc.otherCurrency === 1 ? th("1 payment in another currency is not included.") : th("{n} payments in another currency are not included.", { n: inc.otherCurrency }))}</p>` : ""}`;
    }
    function paintTax() {
    const t = taxEstimate({ avgMonthlyIncome: s.avg, monthlyBusinessCosts: opts.monthlyBusinessCosts, incomeTaxRate: opts.incomeTaxRate });
    const due = nextDue(localToday());
    const dueVars = due && { date: dLabel(due.due), n: due.days, period: period(due.label) };
    root.querySelector("#mx-tax-out").innerHTML = `
      ${due ? `<p class="stat">${money(t.quarter)}</p>
        <p class="how">${due.days === 0 ? th("Next estimated payment due **{date}** (today), for income earned {period} 2026.", dueVars) : due.days === 1 ? th("Next estimated payment due **{date}** (in 1 day), for income earned {period} 2026.", dueVars) : th("Next estimated payment due **{date}** (in {n} days), for income earned {period} 2026.", dueVars)}
        ${due.due === "2027-01-15" ? th("You can skip this one if you file your 2026 return and pay in full by February 1, 2027.") : ""}</p>`
        : `<p>${withLinks(th("The 2026 payment dates have passed. Check the new dates on {link}."), { link: `<a href="${SOURCES.dueDates}" target="_blank" rel="noopener">irs.gov <span class="sr-only">${th("(opens in a new tab)")}</span></a>` })}</p>`}
      <div class="table-wrap"><table class="pay money-table"><tbody>
        <tr><td>${th("Yearly net profit if every month is like your average")}</td><td class="num">${money(t.annualNet)}</td></tr>
        <tr><td>${th("Self-employment tax (15.3% on 92.35% of net profit)")}</td><td class="num">${money(t.seTax)}</td></tr>
        <tr><td>${th("Income tax at your rate ({rate}%)", { rate: num(Math.round(opts.incomeTaxRate * 1000) / 10) })}</td><td class="num">${money(t.incomeTax)}</td></tr>
        <tr class="total"><td>${th("**Year** · paid in 4 equal parts")}</td><td class="num"><b>${money(t.year)}</b></td></tr></tbody></table></div>
      <details class="small"><summary>${th("How this is worked out")}</summary>
        <ul class="checklist">
          <li>${th("Self-employment tax is 15.3% (12.4% Social Security + 2.9% Medicare) on 92.35% of your net earnings, if they are $400 or more. In 2026 the Social Security part stops at {amount}.", { amount: `$${SE.wageBase2026.toLocaleString("en-US")}` })}
            ${withLinks(th("Sources: {se}, {topic}, {wage}."), { se: srcLink(SOURCES.se, th("IRS self-employment tax")), topic: srcLink(SOURCES.topic554, "IRS Topic 554"), wage: srcLink(SOURCES.wageBase, th("SSA wage base")) })}</li>
          <li>${withLinks(th("2026 due dates: April 15, June 15, September 15, 2026 and January 15, 2027 ({link})."), { link: srcLink(SOURCES.dueDates, "Form 1040-ES") })}</li>
          <li>${th("Income tax uses the flat rate you typed on the whole net profit. Real income tax depends on deductions (including half of the self-employment tax), credits and brackets. State tax and the 0.9% additional Medicare tax on high incomes are not included.")}</li>
          <li>${th("Education only, not tax advice. A tax professional can tell you what you really owe.")}</li>
        </ul></details>`;
    }
  };
  root.addEventListener("input", (e) => {
    if (!e.target.closest(".money-form, .pots")) return;
    if (e.target.id === "mx-bills") opts.billsAuto = false; // the user's own figure from now on
    if (e.target.closest(".pots")) { opts.potsMonth = localToday().slice(0, 7); root.querySelector("#pots-new-month")?.remove(); } // amounts are for this month
    read();
    if (e.target.id === "mx-rent" && opts.billsAuto) { // untouched bills follow the rent, so it is never counted twice
      opts.monthlyBills = Math.max(0, outAvg - opts.rent);
      root.querySelector("#mx-bills").value = String(opts.monthlyBills);
    }
    setSetting("money", { ...opts });
    paint();
  });
  paint();
}
