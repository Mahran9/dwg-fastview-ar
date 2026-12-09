"""Independent checks of the generated CAD Studio plot proof."""
from pathlib import Path
import json
import math
import re
import unicodedata

import pdfplumber
from pypdfium2 import PdfDocument
from pypdf import PdfReader


def words(text):
    normalized = unicodedata.normalize("NFKC", text)
    stripped = "".join(char for char in normalized if unicodedata.category(char) not in {"Mn", "Cf"})
    return " ".join(stripped.split())


path = Path(__file__).resolve().parents[1] / "output/pdf/arabic-cad-plot-proof.pdf"
reader = PdfReader(path)
assert len(reader.pages) == 1, "The proof must fit on one sheet"
page = reader.pages[0]
width = float(page.mediabox.width) * 25.4 / 72
height = float(page.mediabox.height) * 25.4 / 72
assert abs(width - 210) < 0.35 and abs(height - 297) < 0.35, (width, height)

fonts = []
for reference in page["/Resources"]["/Font"].values():
    font = reference.get_object()
    fonts.append(str(font["/BaseFont"]))
    assert re.match(r"^/[A-Z]{6}\+", fonts[-1]), "Expected a font subset"
    assert font.get("/ToUnicode") is not None, "Missing Unicode map"
    descendant = font["/DescendantFonts"][0].get_object()
    descriptor = descendant["/FontDescriptor"].get_object()
    assert any(key in descriptor for key in ("/FontFile", "/FontFile2", "/FontFile3")), "Font not embedded"
assert fonts

text = words(page.extract_text())
for sample in ("مقطع عربي", "CAD-42", "1:50", "100 mm", "2026"):
    assert sample in text, (sample, text)
# Extra spaces inside heavily shaped clusters vary between PDF text extractors.
assert "مسافةالتحقق" in re.sub(r"\s+", "", text)

with pdfplumber.open(path) as pdf:
    plotted = pdf.pages[0]
    assert not plotted.images, "The proof must remain vector/text, with no image blocks"
    lines = [
        line for line in plotted.lines
        if isinstance(line.get("stroking_color"), tuple)
        and len(line["stroking_color"]) == 3
        and all(abs(actual - expected) < 0.01 for actual, expected in zip(line["stroking_color"], (0.8, 32 / 255, 80 / 255)))
    ]
    assert len(lines) == 1, "Expected one dedicated reference stroke"
    a, b = lines[0]["pts"]
    length = math.dist(a, b) * 25.4 / 72
    assert abs(length - 100) <= 0.2, length

preview = PdfDocument(path)
text_page = preview[0].get_textpage()
search = {phrase: text_page.search(phrase).get_next() is not None for phrase in ("مقطع عربي", "CAD-42", "100 mm")}
assert search["CAD-42"] and search["100 mm"]

print(json.dumps({
    "pages": 1,
    "paperMm": [round(width, 4), round(height, 4)],
    "vectorReferenceMm": round(length, 4),
    "referenceErrorMm": round(length - 100, 4),
    "embeddedFontSubsetsWithToUnicode": fonts,
    "normalizedArabicAndLatinWords": "passed",
    "pdfiumDirectSearch": search,
    "rasterImages": 0,
}, ensure_ascii=False, indent=2))
