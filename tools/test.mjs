// Runs every check file: web/engine/test.mjs and any web/**/test*.mjs. Used by `npm test`.
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const found = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/^test.*\.mjs$/.test(e.name)) found.push(p);
  }
})(join(root, "web"));

let failed = 0;
for (const f of found.sort()) {
  const r = spawnSync(process.execPath, [f], { stdio: "inherit" });
  if (r.status !== 0) { failed++; console.error(`FAILED: ${relative(root, f)}`); }
}
console.log(`${found.length - failed}/${found.length} check files passed`);
process.exit(failed ? 1 : 0);
