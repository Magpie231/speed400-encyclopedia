"""Stage 2. Directional ground tracks, wraparound tread and raised sidewalls."""

from pathlib import Path
import json
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import running_gear as rg

root = Path(__file__).resolve().parents[1]
D = root / 'pipeline/dist' / rg.MODULE


def save(name, v):
    Image.fromarray(np.clip(v * 255 + 0.5, 0, 255).astype('uint8')).save(D / (name + '.png'))


def bybre():
    src = (
        Image.open(root / 'refs/decals/speed400_decal_sheet.png').convert('L').crop((1560, 1005, 2450, 1188))
    )
    # Unmatte the white ink, extend its colour under the transparent edge
    # and filter with premultiplied coverage through to the final composite.
    alpha = Image.fromarray(np.clip((np.asarray(src, dtype='f') - 10) * 255 / 235, 0, 255).astype('uint8'))
    ink = src.filter(ImageFilter.MaxFilter(11)).point(lambda v: min(246, v))
    rgba = Image.merge('RGBA', (ink, ink, ink, alpha))
    rgba.save(D / 'bybre.png')
    patch = rgba.convert('RGBa').resize((864, 78), Image.Resampling.LANCZOS)
    return np.asarray(patch, dtype='f') / 255


def pattern(front):
    start, width = rg.TIRE_STRIPS[rg.FT if front else rg.RT]
    h = round(rg.tread_v(front)[-1] - start)
    mask = Image.new('L', (width + 48, h))
    pen = ImageDraw.Draw(mask)
    n = 20 if front else 21
    for i in range(-2, n + 2):
        for sign in (-1, 1):
            x = 24 + width * (i + sign * 0.25) / n
            reach = h * 0.5 - 87

            def at(t):
                return (x + reach * (1.23 * t - 0.44 * t * t), h * 0.5 + sign * (12 + (reach - 12) * t))

            for j in range(100):
                t = j / 100
                r = min(1, t * 8 + 0.15, (1 - t) * 8 + 0.16) * (5 if front else 6)
                a, b = at(t)
                pen.ellipse((a - r, b - r, a + r, b + r), fill=255)
            a, b = at(0.58 if i % 2 else 0.66)
            pen.line((a - 7, b + sign * 7, a + 19, b - sign * 17), fill=210, width=3)
    grooves = np.asarray(mask.filter(ImageFilter.GaussianBlur(1.45)), dtype='f') / 255
    mould = Image.new('L', mask.size)
    pen = ImageDraw.Draw(mould)
    pen.line((0, h // 2, width + 48, h // 2), fill=80, width=1)
    label = Image.new('L', (width + 48, 56))
    pen = ImageDraw.Draw(label)
    for y in (3, 51):
        pen.line((0, y, width + 48, y), fill=155, width=2)
    for i in range(2):
        for j, word in enumerate(
            ['METZELER', '110/70 R17' if front else '150/60 R17', 'SPORTEC M9 RR', 'TUBELESS   RADIAL']
        ):
            font = ImageFont.truetype('DejaVuSans-Bold.ttf', 37 if j % 2 == 0 else 26)
            pen.text((24 + width * (i * 0.5 + j * 0.125 + 0.06), 27), word, font=font, anchor='mm', fill=255)
    mould.paste(label.transpose(Image.Transpose.FLIP_TOP_BOTTOM), (0, 21))
    mould.paste(label.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (0, h - 77))
    marks = np.asarray(mould.filter(ImageFilter.GaussianBlur(0.65)), dtype='f') / 255
    region = np.s_[4096 - start - h : 4096 - start, : width + 48]
    height[region] += marks * 0.89 - grooves * 5.3
    ao[region] *= 1 - grooves * 0.75
    rough[region] = np.clip(rough[region] + grooves * 0.055 - marks * 0.045, 0.62, 0.78)
    albedo[region] *= (1 + marks * 0.42 - grooves * 0.42)[:, :, None]


mats = json.loads((D / 'materials.json').read_text())
palette = np.array([[0.016, 0.018, 0.02, 0.47, 0.15], *mats.values()], dtype='f')
with np.load(D / 'surface.npz') as data:
    ao, curve, ids = [data[k] for k in ('ao', 'curve', 'ids')]
index = np.rint(ids * len(palette)).astype('i')
assert set(np.unique(index)) == set(range(len(palette)))
save('curvature', curve)
save('thickness', (ids * len(palette) - index) / 0.4)

metal = palette[index, 4].copy()
albedo = 1.055 * palette[index, :3] ** (1 / 2.4) - 0.055
track = index == list(mats).index('Track') + 1
# On each annular land the tangent follows the direction of disc rotation.
save('finish', np.stack((np.zeros_like(ao), np.full_like(ao, 0.5), track * 0.61), axis=2))
rng = np.random.default_rng(400)
grain = rng.standard_normal(ao.shape, dtype='f')
height = grain * np.where(metal > 0.7, np.float32(0.018), np.float32(0.059))
rough = palette[index, 3] + height * 0.32 - (curve - 0.5) * 0.028 + 0.015 * (1 - ao)
rubber = index == list(mats).index('Rubber') + 1
rough[rubber] = np.clip(rough[rubber], 0.62, 0.78)
for front in (True, False):
    pattern(front)
bands = rng.standard_normal((4096, 1), dtype='f')
streak = 5 * np.broadcast_to(bands, ao.shape)[track]
for i in range(19):
    streak += np.roll(grain, i, 1)[track]
height[track] = streak * 0.005
rough[track] = np.clip(rough[track] + 0.005 * streak, 0.22, 0.38)
patch = bybre()
region = np.s_[4096 - 1522 - 39 : 4096 - 1522 + 39, 3400 - 432 : 3400 + 432]
alpha = patch[:, :, 3]
albedo[region] = patch[:, :, :3] + albedo[region] * (1 - alpha[:, :, None])
rough[region] += 0.05 * alpha
metal[region] *= 1 - alpha
height[region] += 0.39 * alpha
save('albedo', np.clip(albedo, 0.025, 0.97))
dv, du = np.gradient(height)
norm = np.stack((-du, dv, np.ones_like(du)), axis=2)
norm /= np.linalg.norm(norm, axis=2, keepdims=True)
save('normal', norm * 0.5 + 0.5)
save('orm', np.stack((np.where(index, 0.32 + 0.68 * ao, 1), rough, metal), axis=2))
