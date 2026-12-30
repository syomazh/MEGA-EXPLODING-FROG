"""Draws the frog icon at every size the extension uses (needs Pillow).

    python icon-creation/make-frog-icons.py
"""
import math
from pathlib import Path
from PIL import Image, ImageDraw

IMAGES = Path(__file__).resolve().parent.parent / "Shared (Extension)" / "Resources" / "images"
BIG = 2048

SKY, RED, ORANGE, YELLOW = "#fff4d6", "#d93a1e", "#f78b1f", "#ffd23c"
GREEN, DARK, WHITE = "#4fae3a", "#17351a", "#ffffff"


def burst(draw, outer, inner, colour, points=14, turn=0.0):
    """A star with `points` spikes around the middle."""
    middle = BIG / 2
    corners = []
    for i in range(points * 2):
        radius = (outer if i % 2 == 0 else inner) * BIG
        angle = math.pi * i / points + turn
        corners.append((middle + radius * math.sin(angle), middle - radius * math.cos(angle)))
    draw.polygon(corners, fill=colour)


def oval(draw, x, y, rx, ry, colour):
    draw.ellipse([(x - rx) * BIG, (y - ry) * BIG, (x + rx) * BIG, (y + ry) * BIG], fill=colour)


def frog():
    icon = Image.new("RGB", (BIG, BIG), SKY)
    draw = ImageDraw.Draw(icon)
    burst(draw, 0.56, 0.40, RED)
    burst(draw, 0.50, 0.36, ORANGE, turn=0.12)
    burst(draw, 0.44, 0.33, YELLOW)
    edge = 0.018
    shapes = [(0.335, 0.36, 0.125, 0.125), (0.665, 0.36, 0.125, 0.125), (0.5, 0.56, 0.32, 0.235)]
    for x, y, rx, ry in shapes:
        oval(draw, x, y, rx + edge, ry + edge, DARK)
    for x, y, rx, ry in shapes:
        oval(draw, x, y, rx, ry, GREEN)
    for x in (0.335, 0.665):
        oval(draw, x, 0.355, 0.085, 0.085, WHITE)
        oval(draw, x, 0.365, 0.045, 0.045, DARK)
    draw.arc([0.31 * BIG, 0.42 * BIG, 0.69 * BIG, 0.70 * BIG], 20, 160, fill=DARK, width=int(0.028 * BIG))
    return icon


icon = frog()
files = [*IMAGES.glob("icon-*.png"), *IMAGES.glob("popup-*.png"), IMAGES / "large-w-background-1024.png"]
for file in files:
    size = int(file.stem.rsplit("-", 1)[1])
    icon.resize((size, size), Image.LANCZOS).save(file, optimize=True)
print(f"{len(files)} icons")
