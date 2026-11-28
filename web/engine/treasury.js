// U.S. Treasury Reporting Rates of Exchange (Fiscal Data API, free, no key). Quarterly: units of each currency per 1 USD.
// This module only builds the request and reads the answer (pure; browser + Node). The call itself is made by the caller,
// after the person has seen and approved what is sent: the Treasury's currency name and a date.
export const API = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/rates_of_exchange";
export const SOURCE = "U.S. Treasury Reporting Rates of Exchange (Fiscal Data API)";

// The Treasury's "Country-Currency" names (a currency may have had more than one name over time).
export const TREASURY_NAMES = {
  EUR: ["Euro Zone-Euro"], MZN: ["Mozambique-Metical"], CNY: ["China-Renminbi", "China-Yuan"], GBP: ["United Kingdom-Pound"],
  ZAR: ["South Africa-Rand"], BRL: ["Brazil-Real"], AOA: ["Angola-Kwanza"], CAD: ["Canada-Dollar"], AUD: ["Australia-Dollar"],
  JPY: ["Japan-Yen"], INR: ["India-Rupee"], CHF: ["Switzerland-Franc"], MXN: ["Mexico-Peso"], NGN: ["Nigeria-Naira"],
  KES: ["Kenya-Shilling"], CVE: ["Cape Verde-Escudo", "Cabo Verde-Escudo"],
};
export const supported = (code) => !!TREASURY_NAMES[code];

/** The request: the latest rate on or before `date` (YYYY-MM-DD). Returns { url, sent } (sent = what leaves the device). */
export function treasuryRequest(code, date) {
  const names = TREASURY_NAMES[code];
  if (!names || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  // encodeURIComponent (spaces as %20, not "+", which not every server reads as a space)
  const q = Object.entries({
    fields: "record_date,effective_date,country_currency_desc,exchange_rate",
    filter: `country_currency_desc:in:(${names.join(",")}),record_date:lte:${date}`,
    sort: "-record_date,-effective_date", // a corrected rate can share the record date: take the latest effective one
    "page[size]": "1",
  }).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  return { url: `${API}?${q}`, sent: { to: "api.fiscaldata.treasury.gov", currency: names.join(" or "), onOrBefore: date } };
}

/**
 * Read the API answer. Returns { ok: true, perUsd, rate, recordDate, effectiveDate, desc } or { ok: false, why }.
 * rate = 1 ÷ perUsd (USD for 1 unit), 6 significant digits; computed here, never by AI.
 */
export function readTreasury(json, code, date) {
  const row = json?.data?.[0];
  if (!row) return { ok: false, why: `The Treasury has no ${code} rate on or before ${date}.` };
  const perUsd = Number(row.exchange_rate);
  const names = TREASURY_NAMES[code] || [];
  if (!names.includes(row.country_currency_desc)) return { ok: false, why: "The Treasury answered with another currency." };
  if (!(perUsd > 0 && perUsd < 1e9) || !/^\d{4}-\d{2}-\d{2}$/.test(row.record_date || "") || row.record_date > date) {
    return { ok: false, why: "The Treasury's answer could not be read." };
  }
  return { ok: true, perUsd, rate: Number((1 / perUsd).toPrecision(6)), recordDate: row.record_date, effectiveDate: row.effective_date || null, desc: row.country_currency_desc };
}

/** The proof data the matcher reads (engine/rateproof.js), straight from the API row: no AI involved. */
export const proofData = (r) => ({ against: "U.S. dollar", direction: "per-against", rows: [{ currency: r.desc, value: r.perUsd, date: r.recordDate }], source: SOURCE });

/** Test-mode answers (?mock=1): fictional figures, no network. */
export const SAMPLE = {
  EUR: { record_date: "2026-09-30", effective_date: "2026-09-30", country_currency_desc: "Euro Zone-Euro", exchange_rate: "0.926" },
  MZN: { record_date: "2026-09-30", effective_date: "2026-09-30", country_currency_desc: "Mozambique-Metical", exchange_rate: "63.88" },
};
