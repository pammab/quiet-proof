// Checks for the mock AI layer: same exports as ai.js, same contract, deterministic answers.
import assert from "node:assert";
import { readFileSync } from "node:fs";
import * as M from "./ai-mock.js";

// 1) Same public exports as the real layer
const real = readFileSync(new URL("./ai.js", import.meta.url), "utf8");
const realExports = [...real.matchAll(/export (?:async )?(?:function|const) (\w+)/g)].map((m) => m[1]).sort();
for (const name of realExports) assert.strictEqual(typeof M[name], "function", `mock is missing export ${name}`);

M._configureMock({ delay: 0, unavailable: false, fail: {} });

// 2) Not ready yet: documents are never read, consent is needed
let r = await M.readOnDevice({ task: "invoice", prompt: "read" });
assert.deepStrictEqual([r.ok, r.needsConsent], [false, true]);

// 3) Prepare: progress then ready
const states = [];
M.onDeviceState((s) => states.push(s));
assert.strictEqual(await M.prepareDeviceModel(), "ready");
assert.ok(states.includes("downloading") && states.at(-1) === "ready" && M.deviceReady());

// 4) Deterministic answers, ON_DEVICE source, validation runs
const parts = [{ inlineData: { mimeType: "image/png", data: "AAAA" } }];
const a = await M.readOnDevice({ task: "invoice", prompt: "read invoice", parts, validate: (d) => (d.total > 0 ? [] : ["total"]) });
const b = await M.readOnDevice({ task: "invoice", prompt: "read invoice", parts });
assert.ok(a.ok && a.source === "ON_DEVICE");
assert.deepStrictEqual(a.data, b.data);

// 5) Validation failure -> retry once -> not ok
let calls = 0;
r = await M.readOnDevice({ task: "receipt", prompt: "x", validate: () => (calls++, ["always wrong"]) });
assert.strictEqual(calls, 2);
assert.strictEqual(r.ok, false);

// 6) Bad JSON once -> the retry succeeds; bad JSON always -> fails
M._configureMock({ delay: 0, fail: { statement: "once" } });
await M.prepareDeviceModel();
r = await M.readOnDevice({ task: "statement", prompt: "x" });
assert.ok(r.ok && r.data.lines.length === 3);
M._configureMock({ delay: 0, fail: { statement: "all" } });
await M.prepareDeviceModel();
r = await M.readOnDevice({ task: "statement", prompt: "x" });
assert.ok(!r.ok && r.problems.length);

// 7) Payer-name equivalence is derived from the input
M._configureMock({ delay: 0, fail: {} });
await M.prepareDeviceModel();
r = await M.readOnDevice({ task: "payer-match", prompt: "BANK_LINE: BLOOM STUDIO LLC ACH 4471\nCLIENT: Bloom Studio" });
assert.strictEqual(r.data.same, true);
r = await M.readOnDevice({ task: "payer-match", prompt: "BANK_LINE: NORTHWIND LTD WIRE\nCLIENT: Bloom Studio" });
assert.strictEqual(r.data.same, false);

// 8) Unavailable device: clear state, draft falls back to cloud, plans are logged with their payload
M._configureMock({ delay: 0, unavailable: true });
assert.strictEqual(await M.prepareDeviceModel(), "unavailable");
const d = await M.draft("reminder", "write a reminder");
assert.strictEqual(d.source, "IN_CLOUD");
const payload = { monthlyAverage: 2450 };
await M.planInCloud("cover-letter", "write", payload);
const last = M.callLog().at(-1);
assert.deepStrictEqual([last.source, last.kind, last.sentToCloud], ["IN_CLOUD", "plan", payload]);
const dl = M.callLog().at(-2);
assert.deepStrictEqual([dl.kind, dl.sentToCloud], ["draft", { prompt: "write a reminder" }], "a cloud draft logs exactly what was sent");
// Hybrid writing from approved data: cloud when the device model is missing (payload logged as sent)…
let w = await M.writeApproved("proposal", "write", payload);
assert.deepStrictEqual([w.source, M.callLog().at(-1).sentToCloud], ["IN_CLOUD", payload]);
// On-device entries never carry a payload
M._configureMock({ delay: 0, unavailable: false });
await M.prepareDeviceModel();
let pinged = 0; M.onCallLog(() => pinged++);
await M.draft("reminder", "x");
assert.deepStrictEqual([M.callLog().at(-1).sentToCloud, pinged], [null, 1]);
// …and on this device when it is ready (nothing sent)
w = await M.writeApproved("proposal", "write", payload);
assert.deepStrictEqual([w.source, M.callLog().at(-1).sentToCloud, M.callLog().at(-1).source], ["ON_DEVICE", null, "ON_DEVICE"]);

console.log("ai-mock checks passed");
