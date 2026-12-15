"""Stage 2. Separate the longitudinal exhaust strips and the high-resolution badge."""

from math import cos, radians, sin
from pathlib import Path

import bpy
import numpy as np
from bpy_extras.mesh_utils import mesh_linked_uv_islands

D = Path(__file__).resolve().parent / 'dist/02_powertrain_tr400'
bpy.ops.wm.open_mainfile(filepath=str(D / 'block.blend'))
scene = bpy.context.scene
bpy.ops.object.select_all(action='SELECT')
reserved = {}
for ob in scene.objects:
    me = ob.data
    if not me.uv_layers:
        me.uv_layers.new(name='UVMap')
    uv = np.empty(len(me.loops) * 2, 'f')
    me.uv_layers.active.data.foreach_get('uv', uv)
    reserved[ob.name] = uv.reshape(-1, 2)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.25, island_margin=0, area_weight=0.5)
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.mesh.select_all(action='DESELECT')
bpy.ops.object.mode_set(mode='OBJECT')

from mathutils.bvhtree import BVHTree

points, faces = [], []
for ob in scene.objects:
    base = len(points)
    points.extend(ob.matrix_world @ v.co for v in ob.data.vertices)
    faces.extend([base + i for i in p.vertices] for p in ob.data.polygons)
tree = BVHTree.FromPolygons(points, faces)


def scale(ob, faces, area):
    # Share the budget with small hardware, enclosed backs and the inner flue.
    polys = ob.data.polygons
    largest = max((polys[f] for f in faces), key=lambda p: p.area)
    name = ob.data.materials[largest.material_index].name
    if name == 'Machined' and area > 0.0004:
        return 1
    if ob.name.endswith('RADIATOR') and name == 'Rubber':
        return 0.34  # recessed core under the louvres
    if area < 0.0021:
        return 0.21
    if ob.name.endswith('TWIN_SKIN') and name == 'Oxide':
        return 0.23
    if ob.name.endswith('FINS') and name == 'Graphite' and abs(largest.normal.z) > 0.92:
        return 0.20  # fin decks buried between the machined lips
    sample = sorted((polys[f] for f in faces), key=lambda p: -p.area)[:9]
    if all(
        tree.ray_cast(ob.matrix_world @ p.center + p.normal * 0.00005, p.normal, 0.045)[0] is not None
        for p in sample
    ):
        return 0.20
    return 1


def zone(ob, p):
    name = ob.data.materials[p.material_index].name
    if name in ('Pipe', 'Flute') or (name == 'Badge' and p.normal.x < -0.99):
        return name


for ob in scene.objects:
    me = ob.data
    for p in me.polygons:
        if not zone(ob, p):
            p.select = True
    uv = np.empty(len(me.loops) * 2, 'f')
    me.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    for faces in mesh_linked_uv_islands(me):
        area = sum(me.polygons[f].area for f in faces)
        factor = scale(ob, faces, area)
        if factor != 1:
            ids = [i for f in faces for i in me.polygons[f].loop_indices]
            uv[ids] = uv[ids] * factor + uv[ids].mean(axis=0) * (1 - factor)
    me.uv_layers.active.data.foreach_set('uv', uv.ravel())
    me.update()
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_mode(type='FACE')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=4.1 / 3220, shape_method='CONVEX')
bpy.ops.object.mode_set(mode='OBJECT')

for ob in scene.objects:
    me = ob.data
    uv = np.empty(len(me.loops) * 2, 'f')
    me.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    uv[:, 1] = (876 + uv[:, 1] * 3220) / 4096
    strips = reserved[ob.name]
    for p in me.polygons:
        name = zone(ob, p)
        if not name:
            continue
        ids = list(p.loop_indices)
        strip = strips[ids]
        if name == 'Badge':
            for i in ids:
                x, y, z = (me.vertices[me.loops[i].vertex_index].co + ob.location) * 1000
                t = radians(11)
                u = (-y - 77) * cos(t) - (z - 439) * sin(t)
                v = (-y - 77) * sin(t) + (z - 439) * cos(t) - 183
                uv[i] = ((3710 + u * 5.8) / 4096, (670 + v * 5.8) / 4096)
        elif name == 'Pipe':
            if strip[:, 0].mean() <= 1.079:
                uv[ids] = (strip * 2190 + [14, 15]) / 4096
            else:
                uv[ids] = ((strip - [1.078, 0]) * 2190 + [14, 414]) / 4096
        else:
            if strip[:, 0].mean() < -0.1:
                offset, center = (0.5, 3490) if strip[:, 0].mean() < -0.35 else (0.2, 3860)
                uv[ids] = ((strip + [offset, 0]) * 2120 + [center, 235]) / 4096
            else:
                uv[ids] = (strip * 2200 + [2410, 14]) / 4096
    assert uv.min() >= 0 and uv.max() <= 1, (ob.name, uv.min(), uv.max())
    me.uv_layers.active.data.foreach_set('uv', uv.ravel())
    me.update()
    tri = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get('loops', tri)
    a, b, c = uv[tri.reshape(-1, 3)].transpose(1, 0, 2)
    d, e = b - a, c - a
    area = 0.5 * abs(d[:, 0] * e[:, 1] - d[:, 1] * e[:, 0])
    poly_area = np.bincount([t.polygon_index for t in me.loop_triangles], weights=area)
    densities = []
    for faces in mesh_linked_uv_islands(me):
        surface = sum(me.polygons[f].area for f in faces)
        material = me.materials[me.polygons[faces[0]].material_index].name
        if scale(ob, faces, surface) == 1:
            densities.append((4096 * np.sqrt(poly_area[faces].sum() / surface), material, surface))
    print(
        ob.name,
        'fill',
        area.sum(),
        'hero islands',
        len(densities),
        'minimum px/m',
        min(densities),
        flush=True,
    )
    assert min(densities)[0] >= 2048
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from surface import bake

bake(scene, D)
