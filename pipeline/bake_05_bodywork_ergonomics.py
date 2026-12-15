"""Continuous form coordinates for lacquer and leather, then Cycles contact bake."""

from pathlib import Path
import sys
import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from assembly import DIST
from surface import bake
import bodywork as bw

D = DIST / bw.MODULE
bpy.ops.wm.open_mainfile(filepath=str(D / 'block.blend'))
scene = bpy.context.scene


def uv_data(me):
    a = np.empty(len(me.loops) * 2, 'f')
    me.uv_layers.active.data.foreach_get('uv', a)
    return a.reshape(-1, 2)


def areas(me, uv):
    tri = np.array([t.loops[:] for t in me.loop_triangles])
    a, b, c = uv[tri].transpose(1, 0, 2)
    d, e = b - a, c - a
    return np.bincount(
        [t.polygon_index for t in me.loop_triangles], weights=0.5 * abs(d[:, 0] * e[:, 1] - d[:, 1] * e[:, 0])
    )


def scale(ob, area):
    if area < 0.004:
        return 0.18
    return 1


# Track the remaining islands after smart projection. Exclude the reserved
# strips before measuring surface area or fitting the rectangular shelves.
def islands(me, special):
    parent = list(range(len(me.polygons)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    roots = {}
    polys = []
    for p in me.polygons:
        if special[p.loop_start]:
            continue
        polys.append(p.index)
        for li in p.loop_indices:
            key = (me.loops[li].vertex_index, *me.uv_layers.active.data[li].uv)
            parent[find(p.index)] = find(roots.setdefault(key, p.index))
    groups = {}
    for i in polys:
        groups.setdefault(find(i), []).append(i)
    return groups.values()


objects = list(scene.objects)
reserve = {}
for ob in objects:
    ob.select_set(True)
    me = ob.data
    if not me.uv_layers:
        me.uv_layers.new(name='Form')
    param = uv_data(me)
    mapped = np.full_like(param, np.nan)
    reserve[ob.name] = mapped
    for p in me.polygons:
        mat = me.materials[p.material_index].name
        ids = list(p.loop_indices)
        if mat in ('Tank', 'Seat') and param[ids, 0].min() >= 0:
            mapped[ids] = param[ids] * (np.array([3020, 2450]) if mat == 'Tank' else 2730) + (
                [10, 10] if mat == 'Tank' else [2056, 10]
            )
        if mat == 'Badge' and abs(p.normal.x) > 0.99 and p.center.x * p.normal.x > 0:
            sign = 1 if p.normal.x > 0 else -1
            for i in ids:
                a, b, c = (me.vertices[me.loops[i].vertex_index].co + ob.location) * 1000
                mapped[i] = (2650 + (b - 219) * sign * 5.25, 2008 + (c - 656) * 5.25)
        if mat == 'Plate' and p.normal.y > 0.90:
            for i in ids:
                a, b, c = (me.vertices[me.loops[i].vertex_index].co + ob.location) * 1000
                mapped[i] = (
                    3650 - 3 * a,
                    2018 + 3 * ((c - 602) * np.cos(0.38) - (b - bw.PLATE_SETBACK) * np.sin(0.38)),
                )
bpy.context.view_layer.objects.active = objects[0]
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=0.91, island_margin=0, area_weight=0.5)
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.mesh.select_all(action='DESELECT')
bpy.ops.object.mode_set(mode='OBJECT')
tiles = []
for ob in objects:
    me = ob.data
    uv = uv_data(me)
    mapped = reserve[ob.name]
    special = np.isfinite(mapped[:, 0])
    totals = areas(me, uv)
    for faces in islands(me, special):
        surface = sum(me.polygons[f].area for f in faces)
        ids = np.array([i for f in faces for i in me.polygons[f].loop_indices])
        local = uv[ids].astype(float)
        local -= local.min(0)
        factor = scale(ob, surface)
        local *= factor * np.sqrt(surface / max(totals[faces].sum(), 1e-18))
        if local[:, 1].max() > local[:, 0].max():
            local = local[:, ::-1]
        tiles.append((local.max(0), mapped, ids, local, ob.name))
    if special.any():
        density = np.sqrt(
            areas(me, mapped)[np.isfinite(mapped[[p.loop_start for p in me.polygons], 0])].sum()
            / sum(p.area for p in me.polygons if special[p.loop_start])
        )
        print(ob.name, 'continuous px/m', density, flush=True)
        assert density >= 2048
    if ob.name in (bw.TANK, bw.SEAT):
        triangles = np.array([t.loops[:] for t in me.loop_triangles])
        ids = triangles[special[triangles[:, 0]]]
        co = np.array([ob.matrix_world @ me.vertices[l.vertex_index].co for l in me.loops])
        np.savez(D / (ob.name + '.npz'), uv=mapped[ids].astype('f'), pos=(co[ids] * 1000).astype('f'))
tiles.sort(key=lambda t: -t[0][1])


def pack(density):
    x, y, row = 5, 2240, 0
    for size, uv, ids, local, name in tiles:
        w, h = np.ceil(size * density)
        if x + w > 4091:
            y += row + 9
            x, row = 5, 0
        if y + h > 4091 or w > 4086:
            return False
        uv[ids] = [x, y] + local * density
        row = max(row, h)
        x += w + 9
    return True


print(len(tiles), 'islands', [(name, size) for size, _, _, _, name in tiles[:3]], flush=True)
density = next(d for d in range(3500, 0, -50) if pack(d))
print('Hardware density', density, flush=True)
assert density >= 2048
for ob in objects:
    uv = reserve[ob.name]
    assert uv.min() > 0 and uv.max() < 4096, ob.name
    ob.data.uv_layers.active.data.foreach_set('uv', (uv / 4096).ravel())
    ob.data.update()
bpy.ops.object.select_all(action='SELECT')
bake(scene, D)
