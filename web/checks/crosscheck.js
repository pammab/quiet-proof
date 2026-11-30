// Cross-checks between documents. Code does every sum (in cents), date difference and amount comparison; the on-device
// model is only asked one yes/no question: "is this bank line from this client?" (payer-name equivalence), and only
// when code cannot decide. Pure module (browser + Node).

export const LEVELS = ["self-reported", "documented", "cross-checked", "client-confirmed"];
export const LEVEL_TEXT = {
  "self-reported": "Self-reported: only your own word supports it: your invoice or entry with no deposit in a bank statement, or a deposit you chose to count as income yourself.",
  documented: "Documented: the deposit appears in a bank statement you added.",
  "cross-checked": "Cross-checked: one of your invoices matches a deposit in a bank statement (amount, date and payer name).",
  "client-confirmed": "Client-confirmed: confirmed through a link sent to the client (Quiet Proof cannot see who opened it).",
};

const cents = (n) => Math.round(Number(n) * 100);
// Each English message also gets a twin { k, v } so the views can show it in other languages (i18n/i18n.js msg()); the
// English text itself is unchanged and equals the twin filled in (checked in i18n/test-messages.mjs).
const say = (k, v) => (v ? { k, v } : { k });
const fromCents = (c) => c / 100;
const sumCents = (list) => list.reduce((a, l) => a + cents(l.amount), 0);
const dayMs = 86400000;
export const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / dayMs);
export function isISODate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
/** Today's date on this device (local time), YYYY-MM-DD. */
export const localToday = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ---------- names (code first, whole words only) ----------
const BANK_WORDS = new Set("llc inc ltd limited co corp corporation gmbh plc ach wire transfer deposit payment pmt credit from ppd ccd web id ref trn xfer direct dep online mobile incoming the and".split(" "));
export const nameTokens = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/)
  .filter((w) => w && !BANK_WORDS.has(w) && !/^\d+$/.test(w));
export const normName = (s) => nameTokens(s).join(" ");
/**
 * "same" only when every word of the client name appears as a whole word in the bank line (or the client name equals
 * some run of consecutive bank words written together, e.g. "BLOOMSTUDIO"). Otherwise "unknown": the model is asked.
 * Code never says "different".
 */
export function codeNameMatch(bankLine, client) {
  const a = nameTokens(bankLine), b = nameTokens(client);
  if (!a.length || !b.length) return "unknown";
  const set = new Set(a);
  if (b.every((w) => set.has(w)) && b.join("").length >= 4) return "same";
  const joined = b.join("");
  if (joined.length >= 6) {
    for (let i = 0; i < a.length; i++) {
      let s = "";
      for (let j = i; j < a.length && s.length < joined.length; j++) { s += a[j]; if (s === joined) return "same"; }
    }
  }
  return "unknown";
}

/**
 * The user's own client list (Profile & settings): { name, aliases: ["BLOOM STD", …] }. "same" when the invoice's client is
 * one of the user's clients (by name) and the bank line contains that client's name or one of its aliases (whole words).
 * Code never says "different" here either.
 */
// Words that name a payment service or are too common to identify a client on their own.
const GENERIC = new Set(["zelle", "venmo", "paypal", "stripe", "wise", "revolut", "cashapp", "cash", "app", "square", "ach", "wire", "transfer",
  "payment", "payments", "deposit", "credit", "debit", "online", "mobile", "bank", "studio", "studios", "media", "group", "design", "designs",
  "llc", "ltd", "inc", "co", "company", "corp", "services", "service", "consulting", "agency", "the", "and", "from", "to", "of",
  "payout", "payouts", "cashout", "instant", "inst", "xfer", "upwork", "fiverr", "payoneer", "deel", "gusto", "remitly", "toptal", "freelancer",
  "western", "union", "moneygram", "applecash", "apple"]);
/** A name or alias the client list may use: 4+ letters in all, and at least one word that is not generic. */
export function usableAlias(a) {
  const w = normName(a).split(" ").filter(Boolean);
  return w.join("").length >= 4 && w.some((x) => !GENERIC.has(x));
}
const namesOf = (entry) => [entry?.name, ...(Array.isArray(entry?.aliases) ? entry.aliases : [])].filter((x) => usableAlias(x));
export function aliasMatch(bankLine, client, clients = []) {
  const c = normName(client);
  if (!c || !Array.isArray(clients)) return "unknown";
  const entry = clients.find((x) => normName(x?.name) === c || (x?.aliases || []).some((a) => normName(a) === c));
  if (!entry) return "unknown";
  if (!namesOf(entry).some((n) => codeNameMatch(bankLine, n) === "same")) return "unknown";
  // The line must not also fit another listed client (an alias shared with, or inside, another client's name).
  const other = clients.some((x) => x !== entry && namesOf(x).some((n) => codeNameMatch(bankLine, n) === "same"));
  return other ? "unknown" : "same";
}

// ---------- 1) statement arithmetic ----------
export function statementArithmetic(doc) {
  const d = doc.data;
  const c = sumCents(d.lines.filter((l) => l.direction === "credit"));
  const db = sumCents(d.lines.filter((l) => l.direction === "debit"));
  const credits = fromCents(c), debits = fromCents(db);
  if (d.openingBalance == null || d.closingBalance == null) {
    return { docId: doc.id, name: doc.name, credits, debits, status: "unknown", text: "Opening or closing balance missing, so the total cannot be checked.", ...say("Opening or closing balance missing, so the total cannot be checked.") };
  }
  const expectedC = cents(d.openingBalance) + c - db;
  const diffC = cents(d.closingBalance) - expectedC;
  return { docId: doc.id, name: doc.name, opening: d.openingBalance, credits, debits, closing: d.closingBalance, expected: fromCents(expectedC), diff: fromCents(diffC),
    status: diffC === 0 ? "ok" : "mismatch",
    text: diffC === 0 ? "Opening + money in − money out = closing balance." : `Opening + money in − money out is ${fromCents(expectedC)}, but the closing balance is ${d.closingBalance}.`,
    ...(diffC === 0 ? say("Opening + money in − money out = closing balance.") : say("Opening + money in − money out is {expected}, but the closing balance is {closing}.", { expected: fromCents(expectedC), closing: d.closingBalance })) };
}

// ---------- 2) duplicates and date sanity ----------
const lineKey = (l) => `${l.date}|${l.direction}|${cents(l.amount)}|${normName(l.description)}`;
const keyCounts = (lines) => { const m = new Map(); for (const l of lines) { const k = lineKey(l); m.set(k, (m.get(k) || 0) + 1); } return m; };

/**
 * Bank lines from all statements. Lines are de-duplicated only between two statements that look like copies of the same
 * account (at least half of the smaller one's lines are also in the other, e.g. a CSV and a PDF of the same month).
 * Equal lines in two different accounts (same-day deposits) are both kept.
 */
export function collectLines(statements) {
  const lines = [], duplicates = [];
  const kept = []; // { doc, counts }
  for (const doc of statements) {
    const mine = doc.data.lines;
    const counts = keyCounts(mine);
    const copyOf = kept.find((k) => {
      let shared = 0;
      for (const [key, n] of counts) shared += Math.min(n, k.counts.get(key) || 0);
      const small = Math.min(mine.length, k.doc.data.lines.length);
      const identical = shared === mine.length && shared === k.doc.data.lines.length;
      return identical || (shared >= 2 && shared >= Math.ceil(small / 2));
    });
    const seenInCopy = new Map();
    mine.forEach((l, i) => {
      if (copyOf) {
        const k = lineKey(l);
        const n = (seenInCopy.get(k) || 0) + 1;
        seenInCopy.set(k, n);
        if (n <= (copyOf.counts.get(k) || 0)) { duplicates.push({ kind: "line", line: l, docId: doc.id, name: doc.name, firstIn: copyOf.doc.name }); return; }
      }
      lines.push({ ...l, docId: doc.id, docName: doc.name, index: i, currency: doc.data.currency });
    });
    kept.push({ doc, counts });
  }
  return { lines, duplicates };
}

/** Same invoice added twice: same number AND (same client or same amount), or same client + date + amount. */
export function invoiceDuplicates(invoices) {
  const out = [], kept = [];
  for (const doc of invoices) {
    const x = doc.data;
    const num = x.number ? String(x.number).trim().toLowerCase() : null;
    const prev = kept.find((k) => {
      const y = k.data, sameClient = normName(x.client) && normName(x.client) === normName(y.client), sameAmount = cents(x.total) === cents(y.total);
      const sameNum = num && y.number && String(y.number).trim().toLowerCase() === num;
      return (sameNum && (sameClient || sameAmount)) || (sameClient && sameAmount && x.date === y.date);
    });
    if (prev) out.push({ kind: "invoice", docId: doc.id, name: doc.name, firstIn: prev.name, number: x.number });
    else kept.push(doc);
  }
  return out;
}

export function dateIssues(docs, today) {
  const out = [];
  const add = (doc, text, twin) => out.push({ docId: doc.id, name: doc.name, text, ...twin });
  for (const doc of docs) {
    const x = doc.data;
    if (doc.kind === "statement") {
      if (x.lines.some((l) => !isISODate(l.date))) add(doc, "Some lines have an impossible date.", say("Some lines have an impossible date."));
      const late = x.lines.filter((l) => l.date > today).length;
      if (late) add(doc, `${late} line(s) are dated after today.`, say("{n} line(s) are dated after today.", { n: late }));
      if (x.lines.some((l) => l.date < "2000-01-01")) add(doc, "Some lines are dated before 2000.", say("Some lines are dated before 2000."));
      if (x.period?.from && x.period?.to && daysBetween(x.period.from, x.period.to) > 400) add(doc, "The statement covers more than a year: check the dates.", say("The statement covers more than a year: check the dates."));
    } else {
      if (!isISODate(x.date)) { add(doc, "The date is impossible.", say("The date is impossible.")); continue; }
      if (x.date > today) add(doc, "The date is after today.", say("The date is after today."));
      if (x.date < "2000-01-01") add(doc, "The date is before 2000.", say("The date is before 2000."));
      if (doc.kind === "invoice" && x.dueDate && x.dueDate < x.date) add(doc, "The due date is before the invoice date.", say("The due date is before the invoice date."));
    }
  }
  return out;
}

// ---------- 3) deposits that are not income ----------
const NOT_INCOME = [
  [/\b(transfer|xfer|trf)\b.*\b(from|frm)\b.*\b(saving|savings|checking|chequing|my|own)\b|\b(internal|own account|between accounts)\b/i, "a transfer between your own accounts", say("a transfer between your own accounts")],
  [/^interest\b|\binterest (paid|credit|earned|payment)\b|\bint paid\b|\bdividends?\b/i, "interest or dividends", say("interest or dividends")],
  [/\brefund\b|\breversal\b|\breturned\b|\bchargeback\b|\bcash ?back\b|\brebate\b/i, "a refund or reversal", say("a refund or reversal")],
  [/\bloan\b|\bcash advance\b|\bline of credit\b/i, "a loan or cash advance", say("a loan or cash advance")],
];
/**
 * Credits that are probably not income: by wording, or because the same amount left ANOTHER statement covering the
 * same period within 3 days (a transfer between your own accounts; consecutive months of one account don't count).
 * Returns Map(lineKey → reason). crossCheck puts back any line matched to an invoice with a confirmed payer name.
 */
export function notIncome(lines, periods = new Map(), twins = new Map()) {
  const overlap = (a, b) => { const p = periods.get(a), q = periods.get(b); return !p || !q || (p.from <= q.to && q.from <= p.to); };
  const out = new Map();
  for (const l of lines.filter((x) => x.direction === "credit")) {
    const k = `${l.docId}:${l.index}`;
    const hit = NOT_INCOME.find(([re]) => re.test(l.description));
    if (hit) { out.set(k, hit[1]); twins.set(k, hit[2]); continue; }
    const mirror = lines.find((d) => d.direction === "debit" && d.docId !== l.docId && overlap(d.docId, l.docId) && cents(d.amount) === cents(l.amount) && Math.abs(daysBetween(d.date, l.date)) <= 3);
    if (mirror) { out.set(k, `a transfer between your own accounts (the same amount left ${mirror.docName} on ${mirror.date})`);
      twins.set(k, say("a transfer between your own accounts (the same amount left {name} on {date})", { name: mirror.docName, date: mirror.date })); }
  }
  return out;
}

// ---------- 4) invoice ↔ deposit matching ----------
/** Candidate pairs by code: same currency, amount within $1, deposit 0–45 days after the invoice date. Best first. */
export function matchCandidates(invoices, credits, { maxDays = 45, maxDiff = 1 } = {}) {
  const pairs = [];
  for (const inv of invoices) {
    for (const line of credits) {
      if ((line.currency || "USD") !== (inv.data.currency || "USD")) continue;
      if (!isISODate(inv.data.date) || !isISODate(line.date)) continue;
      const days = daysBetween(inv.data.date, line.date);
      const diffC = Math.abs(cents(line.amount) - cents(inv.data.total));
      if (days >= 0 && days <= maxDays && diffC <= maxDiff * 100) pairs.push({ inv, line, days, amountDiff: fromCents(diffC) });
    }
  }
  pairs.sort((a, b) => a.amountDiff - b.amountDiff || a.days - b.days);
  return pairs;
}

/**
 * Maximum one-to-one matching (augmenting paths), trying each invoice's best candidates first.
 * pairs: [{ inv, line, ... }] sorted best first. Returns the chosen pairs.
 */
export function maxMatching(pairs, takenInv = new Set(), takenLine = new Set()) {
  const lk = (p) => `${p.line.docId}:${p.line.index}`;
  const byInv = new Map();
  for (const p of pairs) {
    if (takenInv.has(p.inv.id) || takenLine.has(lk(p))) continue;
    if (!byInv.has(p.inv.id)) byInv.set(p.inv.id, []);
    byInv.get(p.inv.id).push(p);
  }
  const lineOwner = new Map(); // line key → pair
  const tryInv = (invId, seen) => {
    for (const p of byInv.get(invId)) {
      const k = lk(p);
      if (seen.has(k)) continue;
      seen.add(k);
      const owner = lineOwner.get(k);
      if (!owner || tryInv(owner.inv.id, seen)) { lineOwner.set(k, p); return true; }
    }
    return false;
  };
  // Invoices with fewer options first, then in order of their best candidate.
  const order = [...byInv.keys()].sort((a, b) => byInv.get(a).length - byInv.get(b).length);
  for (const id of order) tryInv(id, new Set());
  return [...lineOwner.values()];
}

/**
 * Run all cross-checks.
 * @param {object[]} docs   documents from the store (only green/yellow ones with data are used)
 * @param {object}   opt
 * @param {string}   [opt.today]  YYYY-MM-DD (defaults to the local date)
 * @param {(bankLine: string, client: string) => Promise<"same"|"different"|"unknown">} [opt.askName]  on-device name check
 * @param {{ lineKey?: string, invoiceId?: string }[]} [opt.confirmations]  client confirmations
 */
export async function crossCheck(docs, { today = localToday(), askName, confirmations = [], countAsIncome = [], confirmedRepairs = [], clients = [], maxAsk = 20 } = {}) {
  const usable = docs.filter((d) => ["green", "yellow"].includes(d.status) && d.data);
  const waiting = docs.filter((d) => ["waiting", "reading"].includes(d.status)).length;
  const statements = usable.filter((d) => d.kind === "statement");
  const invoicesAll = usable.filter((d) => d.kind === "invoice");
  const arithmetic = statements.map(statementArithmetic);
  const { lines, duplicates: lineDups } = collectLines(statements);
  const invDups = invoiceDuplicates(invoicesAll);
  const dupIds = new Set(invDups.map((d) => d.docId));
  const invoices = invoicesAll.filter((d) => !dupIds.has(d.id) && isISODate(d.data.date));
  const periods = new Map(statements.map((d) => [d.id, d.data.period || {}]));
  const whyK = new Map();
  const excluded = notIncome(lines, periods, whyK);
  const keyOf = (l) => `${l.docId}:${l.index}`;
  // The user said "count it as income": such a deposit is counted, but as self-reported (the user's own choice), unless
  // a payer-name match with an invoice or a client confirmation backs it (then the choice changes nothing).
  const chosen = new Set(countAsIncome.filter((k) => excluded.has(k)));
  for (const k of countAsIncome) excluded.delete(k);
  const allCredits = lines.filter((l) => l.direction === "credit");

  // Names for every candidate pair: code first, the on-device model only when code is unsure (at most maxAsk questions
  // per run, to keep the on-device model light). "different" drops the pair.
  const candidates = matchCandidates(invoices, allCredits);
  const named = [], mism = new Map();
  let asked = 0;
  for (const p of candidates) {
    let name = codeNameMatch(p.line.description, p.inv.data.client), nameBy = "code";
    if (name === "unknown" && aliasMatch(p.line.description, p.inv.data.client, clients) === "same") { name = "same"; nameBy = "your client list"; }
    if (name === "unknown" && askName && asked < maxAsk) {
      asked++;
      try { name = await askName(p.line.description, p.inv.data.client || ""); } catch { name = "unknown"; }
      if (name !== "unknown") nameBy = "on-device AI";
    }
    if (name === "different") { if (!mism.has(p.inv.id)) mism.set(p.inv.id, { invoice: p.inv.data.number, client: p.inv.data.client, line: p.line.description, amount: p.line.amount }); }
    else named.push({ ...p, name, nameBy });
  }
  // A deposit whose payer name matches one of your invoices is income, whatever its wording ("ADVANCE MEDIA GROUP").
  for (const p of named) if (p.name === "same") excluded.delete(keyOf(p.line));
  const credits = allCredits.filter((l) => !excluded.has(keyOf(l)));
  const creditKeys = new Set(credits.map(keyOf));
  const usableNamed = named.filter((p) => creditKeys.has(keyOf(p.line)));
  const nameMismatches = [...mism.entries()].filter(([id]) => !named.some((p) => p.inv.id === id && p.name === "same")).map(([, v]) => v);
  // Two passes: pairs whose payer name is confirmed first, then pairs whose name could not be checked.
  const sure = maxMatching(usableNamed.filter((p) => p.name === "same"));
  const takenInv = new Set(sure.map((p) => p.inv.id)), takenLine = new Set(sure.map((p) => `${p.line.docId}:${p.line.index}`));
  const pending = maxMatching(usableNamed.filter((p) => p.name === "unknown"), takenInv, takenLine);
  const matches = [...sure, ...pending];
  const matchByLine = new Map(matches.map((m) => [`${m.line.docId}:${m.line.index}`, m]));
  const matchedInv = new Set(matches.map((m) => m.inv.id));

  // Payments with their evidence level.
  const confirmedLines = new Set(confirmations.map((c) => c.lineKey).filter(Boolean));
  const confirmedInv = new Set(confirmations.map((c) => c.invoiceId).filter(Boolean));
  const payments = [];
  for (const line of credits) {
    const lk = `${line.docId}:${line.index}`;
    const m = matchByLine.get(lk);
    const byChoice = chosen.has(lk) && !(m && m.name === "same");
    let level = byChoice ? "self-reported" : "documented", how = `Deposit in ${line.docName}.` + (byChoice ? " You chose to count it as income, so it is self-reported: it counts in your income and average, but it does not raise your proof strength." : "");
    let howK = [say("Deposit in {name}.", { name: line.docName }), ...(byChoice ? [say("You chose to count it as income, so it is self-reported: it counts in your income and average, but it does not raise your proof strength.")] : [])];
    const invName = m && (m.inv.data.number || m.inv.name);
    const madeAfter = m && m.inv.source === "made" && m.inv.addedAt && localToday(new Date(m.inv.addedAt)) >= line.date; // an invoice made after the money arrived
    if (m && m.name === "same" && madeAfter) {
      how += ` Invoice ${m.inv.data.number || m.inv.name} matches it, but it was made in Quiet Proof after this deposit, so it does not count as independent evidence.`;
      howK.push(say("Invoice {number} matches it, but it was made in Quiet Proof after this deposit, so it does not count as independent evidence.", { number: invName }));
    } else if (m && m.name === "same") {
      level = "cross-checked";
      how = `Invoice ${m.inv.data.number || m.inv.name} (${m.inv.data.date}) matches this deposit: amount ${m.amountDiff ? "within $" + m.amountDiff.toFixed(2) : "exact"}, paid ${m.days} day(s) later, payer name checked by ${m.nameBy}.`;
      const by = { code: say("code"), "your client list": say("your client list"), "on-device AI": say("on-device AI") }[m.nameBy] || m.nameBy;
      const hv = { number: invName, date: m.inv.data.date, days: m.days, by };
      howK = [m.amountDiff ? say("Invoice {number} ({date}) matches this deposit: amount within ${diff}, paid {days} day(s) later, payer name checked by {by}.", { ...hv, diff: m.amountDiff.toFixed(2) })
        : say("Invoice {number} ({date}) matches this deposit: amount exact, paid {days} day(s) later, payer name checked by {by}.", hv)];
    } else if (m) { how += ` Invoice ${m.inv.data.number || m.inv.name} has the same amount and a fitting date, but the payer name could not be checked yet.`;
      howK.push(say("Invoice {number} has the same amount and a fitting date, but the payer name could not be checked yet.", { number: invName })); }
    const confirmed = confirmedLines.has(lk) || (m && confirmedInv.has(m.inv.id));
    if (confirmed) { level = "client-confirmed"; how += " Confirmed through a link sent to the client."; howK.push(say("Confirmed through a link sent to the client.")); }
    // A line code flipped into money in (to make the balances add up): self-reported and not counted as income until the
    // person confirms it ("Confirm this line"); then it is judged like any other deposit, with a note.
    const repaired = line.repaired === true, repairPending = repaired && !confirmedRepairs.includes(lk);
    if (repairPending) {
      level = "self-reported";
      how += " Its direction was corrected by code so the statement adds up, so it is not counted as income until you confirm it.";
      howK.push(say("Its direction was corrected by code so the statement adds up, so it is not counted as income until you confirm it."));
    } else if (repaired) { how += " Its direction was corrected by code and confirmed by you."; howK.push(say("Its direction was corrected by code and confirmed by you.")); }
    payments.push({ key: lk, date: line.date, amount: line.amount, currency: line.currency, ...(byChoice && !confirmed && !repairPending ? { userChosen: true } : {}),
      ...(repaired ? { repaired: true, ...(repairPending ? { repairPending: true } : {}) } : {}),
      payer: m && m.name === "same" ? m.inv.data.client : line.description, client: m && m.name === "same" ? m.inv.data.client || null : null,
      description: line.description, level, how, howK,
      invoiceId: m?.inv.id || null, statementId: line.docId });
  }
  for (const inv of invoices) {
    if (matchedInv.has(inv.id)) continue;
    const x = inv.data, confirmed = confirmedInv.has(inv.id);
    payments.push({ key: `inv:${inv.id}`, date: x.date, amount: x.total, currency: x.currency, payer: x.client || "(client unknown)", client: x.client || null, description: `Invoice ${x.number || inv.name}`,
      ...(x.client ? {} : { payerK: say("(client unknown)") }),
      level: confirmed ? "client-confirmed" : "self-reported",
      how: confirmed ? "Your invoice; the payment was confirmed through a link sent to the client." : "Your invoice shows what you billed. No matching deposit was found in your statements, so no bank document shows the money arriving.",
      howK: [confirmed ? say("Your invoice; the payment was confirmed through a link sent to the client.") : say("Your invoice shows what you billed. No matching deposit was found in your statements, so no bank document shows the money arriving.")],
      invoiceId: inv.id, statementId: null, unpaid: true });
  }
  payments.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const counts = Object.fromEntries(LEVELS.map((l) => [l, payments.filter((p) => p.level === l).length]));
  const notCounted = allCredits.filter((l) => excluded.has(keyOf(l))).map((l) => ({ key: keyOf(l), date: l.date, description: l.description, amount: l.amount, currency: l.currency, docName: l.docName, why: excluded.get(`${l.docId}:${l.index}`), whyK: whyK.get(keyOf(l)) }));
  return {
    arithmetic, duplicates: [...lineDups, ...invDups], dateIssues: dateIssues(usable, today), waiting,
    matches: matches.map((m) => ({ invoice: m.inv.data.number, invoiceId: m.inv.id, line: m.line.description, amount: m.line.amount, days: m.days, amountDiff: m.amountDiff, name: m.name, nameBy: m.nameBy })),
    nameMismatches, notCounted, payments, counts,
  };
}

/** Build the on-device name question for the AI layer (validated yes/no answer, cached). */
export function makeAskName(ai) {
  const cache = new Map();
  return async (bankLine, client) => {
    const k = bankLine + "|" + client;
    if (cache.has(k)) return cache.get(k);
    if (!ai.deviceReady()) return "unknown";
    const r = await ai.readOnDevice({
      task: "payer-match",
      prompt: `Is this bank line a payment from this client? Bank lines often add words like LLC, ACH, WIRE and reference numbers. A different company whose name only starts the same way is NOT the same. Answer only about the names.\nBANK_LINE: ${bankLine}\nCLIENT: ${client}\nReturn ONLY JSON: {"same": true|false, "confidence": number between 0 and 1, "reason": short string}`,
      validate: (d) => (typeof d?.same === "boolean" && typeof d?.confidence === "number" && d.confidence >= 0 && d.confidence <= 1 ? [] : ["same must be true/false and confidence a number 0-1"]),
    });
    const v = !r.ok ? "unknown" : r.data.same && r.data.confidence >= 0.6 ? "same" : !r.data.same && r.data.confidence >= 0.6 ? "different" : "unknown";
    if (r.ok) cache.set(k, v);
    return v;
  };
}
