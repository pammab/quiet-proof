// Checks for the scope guard (pure code). Run: node web/scope/test-scope.mjs
import assert from "node:assert/strict";
import { quoted, findQuote, checkRequests, scopeContext, scopePrompt, validateScope, changeOrderPrompt, templateChangeOrder, checkChangeOrder } from "./scope.js";

const scope = "Design of 4 product labels. Two rounds of revisions. Print-ready files for each label.";
const message = "Hi Ana! Could you add a fifth label for our new tea? Also, can we tweak the colours on label 2? And we'd love a social media kit.";
assert.ok(quoted("add a fifth label for our new tea", message));
assert.ok(quoted("Could you add a ‘fifth’ label", message), "quotes and punctuation are ignored");
assert.ok(quoted("we'd love a social media kit", message));
assert.ok(!quoted("a new website", message));
assert.ok(!quoted("", message));
assert.equal(findQuote("could you add fifth label", message).text, "Could you add a fifth label", "the original words are returned");
assert.ok(!quoted("tea", "Thanks to the team"), "whole words only");
const neg = "Revisions are not included. Print-ready files.";
assert.equal(findQuote("Revisions are included", neg), null, "a quote may not drop a 'not'");
assert.equal(findQuote("add label tea", message), null, "too many gaps");
assert.match(scopePrompt(scope, message), /SCOPE:\nDesign of 4[\s\S]*MESSAGE:\nHi Ana/);
assert.ok(scopePrompt("x".repeat(9000), "y").length < 3600, "texts are cut to keep the prompt small");

const good = { requests: [
  { request: "add a fifth label for our new tea", inScope: "no", why: "The scope has 4 labels.", scopeQuote: "Design of 4 product labels" },
  { request: "tweak the colours on label 2", inScope: "yes", why: "A revision.", scopeQuote: "Two rounds of revisions" },
  { request: "a social media kit", inScope: "no", why: "Not in the scope.", scopeQuote: null },
  { request: "build us a website", inScope: "no", why: "Invented.", scopeQuote: null },
] };
assert.deepEqual(validateScope(good), []);
assert.deepEqual(validateScope({ requests: [] }), [], "a message with no requests is a valid answer");
assert.ok(validateScope(null).length);
const c = checkRequests(good.requests, scope, message);
assert.equal(c.dropped, 1, "an invented request is left out, the rest are kept");
assert.deepEqual(c.requests.map((r) => r.status), ["no", "check", "no"], "never 'in scope': the user checks the rest");
assert.equal(c.requests[1].scope.sentence, "Two rounds of revisions");
assert.equal(c.requests[0].request, "add a fifth label for our new tea");
// the scope line is shown in full with the heading it sits under, so exclusions are visible
const tweak = { request: "tweak the colours on label 2", inScope: "yes", why: "A revision.", scopeQuote: "Two rounds of revisions" };
const msg2 = "Can we tweak the colours on label 2?";
const ctxOf = (sc) => checkRequests([tweak], sc, msg2).requests[0].scope;
assert.equal(ctxOf("Two rounds of revisions are not included.").sentence, "Two rounds of revisions are not included");
assert.equal(ctxOf("Out of scope:\n- Website\n- Two rounds of revisions").heading, "Out of scope", "second list item: the real heading");
assert.equal(ctxOf("## Not included\n• Logo\n• Two rounds of revisions\n").heading, "Not included");
assert.equal(ctxOf("EXTRAS\nTwo rounds of revisions (billed separately)").heading, "EXTRAS");
assert.equal(ctxOf("Two rounds of revisions: excluded.").label, "Two rounds of revisions");
assert.equal(ctxOf("Design of 4 labels. Two rounds of revisions. Print files.").heading, "", "no heading for a plain sentence");
assert.equal(checkRequests([{ ...tweak, scopeQuote: "Revisions are included" }], "Revisions are not included.", msg2).requests[0].scope, null, "a quote that drops a 'not' is not shown as the scope");
assert.equal(checkRequests([{ request: "add a fifth label. Also, can we", inScope: "no", why: "", scopeQuote: null }], scope, message).dropped, 1, "a request may not run across sentences");
assert.equal(checkRequests([good.requests[0], good.requests[0]], scope, message).requests.length, 1, "the same request once");
assert.deepEqual(scopeContext("A. Bb cc dd. E", 3, 8), { sentence: "Bb cc dd", heading: "", label: "" });

const outs = ["add a fifth label for our new tea", "a social media kit"];
assert.match(changeOrderPrompt(outs, { price: "$600", days: 5 }), /exactly as: \$600[\s\S]*exactly as: 5 working days/);
assert.match(changeOrderPrompt(outs, {}), /Do not mention any price/);
assert.match(templateChangeOrder(outs, { price: "$600" }), /- add a fifth label[\s\S]*for \$600\./);
assert.match(templateChangeOrder(outs, {}), /send you a quote/);
assert.deepEqual(checkChangeOrder("Hi! The fifth label and the kit are extra: $600, with 5 more working days. Best,", outs, { price: "$600", days: 5 }), []);
assert.deepEqual(checkChangeOrder("Hi! Extra: $600.00 and 5 more days. Best,", outs, { price: "$600", days: 5 }), [], "$600.00 is the price typed");
assert.ok(checkChangeOrder("Extra work costs $900. Best,", outs, { price: "$600" }).some((p) => /900/.test(p)));
assert.ok(checkChangeOrder("Extra work. Best,", outs, { price: "$600" }).some((p) => /price/.test(p)));
assert.ok(checkChangeOrder("Extra work for $600. Best,", outs, { price: "$600", days: 5 }).some((p) => /days/.test(p)));
assert.ok(checkChangeOrder("Extra: $600, about 5 weeks. Best,", outs, { price: "$600", days: 5 }).some((p) => /days/.test(p)), "weeks are not days");
assert.ok(checkChangeOrder("Extra: $600 per label. Best,", outs, { price: "$600" }).some((p) => /rate/.test(p)));
assert.ok(checkChangeOrder("Extra: $600 a label. Best,", outs, { price: "$600" }).some((p) => /rate/.test(p)));
assert.deepEqual(checkChangeOrder("Extra: $600 and 5 more working days, as agreed. Best,", outs, { price: "$600", days: 5 }), [], "'and', 'as' are not rates");
assert.ok(checkChangeOrder("Extra: €600. Best,", outs, { price: "$600" }).some((p) => /currency/.test(p)));
assert.ok(checkChangeOrder("Extra: $600, with a non-refundable deposit. Best,", outs, { price: "$600" }).some((p) => /terms/.test(p)));
assert.ok(checkChangeOrder("I can do it within a week. Best,", outs, {}).some((p) => /time frame/.test(p)));
assert.ok(checkChangeOrder("A small fee applies. Best,", outs, {}).some((p) => /terms/.test(p)));
assert.deepEqual(checkChangeOrder("Thanks for your interest! This one is extra; a quote will follow. Best,", outs, {}), [], "'your interest' and 'this one' are fine");
assert.deepEqual(checkChangeOrder("Price: TBD. Best,", outs, { price: "TBD" }), [], "a price without digits is not checked as a number");
assert.ok(checkChangeOrder("It costs [amount]. Best,", outs, {}).some((p) => /blank/.test(p)));
assert.ok(checkChangeOrder("About fifty dollars. Best,", outs, {}).some((p) => /words/.test(p)));
console.log("scope checks passed");
