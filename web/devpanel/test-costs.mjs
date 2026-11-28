// Checks for the developer panel maths. Run: node web/devpanel/test-costs.mjs
import assert from "node:assert/strict";
import { tokensOf, costOf, summarize, usd } from "./costs.js";

const est = { charsPerToken: 4, tokensPerImage: 1000 };
const price = { inputPerM: 0.25, outputPerM: 1.5 };
assert.deepEqual(tokensOf({ inChars: 401, outChars: 40, images: 1 }, est), { input: 1101, output: 10, estimated: true });
assert.deepEqual(tokensOf({ inChars: 401, inTokens: 90, outTokens: 7 }, est), { input: 90, output: 7, estimated: false });
assert.equal(costOf({ input: 1e6, output: 1e6 }, price), 1.75);
const s = summarize([
  { task: "invoice", kind: "read", source: "ON_DEVICE", inChars: 4000, outChars: 400, images: 1 },
  { task: "invoice", kind: "read", source: "ON_DEVICE", inChars: 4000, outChars: 400, images: 1 },
  { task: "cover-letter", kind: "plan", source: "IN_CLOUD", inChars: 800, outChars: 600, inTokens: 210, outTokens: 140 },
], price, est);
assert.equal(s.device.calls, 2); assert.equal(s.cloud.calls, 1);
assert.equal(s.device.input, 2 * (1000 + 1000)); assert.equal(s.device.output, 200);
assert.equal(s.cloud.estimated, false); assert.equal(s.device.estimated, true);
assert.equal(s.savedUSD, (4000 * 0.25 + 200 * 1.5) / 1e6);
assert.equal(s.paidUSD, (210 * 0.25 + 140 * 1.5) / 1e6);
assert.deepEqual(s.tasks.invoice, { device: 2, cloud: 0 });
assert.equal(Math.round(s.deviceShare * 100), 67);
assert.equal(summarize([]).deviceShare, 0);
assert.equal(usd(0), "$0"); assert.equal(usd(0.0013), "$0.0013"); assert.equal(usd(12.345), "$12.35");
console.log("developer panel checks passed");
