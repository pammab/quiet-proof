// Checks that web/sw-files.js lists every app file with the current version. Fix: node tools/sw-manifest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { manifest, render } from "../tools/sw-manifest.mjs";

const want = render(manifest());
const have = readFileSync(new URL("./sw-files.js", import.meta.url), "utf8");
assert.equal(have, want, "web/sw-files.js is out of date: run `node tools/sw-manifest.mjs`");
const m = manifest();
for (const f of ["index.html", "app.js", "style.css", "tokens.css", "vendor/pdfjs/pdf.min.mjs", "vendor/roboto/Roboto-var-latin.woff", "portfolio/ocr.js"]) assert.ok(m.files.includes(f), f);
assert.ok(!m.files.some((f) => f.startsWith("dev/") || /test.*\.mjs$/.test(f)), "no dev or test files");
console.log("service worker file list checks passed");
