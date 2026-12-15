"""Metric hard surface and casting tools shared by the Blender builders."""

from itertools import pairwise
from math import cos, pi, radians, sin
import bmesh
import bpy
from mathutils import Vector


def tools(scene, palette, groups, current):
    def xyz(p):
        f, h, x = p
        return Vector((x, -f, h)) * 0.001

    def basis(w):
        u = w.cross(Vector((0, 0, 1)) if abs(w.z) < 0.9 else Vector((1, 0, 0))).normalized()
        return u, w.cross(u)

    cache = {}

    def loft(
        label, rings, mat='Case', bevel=0, loop=False, sub=False, key=None, location=(0, 0, 0), strip=False, caps=None
    ):
        """Sweep closed sections. Preserve continuous machining UVs on brushed skins."""
        me = cache.get(key) or bpy.data.meshes.new(label)
        ob = bpy.data.objects.new(label, me)
        scene.collection.objects.link(ob)
        groups[current()].append(ob)
        ob.location = location
        if key in cache:
            return
        n, k = len(rings[0]), len(rings)
        faces = []
        for i in range(k if loop else k - 1):
            a, b = i * n, ((i + 1) % k) * n
            for j in range(n):
                t = (j + 1) % n
                faces.append((a + j, a + t, b + t, b + j))
        if caps is not None:
            for base in (0, n*(k-1)):
                faces.extend(tuple(base+j for j in cap) for cap in caps)
        elif not loop:
            faces += [tuple(reversed(range(n))), tuple(range(n * (k - 1), n * k))]
        me.from_pydata([p for ring in rings for p in ring], [], faces)
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(me)
        bm.free()
        ob.data = me
        me.materials.append(palette[mat])
        for p in me.polygons:
            p.use_smooth = True
        if strip:
            # Parametric UVs in metres. Bake stage scales these into reserved strips.
            uv = me.uv_layers.new(name='UVMap')
            centers = [sum(r, Vector()) / n for r in rings]
            distance = [0]
            for a, b in pairwise(centers):
                distance.append(distance[-1] + max(0.0022, (b - a).length))
            circumference = max(sum((a - b).length for a, b in zip(r, r[1:] + r[:1])) for r in rings)
            for p in me.polygons:
                i, j = divmod(p.index, n)
                if i >= k - 1:
                    # Roll the pipe seam back around the port. Project the two jacket ends.
                    for li in p.loop_indices:
                        row, col = divmod(me.loops[li].vertex_index, n)
                        if loop:
                            if j == n - 1 and col == 0:
                                col = n
                            uv.data[li].uv = (-0.0022 if row else 0), circumference * col / n
                        else:
                            q = rings[row][col] - centers[row]
                            uv.data[li].uv = -(0.2 if row else 0.5) + q.x, q.z / 0.862
                    continue
                for li in p.loop_indices:
                    row, col = divmod(me.loops[li].vertex_index, n)
                    if j == n - 1 and col == 0:
                        col = n
                    uv.data[li].uv = distance[row], circumference * col / n
            print(label, 'strip metres', distance[-1], circumference, flush=True)
        if sub:
            crease = me.attributes.new('crease_edge', 'FLOAT', 'EDGE')
            for e in me.edges:
                i, j = [v // n for v in e.vertices]
                if i == j and i in (0, k - 1):
                    crease.data[e.index].value = 0.68
            mod = ob.modifiers.new('Cast profile', 'SUBSURF')
            mod.subdivision_type = 'CATMULL_CLARK'
            mod.levels = 2
        if bevel:
            mod = ob.modifiers.new('Machined return', 'BEVEL')
            mod.width = bevel * 0.001
            mod.segments = 3
            mod.limit_method = 'ANGLE'
            mod.angle_limit = radians(32)
            mod.harden_normals = True
            mod.use_clamp_overlap = True
            wn = ob.modifiers.new('Face weighted highlights', 'WEIGHTED_NORMAL')
            wn.keep_sharp = True
        if ob.modifiers:
            bpy.context.view_layer.update()
            ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
            ob.data = bpy.data.meshes.new_from_object(ev)
            ob.modifiers.clear()
        if key:
            cache[key] = ob.data

    def turn(center, profile, mat='Case', bevel=0.55, axis=(0, 0, 1), bore=False, n=36, strip=False):
        w = xyz(axis).normalized()
        u, v = basis(w)
        rings = []
        for z, r, *hexagon in profile:
            ring = []
            for j in range(n):
                a = j * 2 * pi / n
                radius = r / cos(a % (pi / 3) - pi / 6) if hexagon else r
                ring.append((w * z + (u * cos(a) + v * sin(a)) * radius) * 0.001)
            rings.append(ring)
        loft(
            'Turned ' + mat,
            rings,
            mat,
            bevel,
            bore,
            key=(tuple(axis), tuple(profile), mat, bevel, bore, n),
            location=xyz(center),
            strip=strip,
        )

    def screw(f, h, x, s, scale=1):
        for profile, mat, bev, hole in [
            ([(-0.6, 3), (-0.6, 7.5), (1, 7.5), (1, 3)], 'Oxide', 0.26, True),
            ([(0.8, 5.7), (5.6, 5.7), (6, 5.3), (6, 2.7, 1), (2.6, 2.7, 1)], 'Nickel', 0.23, False),
        ]:
            turn(
                (f, h, x * s),
                [(a * scale, b * scale, *c) for a, b, *c in profile],
                mat,
                bev * scale,
                (0, 0, s),
                hole,
                24,
            )

    def plate(points, x, width, mat='Case', bevel=1):
        loft(
            'Web ' + mat,
            [[xyz((f, h, x + d)) for f, h in points] for d in (-width / 2, width / 2)],
            mat,
            bevel,
        )

    def rounded(a, b, r, steps=5):
        return [
            (sx * (a - r) + r * cos(t), sy * (b - r) + r * sin(t))
            for i, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1)))
            for t in [(i + j / steps) * pi / 2 for j in range(steps + 1)]
        ]

    def casing(outline, steps, center, mat='Case'):
        f, h = center
        loft(
            'Cast ' + mat,
            [[xyz((f + (a - f) * k, h + (b - h) * k, x)) for a, b in outline] for x, k in steps],
            mat,
            sub=True,
        )

    def hose(points, r, mat='Rubber', n=16, steps=6):
        pts = list(map(xyz, points))
        path = [pts[0]]
        for a, b, c in zip(pts, pts[1:], pts[2:]):
            p, q = b.lerp(a, 0.39), b.lerp(c, 0.39)
            for j in range(steps + 1):
                t = j / steps
                path.append(p * (1 - t) ** 2 + b * (2 * t * (1 - t)) + q * t * t)
        path.append(pts[-1])
        rings = []
        prev = None
        for i, p in enumerate(path):
            w = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            if i == 0:
                u, v = basis(w)
            else:
                u = prev.rotation_difference(w) @ u
                v = w.cross(u)
            prev = w
            rings.append(
                [p + (u * cos(j * 2 * pi / n) + v * sin(j * 2 * pi / n)) * (r * 0.001) for j in range(n)]
            )
        loft('Sweep ' + mat, rings, mat, min(1.2, r * 0.18))

    return xyz, basis, loft, turn, screw, plate, rounded, casing, hose
