// Checks for the landlord's rent check card (rounding, lowest/highest month, months coverage, ratio, bands, disclosure,
// and that a viewer rejects tampered or malformed values). Run: node web/engine/test-rentcard.mjs
import assert from "node:assert/strict";
import { computeClaims } from "./proof.js";
import { rentCard, discloseRentCard, checkRentCard, roundTo, ratioDown, band, stepFor } from "./rentcard.js";

// rounding to the nearest 100, halves up; never negative
assert.equal(roundTo(2449), 2400);
assert.equal(roundTo(2450), 2500);
assert.equal(roundTo(2958.33), 3000);
assert.equal(roundTo(49), 0);
assert.equal(roundTo(0), 0);
// ratio rounds DOWN (never overstated)
assert.equal(ratioDown(3.29), 3.2);
assert.equal(ratioDown(3.2), 3.2);
assert.equal(ratioDown(2.99999), 2.9);
// 20-point client bands; 100% belongs to 80–100
assert.deepEqual(band(0), [0, 20]);
assert.deepEqual(band(49), [40, 60]);
assert.deepEqual(band(60), [60, 80]);
assert.deepEqual(band(81), [80, 100]);
assert.deepEqual(band(100), [80, 100]);

const st = (from, to) => ({ data: { period: { from, to } } });
const pay = (date, amount, level, payer) => ({ date, amount, level, payer, currency: "USD" });
// Jan–Apr covered; February has no deposits at all (must count as a $0 month, the lowest)
const statements = [st("2026-01-01", "2026-04-30")];
const payments = [
  pay("2026-01-12", 2400, "cross-checked", "Bloom Studio"), pay("2026-01-28", 1049, "documented", "NORTHWIND LTD WIRE"),
  pay("2026-03-14", 2400, "cross-checked", "Bloom Studio"), pay("2026-03-20", 950.5, "client-confirmed", "Juniper Lane"),
  pay("2026-04-03", 4600, "documented", "ORCHID CO"),
  pay("2026-04-09", 5000, "self-reported", "Big Invoice"), // never counted
];
const res = computeClaims({ payments, statements, rent: 1000 });
assert.ok(res.ok);
assert.deepEqual(res.series.map((s) => s.amount), [3449, 0, 3350.5, 4600]);
const c = rentCard(res, { rent: 1000, multiple: 3 });
assert.equal(c.months, 4);
assert.equal(c.low, 0);                       // February: no deposits
assert.equal(c.high, 4600);
assert.equal(c.avg, 2800);                    // 11,399.5 / 4 = 2,849.875 → 2,800
assert.equal(c.ratio, 2.8);                   // 2.849… rounded down
assert.equal(c.atMultiple, 3);                // Jan 3,449, Mar 3,350.50 and Apr 4,600 are ≥ 3,000
assert.deepEqual(c.clientBand, [40, 60]);     // Bloom 4,800 / 11,399.5 = 42%
assert.deepEqual(c.evidence.map((e) => [e.month, e.crossChecked, e.clientConfirmed, e.documented]),
  [["2026-01", 1, 0, 1], ["2026-02", 0, 0, 0], ["2026-03", 1, 1, 0], ["2026-04", 0, 0, 1]]);
assert.equal(rentCard(res, { rent: 0 }), null, "no rent, no card");
// no deposit counted by the applicant's own choice: 4 numbers per month, as older cards; with one, a 5th, and both read back
assert.ok(discloseRentCard(c, {}).lines.evidence.months.every((r) => r.length === 4));
{
  const own = { ...c, evidence: c.evidence.map((e, i) => ({ ...e, userChosen: i === 2 ? 1 : 0 })) };
  const d = discloseRentCard(own, {});
  assert.deepEqual(d.lines.evidence.months.map((r) => r[4]), [0, 0, 1, 0]);
  assert.deepEqual(checkRentCard(d, { months: 4, from: "2026-01", to: "2026-04" }).lines.evidence.months[2], ["2026-03", 1, 1, 0, 1]);
  const mixed = structuredClone(d); mixed.lines.evidence.months[0].pop();
  assert.equal(checkRentCard(mixed), null, "rows of different lengths are refused");
  const six = structuredClone(d); six.lines.evidence.months.forEach((r) => r.push(0));
  assert.equal(checkRentCard(six), null);
}

// default: every line shown, and nothing exact or named leaks into the link
const all = discloseRentCard(c, {});
assert.deepEqual(Object.keys(all.lines), ["range", "ratio", "atMultiple", "client", "evidence"]);
const json = JSON.stringify(all);
for (const leak of ["2849", "3449", "3350", "Bloom", "NORTHWIND", "Juniper", "42"]) assert.ok(!json.includes(leak), `link leaks ${leak}`);
assert.deepEqual(checkRentCard(JSON.parse(json)), all, "a clean card passes the viewer's checks unchanged");

// yes/no and hidden lines
const yn = discloseRentCard(c, { range: "yesno", ratio: "yesno", atMultiple: "yesno", client: "yesno", evidence: "yesno" });
assert.deepEqual(yn.lines, {
  range: { mode: "yesno", answer: false },                 // February $0 < rent
  ratio: { mode: "yesno", answer: false },                 // 2.85 < 3
  atMultiple: { mode: "yesno", need: 2, answer: true },    // 3 of 4 ≥ half
  client: { mode: "yesno", answer: true },                 // 42% ≤ 50%
  evidence: { mode: "yesno", answer: false },              // Feb and Apr lack a cross-checked/confirmed deposit
});
const hidden = discloseRentCard(c, { range: "hide", evidence: "hide" });
assert.ok(!("range" in hidden.lines) && !("evidence" in hidden.lines) && "ratio" in hidden.lines);
assert.ok(checkRentCard(yn) && checkRentCard(hidden));

// the viewer drops anything malformed or tampered
const bad = (patch) => checkRentCard({ ...all, ...patch });
assert.equal(bad({ k: "other" }), null);
assert.equal(bad({ currency: "usd" }), null);
assert.equal(bad({ months: 0 }), null);
assert.equal(bad({ lines: { ...all.lines, range: { mode: "show", low: 2850, high: 4600, avg: 2800 } } }), null, "not rounded to 100");
assert.equal(bad({ lines: { ...all.lines, range: { mode: "show", low: 3000, high: 4600, avg: 2800 } } }), null, "low above average");
assert.equal(bad({ lines: { ...all.lines, ratio: { mode: "show", ratio: 2.85 } } }), null, "more than one decimal");
assert.equal(bad({ lines: { ...all.lines, atMultiple: { mode: "show", count: 9 } } }), null, "more months than covered");
assert.equal(bad({ lines: { ...all.lines, client: { mode: "show", lo: 40, hi: 50 } } }), null, "not a 20-point band");
assert.equal(bad({ lines: { ...all.lines, evidence: { mode: "show", months: [["2026-01", 1, 0, 1]] } } }), null, "evidence rows ≠ months");
assert.equal(bad({ lines: { ...all.lines, extra: { mode: "show" } } }), null, "unknown line");
assert.equal(bad({ lines: { ...all.lines, client: { mode: "yesno", answer: "yes" } } }), null, "answer must be a boolean");
// the card must agree with the passport's period
assert.ok(checkRentCard(all, { months: 4, from: "2026-01", to: "2026-04" }));
assert.equal(checkRentCard(all, { months: 3, from: "2026-01", to: "2026-03" }), null, "month count differs from the passport");
assert.equal(checkRentCard(all, { months: 4, from: "2026-02", to: "2026-05" }), null, "evidence month outside the period");
const swapped = structuredClone(all); [swapped.lines.evidence.months[0], swapped.lines.evidence.months[1]] = [swapped.lines.evidence.months[1], swapped.lines.evidence.months[0]];
assert.equal(checkRentCard(swapped), null, "evidence months out of order");
assert.equal(bad({ lines: { ...all.lines, ratio: { mode: "show", ratio: 9.9 } } }), null, "ratio does not fit the average and rent");

// no income at all: no largest-client line, in any mode
const zero = computeClaims({ payments: [], statements: [st("2026-01-01", "2026-02-28")] });
const zc = rentCard(zero, { rent: 900 });
assert.equal(zc.clientBand, null);
assert.ok(!("client" in discloseRentCard(zc, {}).lines) && !("client" in discloseRentCard(zc, { client: "yesno" }).lines));
assert.deepEqual([zc.low, zc.avg, zc.high, zc.ratio], [0, 0, 0, 0]);

// rent with decimals: everything uses the same whole rent; a rent that rounds to 0 makes no card
assert.equal(rentCard(res, { rent: 999.6 }).rent, 1000);
assert.equal(rentCard(res, { rent: 0.4 }), null);

// currencies: the rounding step keeps figures coarse (100 yen would be almost exact)
assert.equal(stepFor("USD"), 100);
assert.equal(stepFor("JPY"), 10000);
const yen = computeClaims({ payments: [{ date: "2026-01-10", amount: 412345, level: "documented", payer: "A", currency: "JPY" }], statements: [st("2026-01-01", "2026-01-31")] });
const yc = rentCard(yen, { rent: 120000 });
assert.equal(yc.avg, 410000);
assert.ok(checkRentCard(discloseRentCard(yc, {})));
assert.equal(checkRentCard({ ...discloseRentCard(yc, {}), lines: { range: { mode: "show", low: 412300, high: 412300, avg: 412300 } } }), null, "yen figures must use the yen step");
console.log("rent card checks passed");
