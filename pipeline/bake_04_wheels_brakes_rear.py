"""Stage 2. Reserve continuous strips for tire carcasses and both rotor faces."""

from pathlib import Path
import sys
from math import pi
import bpy
import numpy as np
from bpy_extras.mesh_utils import mesh_linked_uv_islands

sys.path.insert(0, str(Path(__file__).resolve().parent))
from assembly import DIST
from surface import bake
import running_gear as rg

D = DIST / rg.MODULE
bpy.ops.wm.open_mainfile(filepath=str(D / 'block.blend'))
scene = bpy.context.scene
bpy.ops.object.select_all(action='SELECT')
zones = {}
for ob in scene.objects:
    me = ob.data
    me.uv_layers.new(name='UVMap')
    tags = zones[ob.name] = np.zeros(len(me.polygons), np.int8)
    if ob.name in rg.TIRE_STRIPS:
        ob.select_set(False)
        continue
    for p in me.polygons:
        mat = me.materials[p.material_index].name
        if (mat == 'Track' and abs(p.normal.x) > 0.95) or (mat == 'Logo' and p.normal.x > 0.99):
            tags[p.index] = 1
bpy.context.view_layer.objects.active = bpy.data.objects[rg.FW]
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.25, island_margin=0, area_weight=0.5)
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.mesh.select_all(action='DESELECT')
bpy.ops.object.mode_set(mode='OBJECT')


def scale(ob, area, faces):
    # Hidden beneath the tire bead, inside the rim.
    me = ob.data
    if ob.name in (rg.FW, rg.RW) and all(
        0.201 < np.hypot(*me.polygons[f].center[1:]) < 0.217
        and abs(me.polygons[f].center.x) < (0.038 if ob.name == rg.FW else 0.05)
        for f in faces
    ):
        return 0.32
    if ob.name == 'RollerChain':
        return 0.15
    if area < (0.0015 if ob.name == rg.RC else 0.003):
        return 0.25
    return 1


def read_uv(me):
    uv = np.empty(len(me.loops) * 2, 'f')
    me.uv_layers.active.data.foreach_get('uv', uv)
    return uv.reshape(-1, 2)


for ob in bpy.context.selected_objects:
    me = ob.data
    uv = read_uv(me)
    if ob.name in (rg.FW, rg.RW, rg.FD, rg.RD):
        # Split large annular lands into sectors to free the hole in each UV island.
        for poly in me.polygons:
            x, y, z = poly.center
            if np.hypot(y, z) > 0.18 or (ob.name in (rg.FD, rg.RD) and np.hypot(y, z) > 0.078):
                uv[list(poly.loop_indices), 0] += 2 * round(np.arctan2(z, y) * 6 / pi)
        me.uv_layers.active.data.foreach_set('uv', uv.ravel())
    tri = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get('loops', tri)
    a, b, c = uv[tri.reshape(-1, 3)].transpose(1, 0, 2)
    d, e = b - a, c - a
    totals = np.bincount(
        [t.polygon_index for t in me.loop_triangles], weights=0.5 * abs(d[:, 0] * e[:, 1] - d[:, 1] * e[:, 0])
    )
    for faces in mesh_linked_uv_islands(me):
        area = sum(me.polygons[f].area for f in faces)
        factor = scale(ob, area, faces) * np.sqrt(area / max(totals[faces].sum(), 1e-14))
        if factor != 1:
            ids = [i for f in faces for i in me.polygons[f].loop_indices]
            uv[ids] = uv[ids] * factor + uv[ids].mean(axis=0) * (1 - factor)
    me.uv_layers.active.data.foreach_set('uv', uv.ravel())
    for p in me.polygons:
        p.select = not zones[ob.name][p.index]
    me.update()
print('Packing hardware', flush=True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_mode(type='FACE')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=4.1 / 2496, shape_method='CONVEX')
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='SELECT')
for ob in scene.objects:
    me = ob.data
    uv = read_uv(me)
    uv *= 4096
    uv[:, 1] = 1600 + uv[:, 1] * 2496 / 4096
    pos = np.array([v.co[:] for v in me.vertices]) * 1000
    if ob.name in rg.TIRE_STRIPS:
        is_front = ob.name == rg.FT
        start, width = rg.TIRE_STRIPS[ob.name]
        vs = rg.tread_v(is_front)
        assert len(pos) == 68 * 256
        for p in me.polygons:
            ids = list(p.loop_indices)
            rows, cols = divmod(np.array(p.vertices[:]), 256)
            if cols.max() == 255 and cols.min() == 0:
                cols[cols == 0] = 256
            if rows.max() == 67 and rows.min() == 0:
                rows[rows == 0] = 68
            uv[ids, 0] = 24 + cols * width / 256
            uv[ids, 1] = np.interp(rows, list(range(61)) + [68], vs + [vs[-1] + 28])
    for i in np.flatnonzero(zones[ob.name]):
        p = me.polygons[int(i)]
        ids = list(p.loop_indices)
        a = pos[list(p.vertices)]
        if ob.name == rg.FC:
            world = (a + np.array(ob.location) * 1000)[:, [1, 2, 0]] * [-1, 1, 1] - rg.FRONT_AXLE
            # Reading left to right on the left-hand caliper. Local up points radially inward.
            uv[ids, 0] = 3400 + world @ rg.TANGENT * 16
            uv[ids, 1] = 1522 - (world @ rg.RADIAL - 136) * 7
        else:
            base, r, w, width = rg.DISC_STRIPS[ob.name]
            angle = np.arctan2(a[:, 2], -a[:, 1]) % (2 * pi)
            if np.ptp(angle) > pi:
                angle[angle > pi] -= 2 * pi
            uv[ids, 0] = (60 if ob.name == rg.FD else 2270) + angle * width / (2 * pi)
            uv[ids, 1] = base + (100 if p.normal.x > 0 else 0) + (np.hypot(a[:, 1], a[:, 2]) - r + w) * 2.26
    assert uv.min() >= 0 and uv.max() <= 4096, (ob.name, uv.min(), uv.max())
    me.uv_layers.active.data.foreach_set('uv', (uv / 4096).ravel())
    me.update()
    tri = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get('loops', tri)
    a, b, c = uv[tri.reshape(-1, 3)].transpose(1, 0, 2)
    d, e = b - a, c - a
    area = 0.5 * abs(d[:, 0] * e[:, 1] - d[:, 1] * e[:, 0])
    totals = np.bincount([t.polygon_index for t in me.loop_triangles], weights=area)
    hero = []
    for faces in mesh_linked_uv_islands(me):
        if ob.name in rg.TIRE_STRIPS:
            faces = [f for f in faces if max(me.polygons[f].vertices) < 61 * 256]
        surface = sum(me.polygons[f].area for f in faces)
        if scale(ob, surface, faces) == 1:
            hero.append(np.sqrt(totals[faces].sum() / surface))
    print(
        ob.name,
        'uv fill',
        area.sum() / 4096**2,
        'hero',
        len(hero),
        'min px/m',
        min(hero, default=None),
        flush=True,
    )
    assert not hero or min(hero) >= 2048
bake(scene, D)
