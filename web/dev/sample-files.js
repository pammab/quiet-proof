// Sample files generated in the browser for automated checks (fictional data only).
function pngFile(name, lines) {
  const c = document.createElement("canvas");
  c.width = 900; c.height = 600;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#14213d"; g.font = "28px sans-serif";
  lines.forEach((t, i) => g.fillText(t, 40, 70 + i * 44));
  return new Promise((r) => c.toBlob((b) => r(new File([b], name, { type: "image/png" })), "image/png"));
}
// A minimal one-page PDF with a line of text.
export function pdfFile(name, text) {
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    null,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const stream = `BT /F1 24 Tf 72 700 Td (${text}) Tj ET`;
  objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = "%PDF-1.4\n";
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new File([out], name, { type: "application/pdf" });
}
export async function sampleInvoice() {
  return pngFile("invoice-INV-1043.png", ["INVOICE INV-1043", "Ana Reyes Design (fictional)", "Bill to: Juniper Lane", "Date: 2026-02-11", "Total: $950.00 USD"]);
}
export async function sampleFiles() {
  return [
    new File([`Date,Description,Amount,Balance
2026-01-02,BLOOM STUDIO LLC ACH 4471,2400.00,3600.00
2026-01-05,RENT PAYMENT,-1500.00,2100.00
2026-01-20,NORTHWIND LTD WIRE,1000.00,3100.00
`], "bank-statement-2026-01.csv", { type: "text/csv" }),
    new File([`Date,Details,Money in,Money out
02/03/2026,PAPER & PIXEL SUPPLY,,64.50
02/14/2026,BLOOM STUDIO LLC ACH 4471,"2,400.00",
02/20/2026,JUNIPER LN DESIGN 0042,950.00,
02/25/2026,TRANSFER FROM SAVINGS,300.00,
`], "bank-export-2026-02.csv", { type: "text/csv" }),
    await pngFile("receipt-paper-and-pixel.png", ["Paper & Pixel Supply (fictional)", "2026-02-03", "Total $64.50"]),
    pdfFile("invoice-INV-1041.pdf", "INVOICE INV-1041 - Bloom Studio - 2400.00 USD"),
    await pngFile("holiday-photo.png", ["A holiday photo"]),
    new File(["just notes"], "notes.txt", { type: "text/plain" }),
  ];
}
