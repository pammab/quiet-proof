// Money → Accountant: the pack for your accountant, the review room and "Verify your books" (views/extras.js, accountant section).
import { render as renderMoney } from "./extras.js";

export const title = "Accountant";
export const lead = "Prepare a pack for your accountant or invite them to a private review room. Nothing is uploaded without your approval.";
export const render = (root, ctx) => renderMoney(root, ctx, "accountant");
