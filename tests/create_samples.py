"""Generate fictional invoice files with Pillow and reportlab."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader

target = Path(__file__).resolve().parents[1] / "test-invoices"
target.mkdir(parents=True, exist_ok=True)
font_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"

def entries(vendor, number, date="2026-12-10", due="2027-01-09",
            total="120.00", vendor_label="Vendor", extras=()):
    return [
        f"{vendor_label}: {vendor}", f"Invoice number: {number}",
        f"Invoice date: {date}", f"Due date: {due}", "Currency: GBP",
        "", "Description   Qty   Unit Price   Amount",
        "Printer toner   2   35.00   70.00", "Paper packs   3   10.00   30.00",
        "", "Subtotal: 100.00", "VAT: 20.00", f"Invoice total: {total}", *extras
    ]

def pdf(name, lines):
    file = Canvas(str(target / name), pagesize=(595, 670), invariant=1)
    file.setFillColorRGB(.08, .22, .30)
    file.setFont("Helvetica-Bold", 26)
    file.drawString(45, 603, "SUPPLIER INVOICE")
    file.setFont("Helvetica", 14)
    for index, line in enumerate(lines):
        file.drawString(45, 540 - index * 25, line)
    file.save()

def scan(lines, faded=False):
    image = Image.new("RGB", (1100, 1160), "#f0ece3" if faded else "#ffffff")
    draw = ImageDraw.Draw(image)
    draw.text((85, 78), "SUPPLIER INVOICE", fill="#515151",
              font=ImageFont.truetype(font_path, 47))
    font = ImageFont.truetype(font_path, 30)
    for index, line in enumerate(lines):
        color = "#a9a298" if faded and index == 3 else "#555353" if faded else "#1e272e"
        draw.text((85, 205 + index * 57), line, fill=color, font=font)
    if faded:
        image = image.rotate(2.2, fillcolor="#e9e4d9").filter(ImageFilter.GaussianBlur(.75))
    return image

pdf("01-clean.pdf", entries("Northbridge Office Goods", "NOG-1042"))
scan(entries("Briar Stationery", "BS-8271")).save(target / "02-scan.png")
pdf("03-duplicate.pdf", entries("NORTHBRIDGE OFFICE GOODS", "NOG-1042", vendor_label="Supplier"))
pdf("04-mismatch.pdf", entries("Fenwick Supplies", "FS-4004", total="125.00"))
pdf("05-ambiguous.pdf", entries("Mill Lane Services", "MLS-19", "03/04/2026", "04/05/2026"))
faded = scan(entries("River Works", "RW-6674", due="unreadable", vendor_label="Issued by"), faded=True)
file = Canvas(str(target / "06-messy.pdf"), pagesize=(550, 580), invariant=1)
file.drawImage(ImageReader(faded), 0, 0, width=550, height=580)
file.save()
pdf("07-conflict.pdf", entries("Oak District Supplies", "ODS-118", extras=("Grand total: 125.00",)))

scan(entries("Crown Mill Paper", "CMP-410")).rotate(2, fillcolor="#ffffff").save(target / "08-rotated.png")
pdf("09-missing.pdf", [line for line in entries("Alder Office", "AO-313") if not line.startswith(("Invoice number:", "Due date:"))])
pages = Canvas(str(target / "10-multipage.pdf"), pagesize=(595, 670), invariant=1)
head = entries("Harbour Equipment", "HE-802")
for page_lines in [head[:8], ["Description   Qty   Unit Price   Amount", *head[8:12], "Discount: 5.00", "Invoice total: 115.00"]]:
    pages.setFont("Helvetica", 14)
    for index, line in enumerate(page_lines):
        pages.drawString(45, 580 - index * 25, line)
    pages.showPage()
pages.save()
