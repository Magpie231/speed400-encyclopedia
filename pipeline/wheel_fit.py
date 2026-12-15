import bpy
import numpy as np
from mathutils.bvhtree import BVHTree
from mathutils import Vector
import running_gear as rg


def verify(refs, parts):
    bpy.context.view_layer.update()

    def tree(o):
        return BVHTree.FromPolygons(
            [o.matrix_world @ v.co for v in o.data.vertices], [p.vertices[:] for p in o.data.polygons]
        )

    shapes = {o.name: tree(o) for o in parts + refs}

    def check(o, b):
        hits = shapes[o.name].overlap(shapes[b])
        if hits:
            points = np.array([o.matrix_world @ o.data.polygons[i].center for i, j in hits])
            pts = points[:, [1, 2, 0]] * [-1000, 1000, 1000]
            # 02 has no chain tunnel through its closed gearbox shell.
            assert (
                o.name in ('Countershaft', 'RollerChain')
                and b in ('PART_ENGINE_STATOR_COVER', 'PART_ENGINE_TR400_BLOCK')
                and pts[:, 0].min() > -145
            ), (o.name, b, len(hits), pts.min(0), pts.max(0))
            print('Hit', o.name, b, len(hits), pts.min(0).round(1), pts.max(0).round(1), flush=True)

    for o in parts:
        for ref in refs:
            check(o, ref.name)
    for a, others in [
        (rg.FD, [rg.FW]),
        (rg.RD, [rg.RW]),
        (rg.FC, [rg.FD, rg.FW, rg.ABS]),
        (rg.RC, [rg.RD, rg.RW]),
        (rg.FT, [rg.FW]),
        (rg.RT, [rg.RW]),
        (rg.DRIVE, [rg.RW, rg.RT]),
        (rg.ABS, [rg.FD]),
        ('RollerChain', [rg.RT, rg.RW]),
    ]:
        for b in others:
            check(bpy.data.objects[a], b)
    for o in parts:
        if o.name in (rg.FT, rg.RT):
            low = min((o.matrix_world @ v.co).z for v in o.data.vertices)
            print(o.name, 'ground (m)', low)
            assert abs(low) < 1e-5
    for label, origin, offset in [(rg.SHOCK, rg.UPPER, 16.5), ('DamperRod', rg.LOWER, 16)]:
        f, h, _ = origin
        for sign in [-1, 1]:
            p = Vector((offset * sign, -f, h + 8.4)) * 0.001
            for name in [
                label,
                'PART_FRAME_PERIMETER_MAIN' if label == rg.SHOCK else 'PART_CHASSIS_SWINGARM_ALU',
            ]:
                assert shapes[name].find_nearest(p)[3] < 0.00017
                print('Eye seat', name, shapes[name].find_nearest(p)[3] * 1000, flush=True)
    for sign in (-1, 1):
        f, h, x = (
            np.array(rg.FRONT_AXLE)
            + np.array(rg.RADIAL) * 139.35
            + np.array(rg.TANGENT) * 43 * sign
            + [0, 0, 103.2]
        )
        p = Vector((x, -f, h)) * 0.001
        assert all(shapes[name].find_nearest(p)[3] < 0.0001 for name in (rg.FC, 'SliderL'))
        print('Radial seat', [shapes[name].find_nearest(p)[3] * 1000 for name in (rg.FC, 'SliderL')])


def sweep(work):
    """Check the runtime-deformed links from the Three.js loader regression."""
    from math import hypot, asin
    from mathutils import Matrix

    chain = bpy.data.objects['RollerChain']
    arm = bpy.data.objects['PART_CHASSIS_SWINGARM_ALU']
    faces = [p.vertices[:] for p in chain.data.polygons]
    arm_faces = [p.vertices[:] for p in arm.data.polygons]
    r = hypot(0.0811, 0.4865)
    problems = []
    fixed = {
        ob.name: BVHTree.FromPolygons(
            [ob.matrix_world @ v.co for v in ob.data.vertices], [p.vertices[:] for p in ob.data.polygons]
        )
        for ob in bpy.context.scene.objects
        if ob.name in ('PART_FRAME_PERIMETER_MAIN', 'PART_ENGINE_TR400_BLOCK', 'PART_ENGINE_STATOR_COVER')
    }
    for i in range(9):
        points = np.fromfile(work / f'chain-{i}.bin', '<f4').reshape(-1, 3)
        assert len(points) == len(chain.data.vertices)
        test = BVHTree.FromPolygons((points[:, [0, 2, 1]] * [1, -1, 1]).tolist(), faces)
        angle = asin((-0.0811 + 0.13 * i / 8) / r) - asin(-0.0811 / r)
        transform = arm.matrix_world @ Matrix.Rotation(angle, 4, 'X')
        target = BVHTree.FromPolygons([transform @ v.co for v in arm.data.vertices], arm_faces)
        for name, shape in fixed.items():
            pairs = test.overlap(shape)
            if pairs:
                p = points[[faces[j][0] for j, k in pairs]] * 1000
                assert 'FRAME' not in name and p[:, 2].min() > -149, (i, name, p.min(0), p.max(0))
        hits = test.overlap(target)
        if hits:
            p = points[[faces[j][0] for j, k in hits]] * 1000
            problems.append((i, len(hits), p.min(0), p.max(0)))
    assert not problems, problems
    print('Chain clear of swingarm at nine sampled runtime poses', flush=True)


def brake_clearance():
    """Turn the decoded wheel, disc and tone ring past each fixed caliper."""
    from math import pi
    from mathutils import Matrix

    for label, moving in [(rg.FC, (rg.FW, rg.FD, rg.ABS)), (rg.RC, (rg.RW, rg.RD))]:
        fixed = bpy.data.objects[label]
        target = BVHTree.FromPolygons(
            [fixed.matrix_world @ v.co for v in fixed.data.vertices],
            [p.vertices[:] for p in fixed.data.polygons],
        )
        for name in moving:
            ob = bpy.data.objects[name]
            faces = [p.vertices[:] for p in ob.data.polygons]
            vertices = [v.co.copy() for v in ob.data.vertices]
            for i in range(24):
                transform = ob.matrix_world @ Matrix.Rotation(i * pi / 36, 4, 'X')
                rotating = BVHTree.FromPolygons([transform @ v for v in vertices], faces)
                assert not rotating.overlap(target), (name, label, i)
    print('Calipers clear at 24 spin angles', flush=True)
