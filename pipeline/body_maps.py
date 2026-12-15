"""Stage 2. Evaluate lacquer boundaries, premultiplied plate ink and seams in mm."""

from pathlib import Path
import json
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import bodywork as bw

root = Path(__file__).resolve().parents[1]
D = root / 'pipeline/dist' / bw.MODULE


def save(name, v):
    Image.fromarray(np.clip(v * 255 + 0.5, 0, 255).astype('uint8')).save(D / (name + '.png'))


def form(name):
    """Rasterize actual subdivided triangles, independent of smart-pack order."""
    with np.load(D / (name + '.npz')) as d:
        uv, pos = d['uv'], d['pos']
    start = np.floor(uv.min((0, 1))).astype(int)
    canvas = np.zeros((*np.ceil(uv.max((0, 1)) - start).astype(int)[::-1], 3), 'f')
    uv -= start
    lo = np.floor(uv.min(1)).astype(int)
    size = np.ceil(uv.max(1)).astype(int) - lo
    for k in range(0, len(uv), 256):
        n = size[k : k + 256].prod(1)
        i = np.repeat(np.arange(k, k + len(n)), n)
        j = np.arange(len(i)) - np.repeat(n.cumsum() - n, n)
        x = lo[i, 0] + j % size[i, 0]
        y = lo[i, 1] + j // size[i, 0]
        a, b, c = uv[i].transpose(1, 0, 2)
        u, v, p = b - a, c - a, np.stack([x, y], 1) + 0.5 - a

        def cross(t, q):
            return t[:, 0] * q[:, 1] - t[:, 1] * q[:, 0]

        denom = cross(u, v)
        assert np.all(abs(denom) > 1e-9)
        s = cross(p, v) / denom
        t = cross(u, p) / denom
        mask = (s >= -1e-6) & (t >= -1e-6) & (s + t <= 1.000001)
        s, t = s[mask, None], t[mask, None]
        l, m, r = pos[i[mask]].transpose(1, 0, 2)
        canvas[y[mask], x[mask]] = l * (1 - s - t) + m * s + r * t
    assert np.mean(canvas[:, :, 2] > 0) > 0.99
    # Edge extension prevents paint colour bleeding at the seam or mip boundaries.
    canvas = np.pad(canvas, ((5, 5), (5, 5), (0, 0)), mode='edge')
    for _ in range(7):
        for axis in (0, 1):
            missing = canvas[:, :, 2] == 0
            if missing.any():
                canvas[missing] = np.roll(canvas, 1, axis)[missing]
    x0, y0 = start - 5
    h, w = canvas.shape[:2]
    return np.s_[4096 - y0 - h : 4096 - y0, x0 : x0 + w], canvas[::-1].transpose(2, 0, 1)


def artwork(name, box):
    gray = Image.open(root / 'refs/decals/speed400_decal_sheet.png').convert('L').crop(box)
    # Remove matte luminance from coverage, dilate only ink colour and
    # premultiply before interpolation. Preserve open counters and keylines.
    alpha = Image.fromarray(np.clip((np.asarray(gray, dtype='f') - 42) * 2.05, 0, 255).astype('uint8'))
    ink = gray.filter(ImageFilter.MaxFilter(7)).point(lambda v: min(244, max(186, v)))
    image = Image.merge('RGBA', (ink, ink, ink, alpha))
    image.save(D / (name + '.png'))
    return np.asarray(image.convert('RGBa'), dtype='f') / 255


def imprint(region, art, x, y):
    h, w = art.shape[:2]
    sel = (x > 0) & (x < 1) & (y > 0) & (y < 1)
    u, v = x[sel] * (w - 1), y[sel] * (h - 1)
    i, j = u.astype(int), v.astype(int)
    a, b = (u - i)[:, None], (v - j)[:, None]
    patch = ((1 - a) * art[j, i] + a * art[j, i + 1]) * (1 - b) + (
        (1 - a) * art[j + 1, i] + a * art[j + 1, i + 1]
    ) * b
    color = albedo[region]
    color[sel] = patch[:, :3] + (1 - patch[:, 3:]) * color[sel]
    metal[region][sel] += patch[:, 3] * 0.31
    rough[region][sel] += patch[:, 3] * 0.027


def paint():
    region, (x, y, z) = form(bw.TANK)
    f = -y
    # The two liveries meet on the spine. Stripe width is measured in mm.
    split = f - (-110 + 0.92 * (z - 734) + 0.00125 * (z - 803) ** 2)
    ink = np.clip(0.5 + 0.9 * split, 0, 1)
    stripe = np.clip(9.5 - abs(split), 0, 1)
    hair = np.clip(1.62 - abs(split + 14), 0, 1)
    silver = np.maximum(stripe, hair)
    black = np.array([22, 23, 28], dtype='f') / 255
    red = np.array([140, 22, 26], dtype='f') / 255
    base = black + (red - black) * ink[:, :, None]
    albedo[region] = base + (np.array([209, 211, 214], dtype='f') / 255 - base) * silver[:, :, None]
    metal[region] = 0.20 + 0.62 * silver
    rough[region] = 0.15 + 0.017 * silver + 0.006 * grain[region]
    height[region] = 0.018 * grain[region] + 0.018 * hair
    # Project in the side elevation with a slight forward slant, correcting
    # handedness on the left so both stamps read naturally.
    du = (f - 208) * np.sign(-x)
    dv = z - 851 + 0.143 * (f - 208)
    imprint(region, artwork('heritage', (195, 255, 1295, 625)), 0.5 + du / 190, 0.5 - dv / 62)
    imprint(region, artwork('triangle', (2107, 451, 2215, 553)), 0.5 + du / 102, 0.5 - (dv + 83) / 94)
    # The return between tank shell and frame stays in black enamel.
    under = np.abs(np.arange(x.shape[0]) - x.shape[0] / 2) > 732
    albedo[region][under] = black
    metal[region][under] = 0.2


def upholstery():
    region, (x, y, z) = form(bw.SEAT)
    # The two stitch lines follow the seam between top cover and skirt.
    distance = abs(x)
    span = np.interp(
        y,
        [154, 163, 192, 240, 308, 362, 422, 467, 521, 568, 620, 703, 754, 790, 798],
        [78, 100, 116, 131, 144, 150, 155, 155, 152, 149, 143, 137, 119, 93, 56],
    )
    seam = distance - 0.855 * span
    top = (
        z
        > np.interp(
            y, [160, 310, 420, 470, 520, 570, 620, 710, 790], [800, 790, 793, 804, 833, 855, 866, 870, 850]
        )
        - 25
    )
    line = np.minimum(abs(seam), abs(seam + 4))
    stitches = np.clip(1.42 - line, 0, 1) * np.clip(2.6 - abs((y % 6.3) - 3.15), 0, 1) * top
    ribs = abs((y - 18 + 24) % 48 - 24)
    seamAO = np.exp(-0.34 * line**2) * top
    crease = np.exp(-0.055 * ribs**2) * top * (y < 750) * (y > 190) * np.clip(1 - distance / span, 0, 1)
    leather = grain[region]
    pores = leather + 0.42 * np.roll(leather, 1, 0) + 0.42 * np.roll(leather, 1, 1)
    height[region] = 0.125 * pores + 0.84 * stitches - 0.42 * seamAO - 0.58 * crease
    albedo[region] = (
        np.array([32, 32, 36], dtype='f') / 255
        + (0.011 * pores + 0.36 * stitches - 0.026 * crease)[:, :, None]
    )
    rough[region] = np.clip(0.632 + 0.023 * pores + 0.043 * crease - 0.036 * stitches, 0.55, 0.71)
    metal[region] = 0
    ao[region] *= (1 - 0.4 * seamAO) * (1 - 0.32 * crease)


def badge():
    label = Image.new('RGB', (1408, 220), (201, 204, 207))
    pen = ImageDraw.Draw(label)
    pen.rounded_rectangle((5, 5, 1402, 214), radius=90, outline=(121, 125, 132), width=10)
    font = ImageFont.truetype('DejaVuSans-BoldOblique.ttf', 148)
    pen.text((480, 101), 'SPEED', font=font, fill=(23, 24, 28), anchor='mm')
    pen.rounded_rectangle((809, 30, 1295, 190), radius=39, fill=(37, 38, 43))
    pen.text((1046, 100), '400', font=font, fill=(219, 182, 105), anchor='mm')
    region = np.s_[4096 - 2008 - 72 : 4096 - 2008 + 72, 2650 - 462 : 2650 + 462]
    arr = np.asarray(label.resize((924, 144), Image.Resampling.LANCZOS), dtype='f') / 255
    albedo[region] = arr
    metal[region] = np.where(arr[:, :, 0] < 0.2, 0.32, 0.84)
    height[region] += 0.5 * (arr[:, :, 0] < 0.2)

    plate = Image.new('RGB', (576, 364), (29, 32, 39))
    pen = ImageDraw.Draw(plate)
    pen.rounded_rectangle((14, 14, 562, 350), radius=22, outline=(155, 160, 169), width=5)
    for y, label, size in [(108, 'SPEED', 82), (230, '400', 158)]:
        pen.text(
            (288, y),
            label,
            font=ImageFont.truetype('DejaVuSans-BoldOblique.ttf', size),
            anchor='mm',
            fill=(224, 226, 230),
        )
    albedo[4096 - 2018 - 182 : 4096 - 2018 + 182, 3650 - 288 : 3650 + 288] = (
        np.asarray(plate, dtype='f') / 255
    )


mats = json.loads((D / 'materials.json').read_text())
palette = np.array([[0.016, 0.018, 0.02, 0.47, 0.15], *mats.values()], dtype='f')
with np.load(D / 'surface.npz') as data:
    ao, curve, ids = [data[k] for k in ('ao', 'curve', 'ids')]
index = np.rint(ids * len(palette)).astype('i')
assert set(np.unique(index)) == set(range(len(palette)))
save('curvature', curve)
save('thickness', (ids * len(palette) - index) / 0.4)


def zone(name):
    return index == list(mats).index(name) + 1


metal = palette[index, 4].copy()
albedo = 1.055 * palette[index, :3] ** (1 / 2.4) - 0.055
coat = zone('Tank') | zone('Lacquer')
brush = zone('Alloy') | zone('Fender') | zone('Badge')
save('finish', np.stack((coat, np.where(coat, 0.05, 0.5), brush * 0.44), axis=2))
grain = np.random.default_rng(405).standard_normal(ao.shape, dtype='f')
streak = sum(np.roll(grain, i, axis=1) for i in range(12)) / 12**0.5
height = np.where(brush, streak * 0.032, grain * 0.04)
height[coat] *= 0.45
rough = palette[index, 3] + height * 0.32 - (curve - 0.5) * 0.021 + 0.009 * (1 - ao)
paint()
upholstery()
badge()
save('albedo', np.clip(albedo, 0.025, 0.97))
dv, du = np.gradient(height)
norm = np.stack((-du, dv, np.ones_like(du)), axis=2)
norm /= np.linalg.norm(norm, axis=2, keepdims=True)
save('normal', norm * 0.5 + 0.5)
save('orm', np.stack((np.where(index, 0.32 + 0.68 * ao, 1), rough, metal), axis=2))
