// Unit checks for portfolio detection (pure code parts). Run: node web/portfolio/test-portfolio.mjs
import assert from "node:assert/strict";
import { codeFindings, validateRedact, mergeFindings, redactPrompt, padBox, splitRun, strokePaths, blurBands, coveredWords, scrubText } from "./detect.js";

const line = (texts, y = 10, h = 20) => { let x = 0; return texts.map((t) => { const w = { text: t, x, y, w: t.length * 10, h }; x += w.w + 8; return w; }); };

// emails, links, amounts, numbers
{
  const w = line(["Contact", "maya@bloomstudio.example", "or", "www.bloomstudio.example", "Budget", "$12,400", "and", "€950.", "Invoice", "INV-1043", "in", "2026"]);
  const f = codeFindings(w);
  assert.equal(f.get(1), "email");
  assert.equal(f.get(3), "link");
  assert.equal(f.get(5), "amount");
  assert.equal(f.get(7), "amount");
  assert.equal(f.get(9), "number");
  assert.equal(f.has(11), false, "a year is not a reference number");
  assert.equal(f.has(0), false);
  assert.equal(f.has(4), false, "generic word stays visible");
  const g = codeFindings(line(["(hello@juniperlane.example):", "<www.bloom.example>,"]));
  assert.equal(g.get(0), "email"); assert.equal(g.get(1), "link");
}
// split amounts and currency codes
{
  const f = codeFindings(line(["Fee", "$", "2,400", "or", "950", "EUR"]));
  assert.deepEqual([...f.keys()].sort(), [1, 2, 4, 5]);
}
// phone split across words on one line, but not across lines
{
  const w = line(["Call", "(555)", "014-2290", "today"]);
  const f = codeFindings(w);
  assert.equal(f.get(1), "phone"); assert.equal(f.get(2), "phone"); assert.equal(f.has(3), false);
  const a = line(["(555)"], 10), b = line(["014-2290"], 200);
  assert.equal(codeFindings([...a, ...b]).size, 0, "different lines are not joined");
  assert.equal(codeFindings(line(["+1-555-014-2290"])).get(0), "phone");
  assert.equal(codeFindings(line(["555", "0142"])).size, 0, "two short numbers alone are not a phone");
}
// plain numbers and design words are left alone
{
  const f = codeFindings(line(["Page", "3", "of", "12", "Primary", "#00696E", "Typography", "48px"]));
  assert.equal(f.size, 0);
}
// AI answer validation
{
  assert.deepEqual(validateRedact({ hide: [0, 2], reasons: ["a", "b"] }, 3), []);
  assert.ok(validateRedact({ hide: [5] }, 3).length);
  assert.ok(validateRedact({ hide: [1.5] }, 3).length);
  assert.ok(validateRedact({ hide: "0,1" }, 3).length);
  assert.ok(validateRedact([0, 1], 3).length);
  assert.ok(validateRedact(null, 3).length);
  assert.ok(validateRedact({ hide: [0], reasons: "x" }, 3).length);
}
// merge: code wins on kind, AI adds names
{
  const m = mergeFindings(new Map([[1, "email"]]), [1, 4]);
  assert.deepEqual(m, [{ i: 1, kind: "email", by: "code" }, { i: 4, kind: "name", by: "ai" }]);
}
// prompt has words only, as index:word
{
  const p = redactPrompt(line(["Bloom", "Studio", "two words"]));
  assert.match(p, /WORDS: 0:Bloom 1:Studio 2:twowords$/);
  assert.doesNotMatch(p, /data:image|base64/);
}
// padding and PDF runs
{
  const b = padBox({ x: 10, y: 10, w: 50, h: 20 });
  assert.ok(b.x < 10 && b.y < 10 && b.w > 50 && b.h > 20);
  const r = splitRun({ str: "Hi  Bloom Studio", x: 100, y: 5, w: 160, h: 12 });
  assert.deepEqual(r.map((x) => x.text), ["Hi", "Bloom", "Studio"]);
  assert.equal(r[1].x, 140); assert.equal(r[1].w, 50);
  assert.deepEqual(splitRun({ str: "   ", x: 0, y: 0, w: 10, h: 10 }), []);
}
// measured runs: uneven letter widths move the boxes (W is wide, i is narrow)
{
  const widths = { W: 3, i: 1, " ": 1, a: 2 };
  const measure = (t) => [...t].reduce((n, c) => n + (widths[c] || 2), 0);
  const r = splitRun({ str: "WWi aa", x: 0, y: 0, w: 120, h: 10 }, measure); // total 3+3+1+1+2+2 = 12 units → 10 px each
  assert.deepEqual(r.map((x) => [x.text, x.x, x.w]), [["WWi", 0, 70], ["aa", 80, 40]]);
}
// brush strokes group into continuous paths
{
  const p = strokePaths([{ x: 0, y: 0, r: 5, mode: "hide", g: 0 }, { x: 50, y: 0, r: 5, mode: "hide", g: 0 }, { x: 9, y: 9, r: 5, mode: "show", g: 2 }]);
  assert.equal(p.length, 2); assert.equal(p[0].points.length, 2); assert.equal(p[1].mode, "show");
}
// blur blocks are at least one text-height wide (a 220 px headline gets 220 px blocks)
{
  const big = blurBands({ x: 0, y: 0, w: 1000, h: 220 });
  assert.ok(big.every((b) => b.w >= 220)); assert.equal(Math.round(big.reduce((n, b) => n + b.w, 0)), 1000);
  assert.equal(blurBands({ x: 0, y: 0, w: 10, h: 40 }).length, 1);
}
// covered words: hidden, under a box, under a hide stroke, uncovered by a later show stroke
{
  const words = [{ text: "Bloom", x: 0, y: 0, w: 50, h: 10 }, { text: "Maya", x: 100, y: 0, w: 40, h: 10 }, { text: "Logo", x: 200, y: 0, w: 40, h: 10 }, { text: "Rivera", x: 300, y: 0, w: 60, h: 10 }];
  const piece = { words, hidden: [0], boxes: [{ x: 95, y: -5, w: 50, h: 20 }],
    strokes: [{ x: 200, y: 5, r: 8, mode: "hide", g: 1 }, { x: 240, y: 5, r: 8, mode: "hide", g: 1 },
      { x: 300, y: 5, r: 8, mode: "hide", g: 2 }, { x: 360, y: 5, r: 8, mode: "hide", g: 2 }, { x: 300, y: 5, r: 9, mode: "show", g: 3 }, { x: 360, y: 5, r: 9, mode: "show", g: 3 }] };
  assert.deepEqual(coveredWords(piece), [0, 1, 2]);
  const email = { words: [{ text: "maya@x.example", x: 0, y: 0, w: 100, h: 10 }], hidden: [], boxes: [{ x: 55, y: 0, w: 45, h: 10 }], strokes: [] };
  assert.deepEqual(coveredWords(email), [0], "a word partly under a box is hidden in text");
}
// scrub free text of covered words, whole words only
{
  assert.equal(scrubText("Made for Bloom Studio (bloom) by Ana; Bloomberg ok. Mail maya@x.example!", ["Bloom", "maya@x.example", "x"]),
    "Made for [hidden] Studio ([hidden]) by Ana; Bloomberg ok. Mail [hidden]!");
  assert.equal(scrubText("Fee $12,400.", ["$12,400"]), "Fee [hidden].");
}
console.log("portfolio checks passed");
