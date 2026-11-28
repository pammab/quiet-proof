#!/usr/bin/env python3
"""Makes the fictional demo data set for Ana Reyes (freelance brand designer) in web/data/demo/.

Everything is made up: people, companies, domains (.example), amounts and account details.
  - 12 monthly bank statements: 11 as CSV (November 2025 to September 2026) + October 2026 as a picture (read by private AI)
  - 18 invoices to 3 clients (13 PNG, 5 PDF); payer names on the statements differ from the invoices on purpose.
    December 2025 is a low month (Bloom paid its December retainer in January) and so is February 2026 (a half-month
    retainer); INV-1057 has no deposit yet. Numbers INV-1041 and INV-1043 are skipped: the app's developer samples use them.
  - 2 confidential work screenshots (PNG) + their word boxes (JSON), for the portfolio
  - manifest.json listing the files for the app's "try the sample" buttons
Run: python3 tools/make-demo-data.py   (needs Pillow and reportlab; fonts: Roboto from the system)
"""
import csv, io, json, os
from datetime import date
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

ROOT = os.path.join(os.path.dirname(__file__), "..", "web", "data", "demo")
FONT = "/usr/share/fonts/truetype/google-fonts/ofl/roboto/Roboto[wdth,wght].ttf"
os.makedirs(ROOT, exist_ok=True)

def font(size, bold=False):
    f = ImageFont.truetype(FONT, size)
    try:
        f.set_variation_by_axes([700 if bold else 400, 100])  # axes: weight, width
    except Exception:
        pass
    return f

ISSUER = ["Ana Reyes Design", "Freelance brand designer", "ana@anareyes.example"]
CLIENTS = {
    "bloom": {"name": "Bloom Studio LLC", "contact": "Maya Okafor", "email": "maya@bloomstudio.example"},
    "juniper": {"name": "Juniper Lane Co.", "contact": "Leo Brandt", "email": "hello@juniperlane.example"},
    "sam": {"name": "Sam Patel", "contact": "Sam Patel", "email": "sam.patel@mail.example"},  # a personal client
}
INVOICES = [  # number, client, date, due, items, format
    ("INV-1038", "bloom", "2025-11-03", "2025-11-17", [("Brand system retainer, November", 2400)], "png"),
    ("INV-1039", "juniper", "2025-11-07", "2025-11-21", [("Holiday gift box design", 1050), ("Print-ready files", 200)], "pdf"),
    ("INV-1040", "bloom", "2025-12-01", "2025-12-15", [("Brand system retainer, December", 2400)], "png"),  # paid late, in January
    ("INV-1042", "sam", "2025-12-04", "2025-12-18", [("Holiday cards for the bakery", 300)], "png"),
    ("INV-1044", "bloom", "2026-01-05", "2026-01-19", [("Brand system retainer, January", 2400)], "pdf"),
    ("INV-1045", "bloom", "2026-02-02", "2026-02-16", [("Brand system retainer, February (half month)", 1200)], "png"),
    ("INV-1046", "bloom", "2026-03-02", "2026-03-16", [("Brand system retainer, March", 2400)], "png"),
    ("INV-1047", "juniper", "2026-03-04", "2026-03-18", [("Product catalog layout, 16 pages", 1600)], "pdf"),
    ("INV-1048", "bloom", "2026-04-01", "2026-04-15", [("Brand system retainer, April", 2400)], "png"),
    ("INV-1049", "sam", "2026-04-08", "2026-04-22", [("Social media templates", 400)], "png"),
    ("INV-1050", "bloom", "2026-05-04", "2026-05-18", [("Brand system retainer, May", 2400)], "png"),
    ("INV-1051", "juniper", "2026-05-20", "2026-06-03", [("Packaging concept, 3 directions", 950)], "png"),
    ("INV-1052", "bloom", "2026-06-03", "2026-06-17", [("Brand system retainer, June", 2400)], "pdf"),
    ("INV-1053", "sam", "2026-06-25", "2026-07-09", [("Logo design for a bakery", 600)], "png"),
    ("INV-1054", "bloom", "2026-07-02", "2026-07-16", [("Brand system retainer, July", 2400)], "png"),
    ("INV-1055", "juniper", "2026-08-10", "2026-08-24", [("Packaging artwork, 4 labels", 1500), ("Print supervision", 300)], "pdf"),
    ("INV-1056", "bloom", "2026-09-01", "2026-09-15", [("Brand system retainer, September", 2400)], "png"),
    ("INV-1057", "sam", "2026-10-05", "2026-10-19", [("Menu and signage", 450)], "png"),  # not paid yet
]

# Bank lines per month: (date, description, amount; + in / - out). Payer names are written like a bank would.
OPENING = 2850.00  # on 2025-11-01
LINES = [
    ("2025-11-01", "RENT PAYMENT - WILLOW CT APTS", -1500), ("2025-11-03", "DESIGN SOFTWARE SUBSCRIPTION", -59.99),
    ("2025-11-08", "GREEN MARKET #212", -92.35), ("2025-11-13", "BLOOM STUDIO LLC ACH 4471", 2400),
    ("2025-11-19", "CITY POWER AND WATER", -78.60), ("2025-11-24", "JUNIPER LANE CO PAYMENT", 1250),
    ("2025-12-01", "RENT PAYMENT - WILLOW CT APTS", -1500), ("2025-12-03", "DESIGN SOFTWARE SUBSCRIPTION", -59.99),
    ("2025-12-10", "GREEN MARKET #212", -118.70), ("2025-12-17", "MOBILE TRANSFER FROM SAM PATEL", 300),
    ("2025-12-19", "TRANSFER FROM SAVINGS", 800), ("2025-12-22", "CITY POWER AND WATER", -94.25),
    ("2026-01-01", "RENT PAYMENT - WILLOW CT APTS", -1500), ("2026-01-03", "DESIGN SOFTWARE SUBSCRIPTION", -59.99),
    ("2026-01-06", "BLOOM STUDIO ACH PMT", 2400), ("2026-01-12", "GREEN MARKET #212", -84.15),
    ("2026-01-15", "BLOOM STUDIO LLC ACH 4471", 2400), ("2026-01-15", "ESTIMATED TAX PAYMENT Q4 2025", -1350),
    ("2026-01-21", "CITY POWER AND WATER", -97.40), ("2026-01-28", "TRANSFER TO SAVINGS", -800),
    ("2026-02-01", "RENT PAYMENT - WILLOW CT APTS", -1500), ("2026-02-03", "DESIGN SOFTWARE SUBSCRIPTION", -59.99),
    ("2026-02-07", "PAPER & PIXEL SUPPLY", -48.20), ("2026-02-13", "BLOOM STUDIO LLC", 1200),
    ("2026-02-18", "GREEN MARKET #212", -79.80), ("2026-02-23", "CITY POWER AND WATER", -88.95),
    ("2026-03-01", "RENT PAYMENT - WILLOW CT APTS", -1500), ("2026-03-03", "DESIGN SOFTWARE SUBSCRIPTION", -59.99),
    ("2026-03-12", "BLOOM STUDIO LLC ACH 4471", 2400), ("2026-03-14", "GREEN MARKET #212", -87.05),
    ("2026-03-20", "CITY POWER AND WATER", -76.30), ("2026-03-27", "JUNIPER LN DESIGN 0042", 1600),
    ("2026-03-30", "TRANSFER TO SAVINGS", -1500),
    ("2026-04-01", "RENT PAYMENT - WILLOW CT APTS", -1500), ("2026-04-03", "DESIGN SOFTWARE SUBSCRIPTION", -59.99),
    ("2026-04-09", "CO-WORK DAY PASS", -25.00), ("2026-04-14", "BLOOM STUDIO LLC ACH 4471", 2400),
    ("2026-04-15", "ESTIMATED TAX PAYMENT Q1 2026", -1250), ("2026-04-17", "GREEN MARKET #212", -82.60),
    ("2026-04-21", "MOBILE TRANSFER FROM SAM PATEL", 400), ("2026-04-23", "CITY POWER AND WATER", -71.45),
    ("2026-05-01", "RENT PAYMENT - WILLOW CT APTS", -1500), ("2026-05-03", "DESIGN SOFTWARE SUBSCRIPTION", -59.99),
    ("2026-05-09", "GREEN MARKET #212", -86.40), ("2026-05-14", "BLOOM STUDIO LLC ACH 4471", 2400),
    ("2026-05-22", "CITY POWER AND WATER", -72.15), ("2026-05-28", "TRANSFER FROM SAVINGS", 500),
    ("2026-06-01", "RENT PAYMENT - WILLOW CT APTS", -1500), ("2026-06-02", "JUNIPER LN DESIGN 0042", 950),
    ("2026-06-03", "DESIGN SOFTWARE SUBSCRIPTION", -59.99), ("2026-06-12", "BLOOM STUDIO ACH PMT", 2400),
    ("2026-06-15", "ESTIMATED TAX PAYMENT Q2 2026", -1400),
    ("2026-06-18", "PAPER & PIXEL SUPPLY", -64.50), ("2026-06-24", "CITY POWER AND WATER", -68.30),
    ("2026-07-01", "RENT PAYMENT - WILLOW CT APTS", -1500), ("2026-07-01", "MOBILE TRANSFER FROM SAM PATEL", 600),
    ("2026-07-03", "DESIGN SOFTWARE SUBSCRIPTION", -59.99), ("2026-07-15", "BLOOM STUDIO LLC ACH 4471", 2400),
    ("2026-07-19", "GREEN MARKET #212", -91.25), ("2026-07-23", "CITY POWER AND WATER", -70.02),
    ("2026-08-01", "RENT PAYMENT - WILLOW CT APTS", -1500), ("2026-08-03", "DESIGN SOFTWARE SUBSCRIPTION", -59.99),
    ("2026-08-12", "BLOOM STUDIO LLC ACH 4471", 2400), ("2026-08-21", "CITY POWER AND WATER", -66.80),
    ("2026-08-31", "JUNIPER LANE CO PAYMENT", 1800),
    ("2026-09-01", "RENT PAYMENT - WILLOW CT APTS", -1500), ("2026-09-03", "DESIGN SOFTWARE SUBSCRIPTION", -59.99),
    ("2026-09-11", "BLOOM STUDIO LLC", 2400), ("2026-09-15", "ESTIMATED TAX PAYMENT Q3 2026", -1500),
    ("2026-09-16", "GREEN MARKET #212", -78.60),
    ("2026-09-24", "CITY POWER AND WATER", -64.45), ("2026-09-29", "REFUND - PAPER & PIXEL SUPPLY", 22.00),
    ("2026-10-01", "RENT PAYMENT - WILLOW CT APTS", -1500), ("2026-10-03", "DESIGN SOFTWARE SUBSCRIPTION", -59.99),
    ("2026-10-13", "BLOOM STUDIO LLC ACH 4471", 2400), ("2026-10-20", "GREEN MARKET #212", -83.10),
    ("2026-10-23", "CITY POWER AND WATER", -69.90),
]
MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

files = []

def money(n):
    return f"${n:,.2f}"

# ---------- statements ----------
balance = OPENING
by_month = {}
for d, desc, amt in LINES:
    by_month.setdefault(d[:7], []).append((d, desc, amt))
for ym in sorted(by_month):
    rows = []
    opening = balance
    for d, desc, amt in by_month[ym]:
        balance = round(balance + amt, 2)
        rows.append((d, desc, amt, balance))
    if ym != "2026-10":
        out = io.StringIO()
        w = csv.writer(out, lineterminator="\n")
        w.writerow(["Date", "Description", "Amount", "Balance"])
        for d, desc, amt, bal in rows:
            w.writerow([d, desc, f"{amt:.2f}", f"{bal:.2f}"])
        name = f"statement-{ym}.csv"
        open(os.path.join(ROOT, name), "w").write(out.getvalue())
        files.append({"file": name, "kind": "statement"})
    else:
        # October as a picture of a statement page (fictional bank, fictional account).
        W, H = 1000, 1100
        img = Image.new("RGB", (W, H), "#ffffff")
        g = ImageDraw.Draw(img)
        g.rectangle([0, 0, W, 90], fill="#1f3b57")
        g.text((40, 26), "Sample Harbor Bank (fictional)", font=font(34, True), fill="#ffffff")
        g.text((40, 120), "Account statement (fictional)", font=font(28, True), fill="#1f2937")
        g.text((40, 165), "Ana Reyes · Checking ••••1234", font=font(22), fill="#374151")
        g.text((40, 200), "Period: 2026-10-01 to 2026-10-31 · Currency: USD", font=font(22), fill="#374151")
        g.text((40, 245), f"Opening balance: {money(opening)}", font=font(22, True), fill="#111827")
        y = 300
        for col, x in (("Date", 40), ("Description", 200), ("Money in", 640), ("Money out", 820)):
            g.text((x, y), col, font=font(20, True), fill="#4b5563")
        g.line([40, y + 34, W - 40, y + 34], fill="#d1d5db", width=2)
        y += 50
        for d, desc, amt, bal in rows:
            g.text((40, y), d, font=font(21), fill="#111827")
            g.text((200, y), desc, font=font(21), fill="#111827")
            g.text((640 if amt > 0 else 820, y), f"{abs(amt):,.2f}", font=font(21), fill="#111827")
            y += 46
        g.line([40, y + 4, W - 40, y + 4], fill="#d1d5db", width=2)
        g.text((40, y + 24), f"Closing balance: {money(balance)}", font=font(22, True), fill="#111827")
        g.text((40, H - 60), "Sample made for the Quiet Proof demo. Not a real bank or account.", font=font(18), fill="#5b6472")
        name = "statement-2026-10.png"
        img.save(os.path.join(ROOT, name), optimize=True)
        files.append({"file": name, "kind": "statement"})

# ---------- invoices ----------
def invoice_png(num, c, d, due, items, path):
    W, H = 900, 1000
    img = Image.new("RGB", (W, H), "#ffffff")
    g = ImageDraw.Draw(img)
    g.rectangle([0, 0, 18, H], fill="#00696e")
    g.text((60, 60), "INVOICE", font=font(48, True), fill="#0f2f31")
    g.text((60, 125), num, font=font(26), fill="#374151")
    for k, line in enumerate(ISSUER):
        g.text((560, 62 + k * 30), line, font=font(20, k == 0), fill="#374151")
    g.text((60, 210), "Bill to", font=font(20, True), fill="#6b7280")
    lines = [CLIENTS[c]["name"]] + ([CLIENTS[c]["contact"]] if c != "sam" else []) + [CLIENTS[c]["email"]]
    for k, line in enumerate(lines):
        g.text((60, 240 + k * 30), line, font=font(22), fill="#111827")
    g.text((560, 210), f"Date: {d}", font=font(22), fill="#111827")
    g.text((560, 245), f"Due: {due}", font=font(22), fill="#111827")
    y = 380
    g.text((60, y), "Description", font=font(20, True), fill="#6b7280")
    g.text((700, y), "Amount", font=font(20, True), fill="#6b7280")
    g.line([60, y + 34, 840, y + 34], fill="#d1d5db", width=2)
    y += 55
    for desc, amt in items:
        g.text((60, y), desc, font=font(22), fill="#111827")
        g.text((700, y), money(amt), font=font(22), fill="#111827")
        y += 45
    total = sum(a for _, a in items)
    g.line([480, y + 10, 840, y + 10], fill="#d1d5db", width=2)
    g.text((480, y + 30), "Total (USD)", font=font(24, True), fill="#111827")
    g.text((700, y + 30), money(total), font=font(24, True), fill="#111827")
    g.text((60, H - 90), "Payment by bank transfer within 14 days. Thank you!", font=font(20), fill="#374151")
    g.text((60, H - 55), "Sample made for the Quiet Proof demo. All names are fictional.", font=font(17), fill="#5b6472")
    img.save(path, optimize=True)

def invoice_pdf(num, c, d, due, items, path):
    p = canvas.Canvas(path, pagesize=letter, invariant=1)  # no timestamp: the same input gives the same file
    p.setTitle(f"Invoice {num} (fictional sample)")
    W, H = letter
    p.setFillColorRGB(0, 0.41, 0.43); p.rect(0, 0, 10, H, fill=1, stroke=0)
    p.setFillColorRGB(0.06, 0.18, 0.19); p.setFont("Helvetica-Bold", 28); p.drawString(50, H - 70, "INVOICE")
    p.setFont("Helvetica", 14); p.drawString(50, H - 92, num)
    p.setFillColorRGB(0.2, 0.25, 0.3); p.setFont("Helvetica-Bold", 11); p.drawString(360, H - 62, ISSUER[0])
    p.setFont("Helvetica", 11); p.drawString(360, H - 78, ISSUER[1]); p.drawString(360, H - 94, ISSUER[2])
    p.setFont("Helvetica-Bold", 11); p.drawString(50, H - 140, "Bill to")
    p.setFont("Helvetica", 12)
    for k, line in enumerate([CLIENTS[c]["name"]] + ([CLIENTS[c]["contact"]] if c != "sam" else []) + [CLIENTS[c]["email"]]):
        p.drawString(50, H - 158 - k * 16, line)
    p.drawString(360, H - 140, f"Date: {d}"); p.drawString(360, H - 158, f"Due: {due}")
    y = H - 240
    p.setFont("Helvetica-Bold", 11); p.drawString(50, y, "Description"); p.drawRightString(540, y, "Amount")
    p.line(50, y - 6, 540, y - 6)
    p.setFont("Helvetica", 12)
    for desc, amt in items:
        y -= 24; p.drawString(50, y, desc); p.drawRightString(540, y, money(amt))
    total = sum(a for _, a in items)
    y -= 34; p.setFont("Helvetica-Bold", 13); p.drawString(330, y, "Total (USD)"); p.drawRightString(540, y, money(total))
    p.setFont("Helvetica", 11); p.drawString(50, 90, "Payment by bank transfer within 14 days. Thank you!")
    p.setFillColorRGB(0.36, 0.39, 0.45); p.setFont("Helvetica", 10); p.drawString(50, 60, "Sample made for the Quiet Proof demo. All names are fictional.")
    p.showPage(); p.save()

for num, c, d, due, items, fmt in INVOICES:
    name = f"invoice-{num}.{fmt}"
    (invoice_png if fmt == "png" else invoice_pdf)(num, c, d, due, items, os.path.join(ROOT, name))
    files.append({"file": name, "kind": "invoice"})

# ---------- confidential work screenshots (portfolio) ----------
def screenshot(name, draw_fn):
    W, H = 1400, 900
    img = Image.new("RGB", (W, H), "#fbf7f4")
    g = ImageDraw.Draw(img)
    words = []
    def text(s, x, y, size, color="#2e3a59", bold=False):
        f = font(size, bold)
        cx = x
        for part in s.split(" "):
            g.text((cx, y), part, font=f, fill=color)
            l, t, r, b = g.textbbox((cx, y), part, font=f)
            if part not in ("·", "—"):
                words.append({"text": part, "x": l, "y": t, "w": r - l, "h": b - t})
            cx = r + g.textlength(" ", font=f)
    draw_fn(g, text, W, H)
    img.save(os.path.join(ROOT, name), optimize=True)
    json.dump(words, open(os.path.join(ROOT, name.replace(".png", ".words.json")), "w"), separators=(",", ":"))
    files.append({"file": name, "kind": "work", "words": name.replace(".png", ".words.json")})

def bloom(g, text, W, H):
    g.rectangle([0, 0, W, 14], fill="#e86a92")
    for k, (dx, dy) in enumerate([(0, -46), (44, -14), (27, 37), (-27, 37), (-44, -14)]):
        g.ellipse([170 + dx - 38, 230 + dy - 24, 170 + dx + 38, 230 + dy + 24], fill="#f4a7bf" if k % 2 else "#e86a92")
    g.ellipse([150, 210, 190, 250], fill="#2e3a59")
    text("bloom", 100, 320, 64, bold=True)
    text("Bloom Studio — Brand refresh 2026", 340, 70, 44, bold=True)
    text("Brand guidelines · Page 3 of 12", 340, 130, 24, "#6b7280")
    text("Client: Maya Okafor, Bloom Studio LLC", 340, 210, 26)
    text("maya@bloomstudio.example · (555) 014-2290", 340, 255, 26)
    text("12 Example Lane, Sampletown", 340, 300, 26)
    text("Budget: $14,400 · Invoice INV-1050", 340, 345, 26)
    for k, (col, label) in enumerate([("#e86a92", "Primary #E86A92"), ("#2e3a59", "Secondary #2E3A59"), ("#f4a7bf", "Accent #F4A7BF")]):
        x = 340 + k * 330
        g.rounded_rectangle([x, 430, x + 290, 610], 18, fill=col)
        text(label, x, 630, 24)
    text("Typography: headings bold, body regular, generous spacing.", 340, 740, 24, "#6b7280")
    text("Fictional sample made for the Quiet Proof demo.", 340, 840, 20, "#5b6472")

def juniper(g, text, W, H):
    g.rectangle([0, 0, W, H], fill="#f3f1ea")
    g.rectangle([0, 0, W, 90], fill="#3f5b3a")
    text("Juniper Lane Co. — Packaging review", 40, 22, 36, "#ffffff", bold=True)
    for k, (col, label, price) in enumerate([("#c9a227", "Wild Honey", "$7.50"), ("#a14d3a", "Rhubarb Jam", "$6.90"), ("#556b2f", "Herb Salt", "$5.20"), ("#2f4858", "Night Tea", "$8.10")]):
        x = 60 + k * 330
        g.rounded_rectangle([x, 140, x + 280, 520], 24, fill="#ffffff", outline="#d6d1c4", width=3)
        g.rounded_rectangle([x + 40, 180, x + 240, 420], 16, fill=col)
        text(label, x + 50, 440, 26, bold=True)
        text(f"Shelf price {price}", x + 50, 476, 20, "#6b7280")
    text("Notes for Leo Brandt (hello@juniperlane.example):", 60, 580, 24, "#374151", bold=True)
    text("Labels go to print on 2026-08-20. Print run 12,000 units at Example Print Co.", 60, 625, 24, "#374151")
    text("Contract JL-2207 · Fee $1,800 · Call (555) 018-7731 with changes.", 60, 670, 24, "#374151")
    text("Fictional sample made for the Quiet Proof demo.", 60, 840, 20, "#5b6472")

screenshot("work-bloom-brand-guidelines.png", bloom)
screenshot("work-juniper-packaging.png", juniper)

# The facts printed on the pictures and PDFs, for sample mode (?mock=1): the simulated AI then "reads" what is printed.
truth = {
    "invoices": [{"kind": "invoice", "number": n, "issuer": ISSUER[0], "client": CLIENTS[c]["name"], "date": d, "dueDate": due,
                  "total": sum(a for _, a in items), "currency": "USD"} for n, c, d, due, items, _ in INVOICES],
    "statements": {},
}
oct_rows, bal = [], OPENING
for d, desc, amt in LINES:
    bal = round(bal + amt, 2)
    if d.startswith("2026-10"):
        oct_rows.append({"date": d, "description": desc, "amount": abs(amt), "direction": "credit" if amt > 0 else "debit"})
oct_open = round(bal - sum(r["amount"] if r["direction"] == "credit" else -r["amount"] for r in oct_rows), 2)
truth["statements"]["statement-2026-10.png"] = {"kind": "statement", "period": {"from": "2026-10-01", "to": "2026-10-31"}, "currency": "USD",
    "openingBalance": oct_open, "closingBalance": bal, "lines": oct_rows}
open(os.path.join(ROOT, "truth.js"), "w").write("// Generated by tools/make-demo-data.py: what the fictional demo files say (used only by sample mode).\nexport const DEMO = " + json.dumps(truth, indent=1) + ";\n")

manifest = {
    "about": "Fictional demo data for Quiet Proof: Ana Reyes, a freelance brand designer. Every name, company, domain, account and amount is made up.",
    "documents": [f for f in files if f["kind"] in ("statement", "invoice")],
    "work": [f for f in files if f["kind"] == "work"],
}
json.dump(manifest, open(os.path.join(ROOT, "manifest.json"), "w"), indent=1)
print(f"{len(files)} files in web/data/demo; closing balance {money(balance)}")
