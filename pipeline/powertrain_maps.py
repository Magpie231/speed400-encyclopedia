"""Stage 2. Pack Cycles output and the plate into the 4K texture set."""

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

root = Path(__file__).resolve().parents[1]
D = root / 'pipeline/dist/02_powertrain_tr400'


def quantize(v):
    return np.clip(v * 255 + 0.5, 0, 255).astype('uint8')


def save(name, v):
    Image.fromarray(quantize(v)).save(D / (name + '.png'))


def badge():
    # Only key black connected to the outside. Preserve the black enamel field.
    rgb = (
        np.asarray(
            Image.open(root / 'refs/decals/speed400_decal_sheet.png').crop((1518, 220, 2490, 640)), dtype='f'
        )
        / 255
    )
    mask = Image.fromarray((rgb.max(2) > 0.15).astype('uint8') * 255).copy()
    ImageDraw.floodfill(mask, (0, 0), 128)
    inside = np.asarray(mask) != 128
    assert inside[200, 100] and not inside[0, 0]
    core = np.asarray(Image.fromarray(inside.astype('uint8') * 255).filter(ImageFilter.MinFilter(5))) > 0
    # Grow edge colour through the matte before filtering premultiplied RGBA.
    for _ in range(12):
        count = np.zeros(core.shape, 'f')
        total = np.zeros_like(rgb)
        for axis in (0, 1):
            for shift in (-1, 1):
                count += np.roll(core, shift, axis)
                total += np.roll(rgb * core[:, :, None], shift, axis)
        edge = (count > 0) & ~core
        rgb[edge] = total[edge] / count[edge, None]
        core |= edge
    alpha = (
        np.asarray(
            Image.fromarray(inside.astype('uint8') * 255).filter(ImageFilter.GaussianBlur(0.65)), dtype='f'
        )
        / 255
    )
    packed = np.dstack((rgb * alpha[:, :, None], alpha))
    im = Image.frombytes('RGBa', (972, 420), quantize(packed).tobytes())
    im = im.resize((728, 314), Image.Resampling.LANCZOS)
    im.convert('RGBA').save(D / 'badge.png')
    return np.array(im, dtype='f') / 255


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
# Header distance increases along the +U tangent. Port is at x=14 on both skins.
for top, bottom in [(4096 - 386, 4096), (4096 - 788, 4096 - 400)]:
    region = np.s_[top:bottom, :600]
    mm = (np.arange(600, dtype='f') - 14) / 2.19
    heat = np.clip(1 - mm / 228, 0, 1)[None, :] * zone('Pipe')[region]
    blue = np.exp(-(((mm - 63) / 30) ** 2))[None, :] * heat
    gold = np.exp(-(((mm - 119) / 78) ** 2))[None, :] * heat
    albedo[region] *= 1 + gold[:, :, None] * [0.08, -0.09, -0.36] + blue[:, :, None] * [-0.38, -0.25, 0.16]
    coat[region] = heat * 0.38
# The extension reads R for iridescence, RG for brush direction, B for strength.
# A zero red and half-green encode the longitudinal tangent in either direction.
strength = np.where(zone('Pipe') | zone('Flute') | zone('Inox'), 0.55, np.where(brush, 0.35, 0))
save('finish', np.stack((coat, np.full_like(ao, 0.5), strength), axis=2))
rng = np.random.default_rng(400)
grain = rng.standard_normal(ao.shape, dtype='f')
streaks = sum(np.roll(grain, i, 1) for i in range(16)) / 4
height = np.where(brush, streaks * 0.027, grain * 0.052)
rough = palette[index, 3] + height * 0.27 - (curve - 0.5) * 0.017 + 0.011 * (1 - ao)
case = zone('Graphite') | zone('Case') | zone('Enamel')
rough[case] = np.clip(rough[case], 0.42, 0.55)
rough[zone('Machined')] = 0.20
rough[zone('Pipe') | zone('Flute')] = np.clip(rough[zone('Pipe') | zone('Flute')], 0.28, 0.38)
# 124 x 52 mm cast plaque at (3710,670), 5800 px/m.
region = np.s_[4096 - 670 - 157 : 4096 - 670 + 157, 3710 - 364 : 3710 + 364]
rgba = badge()
alpha = rgba[:, :, 3]
rgb = rgba[:, :, :3]
albedo[region] = rgb + (1 - alpha[:, :, None]) * albedo[region]
raised = np.clip((rgb.mean(axis=2) - 0.17) * 2, 0, 1)
metal[region] = 0.24 + 0.56 * raised
rough[region] = 0.43 - 0.15 * raised + grain[region] * 0.009
height[region] = raised * 0.32 + grain[region] * 0.009
save('albedo', np.clip(albedo, 0.025, 0.97))
dv, du = np.gradient(height)
norm = np.stack((-du, dv, np.ones_like(du)), axis=2)
norm /= np.linalg.norm(norm, axis=2, keepdims=True)
save('normal', norm * 0.5 + 0.5)
save('orm', np.stack((np.where(index, 0.32 + 0.68 * ao, 1), rough, metal), axis=2))
