"""Geometry checks shared by the blockout and decoded body."""

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as np
import bodywork as bw


def verify(refs, parts):
    bpy.context.view_layer.update()

    def shape(ob):
        return BVHTree.FromPolygons(
            [ob.matrix_world @ v.co for v in ob.data.vertices], [p.vertices[:] for p in ob.data.polygons]
        )

    bounds = [(ob.matrix_world @ Vector(corner)).y for ob in refs + parts for corner in ob.bound_box]
    length = max(bounds) - min(bounds)
    print('Assembled length', length, flush=True)
    assert abs(length - 2.056) < 0.00005, length

    shapes = {o.name: shape(o) for o in refs + parts}
    issues = []
    for i, ob in enumerate(parts):
        for b in refs + parts[:i]:
            pairs = shapes[ob.name].overlap(shapes[b.name])
            if pairs:
                q = np.array([ob.matrix_world @ ob.data.polygons[a].center for a, j in pairs])[
                    :, [1, 2, 0]
                ] * [-1000, 1000, 1000]
                print('Clash', ob.name, b.name, len(pairs), q.min(0).round(2), q.max(0).round(2), flush=True)
                issues.append((ob.name, b.name))
    assert not issues, issues
    from math import cos, sin, radians

    v = np.array([0, sin(radians(24.6)), cos(radians(24.6))])
    guard = bpy.data.objects[bw.FENDER]
    vertices = np.array([guard.matrix_world @ v.co for v in guard.data.vertices])
    faces = [p.vertices[:] for p in guard.data.polygons]
    for i in range(1, 15):
        moving = BVHTree.FromPolygons((vertices + v * 0.01 * i).tolist(), faces)
        for ref in refs:
            if (
                ref.name.startswith('Slider')
                or ('FRONT' in ref.name and 'FORK' not in ref.name)
                or ref.name.endswith('RING_F')
            ):
                continue
            hits = moving.overlap(shapes[ref.name])
            if hits:
                q = (vertices[[faces[j][0] for j, k in hits]] + v * 0.01 * i)[:, [1, 2, 0]] * [
                    -1000,
                    1000,
                    1000,
                ]
                raise AssertionError(('travel', i, ref.name, q.min(0).round(1), q.max(0).round(1)))

    def seat(name, ref, p):
        q = Vector((p[2], -p[0], p[1])) * 0.001
        d = [round(shapes[k].find_nearest(q)[3] * 1000, 4) for k in (name, ref)]
        assert max(d) < 0.14, (name, p, d)
        print('offset', name, ref, d, flush=True)

    sub = 'PART_FRAME_SUBFRAME_REAR'
    for s in [-1, 1]:
        seat(bw.TANK, 'PART_FRAME_PERIMETER_MAIN', (77, 715.4, 125.8 * s))
        seat(bw.SEAT, sub, (-419, 690, 71 * s))
        seat(bw.SEAT, sub, (-600, 762, 71 * s))
        seat(bw.SIDES, sub, (-142, 693, 127.57 * s))
        seat(bw.TAIL, sub, (-617, 763, 133.08 * s))
        seat(bw.TAIL, sub, (-730, 792, 109.08 * s))
        seat(
            bw.FENDER,
            'SliderL' if s > 0 else 'SliderR',
            (688.5 - 88 * v[1] - 24.3 * v[2], 292.9 + 88 * v[2] - 24.3 * v[1], s * 122.9),
        )

    # Moving both parts along the same rake leaves the axle-frame gap
    # unchanged. Bound every guard triangle against the rotating tire by
    # its minimum transverse distance and an inward radial support plane.
    tire = bpy.data.objects['PART_TIRE_FRONT_METZELER']
    pos = np.array([v.co[:] for v in tire.data.vertices]) * 1000
    x = np.abs(pos[:, 0])
    radius = np.linalg.norm(pos[:, 1:], axis=1)
    q = (vertices - np.array(tire.location))[
        np.array([t.vertices[:] for t in guard.data.loop_triangles])
    ] * 1000
    near = np.maximum(0, np.maximum(q[:, :, 0].min(1), -q[:, :, 0].max(1)))
    radial = q[:, :, 1:]
    normal = radial.mean(1)
    normal /= np.linalg.norm(normal, axis=1, keepdims=True)
    inner = (radial * normal[:, None, :]).sum(2).min(1)
    # Monotone shoulder envelope with a conservative bin for each latitude.
    bins = np.arange(57)
    tri = np.array([t.vertices[:] for t in tire.data.loop_triangles])
    lat = x[tri].max(1)
    outer = radius[tri].max(1)
    envelope = np.array([outer[lat >= k].max(initial=0) for k in bins])
    active = near <= x.max()
    gap = np.min(inner[active] - envelope[near[active].astype(int)])
    print('Rotating tire radial clearance lower bound mm', gap, flush=True)
    assert gap > 0
