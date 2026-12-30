"""Makes the icon, the laser-eyed frog and the cover from Wikimedia photos.

    python icon-creation/make-frog-icons.py <folder with the originals>

The originals are in animation-creation/CREDITS.md: the red-eyed frog, Little
Boy and the Trinity test. Needs ffmpeg, Pillow, numpy and scipy.
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "animation-creation"))
import prepare as p  # its SOURCE is the same argument

IMAGES = ROOT / "Shared (Extension)" / "Resources" / "images"
PHOTO = Image.open(p.source("Red-eyed")).convert("RGB").crop((340, 180, 1020, 760)).resize((1360, 1160), Image.LANCZOS)
RGB = np.asarray(PHOTO, np.float32) / 255
SIZE = PHOTO.size
EYES = [(431, 147), (76, 168)]

# Traced by hand, in the pixels of PHOTO
ARM = [(330, 440), (430, 470), (425, 540), (412, 600), (390, 650), (470, 640), (530, 660), (585, 705), (603, 735), (590, 775), (530, 775), (495, 735), (505, 790), (545, 880),
       (530, 920), (480, 937), (435, 905), (440, 830), (425, 785), (400, 780), (340, 800), (330, 812), (300, 808), (290, 750), (295, 725), (268, 700), (256, 660), (262, 625),
       (290, 605), (300, 570), (315, 510), (330, 470)]
LEG = [(703, 80), (720, 64), (765, 58), (795, 68), (825, 105), (865, 165), (960, 310), (1010, 380), (1050, 460), (1050, 490), (1030, 540), (965, 598), (940, 640), (890, 664),
       (862, 640), (870, 590), (855, 560), (850, 490), (882, 440), (870, 380), (820, 290), (760, 200), (715, 130)]
BRANCH = [(0, 890), (222, 840), (340, 800), (440, 790), (530, 770), (600, 735), (760, 600), (860, 530), (1050, 480), (1360, 60), (1360, 230), (1130, 430), (1050, 520), (860, 690),
          (700, 850), (560, 900), (330, 940), (0, 1000)]
# What the bomb leaves hanging in the air: the foot at the back, and a toe behind the branch
LOOSE = [[(1052, 120), (1360, -10), (1360, 500), (1062, 482), (1050, 455), (1012, 372), (1026, 300), (1034, 210)], [(180, 790), (306, 790), (306, 860), (180, 860)]]


# --- Cutting out ---

def area(*outlines):
    mask = Image.new("L", SIZE)
    for outline in outlines:
        ImageDraw.Draw(mask).polygon(outline, fill=255)
    return np.asarray(mask) > 127


def cut(mask, band=9):
    """Cuts the photo along a mask, letting the colours on either side decide where exactly the edge is."""
    mask = nd.gaussian_filter(mask.astype(np.float32), 3) > 0.5
    inside, outside = nd.binary_erosion(mask, iterations=band), ~nd.binary_dilation(mask, iterations=band)

    def nearby(where):
        weight = nd.gaussian_filter(where.astype(np.float32), 14) + 1e-6
        return np.dstack([nd.gaussian_filter(RGB[..., c] * where, 14) / weight for c in range(3)])
    back = nearby(outside)
    apart = nearby(inside) - back
    square = (apart ** 2).sum(-1)
    alpha = np.clip(((RGB - back) * apart).sum(-1) / np.maximum(square, 1e-4), 0, 1)
    alpha = nd.gaussian_filter(np.clip((alpha - 0.25) / 0.5, 0, 1), 1.0)
    traced = nd.gaussian_filter(nd.binary_erosion(mask, iterations=2).astype(np.float32), 1.5)
    near = nd.gaussian_filter(nd.binary_dilation(mask, iterations=4).astype(np.float32), 1.5)
    sure = np.clip((np.sqrt(square) - 0.18) / 0.2, 0, 1)  # where both sides look alike, keep to the line
    alpha = np.where(outside, 0, np.minimum(alpha * sure * near + traced * (1 - sure), near))
    alpha = np.where(nd.binary_erosion(mask, iterations=6), 1, alpha)
    colour = p.spread(RGB, nd.binary_erosion(alpha > 0.97, iterations=2))
    return brighten(p.picture(np.where((alpha > 0.985)[..., None], RGB, colour), alpha))


def brighten(image):
    result = image.convert("RGB")
    for change, amount in ((ImageEnhance.Color, 1.18), (ImageEnhance.Brightness, 1.12), (ImageEnhance.Contrast, 1.06)):
        result = change(result).enhance(amount)
    result.putalpha(image.getchannel("A"))
    return result


def lay(base, image, at=(0, 0)):
    layer = Image.new("RGBA", base.size)
    layer.paste(image, at)
    base.alpha_composite(layer)


def trim(image):
    return image.crop(image.getchannel("A").point(lambda a: 255 * (a > 12)).getbbox())


# --- The icon: riding Little Boy ---

def rider():
    size, at = (2100, 2000), (330, 120)
    whole = area(p.SITTING_FROG) & ~area(p.BEHIND_THE_LEG)
    arm, leg = area(ARM), area(LEG)
    body = cut(whole & ~(area(BRANCH) & ~arm & ~leg))
    keep = nd.gaussian_filter((~area(*LOOSE)).astype(np.float32), 2)
    body.putalpha(Image.fromarray((np.asarray(body.getchannel("A")) * keep).astype(np.uint8)))

    bomb = p.traced("Little_Boy", (2000, 1322), p.LITTLE_BOY).transpose(Image.FLIP_LEFT_RIGHT)
    bomb = bomb.resize((1500, round(bomb.height * 1500 / bomb.width)), Image.LANCZOS)
    bomb = ImageEnhance.Brightness(bomb).enhance(1.25).rotate(33, expand=True, resample=Image.BICUBIC)

    icon = Image.new("RGBA", size)
    lay(icon, body, at)
    lay(icon, bomb, (at[0] + 640 - bomb.width // 2, at[1] + 880 - bomb.height // 2))
    for limb in (cut(arm, 6), cut(leg, 6)):  # over the bomb, with a shadow on it
        shade = Image.new("L", size)
        shade.paste(limb.getchannel("A"), (at[0] + 12, at[1] + 20))
        shade = np.asarray(shade.filter(ImageFilter.GaussianBlur(14)), np.float32) * 0.8
        dark = Image.new("RGBA", size)
        dark.putalpha(Image.fromarray(np.minimum(shade, np.asarray(icon.getchannel("A"))).astype(np.uint8)))
        icon.alpha_composite(dark)
        lay(icon, limb, at)
    icon = trim(icon)
    side = round(max(icon.size) * 1.06)
    square = Image.new("RGBA", (side, side))
    square.paste(icon, ((side - icon.width) // 2, (side - icon.height) // 2))
    return square


def icon_at(icon, size):
    # Very small, the whole of it is a smudge, so come closer.
    if size <= 20:
        side = icon.width
        icon = icon.crop((round(0.03 * side), round(-0.02 * side), round(0.66 * side), round(0.61 * side)))
    small = icon.resize((size, size), Image.LANCZOS)
    if size <= 48:
        sharp = small.convert("RGB").filter(ImageFilter.UnsharpMask(0.6, 80, 0)).convert("RGBA")
        sharp.putalpha(small.getchannel("A"))
        return sharp
    return small


# --- Laser eyes ---

def grid(size):
    y, x = np.mgrid[0:size[1], 0:size[0]].astype(np.float32)
    return x, y


def mix(under, over, amount):
    return under * (1 - amount[..., None]) + np.array(over, np.float32) * amount[..., None]


def flare(size, at, big, streak):
    x, y = grid(size)
    x, y = (x - at[0]) / big, (y - at[1]) / big
    away = np.hypot(x, y)
    colour, alpha = np.zeros((*away.shape, 3), np.float32), np.zeros_like(away)
    for radius, fall, light, strong in ((3.0, 2.6, (1, 0, 0.03), 0.7), (1.35, 1.5, (1, 0.1, 0.06), 0.95), (0.72, 1.0, (1, 0.75, 0.6), 1), (0.42, 0.7, (1, 1, 0.97), 1)):
        part = strong * np.clip(1 - away / radius, 0, 1) ** fall
        colour, alpha = mix(colour, light, part), alpha + (1 - alpha) * part
    light = p.picture(colour / np.maximum(alpha, 1e-4)[..., None], alpha)
    for turn, long, thin, strong in ((-0.10, 5.2, 0.10, 0.95 * streak), (0.62, 2.0, 0.055, 0.6), (-0.85, 2.0, 0.055, 0.6), (1.47, 2.4, 0.06, 0.6)):
        q, r = x * np.cos(turn) + y * np.sin(turn), y * np.cos(turn) - x * np.sin(turn)
        ray = np.clip(1 - np.abs(q) / long, 0, 1) ** 2 * np.exp(-(r / (thin * (1 - np.abs(q) / long * 0.75).clip(0.1))) ** 2) * strong
        light.alpha_composite(p.picture(mix(np.full((*ray.shape, 3), (1, 0.25, 0.2), np.float32), (1, 0.95, 0.9), ray), ray))
    return light


def laser_frog():
    """
    The frog with its face lit, the glow of its eyes, and where they are.
    laser-frog.js draws the beams between the two, so they can leave the picture.
    """
    size, at = (2300, 1700), (840, 200)
    near, far = ((at[0] + x, at[1] + y) for x, y in EYES)
    frog = Image.new("RGBA", size)
    frog.paste(cut(area(p.SITTING_FROG) & ~area(p.BEHIND_THE_LEG)), at)
    # The light falls on its face
    x, y = grid(size)
    lit = sum(np.exp(-(np.hypot(x - e[0], y - e[1]) / 150) ** 1.4) for e in (near, far)).clip(0, 1)[..., None]
    look = np.asarray(frog, np.float32) / 255
    skin = look[..., :3] * (0.9 + 0.1 * lit) * (1 - 0.45 * lit)
    frog = p.picture(skin + np.array([1, 0.12, 0.08]) * (0.25 + look[..., :3]) * lit * 0.6, look[..., 3])

    glow = flare(size, far, 62, 0.5)
    glow.alpha_composite(flare(size, near, 88, 0.8))
    left, top, right, bottom = Image.alpha_composite(frog, glow).getchannel("A").point(lambda a: 255 * (a > 2)).getbbox()
    scale = 800 / (right - left)
    small = [layer.crop((left, top, right, bottom)).resize((800, round((bottom - top) * scale)), Image.LANCZOS) for layer in (frog, glow)]
    return *small, [(round((x - left) * scale), round((y - top) * scale)) for x, y in (near, far)]


# --- The cover ---

def cover(icon):
    """For the README and wherever a wide picture is wanted."""
    w, h = 1280, 640
    film = p.frames("Trinity", (1280, 922))[66][130:770]
    back = Image.fromarray((np.clip(film, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))
    shade = 1 - 0.62 * (1 - p.ramp(np.arange(w, dtype=np.float32) / w, 0.05, 0.75))
    back = Image.fromarray((np.asarray(back) * shade[None, :, None]).astype(np.uint8)).convert("RGBA")
    frog = icon.resize((610, 610), Image.LANCZOS)
    dark = Image.new("RGBA", (w, h))
    under = Image.new("L", (w, h))
    under.paste(frog.getchannel("A"), (650, 34))
    dark.putalpha(under.filter(ImageFilter.GaussianBlur(24)).point(lambda a: int(a * 0.65)))
    back.alpha_composite(dark)
    lay(back, frog, (640, 12))
    draw = ImageDraw.Draw(back)
    draw.text((64, 190), "MEGA\nEXPLODING\nFROG", font=ImageFont.truetype("georgia.ttf", 84), fill="white", spacing=6)
    draw.line([(66, 520), (560, 520)], fill=(255, 255, 255, 150), width=2)
    draw.text((66, 536), "Hides distractions on websites", font=ImageFont.truetype("arial.ttf", 28), fill="white")
    return back.convert("RGB")


if __name__ == "__main__":
    icon = rider()
    files = [*IMAGES.glob("icon-*.png"), *IMAGES.glob("popup-*.png")]
    for file in files:
        icon_at(icon, int(file.stem.rsplit("-", 1)[1])).save(file, optimize=True)
    ground = Image.new("RGBA", (1024, 1024), "#f8f9fa")
    lay(ground, icon.resize((900, 900), Image.LANCZOS), (62, 62))
    ground.convert("RGB").save(IMAGES / "large-w-background-1024.png", optimize=True)
    laser, glow, eyes = laser_frog()
    laser.save(IMAGES / "frog" / "frog-laser.webp", quality=82, alpha_quality=90, method=6)
    glow.save(IMAGES / "frog" / "frog-laser-eyes.webp", quality=82, alpha_quality=95, method=6)
    cover(icon).save(ROOT / "docs" / "cover.jpg", quality=88)
    print(f"{len(files) + 1} icons and the cover. For laser-frog.js: {laser.size}, eyes at {eyes}")
