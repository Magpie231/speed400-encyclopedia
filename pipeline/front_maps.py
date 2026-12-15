"""Stage 2. Pack Cycles output and the plate into the 4K texture set."""

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from decal import extract

root = Path(__file__).resolve().parents[1]
D = root / 'pipeline/dist/03_front_end_steering'


def quantize(v):
    return np.clip(v * 255 + 0.5, 0, 255).astype('uint8')


def save(name, v):
    Image.fromarray(quantize(v)).save(D / (name + '.png'))


def cluster():
    src = (
        Image.open(root / 'refs/decals/speed400_decal_sheet.png').convert('RGB').crop((120, 760, 1280, 1416))
    )
    # Remove the printed pointer and restore the zero index beneath the live movement.
    pen = ImageDraw.Draw(src)
    pen.ellipse((454, 292, 531, 370), fill=(4, 5, 6))
    pen.rectangle((484, 273, 501, 523), fill=(4, 5, 6))
    pen.line((481, 500, 501, 500), fill=(208, 209, 211), width=4)
    pen.line((481, 513, 501, 513), fill=(208, 209, 211), width=2)
    pen.line((492, 500, 492, 519), fill=(208, 209, 211), width=5)
    im = extract(np.asarray(src, dtype='f') / 255, (331, 492))
    im = im.resize((2320, 1312), Image.Resampling.LANCZOS).convert('RGBA')
    pen = ImageDraw.Draw(im)
    bg = (191, 202, 204)
    ink = (29, 36, 41)
    pen.rectangle((1332, 466, 1515, 555), fill=bg)
    pen.rectangle((1345, 555, 1515, 809), fill=bg)
    font = ImageFont.truetype('DejaVuSans-Bold.ttf', 26)
    for i in range(11):
        y = 782 - i * 29
        x = 1444 - round(43 * ((i - 2) / 8) ** 2)
        pen.text((x - 14, y), str(i), font=font, fill=ink, anchor='rm')
        pen.line((x - 7, y, x + 6, y), fill=ink, width=3)
        pen.polygon(
            [(x + 11, y + 11), (1511, y + 11), (1511, y - 11), (x + 6, y - 11)],
            fill=ink if i < 4 else (144, 157, 159),
        )
    pen.line([(1517, 469), (1517, 806)], fill=ink, width=4)
    im.save(D / 'cluster.png')
    return np.asarray(im.convert('RGBa'), dtype='f') / 255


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
brush = metal > 0.7
albedo = 1.055 * palette[index, :3] ** (1 / 2.4) - 0.055
coat = np.zeros_like(ao)
strength = np.where(zone('Gold'), 0.63, np.where(zone('Nickel'), 0.21, 0))
save('finish', np.stack((coat, np.full_like(ao, 0.5), strength), axis=2))
rng = np.random.default_rng(400)
grain = rng.standard_normal(ao.shape, dtype='f')
streaks = sum(np.roll(grain, i, 1) for i in range(16)) / 4
height = np.where(brush, streaks * 0.027, grain * 0.052)
rough = palette[index, 3] + height * 0.27 - (curve - 0.5) * 0.017 + 0.011 * (1 - ao)
gold = zone('Gold')
rough[gold] = np.clip(rough[gold], 0.22, 0.30)
optics = zone('Mirror') | zone('Chrome') | zone('Lens')
height[optics] *= 0.025
rough[optics] = palette[index[optics], 3] + 0.002 * grain[optics]
rgba = cluster()
# Centre at (632,640) with LCD copied onto a separate illuminated insert.
for x, y, w, h, du, dv in [(352, 22, 1780, 1280, 0, 0), (1180, 470, 800, 342, 1150, 400)]:
    patch = rgba[y : y + h, x : x + w]
    top, left = 4096 - 1280 + y - 22 - dv, x - 352 + du
    region = np.s_[top : top + h, left : left + w]
    rgb, alpha = patch[:, :, :3], patch[:, :, 3:]
    albedo[region] = rgb + (1 - alpha) * [0.084, 0.09, 0.10]
    metal[region] = 0.015
    rough[region] = 0.51 + grain[region] * 0.004
    height[region] = grain[region] * 0.002
    ao[region] = 1.0
# The needle's sub-millimetre tip needs its own padded enamel swatch.
pointer = np.s_[4096 - 1308 : 4096 - 890, 3230:3700]
albedo[pointer] = np.array([213, 46, 31]) / 255
rough[pointer] = 0.34 + grain[pointer] * 0.008
metal[pointer] = 0.15
ao[pointer] = 1
height[pointer] = grain[pointer] * 0.003
save('albedo', np.clip(albedo, 0.025, 0.97))
dv, du = np.gradient(height)
norm = np.stack((-du, dv, np.ones_like(du)), axis=2)
norm /= np.linalg.norm(norm, axis=2, keepdims=True)
save('normal', norm * 0.5 + 0.5)
save('orm', np.stack((np.where(index, 0.32 + 0.68 * ao, 1), rough, metal), axis=2))
