"""MUT-2797: two made-up toll-road invoices for the receipt bench, laid out like the Road 6 one: a header with the
document's own number and issue date, a billing period, and a messages section naming the previous invoice. Every
name, plate, address and number of the customer is invented.

    server/ocr/.venv/bin/python server/ocr/bench/road6/render.py
    server/ocr/.venv/bin/python server/ocr/bench/run.py --fixtures server/ocr/bench/road6 --no-real --label road6
"""

from __future__ import annotations

import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
FONT = "/System/Library/Fonts/Supplemental/Arial.ttf"
BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
WIDTH, HEIGHT, MARGIN = 1240, 1640, 80
HEBREW = re.compile(r"[֐-׿]")


def visual(text: str) -> str:
    """Logical Hebrew as drawn left to right (Pillow without raqm): words in reverse order, Hebrew words mirrored."""
    return " ".join(w[::-1] if HEBREW.search(w) else w for w in reversed(text.split(" ")))


def invoice(number: str, issued: str, period: str, trips: list[str], previous: str, paid_on: str) -> Image.Image:
    image = Image.new("RGB", (WIDTH, HEIGHT), "white")
    draw = ImageDraw.Draw(image)
    y = MARGIN

    def line(text: str, size: int = 32, bold: bool = False, gap: int = 22) -> None:
        nonlocal y
        font = ImageFont.truetype(BOLD if bold else FONT, size)
        shown = visual(text)
        draw.text((WIDTH - MARGIN - draw.textlength(shown, font=font), y), shown, font=font, fill="black")
        y += size + gap

    line("כביש 6 חוצה ישראל", 48, bold=True, gap=40)
    line("לכבוד: ישראל ישראלי")
    line("רחוב הדוגמה 12, עיר לדוגמה")
    line("מספר לקוח: 5550123")
    line("מספר רכב: 12-345-67", gap=44)
    line(f"חשבונית מס מספר {number}", 40, bold=True)
    line(f"תאריך הפקת החשבונית {issued}")
    line(f"תקופת החשבונית {period}", gap=44)
    line("פירוט נסיעות", bold=True)
    for trip in trips:
        line(trip, 28)
    y += 30
    line('סה"כ לפני מע"מ 28.36')
    line('מע"מ 18% 5.10')
    line('סה"כ לתשלום 33.46 ₪', 40, bold=True, gap=60)
    line("הודעות", 34, bold=True)
    line(f"חשבונית מס מספר {previous} שולמה בכרטיס אשראי", 28)
    line(f"המסתיים בספרות 0000 בתאריך {paid_on}", 28)
    return image


INVOICES = {
    "road6-current.png": ("2260-991720", "21/12/2026", "20/11/26-19/12/26", ["24/11/2026 מחלף א - מחלף ב 14.18", "07/12/2026 מחלף ב - מחלף א 14.18"], "2260392172", "20/11/2026"),
    "road6-previous.png": ("2260392172", "20/11/2026", "20/10/26-19/11/26", ["27/10/2026 מחלף א - מחלף ב 14.18", "09/11/2026 מחלף ב - מחלף א 14.18"], "2260118305", "21/10/2026"),
}

if __name__ == "__main__":
    for name, args in INVOICES.items():
        invoice(*args).save(HERE / name, optimize=True)
