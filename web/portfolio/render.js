// Draws a portfolio piece with confidential areas covered. Runs on this device (canvas); the original is never sent.
//
// Order matters for safety: brush strokes first ("Show area" can only uncover what a brush covered), then boxes added
// with the keyboard, then hidden words LAST, so a hidden word is always covered whatever the brush did.
// "black": solid fill. "blur": each covered area is filled with its own average colour in blocks at least one text-height
// wide (no letter shapes survive), then softened on top. Black boxes stay the safest choice.
import { padBox, strokePaths, blurBands } from "./detect.js";

const makeCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

/** Average colour of a rectangle of the image (one pixel after a downscale). */
function averager(img) {
  const one = makeCanvas(1, 1);
  const g = one.getContext("2d", { willReadFrequently: true });
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  return (x, y, w, h) => {
    const sx = Math.max(0, Math.floor(x)), sy = Math.max(0, Math.floor(y));
    const sw = Math.max(1, Math.min(img.width - sx, Math.ceil(w))), sh = Math.max(1, Math.min(img.height - sy, Math.ceil(h)));
    g.clearRect(0, 0, 1, 1);
    g.drawImage(img, sx, sy, sw, sh, 0, 0, 1, 1);
    const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
    return `rgb(${r},${gg},${b})`;
  };
}

/** Paint all covers for `piece` onto context g (same size as the image). */
function paintCovers(g, img, piece) {
  const blur = piece.style === "blur";
  const avg = blur ? averager(img) : null;
  const fill = (x, y, w, h) => (blur ? avg(x, y, w, h) : "#111");
  // 1. brush strokes, in order
  for (const path of strokePaths(piece.strokes || [])) {
    g.globalCompositeOperation = path.mode === "show" ? "destination-out" : "source-over";
    g.lineCap = "round"; g.lineJoin = "round";
    const pts = path.points;
    if (pts.length === 1) {
      const p = pts[0];
      g.fillStyle = path.mode === "show" ? "#000" : fill(p.x - p.r, p.y - p.r, 2 * p.r, 2 * p.r);
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
      continue;
    }
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k], r = Math.max(a.r, b.r);
      g.strokeStyle = path.mode === "show" ? "#000" : fill(Math.min(a.x, b.x) - r, Math.min(a.y, b.y) - r, Math.abs(a.x - b.x) + 2 * r, Math.abs(a.y - b.y) + 2 * r);
      g.lineWidth = 2 * r;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    }
  }
  g.globalCompositeOperation = "source-over";
  // 2. boxes added with the keyboard, 3. hidden words (always last)
  const rects = [...(piece.boxes || []), ...(piece.hidden || []).map((i) => piece.words?.[i]).filter(Boolean).map((w) => padBox(w))];
  for (const b of rects) {
    if (!blur) { g.fillStyle = "#111"; g.fillRect(b.x, b.y, b.w, b.h); continue; }
    for (const band of blurBands(b)) { g.fillStyle = avg(band.x, band.y, band.w, band.h); g.fillRect(band.x, band.y, band.w, band.h); }
  }
  return rects;
}

/** Draw the redacted image into `canvas` (same size as the working copy). */
export function drawRedacted(canvas, img, piece) {
  canvas.width = piece.width; canvas.height = piece.height;
  const g = canvas.getContext("2d");
  g.drawImage(img, 0, 0, piece.width, piece.height);
  const cover = makeCanvas(piece.width, piece.height);
  const rects = paintCovers(cover.getContext("2d"), img, piece);
  g.drawImage(cover, 0, 0);
  if (piece.style === "blur") {
    // Soften the solid blocks (drawn on top of them, so nothing underneath can show through).
    const soft = makeCanvas(piece.width, piece.height);
    const sg = soft.getContext("2d");
    sg.filter = `blur(${Math.max(2, Math.round(Math.max(piece.width, piece.height) / 400))}px)`;
    sg.drawImage(cover, 0, 0);
    g.save();
    g.beginPath();
    for (const b of rects) g.rect(b.x, b.y, b.w, b.h);
    g.clip();
    g.drawImage(soft, 0, 0);
    g.restore();
  }
  return canvas;
}

/** PNG of the redacted image (a fresh canvas encodes only pixels: no file details). */
export function redactedPng(img, piece) {
  const c = drawRedacted(document.createElement("canvas"), img, piece);
  return new Promise((resolve) => c.toBlob(resolve, "image/png"));
}
