"""Creates sample files in samples/ to try the "import from any file" feature.
Run: python scripts/make-samples.py   (needs: pip install python-docx python-pptx openpyxl pillow reportlab)
"""
import csv
import os

from docx import Document
from openpyxl import Workbook
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from pptx import Presentation
from pptx.oxml.ns import qn
from pptx.util import Pt
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas as pdfcanvas

OUT = os.path.join(os.path.dirname(__file__), "..", "samples")
os.makedirs(OUT, exist_ok=True)

# ---------- Word: auto-numbered questions + a question table ----------
doc = Document()
doc.add_heading("History Quiz", 1)
doc.add_paragraph("Choose the correct option.")
items = [
    ("Who was the first President of India?", ["Jawaharlal Nehru", "Dr. Rajendra Prasad", "Sardar Patel", "B. R. Ambedkar"], "B"),
    ("In which year did India gain independence?", ["1945", "1947", "1950", "1952"], "B"),
    ("The Taj Mahal is located in", ["Delhi", "Jaipur", "Agra", "Lucknow"], "C"),
]
for q, opts, ans in items:
    doc.add_paragraph(q, style="List Number")  # Word auto-numbering (no "1." typed)
    for letter, o in zip("abcd", opts):
        doc.add_paragraph(f"{letter}) {o}")
    doc.add_paragraph(f"Answer: {ans}")
doc.add_paragraph("More questions:")
table = doc.add_table(rows=1, cols=6)
for cell, h in zip(table.rows[0].cells, ["Question", "A", "B", "C", "D", "Answer"]):
    cell.text = h
for row in [["Who wrote the national anthem of India?", "Tagore", "Bankim Chandra", "Iqbal", "Naidu", "A"],
            ["The Dandi March was led by", "Nehru", "Gandhi", "Bose", "Tilak", "B"]]:
    cells = table.add_row().cells
    for cell, v in zip(cells, row):
        cell.text = v
doc.save(os.path.join(OUT, "sample-word.docx"))

# ---------- PowerPoint: one question per slide, auto-numbered options on one slide ----------
prs = Presentation()
slides = [
    ("1. What is the boiling point of water at sea level?", ["A. 90°C", "B. 100°C", "C. 110°C", "D. 120°C"], "Answer: B"),
    ("2. Which organ pumps blood around the body?", ["Lungs", "Heart", "Liver", "Kidney"], "Answer: Heart"),
    ("3. Which is the largest planet?", ["(a) Earth", "(b) Saturn", "(c) Jupiter", "(d) Mars"], "Ans: (c)"),
]
for i, (title, opts, ans) in enumerate(slides):
    s = prs.slides.add_slide(prs.slide_layouts[1])
    s.shapes.title.text = title
    tf = s.placeholders[1].text_frame
    for j, o in enumerate(opts + [ans]):
        p = tf.paragraphs[0] if j == 0 else tf.add_paragraph()
        p.text = o
        p.font.size = Pt(24)
        if i == 1 and j < len(opts):  # PowerPoint auto-numbering A. B. C. D.
            pPr = p._p.get_or_add_pPr()
            for child in list(pPr):
                pPr.remove(child)
            auto = pPr.makeelement(qn("a:buAutoNum"), {"type": "alphaUcPeriod"})
            pPr.append(auto)
prs.save(os.path.join(OUT, "sample-slides.pptx"))

# ---------- Excel and CSV ----------
rows = [
    ["S.No", "Question", "Option A", "Option B", "Option C", "Option D", "Correct Answer", "Explanation"],
    [1, "Square root of 144?", "10", "12", "14", "16", "B", "12 x 12 = 144"],
    [2, "Which are prime numbers?", "2", "4", "5", "9", "A, C", ""],
    [3, "Value of pi (2 decimals)?", "3.12", "3.14", "3.16", "3.18", "3.14", ""],
]
wb = Workbook()
ws = wb.active
for r in rows:
    ws.append(r)
wb.save(os.path.join(OUT, "sample-sheet.xlsx"))
with open(os.path.join(OUT, "sample-questions.csv"), "w", newline="", encoding="utf-8") as f:
    csv.writer(f).writerows(rows)

# ---------- "Photo" of a printed page (for OCR) + scanned PDF ----------
lines = [
    "Geography Test",
    "",
    "1. Which is the longest river in India?",
    "(a) Yamuna   (b) Ganga   (c) Godavari   (d) Narmada",
    "",
    "2. Mount Everest is located in",
    "A. India",
    "B. China",
    "C. Nepal",
    "D. Bhutan",
    "",
    "3. Which ocean is the largest?",
    "(a) Atlantic   (b) Indian   (c) Pacific   (d) Arctic",
    "",
    "Answer Key: 1-b  2-C  3-c",
]
font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 34)
bold = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 40)
img = Image.new("RGB", (1400, 1050), (247, 245, 238))
d = ImageDraw.Draw(img)
y = 60
for ln in lines:
    d.text((80, y), ln, fill=(25, 25, 30), font=bold if ln == "Geography Test" else font)
    y += 58 if ln else 26
page = img.copy()
photo = img.rotate(1.2, expand=True, fillcolor=(200, 195, 185)).filter(ImageFilter.GaussianBlur(0.6))
photo.save(os.path.join(OUT, "sample-photo.jpg"), quality=80)

pdf_path = os.path.join(OUT, "sample-scanned.pdf")
c = pdfcanvas.Canvas(pdf_path, pagesize=A4)
w, h = A4
page_path = os.path.join(OUT, "_page.png")
page.save(page_path)
c.drawImage(page_path, 30, h - 30 - (w - 60) * 1050 / 1400, width=w - 60, height=(w - 60) * 1050 / 1400)
c.showPage()
c.save()
os.remove(page_path)
print("samples written to", os.path.abspath(OUT))
