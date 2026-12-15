"""Stage 2. Longitudinal fork strips and a separate high-resolution gauge projection."""

from math import sqrt
from pathlib import Path

import bpy
import numpy as np
from bpy_extras.mesh_utils import mesh_linked_uv_islands

D = Path(__file__).resolve().parent / 'dist/03_front_end_steering'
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

from mathutils import Vector

normal = Vector((0, 0.62, sqrt(1 - 0.62**2)))


def scale(ob, faces, area):
    return 0.22 if area < 0.0025 else 1


def zone(ob, p):
    name = ob.data.materials[p.material_index].name
    if name == 'Gold' or (name == 'Dial' and p.normal.dot(normal) > 0.9999):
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
bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=4.1 / 2776, shape_method='CONVEX')
bpy.ops.object.mode_set(mode='OBJECT')

for ob in scene.objects:
    me = ob.data
    uv = np.empty(len(me.loops) * 2, 'f')
    me.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    uv[:, 1] = (1320 + uv[:, 1] * 2776) / 4096
    strips = reserved[ob.name]
    for p in me.polygons:
        name = zone(ob, p)
        if not name:
            continue
        ids = list(p.loop_indices)
        strip = strips[ids]
        if name == 'Gold':
            offset = 1830 if ob.name.endswith('_L') else 2950
            if strip[:, 0].min() < 0:
                strip[:, 0] *= -(0.435 / 0.0022)
                uv[ids] = (strip * 2370 + [offset, 465]) / 4096
            else:
                uv[ids] = (strip * 2370 + [offset, 20]) / 4096
        else:
            for i in ids:
                x, y, z = (ob.location + me.vertices[me.loops[i].vertex_index].co) * 1000
                right = -x / 0.174
                up = ((-y - 490) * normal.z + (z - 989) * 0.62) / 0.174
                # Atlas crop starts at (176,11) relative to the gauge source.
                u, v = 632 + right * 2, 640 + up * 2
                if ob.name == 'LCD':
                    u += 1150
                    v += 400
                uv[i] = (u / 4096, v / 4096)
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
        min(densities, default=None),
        flush=True,
    )
    assert not densities or min(densities)[0] >= 2048
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from surface import bake

bake(scene, D)
