// Money → Taxes: the quarterly tax estimate (views/extras.js, taxes section).
import { render as renderMoney } from "./extras.js";

export const title = "Taxes";
export const lead = "A quarterly estimate of US federal tax from your own figures. Education only, not tax advice.";
export const render = (root, ctx) => renderMoney(root, ctx, "taxes");
