// Rate proofs: the person attaches a screenshot or PDF of the page a conversion rate came from. Private AI only transcribes
// the rate rows it sees; this code decides whether the typed rate is there. Pure logic (browser + Node).

/** Suggested public references (shown as links; nothing is fetched). */
export const REFERENCES = [
  { label: "U.S. Treasury Reporting Rates of Exchange", url: "https://fiscaldata.treasury.gov/datasets/treasury-reporting-rates-exchange/", about: "official U.S. government rates, updated every quarter, for almost every currency" },
  { label: "IRS yearly average exchange rates", url: "https://www.irs.gov/individuals/international-taxpayers/yearly-average-currency-exchange-rates", about: "for tax estimates over a whole year" },
];
export const TOLERANCE = 0.001; // 0.1%, unless the typed number is the table's number rounded to the digits typed (3+ digits)
export const MAX_DATE_GAP_DAYS = 100; // about one quarter (the Treasury publishes quarterly)
export const MAX_ROWS = 80;

// Names a rate table may use instead of the ISO code: country-qualified or unambiguous only ("pound" alone could be
// Egypt's, "rupee" Pakistan's, "China-" also starts "China-Hong Kong Dollar").
const NAMES = {
  USD: ["u.s. dollar", "us dollar", "united states dollar", "united states-dollar"], EUR: ["euro zone-euro", "euro"],
  GBP: ["united kingdom-pound", "pound sterling", "british pound"], MZN: ["mozambique-metical", "metical", "meticais"],
  ZAR: ["south africa-rand", "south african rand"], CNY: ["china-renminbi", "renminbi", "chinese yuan"],
  BRL: ["brazil-real", "brazilian real"], AOA: ["angola-kwanza", "kwanza"], CAD: ["canada-dollar", "canadian dollar"],
  AUD: ["australia-dollar", "australian dollar"], JPY: ["japan-yen", "japanese yen"], INR: ["india-rupee", "indian rupee"],
  CHF: ["switzerland-franc", "swiss franc"], MXN: ["mexico-peso", "mexican peso"], NGN: ["nigeria-naira", "naira"],
  KES: ["kenya-shilling", "kenyan shilling"], CVE: ["cape verde-escudo", "cabo verde-escudo", "cape verdean escudo"],
};
const words = (s) => ` ${String(s || "").toLowerCase().replace(/[^a-z0-9.]+/g, " ")} `;
/** Does a currency text name this ISO code? (whole words; the name must not be part of a longer currency name) */
export function namesCurrency(text, code) {
  const w = words(text);
  if (w.includes(` ${code.toLowerCase()} `)) return true;
  return (NAMES[code] || []).some((n) => {
    const nw = words(n);
    const i = w.indexOf(nw);
    if (i < 0) return false;
    // "euro" must not match inside another currency's qualified name, e.g. "Euro Zone-Euro" is fine, "Euro Dollar" is not.
    const after = w.slice(i + nw.length).trim().split(" ")[0];
    return !["dollar", "pound", "rupee", "franc", "peso", "shilling"].includes(after);
  });
}

/** The private AI's prompt: transcribe only, never compute. */
export const PROMPT = `This image is a screenshot or page that lists currency exchange rates.
Copy every exchange-rate row you can read, exactly as written. Do not convert or calculate anything.
Also copy which currency the numbers are quoted against, as written (for "units per 1 U.S. dollar", that is "U.S. dollar"),
and the direction as printed: "per-against" when each number is how many units of the row's currency make 1 of that currency
(e.g. "63.88 metical per 1 U.S. dollar"), "per-row" when each number is how much of that currency 1 unit of the row's currency
is worth (e.g. "1 EUR = 1.08 USD"), or null when the page does not say.
Answer with JSON only: {"against":"currency the numbers are quoted against, as written, or null","direction":"per-against" | "per-row" | null,"rows":[{"currency":"text of the currency as written","value":number as written,"date":"YYYY-MM-DD or null"}],"source":"name of the website or institution shown, or null"}.
If there are no exchange rates in the image, answer {"against":null,"direction":null,"rows":[],"source":null}.`;

/** Problems with the AI's transcription (empty = acceptable). */
export function checkRows(d) {
  const p = [];
  if (!d || typeof d !== "object" || !Array.isArray(d.rows)) return ["rows missing"];
  if (d.rows.length > MAX_ROWS) p.push("too many rows");
  for (const r of d.rows) {
    if (!r || typeof r.currency !== "string" || !r.currency.trim() || r.currency.length > 80) { p.push("row without a currency"); break; }
    if (typeof r.value !== "number" || !Number.isFinite(r.value) || r.value <= 0 || r.value >= 1e9) { p.push("row without a positive number"); break; }
    if (r.date != null && !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) { p.push("bad date"); break; }
  }
  if (d.source != null && (typeof d.source !== "string" || d.source.length > 120)) p.push("bad source");
  if (d.against != null && (typeof d.against !== "string" || d.against.length > 80)) p.push("bad against");
  if (d.direction != null && !["per-against", "per-row"].includes(d.direction)) p.push("bad direction");
  return p;
}

const decimals = (n) => { const t = String(n); if (/e/i.test(t)) return 12; const i = t.indexOf("."); return i < 0 ? 0 : t.length - i - 1; };
const sigDigits = (n) => String(n).replace(/^[0.\-]+/, "").replace(".", "").replace(/e.*$/i, "").length;
/** Is the typed number the expected value? Within 0.1%, or equal to it rounded to the typed decimals (with 3+ digits). */
export function sameRate(typed, expected) {
  if (!(typed > 0) || !(expected > 0)) return false;
  if (Math.abs(typed - expected) <= TOLERANCE * expected) return true;
  const d = decimals(typed);
  return sigDigits(typed) >= 3 && d <= 10 && Number(expected.toFixed(d)) === Number(typed.toFixed(d));
}
const dayGap = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;

/**
 * Is the typed rate ("1 <currency> = <rate> <base>") in the transcribed proof { against, rows }?
 * Rows count only when the table is quoted against <base>. The direction is read from the page: "per-against" (units of
 * <currency> per 1 <base>, as the Treasury lists them: the rate is 1 ÷ value) or "per-row" (1 <currency> = value <base>).
 * Statuses: "direction-unclear",
 *   "found" (+ row), "typed-as-printed" (the table's units-per-base number was typed: use 1 ÷ it),
 *   "date-mismatch" (the rate matches but the row date is far from the typed date), "other-base", "not-found", "no-rows".
 */
export function matchRate({ currency, base, rate, date }, proof) {
  const rows = Array.isArray(proof) ? proof : proof?.rows;
  const against = Array.isArray(proof) ? null : proof?.against;
  const direction = Array.isArray(proof) ? null : proof?.direction || null;
  if (!Array.isArray(rows) || !rows.length) return { status: "no-rows" };
  if (!against || !namesCurrency(against, base)) return { status: "other-base", against: against || null };
  const mine = rows.filter((r) => namesCurrency(r.currency, currency));
  if (!(rate > 0)) return { status: "not-found", rows: mine };
  // The direction comes from the page as printed. Unknown: a match either way is "direction-unclear" (never a "Use" offer).
  if (!direction) {
    const r = mine.find((x) => sameRate(rate, 1 / x.value) || sameRate(rate, x.value));
    return r ? { status: "direction-unclear", row: r } : { status: "not-found", rows: mine };
  }
  const expected = (r) => (direction === "per-against" ? 1 / r.value : r.value);
  for (const r of mine) {
    if (!sameRate(rate, expected(r))) continue;
    const dir = direction === "per-against" ? "inverse" : "same";
    if (date && r.date && dayGap(date, r.date) > MAX_DATE_GAP_DAYS) return { status: "date-mismatch", row: r, direction: dir };
    return { status: "found", row: r, direction: dir };
  }
  // The table's own "per 1 <base>" number typed as the rate: the right rate is 1 ÷ it.
  const printed = direction === "per-against" && mine.find((r) => sameRate(rate, r.value));
  if (printed) return { status: "typed-as-printed", row: printed, suggested: Number((1 / printed.value).toPrecision(6)) };
  return { status: "not-found", rows: mine };
}

/** One plain sentence for the builder. */
export function matchText(m, { currency, base }) {
  if (!m) return "";
  if (m.status === "direction-unclear") return `The proof shows ${m.row.value} for ${currency}, but not whether that is per 1 ${currency} or per 1 ${base}. Attach a page that says which.`;
  if (m.status === "found" && m.direction === "same") return `Rate found in the proof (1 ${currency} = ${m.row.value} ${base}${m.row.date ? `, ${m.row.date}` : ""}).`;
  if (m.status === "found") return `Rate found in the proof (${m.row.value} ${currency} per 1 ${base}${m.row.date ? `, ${m.row.date}` : ""}).`;
  if (m.status === "date-mismatch") return `The rate is in the proof, but for ${m.row.date}, far from the rate date you typed. Use the rate for your date, or fix the date.`;
  if (m.status === "typed-as-printed") return `You typed the table's number (${m.row.value} ${currency} per 1 ${base}). The rate for 1 ${currency} is 1 ÷ ${m.row.value} = ${m.suggested} ${base}.`;
  if (m.status === "other-base") return `This proof does not show rates against ${base}${m.against ? ` (it is quoted against ${m.against})` : ""}. Attach a table quoted in ${base}.`;
  if (m.status === "no-rows") return "No exchange rates could be read in this file. Attach a clearer screenshot or the PDF.";
  return `This rate was not found in the proof${m.rows?.length ? ` (the proof shows ${m.rows.slice(0, 2).map((r) => r.value).join(", ")} for ${currency})` : ""}. Check the rate, or attach the right page.`;
}
