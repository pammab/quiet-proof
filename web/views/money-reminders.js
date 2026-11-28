// Money → Reminders: late-invoice reminders (views/extras.js, reminders section).
import { render as renderMoney } from "./extras.js";

export const title = "Reminders";
export const lead = "Invoices with no matching deposit after their due date, with a reminder you can send.";
export const render = (root, ctx) => renderMoney(root, ctx, "reminders");
