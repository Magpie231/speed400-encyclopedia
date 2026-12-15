"""Blender import of the Draco decoder output from audit.cjs, in metres."""

import json
import struct
from hashlib import sha256
from math import asin, hypot, pi
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'pipeline/dist'
CHASSIS = '01_chassis_frame'
ENGINE = '02_powertrain_tr400'


def read_glb(module, material=None):
    work = DIST if module == CHASSIS else DIST / module
    glb = (ROOT / 'public/assets/models' / (module + '.glb')).read_bytes()
    assert sha256(glb).hexdigest() == (work / 'audited.sha256').read_text(), 'Run audit.cjs for ' + module
    doc = json.loads(glb[20 : 20 + struct.unpack_from('<I', glb, 12)[0]])
    assert not json.loads((work / 'validation.json').read_text())['issues']['numErrors']
    parts = []

    def blender(a):
        return (a[:, [0, 2, 1]] * [1, -1, 1]).astype('f')

    for node in doc['nodes']:
        name = node['name']

        def load(key, n, dtype='<f4', name=name):
            return np.fromfile(work / (name + '.' + key), dtype).reshape(-1, n)

        pos = blender(load('POSITION', 3))
        faces = load('indices', 3, '<u4')
        p = doc['meshes'][node['mesh']]['primitives'][0]
        assert len(pos) == doc['accessors'][p['attributes']['POSITION']]['count']
        assert faces.size == doc['accessors'][p['indices']]['count']
        me = bpy.data.meshes.new(name)
        me.from_pydata(pos.tolist(), [], faces.tolist())
        me.update()
        me.polygons.foreach_set('use_smooth', np.ones(len(faces), bool))
        me.normals_split_custom_set_from_vertices(blender(load('NORMAL', 3)).tolist())
        uv = load('TEXCOORD_0', 2)
        uv[:, 1] = 1 - uv[:, 1]
        me.uv_layers.new().data.foreach_set('uv', uv[faces.ravel()].ravel())
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.location = blender(np.array([node['translation']]))[0]
        if material:
            me.materials.append(material)
        ob.hide_select = module == CHASSIS
        parts.append(ob)
    bpy.context.view_layer.update()
    return parts


def fitment(frame, engine):
    """Check static interfaces and sweep the swingarm through 130 mm at the axle."""

    def tree(ob, angle=0):
        mesh = ob.data
        transform = ob.matrix_world @ Matrix.Rotation(angle, 4, 'X')
        return BVHTree.FromPolygons(
            [transform @ v.co for v in mesh.vertices], [p.vertices[:] for p in mesh.polygons]
        )

    exhaust_clearance(next(o for o in frame if 'SWINGARM' in o.name), engine)
    shapes = [(o, tree(o)) for o in engine]
    problems = []
    for ref in frame:
        arm = 'SWINGARM' in ref.name
        for i in range(9 if arm else 1):
            radius = hypot(0.0811, 0.4865)
            angle = asin((-0.0811 + 0.130 * i / 8) / radius) - asin(-0.0811 / radius)
            # In Blender rear is +Y, up is +Z.
            bvh = tree(ref, angle)
            for ob, target in shapes:
                pairs = bvh.overlap(target)
                if pairs:
                    coords = [ob.matrix_world @ ob.data.polygons[b].center for _, b in pairs]
                    pts = np.array([(-p.y, p.z, p.x) for p in coords]) * 1000
                    problems.append(
                        (ref.name, i, ob.name, len(pairs), pts.min(0).round(2), pts.max(0).round(2))
                    )
    for p in problems:
        print('Interference (forward, height, lateral) mm', *p, flush=True)
    assert not problems, 'Chassis interference'
    # Verify opposed mounting faces in the actual loaded meshes, including cross tube.
    main = next(o for o in frame if 'PERIMETER' in o.name)
    block = next(o for o in engine if o.name.endswith('_BLOCK'))
    for f, h, x, r in [(227, 422, 80, 13), (-188, 514, 94, 12), (-194, 332, 97, 15)]:
        for sign in (-1, 1):
            # At the underside of the rear lug the cheek is the inboard stop.
            point = Vector((sign * x, -f + r, h) if f == -188 else (sign * x, -f, h - r)) * 0.001
            distances = []
            for ob in (main, block):
                ok, pos, _, _ = ob.closest_point_on_mesh(point - ob.location)
                assert ok
                distances.append((point - ob.location - pos).length * 1000)
            print('Seat', f, h, sign, 'face offsets mm', np.round(distances, 4), flush=True)
            assert max(distances) < 0.25
    # The silencer spacer bears against the outboard seat-rail screw head.
    target = Vector((-0.153085, 0.419, 0.678))
    for ob in (
        next(o for o in frame if 'SUBFRAME' in o.name),
        next(o for o in engine if 'SILENCER' in o.name),
    ):
        ok, pos, _, _ = ob.closest_point_on_mesh(target - ob.location)
        distance = (target - ob.location - pos).length * 1000
        print('Hanger', ob.name, 'offset mm', distance, flush=True)
        assert ok and distance < 0.15
    print('Chassis fit passed, 0 triangle intersections, 9 swingarm poses', flush=True)


def exhaust_clearance(arm, engine):
    """Separate every exhaust triangle from a box enclosing the full swingarm sweep."""
    from math import cos, sin

    def coordinates(ob):
        points = np.empty(len(ob.data.vertices) * 3, 'f')
        ob.data.vertices.foreach_get('co', points)
        return points.reshape(-1, 3).astype(float)

    # Blender X is transverse, Y points rearward and Z is up. On this interval
    # sin increases from zero, cos decreases from one. Bound each term of the
    # rotation independently so the box includes the motion between samples.
    radius = hypot(0.0811, 0.4865)
    angle = asin((0.130 - 0.0811) / radius) - asin(-0.0811 / radius)
    assert 0 < angle < pi / 2
    c, s = cos(angle), sin(angle)
    x, y, z = coordinates(arm).T
    left = arm.location.x + x.min()
    front = arm.location.y + (np.minimum(y * c, y) - np.maximum(z * s, 0)).min()
    bottom = arm.location.z + (np.minimum(z * c, z) + np.minimum(y * s, 0)).min()
    top = arm.location.z + (np.maximum(z * c, z) + np.maximum(y * s, 0)).max()
    for ob in engine:
        if not ob.name.startswith('PART_EXHAUST_'):
            continue
        faces = np.empty(len(ob.data.loop_triangles) * 3, dtype=np.int32)
        ob.data.loop_triangles.foreach_get('vertices', faces)
        triangles = (coordinates(ob) + np.array(ob.location))[faces.reshape(-1, 3)]
        low, high = triangles.min(axis=1), triangles.max(axis=1)
        gaps = np.stack((left - high[:, 0], front - high[:, 1], bottom - high[:, 2], low[:, 2] - top), axis=1)
        distance = gaps.max(axis=1).min()
        print(ob.name, 'sweep clearance lower bound mm', distance * 1000, flush=True)
        assert distance > 0, 'Exhaust enters swingarm envelope'
