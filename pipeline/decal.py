"""Black-matte extraction shared by the engine badge and dial."""

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def extract(rgb, inside_point):
    mask = Image.fromarray((rgb.max(2) > 0.15).astype('uint8') * 255).copy()
    ImageDraw.floodfill(mask, (0, 0), 128)
    inside = np.asarray(mask) != 128
    assert inside[inside_point] and not inside[0, 0]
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
    im = Image.frombytes(
        'RGBa', packed.shape[1::-1], np.clip(packed * 255 + 0.5, 0, 255).astype('uint8').tobytes()
    )
    return im
