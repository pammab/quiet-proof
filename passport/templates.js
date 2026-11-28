// Passport presets by audience. Picking one pre-selects the months, the claims and how much each one shares; the user
// can still change anything. Pure data + one helper (browser + Node).
export const TEMPLATES = [
  { id: "rent", label: "Rent", for: "a landlord",
    about: "Income compared with the rent: the rent check card (lowest, average and highest month, the ratio and how it was calculated) and the average as a range. Type the monthly rent above.",
    months: 6, modes: { average: "range", monthsAbove: "hide", rent: "yesno", clients: "range", stability: "hide", work: "hide" }, rentCard: true,
    rcModes: { range: "show", ratio: "show", atMultiple: "show", client: "show", evidence: "show" } },
  { id: "loan", label: "Loan", for: "a lender",
    about: "The average over up to 12 months as a range, how steady the income is, months above an amount and how much depends on one client.",
    months: 12, modes: { average: "range", monthsAbove: "exact", rent: "hide", clients: "range", stability: "range", work: "hide" }, rentCard: false },
  { id: "visa", label: "Visa / embassy", for: "an embassy or immigration office",
    about: "Months with income above an amount (type the amount they ask for in “Amount for months above”), steady deposits, and a yes/no on the average.",
    months: 6, modes: { average: "yesno", monthsAbove: "exact", rent: "hide", clients: "hide", stability: "yesno", work: "hide" }, rentCard: false, needsThreshold: true },
  { id: "client", label: "New client", for: "a new client",
    about: "No income figures. How many of your work samples a client confirmed, how many clients confirmed payments, and your largest client's share as a range. Share the samples themselves from the Portfolio tab.",
    months: 6, modes: { average: "hide", monthsAbove: "hide", rent: "hide", clients: "range", stability: "hide", work: "exact" }, rentCard: false, portfolio: true },
];
export const byId = (id) => TEMPLATES.find((t) => t.id === id) || null;

/** The options a template sets (a fresh copy, so later edits never change the template itself). */
export function applyTemplate(id) {
  const t = byId(id);
  if (!t) return null;
  return { months: t.months, modes: { ...t.modes }, rentCard: t.rentCard, rcModes: { ...(t.rcModes || {}) } };
}
