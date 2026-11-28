// A generated, clearly fictional work sample (a brand-guidelines page for a made-up client) for the demo and the smoke
// check. Drawn on a canvas here, so the word boxes are known exactly and no OCR is needed for it.
import { registerSampleWords } from "../portfolio/ocr.js";
import { fingerprint } from "../intake/intake.js";

export async function sampleWork(name = "bloom-brand-guidelines.png") {
  const W = 1400, H = 900;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  const words = [];
  const text = (str, x, y, size, color = "#2e3a59", weight = 400) => {
    g.font = `${weight} ${size}px system-ui, sans-serif`;
    g.fillStyle = color; g.textBaseline = "alphabetic";
    let cx = x;
    for (const part of str.split(" ")) {
      const w = g.measureText(part).width;
      g.fillText(part, cx, y);
      if (part !== "·" && part !== "—") words.push({ text: part, x: Math.round(cx), y: Math.round(y - size * 0.8), w: Math.round(w), h: Math.round(size) });
      cx += w + g.measureText(" ").width;
    }
  };
  g.fillStyle = "#fbf7f4"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#e86a92"; g.fillRect(0, 0, W, 14);
  // logo mark: five petals around a dot (made up)
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    g.fillStyle = k % 2 ? "#f4a7bf" : "#e86a92";
    g.beginPath(); g.ellipse(170 + Math.cos(a) * 46, 230 + Math.sin(a) * 46, 40, 26, a, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = "#2e3a59"; g.beginPath(); g.arc(170, 230, 20, 0, Math.PI * 2); g.fill();
  text("bloom", 105, 380, 64, "#2e3a59", 700);
  text("Bloom Studio — Brand refresh 2026", 340, 110, 44, "#2e3a59", 700);
  text("Brand guidelines · Page 3 of 12", 340, 160, 24, "#6b7280");
  text("Client: Maya Okafor, Bloom Studio LLC", 340, 240, 26);
  text("maya@bloomstudio.example · (555) 014-2290", 340, 285, 26);
  text("12 Rivera Street, Portland", 340, 330, 26);
  text("Budget: $12,400 · Invoice INV-1041", 340, 375, 26);
  // palette
  [["#e86a92", "Primary #E86A92"], ["#2e3a59", "Secondary #2E3A59"], ["#f4a7bf", "Accent #F4A7BF"]].forEach(([col, label], k) => {
    const x = 340 + k * 330;
    g.fillStyle = col; g.beginPath(); g.roundRect(x, 450, 290, 180, 18); g.fill();
    text(label, x, 670, 24);
  });
  text("Typography: headings bold, body regular, generous spacing.", 340, 760, 24, "#6b7280");
  text("Fictional sample made for the Quiet Proof demo.", 340, 850, 20, "#9ca3af");
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  registerSampleWords(await fingerprint(await blob.arrayBuffer()), words);
  return new File([blob], name, { type: "image/png" });
}
