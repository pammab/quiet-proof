// Checks for Profile & settings values (node web/views/test-settings.mjs).
import assert from "node:assert/strict";
import { setSetting, getSettings, resetSettings } from "../settings.js";
import { profileOf, sharingDefaults, aiMode } from "./settings.js";

const demo = { name: "Ana Reyes", first: "Ana", role: "Freelance brand designer", demo: true };
assert.deepEqual(sharingDefaults(), { days: 30, oneTime: false, rentMultiple: 3, rangeStep: 500 });
assert.equal(aiMode(), "hybrid");
assert.equal(profileOf(demo).name, "Ana Reyes");
assert.equal(profileOf(demo).custom, false);
setSetting("profile", { name: "  Jo Dias  ", role: "" });
assert.equal(profileOf(demo).name, "Jo Dias");
assert.equal(profileOf(demo).first, "Jo");
assert.equal(profileOf(demo).role, "Freelance brand designer", "an empty profession keeps the demo one");
assert.equal(profileOf(demo).custom, true);
setSetting("linkDays", 7); setSetting("oneTimeDefault", true); setSetting("rentMultiple", 2.5); setSetting("aiPrivacy", "device");
assert.deepEqual(sharingDefaults(), { days: 7, oneTime: true, rentMultiple: 2.5, rangeStep: 500 });
assert.equal(aiMode(), "device");
setSetting("linkDays", 45); setSetting("rentMultiple", 9);
assert.deepEqual(sharingDefaults(), { days: 30, oneTime: true, rentMultiple: 3, rangeStep: 500 }, "values outside the choices fall back");
// after "delete all my data": defaults again, and nothing more is kept
resetSettings();
assert.equal(getSettings().profile, undefined);
assert.equal(profileOf(demo).name, "Ana Reyes");
console.log("settings checks passed");
{
  const { clientsOf } = await import("./settings.js");
  const { discloseClaim } = await import("../engine/proof.js");
  assert.deepEqual(clientsOf([{ name: " Bloom ", aliases: ["BLM", " ", "B S"] }, { name: "" }, null]), [{ name: "Bloom", aliases: ["BLM", "B S"] }]);
  assert.deepEqual(clientsOf([{ name: "X", aliases: "A, B" }]), [{ name: "X", aliases: ["A", "B"] }]);
  const avg = { value: 3140, currency: "USD", months: 6 };
  assert.deepEqual([discloseClaim("average", avg, "range").lo, discloseClaim("average", avg, "range").hi], [3000, 3500]);
  assert.deepEqual([discloseClaim("average", avg, "range", { step: 100 }).lo, discloseClaim("average", avg, "range", { step: 100 }).hi], [3100, 3200]);
  assert.equal(discloseClaim("average", avg, "range", { step: 7 }).hi, 3500, "other widths fall back to 500");
  setSetting("rangeStep", 100);
  assert.equal(sharingDefaults().rangeStep, 100);
  console.log("client list and range checks passed");
}
{
  // Custom's choices: while a preset is active they are kept apart from the preset's
  const { customModes } = await import("./settings.js");
  setSetting("passportTemplate", ""); setSetting("disclosure", { average: "range" });
  assert.equal(customModes().average, "range");
  setSetting("passportTemplate", "rent"); setSetting("disclosure", { average: "yesno" }); setSetting("customPassport", { modes: { average: "exact" } });
  assert.equal(customModes().average, "exact", "with a preset, Custom's own choices are shown");
  const { setCustomMode } = await import("./settings.js");
  setCustomMode("average", "range");
  assert.equal(getSettings().disclosure.average, "yesno", "the preset's choices are not touched");
  assert.equal(getSettings().customPassport.modes.average, "range");
  setSetting("passportTemplate", "");
  setCustomMode("clients", "exact");
  assert.equal(getSettings().disclosure.clients, "exact", "without a preset, the builder's own choices change");
  console.log("custom choices checks passed");
}
