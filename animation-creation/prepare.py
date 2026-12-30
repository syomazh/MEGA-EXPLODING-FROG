"""Turns the Wikimedia files listed in CREDITS.md into light, transparent WebPs.

    python animation-creation/prepare.py <folder with the originals> [name ...]

Needs ffmpeg, Firefox, Pillow, numpy and scipy. Results go to animation-creation/out,
which preview.html shows. The extension has its own copies, in images/frog.
"""
import glob, json, os, re, subprocess, sys, tempfile, time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
FIREFOX = 'C:/Program Files/Mozilla Firefox/firefox.exe'
SOURCE = sys.argv[1] if len(sys.argv) > 1 else '.'


def source(start):
    return sorted(f for f in glob.glob(os.path.join(glob.escape(SOURCE), '*')) if os.path.basename(f).startswith(start))[0]


def frames(start, size, vf='', before=()):
    """All frames of a video or GIF, as floats from 0 to 1."""
    w, h = size
    command = ['ffmpeg', '-v', 'error', *before, '-i', source(start), '-an', '-vf', f'{vf + "," if vf else ""}scale={w}:{h}:flags=area',
               '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']
    raw = subprocess.run(command, capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, h, w, 3).astype(np.float32) / 255


def ramp(x, low, high):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def picture(rgb, alpha=None):
    rgb = np.clip(rgb, 0, 1)
    if alpha is not None:
        rgb = np.dstack([rgb, np.clip(alpha, 0, 1)])
    return Image.fromarray((rgb * 255 + 0.5).astype(np.uint8))


def shrink(image, size):
    """Resizes with colour weighed by alpha, so what was cut away doesn't bleed back in."""
    return image.convert('RGBa').resize(size, Image.LANCZOS).convert('RGBA')


def spread(rgb, solid):
    """Gives every pixel the colour of the nearest solid one: no background left in soft edges."""
    index = nd.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    return rgb[tuple(index)]


def save(name, images, ms=None, quality=70, **about):
    path = os.path.join(OUT, name + '.webp')
    if ms:
        images[0].save(path, save_all=True, append_images=images[1:], duration=ms, loop=1, quality=quality, alpha_quality=80, method=4)
        about = {'frames': len(images), 'ms': ms * len(images), **about}
    else:
        images.save(path, quality=quality, alpha_quality=90, method=6)
        images = [images]
    return name, {'file': name + '.webp', 'width': images[0].width, 'height': images[0].height, **about, 'bytes': os.path.getsize(path)}


# --- The frog ---

def frog_walk():
    """Dark frog on yellow paper. One strip, a frame beside the other."""
    cut = []
    for f in frames('Phrynosequence', (930, 600)):
        f = np.dstack([nd.gaussian_filter(f[..., c], 1.4) for c in range(3)])  # evens out the GIF's dots
        green = f[..., 1]  # red skin is dark in green too, and the shadow on the paper isn't
        paper = nd.gaussian_filter(nd.percentile_filter(green[::10, ::10], 80, 25), 4)
        paper = nd.zoom(paper, 10, order=1)[:600, :930]
        part = green / paper
        alpha = 1 - ramp(part, 0.40, 0.60)
        # Right under the body the shadow is as dark as a toe is elsewhere, so be stricter there.
        body = nd.binary_opening(nd.binary_erosion(part < 0.36, iterations=2), iterations=18)
        middle = np.where(body.any(1))[0].mean()
        close = nd.binary_dilation(body, iterations=30) & (np.arange(600)[:, None] > middle)
        close = nd.gaussian_filter(close.astype(np.float32), 5)
        alpha = alpha * (1 - close) + (1 - ramp(part, 0.27, 0.40)) * close
        label, count = nd.label(alpha > 0.25)
        sizes = nd.sum_labels(np.ones_like(label), label, range(1, count + 1))
        near = nd.binary_dilation(label == 1 + np.argmax(sizes), iterations=6)
        keep = np.isin(label, [i for i in range(1, count + 1) if sizes[i - 1] > 40 and near[label == i].any()])
        alpha *= nd.gaussian_filter(nd.binary_dilation(keep, iterations=2).astype(np.float32), 1)
        alpha = np.where(nd.binary_fill_holes(alpha > 0.9) & (part < 0.4), 1, alpha)
        # Shiny spots on the skin look like paper, but they are small.
        gaps, count = nd.label(alpha < 0.95)
        small = [i for i in range(1, count + 1) if (gaps == i).sum() < 160]
        alpha = np.where(np.isin(gaps, small), 1, alpha)
        cut.append((spread(f, nd.binary_erosion(alpha > 0.95)), alpha))
    # Each GIF frame has its own palette, so bring them to the same colours.
    means = [np.average(c.reshape(-1, 3), axis=0, weights=a.ravel()) for c, a in cut]
    every = np.any([a > 0.05 for _, a in cut], axis=0)
    ys, xs = np.where(every.any(1))[0], np.where(every.any(0))[0]
    top, bottom, left, right = ys[0] - 6, ys[-1] + 7, xs[0] - 6, xs[-1] + 7
    w = 400
    h = round(w * (bottom - top) / (right - left))
    strip = Image.new('RGBA', (w * len(cut), h))
    for i, (c, a) in enumerate(cut):
        c = c * (np.mean(means, axis=0) / means[i])
        c = np.clip(c * 1.15, 0, 1)
        strip.paste(shrink(picture(c, a).crop((left, top, right, bottom)), (w, h)), (i * w, 0))
    return save('frog-walk', strip, quality=80, frames=len(cut), frameWidth=w, loopMs=150 * len(cut), stepPerFrame=0.105, faces='left')


# --- Explosions you can see through ---

def fireball():
    """Green screen. The fire is cut off by the top and bottom of the film, so it fades out there."""
    w, h = 480, 270
    f = frames('EXPLOSION', (w, h), "select='between(n,9,76)*not(mod(n,2))+eq(n,140)'")
    r, g, b = f[..., 0], f[..., 1], f[..., 2]
    screen = f[-1][-20:, :20].reshape(-1, 3).mean(0)
    f, r, g, b = f[:-1], r[:-1], g[:-1], b[:-1]
    extra = np.clip(g - np.maximum(r, b), 0, 1) / (screen[1] - max(screen[0], screen[2]))
    alpha = ramp(1 - extra, 0.06, 0.95)
    rgb = (f - (1 - alpha)[..., None] * screen) / np.maximum(alpha, 0.05)[..., None]
    rgb[..., 1] = np.minimum(rgb[..., 1], np.clip(rgb[..., 0], 0, 1) ** 2.2)  # dark fire is red, never olive
    rgb[..., 2] = np.minimum(rgb[..., 2], rgb[..., 1])
    y = np.arange(h)[:, None] / h
    alpha = alpha * ramp(y, 0, 0.14) * ramp(1 - y, 0, 0.10)
    alpha *= np.clip(np.arange(len(alpha))[::-1] / 6, 0, 1)[:, None, None]
    return save('boom-fireball', [picture(c, a) for c, a in zip(rgb, alpha)], 55, 62)


def supernova():
    """Light on black: how bright it is becomes how solid it is."""
    w, h = 480, 270
    f = frames('Supernova', (w, h), "select='not(mod(n,8))'", ('-ss', '6.6', '-t', '29'))
    n = len(f)
    # Quick through the flash and the white ball, slower once it unfolds
    at = np.concatenate([np.linspace(0, n * 0.06, 4, endpoint=False), np.linspace(n * 0.06, n * 0.38, 8, endpoint=False), np.linspace(n * 0.38, n - 1, 30)]).astype(int)
    f = f[at]
    light = f.max(-1)
    y, x = np.mgrid[0:h, 0:w]
    away = np.hypot((x / w - 0.5) / 0.5, (y / h - 0.5) / 0.5)
    round_ = np.hypot(x - w / 2, y - h / 2) / (h / 2)
    # The gas in full; the blue haze around it only near the middle, or its edge would show.
    haze = ramp(light, 0.16, 0.9) * (1 - ramp(round_, 0.45, 1.0))
    gas = ramp(0.5 * f.mean(-1) + 0.5 * light, 0.42, 0.66) * (1 - ramp(away, 0.80, 1.05))
    gas[:12] *= 1 - ramp(round_, 0.85, 1.15)  # the flash fills the picture, so make it round
    alpha = np.maximum(haze, gas)
    alpha *= np.clip(np.arange(len(f))[::-1] / 8, 0, 1)[:, None, None]
    rgb = f / np.maximum(light, 0.2)[..., None] * np.maximum(light, 0.45)[..., None]
    return save('boom-supernova', [picture(c, a) for c, a in zip(rgb, alpha)], 60, 62)


def mushroom():
    """The Trinity cloud without its sky: it is bright in red, and the sky is blue."""
    f = frames('Trinity', (500, 360))[38:122:2]
    out = []
    for i, c in enumerate(f):
        c = np.dstack([nd.gaussian_filter(c[..., k], 0.7) for k in range(3)])
        red = c[..., 0]
        sky = np.median(red[40:200, 20:90])
        alpha = ramp(red, sky + 0.16, sky + 0.42)
        alpha *= 1 - ramp(np.arange(360.0), 226, 240)[:, None]
        label, count = nd.label(alpha > 0.3)
        if not count:
            continue
        sizes = nd.sum_labels(np.ones_like(label), label, range(1, count + 1))
        main = nd.binary_fill_holes(label == 1 + np.argmax(sizes))
        soft = nd.gaussian_filter(nd.binary_dilation(main, iterations=3).astype(np.float32), 1.5)
        alpha = np.maximum(alpha * soft, nd.gaussian_filter(nd.binary_erosion(main, iterations=2).astype(np.float32), 1))
        # The stem is as dark as the sky behind it, so once the cloud lifts off, draw where it is.
        low = np.where(main.any(1))[0][-1]
        if low < 226 and i > 20:
            y, x = np.mgrid[0:360, 0:500]
            stem = (y > low - 24) & (y < 236) & (np.abs(x - 232) < 24 + 0.022 * np.maximum(y - 200, 0) ** 2)
            alpha = np.maximum(alpha, nd.gaussian_filter(stem.astype(np.float32), 5))
        out.append((np.where(alpha[..., None] > 0.6, c, spread(c, alpha > 0.6)), alpha))
    box = (80, 20, 400, 244)
    return save('boom-mushroom', [picture(c * 1.08, a).crop(box) for c, a in out], 60, 70)


# --- Explosions that fill a rectangle ---

def nuke_wide():
    f = frames('Trinity', (500, 360))[0:124:2]
    return save('nuke-wide', [picture(c[6:354, 8:492]) for c in f], 50, 50)


def nuke_tall():
    f = frames('Bomba', (145, 250))
    f = [np.dstack([nd.gaussian_filter(c[..., k], 0.6) for k in range(3)]) for c in f]
    return save('nuke-tall', [picture(c).resize((290, 500), Image.LANCZOS) for c in f], 110, 60)


def nuke_flash():
    """Goes all white first, so what is under it can be swapped then. The end of the film has holes in it."""
    f = frames('Hardtack1Juniper', (280, 186))
    white = [i for i, c in enumerate(f) if c.mean() > 0.97]
    f = f[white[0]:248]
    at = np.concatenate([np.arange(0, 40, 2), np.arange(40, len(f), 5)])
    f = [np.dstack([nd.gaussian_filter(f[i][..., k], 0.5) for k in range(3)]) for i in at]
    f = [np.ones_like(c) if c.mean() > 0.97 else c for c in f]  # dust on the film shows on white
    return save('nuke-flash', [picture(c).resize((560, 372), Image.LANCZOS) for c in f], 55, 50)


# --- Stills ---

def traced(start, size, outline, holes=(), crop=None, path=None):
    """Cuts a photo along an outline that was traced by hand, in the pixels of `size`."""
    image = Image.open(path or source(start)).convert('RGB').resize(size, Image.LANCZOS)
    if crop:
        image = image.crop(crop[0]).resize(crop[1], Image.LANCZOS)
    mask = Image.new('L', image.size)
    draw = ImageDraw.Draw(mask)
    draw.polygon(outline, fill=255)
    for hole in holes:
        draw.polygon(hole, fill=0)
    solid = np.asarray(mask) > 127
    alpha = nd.gaussian_filter(nd.binary_erosion(solid, iterations=3).astype(np.float32), 1.6)
    rgb = spread(np.asarray(image, np.float32) / 255, nd.binary_erosion(solid, iterations=4))
    cut = picture(rgb, alpha)
    return cut.crop(cut.getchannel('A').getbbox())


def fit(image, width):
    return shrink(image, (width, round(image.height * width / image.width)))


LITTLE_BOY = [
    (20, 318), (183, 316), (192, 321), (516, 321), (526, 330), (563, 402), (590, 397), (650, 378), (697, 362), (696, 350), (725, 333), (735, 357),
    (775, 346), (800, 338), (830, 331), (1000, 329), (1190, 330), (1338, 330), (1500, 329), (1735, 327), (1790, 332), (1840, 350), (1885, 385),
    (1920, 430), (1945, 490), (1960, 560), (1968, 620), (1964, 690), (1950, 750), (1925, 805), (1890, 848), (1850, 878), (1810, 893), (1760, 899),
    (1710, 897), (1600, 887), (1566, 878), (1550, 880), (1440, 878), (1360, 870), (1240, 848), (1160, 833), (1000, 820), (850, 806), (780, 796),
    (740, 778), (700, 756), (640, 725), (560, 693), (545, 700), (520, 736), (375, 752), (200, 787), (190, 790), (27, 772)]

SITTING_FROG = [
    (52, 165), (62, 125), (85, 106), (100, 92), (125, 86), (155, 92), (190, 110), (225, 114), (290, 103), (345, 95), (375, 73), (415, 62), (455, 66),
    (485, 75), (540, 80), (610, 90), (680, 104), (705, 110), (703, 80), (720, 64), (765, 58), (795, 68), (825, 105), (865, 165), (880, 110), (900, 65),
    (935, 40), (985, 33), (1025, 45), (1050, 80), (1048, 125), (1032, 160), (1030, 215), (1028, 268), (1042, 290), (1075, 262), (1085, 215), (1110, 190),
    (1115, 158), (1145, 142), (1185, 148), (1212, 165), (1225, 150), (1270, 95), (1330, 40), (1350, 60), (1350, 185), (1300, 225), (1318, 265), (1308, 305),
    (1280, 338), (1240, 345), (1245, 365), (1290, 405), (1300, 440), (1285, 478), (1250, 492), (1218, 480), (1205, 440), (1190, 385), (1175, 365), (1130, 410),
    (1130, 430), (1118, 465), (1090, 476), (1062, 462), (1055, 480), (1075, 490), (1078, 600), (1065, 690), (1035, 750), (980, 785), (910, 803), (830, 798),
    (760, 793), (700, 848), (740, 865), (850, 930), (920, 985), (958, 1025), (960, 1065), (935, 1100), (885, 1120), (830, 1118), (740, 1085), (640, 1040),
    (560, 1000), (490, 968), (400, 965), (340, 955), (330, 940), (230, 962), (100, 985), (90, 870), (170, 850), (222, 838), (240, 812), (275, 803),
    (292, 812), (300, 808), (290, 750), (295, 725), (268, 700), (256, 660), (262, 625), (290, 605), (300, 570), (315, 510), (330, 470), (328, 440),
    (312, 400), (305, 368), (270, 360), (230, 350), (150, 350), (95, 348), (70, 335), (68, 310), (88, 270), (92, 240), (70, 222), (55, 195)]
BEHIND_THE_LEG = [(430, 488), (520, 505), (600, 545), (650, 585), (680, 612), (600, 612), (480, 597), (412, 600), (425, 540)]


ON_A_BOUGH = [
    (212, 580), (215, 530), (235, 490), (275, 455), (310, 430), (335, 405), (345, 375), (336, 340), (342, 300), (360, 265), (395, 240), (430, 232), (465,
    220), (500, 222), (535, 245), (560, 262), (600, 258), (650, 270), (700, 275), (750, 268), (800, 265), (850, 255), (890, 225), (940, 200), (990, 195),
    (1040, 205), (1090, 228), (1150, 243), (1255, 250), (1285, 280), (1310, 320), (1325, 360), (1345, 395), (1355, 440), (1360, 468), (1385, 462), (1408,
    440), (1392, 410), (1390, 375), (1402, 350), (1440, 333), (1500, 345), (1550, 375), (1610, 420), (1650, 460), (1685, 520), (1710, 580), (1735, 640),
    (1765, 700), (1770, 740), (1765, 760), (1790, 790), (1803, 830), (1805, 880), (1812, 930), (1830, 980), (1838, 1050), (1832, 1062), (1835, 1130),
    (1842, 1220), (1840, 1255), (1822, 1263), (1800, 1235), (1785, 1180), (1768, 1110), (1752, 1072), (1735, 1045), (1715, 1052), (1700, 1030), (1690,
    980), (1665, 920), (1640, 870), (1618, 858), (1603, 885), (1600, 930), (1590, 980), (1580, 1040), (1580, 1070), (1600, 1120), (1640, 1180), (1648,
    1205), (1630, 1215), (1595, 1200), (1555, 1160), (1530, 1110), (1510, 1070), (1497, 1060), (1495, 1110), (1485, 1180), (1480, 1260), (1465, 1275),
    (1447, 1265), (1440, 1180), (1435, 1100), (1432, 1030), (1430, 975), (1400, 982), (1340, 990), (1300, 985), (1288, 965), (1300, 942), (1350, 932),
    (1395, 930), (1370, 915), (1310, 865), (1250, 845), (1190, 838), (1130, 865), (1070, 890), (1000, 903), (920, 900), (860, 885), (790, 860), (740,
    850), (690, 862), (640, 870), (625, 885), (650, 925), (690, 970), (740, 1020), (772, 1050), (770, 1072), (745, 1076), (700, 1050), (640, 1000), (600,
    960), (600, 1000), (620, 1050), (627, 1090), (612, 1108), (590, 1095), (570, 1055), (545, 1000), (515, 950), (480, 915), (445, 880), (430, 850), (415,
    810), (395, 780), (385, 740), (370, 745), (345, 790), (325, 797), (315, 780), (320, 750), (290, 750), (250, 780), (210, 820), (170, 865), (145, 895),
    (125, 895), (122, 870), (140, 835), (180, 780), (230, 735), (290, 705), (340, 693), (300, 670), (250, 640), (220, 610)]


def frog_sign():
    """Its toes hung over the bough, so here they hang over the edge of the time-left sign."""
    cut = traced('', (2000, 1500), ON_A_BOUGH, path=os.path.join(HERE, 'originals', 'frog-on-bough.jpg'))
    return save('frog-sign', ImageEnhance.Color(fit(cut, 200)).enhance(1.25), quality=85, faces='left')


def bomb_little_boy():
    return save('bomb-little-boy', fit(traced('Little_Boy', (2000, 1322), LITTLE_BOY), 400), quality=80, faces='right')


def frog_sitting():
    cut = traced('Red-eyed', (1200, 857), SITTING_FROG, [BEHIND_THE_LEG], ((340, 180, 1020, 760), (1360, 1160)))
    return save('frog-sitting', fit(cut, 480), quality=80, faces='left')


def bomb_round():
    """The spark is a picture of its own, the same size, so it can flicker."""
    whole = np.asarray(Image.open(source('Bomb-png-46599(1)')).convert('RGBA'), np.float32) / 255
    y, x = np.mgrid[0:whole.shape[0], 0:whole.shape[1]]
    spark = (x > 0.70 * whole.shape[1]) & (y < 0.37 * whole.shape[0]) & (whole[..., 0] > 0.74)
    spark = nd.binary_closing(spark, iterations=2)
    for name, part in (('bomb-round', ~spark), ('bomb-round-spark', spark)):
        result = save(name, fit(picture(whole[..., :3], whole[..., 3] * part), 240), quality=85, **({'spark': 'bomb-round-spark.webp', 'sparkAt': [0.856, 0.18]} if part[0, 0] else {}))
        if part[0, 0]:
            bomb = result
    return bomb


def bomb_tnt():
    """A block on white, or already on nothing. Its own white is inside, so only what reaches the edge goes."""
    whole = np.asarray(Image.open(os.path.join(HERE, 'originals', 'minecraft-tnt.png')).convert('RGBA'), np.float32) / 255
    blank = (whole[..., 3] < 0.5) | (whole[..., :3].min(-1) > 0.93)
    label, _ = nd.label(np.pad(blank, 1, constant_values=True))
    solid = (label != label[0, 0])[1:-1, 1:-1]
    alpha = nd.gaussian_filter(nd.binary_erosion(solid).astype(np.float32), 0.7)
    cut = picture(spread(whole[..., :3], nd.binary_erosion(solid, iterations=2)), alpha)
    return save('bomb-tnt', fit(cut.crop(cut.getchannel('A').getbbox()), 200), quality=88)


def bomb_cutaway():
    """The diagram without its labels. Firefox draws it, on white and on black, and the difference is how clear it is."""
    svg = open(source('Gun-type'), encoding='utf-8').read()
    svg = re.sub(r'<text.*?</text>', '', svg, flags=re.S)
    svg = re.sub(r'<path[^>]*id="(?:path2498|path3270|path3272|path3274)"[^>]*/>', '', svg)
    svg = svg.replace('width="670" height="440"', 'width="1340" height="880" viewBox="0 0 670 440"', 1)
    shots = []
    with tempfile.TemporaryDirectory() as folder:
        for ground in ('#fff', '#000'):
            page, shot = os.path.join(folder, 'page.html'), os.path.join(folder, ground[1:] + '.png')
            with open(page, 'w', encoding='utf-8') as f:
                f.write(f'<body style="margin:0;background:{ground}">{svg[svg.index("<svg"):]}')
            subprocess.run([FIREFOX, '--headless', '--no-remote', '--profile', folder, '--window-size=1340,880', '--screenshot', shot, 'file:///' + page.replace(os.sep, '/')], capture_output=True, timeout=40, check=True)
            shots.append(np.asarray(Image.open(shot).convert('RGB'), np.float32) / 255)
    alpha = 1 - (shots[0] - shots[1]).mean(-1)
    cut = picture(shots[1] / np.maximum(alpha, 0.02)[..., None], alpha)
    return save('bomb-cutaway', fit(cut.crop(cut.getchannel('A').point(lambda a: 255 * (a > 40)).getbbox()), 400), quality=85, faces='right')


def frog_croak():
    path = os.path.join(OUT, 'frog-croak.ogg')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', '12.15', '-t', '1.4', '-i', source('Frog_sound'), '-vn', '-ac', '1',
                    '-af', 'highpass=f=150,afade=t=in:d=0.03,afade=t=out:st=1.25:d=0.15,loudnorm=I=-18', '-ar', '48000', '-c:a', 'libopus', '-b:a', '40k', path], check=True)
    return 'frog-croak', {'file': 'frog-croak.ogg', 'ms': 1400, 'bytes': os.path.getsize(path)}


JOBS = {f.__name__: f for f in (frog_walk, fireball, supernova, mushroom, nuke_wide, nuke_tall, nuke_flash,
                              bomb_round, bomb_little_boy, bomb_cutaway, bomb_tnt, frog_sitting, frog_sign, frog_croak)}


def run(name):
    began = time.time()
    return *JOBS[name](), time.time() - began


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    wanted = sys.argv[2:] or list(JOBS)
    index = os.path.join(OUT, 'animations.json')
    known = json.load(open(index)) if os.path.exists(index) else {}
    with ProcessPoolExecutor(5) as pool:
        for name, about, took in pool.map(run, wanted):
            known[name] = about
            print(f'{name:16} {about["bytes"] / 1024:7.0f} KB  {about.get("width", "")}x{about.get("height", "")}  {about.get("frames", 1)} frames  {took:.0f} s')
    json.dump(known, open(index, 'w'), indent=2)
