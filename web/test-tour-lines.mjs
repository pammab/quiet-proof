// The guided demo's narration (web/tour-lines.js) must be the approved script (factory/video-script-final.md), word for word.
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LINES, fracOf } from "./tour-lines.js";

const fail = (m) => { console.error("tour lines: " + m); process.exit(1); };
const ids = LINES.map((l) => l.id).join(",");
if (ids !== "1,2a,2b,2c,2d,3,bridge,4,5,6,7") fail(`unexpected line order ${ids}`);
for (const l of LINES) if (!l.text || /\s{2}|^\s|\s$/.test(l.text)) fail(`line ${l.id} is empty or has stray spaces`);
if (fracOf(LINES[10].text, "Quiet Proof: prove") < 0.7) fail("the tagline is not near the end of line 7");

const script = fileURLToPath(new URL("../factory/video-script-final.md", import.meta.url));
if (existsSync(script)) {
  const quoted = [...readFileSync(script, "utf8").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  if (quoted.length !== LINES.length) fail(`the script has ${quoted.length} quoted lines, the tour ${LINES.length}`);
  quoted.forEach((q, i) => { if (q !== LINES[i].text) fail(`line ${LINES[i].id} differs from the script:\n  script: ${q}\n  tour:   ${LINES[i].text}`); });
}
console.log(`tour lines: ${LINES.length} lines match the approved script`);
