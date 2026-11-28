// Developer panel numbers, computed by code from the call log (pure, tested in test-costs.mjs).
import { PRICE, ESTIMATE } from "../ai-config.js";

/** Tokens of one call: real counts when the response gave them, otherwise an estimate from characters and images. */
export function tokensOf(c, est = ESTIMATE) {
  const estIn = Math.ceil((c.inChars || 0) / est.charsPerToken) + (c.images || 0) * est.tokensPerImage;
  const estOut = Math.ceil((c.outChars || 0) / est.charsPerToken);
  return {
    input: Number.isFinite(c.inTokens) ? c.inTokens : estIn,
    output: Number.isFinite(c.outTokens) ? c.outTokens : estOut,
    estimated: !(Number.isFinite(c.inTokens) && Number.isFinite(c.outTokens)),
  };
}

/** Cost in USD of input/output tokens at a price (per 1M tokens). */
export const costOf = (t, price = PRICE) => (t.input * price.inputPerM + t.output * price.outputPerM) / 1e6;

/**
 * Summary of the call log: counts per place and kind, tokens, the cloud cost paid, and the cloud cost saved by running
 * on device (what the on-device calls would have cost in the cloud at the assumed price).
 */
export function summarize(calls, price = PRICE, est = ESTIMATE) {
  const empty = () => ({ calls: 0, input: 0, output: 0, estimated: false, byKind: {} });
  const out = { device: empty(), cloud: empty(), tasks: {} };
  for (const c of calls || []) {
    const where = c.source === "IN_CLOUD" ? "cloud" : "device";
    const t = tokensOf(c, est);
    const s = out[where];
    s.calls++; s.input += t.input; s.output += t.output; s.estimated ||= t.estimated;
    s.byKind[c.kind] = (s.byKind[c.kind] || 0) + 1;
    const k = (out.tasks[c.task] ||= { device: 0, cloud: 0 });
    k[where]++;
  }
  out.savedUSD = costOf(out.device, price);
  out.paidUSD = costOf(out.cloud, price);
  out.deviceShare = out.device.calls + out.cloud.calls ? out.device.calls / (out.device.calls + out.cloud.calls) : 0;
  return out;
}

/** Money for tiny amounts: "$0.0004" rather than "$0.00". */
export function usd(n) {
  if (!n) return "$0";
  if (n >= 0.01) return `$${n.toFixed(2)}`;
  if (n < 0.000001) return "< $0.000001";
  return `$${n.toPrecision(2).replace(/0+$/, "")}`;
}
