"""Stage 1. Dimensions are (forward, height, lateral) in millimetres."""

import sys
from itertools import pairwise
from math import cos, pi, radians, sin
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from assembly import CHASSIS, DIST, ENGINE, fitment, read_glb

D = DIST / ENGINE
D.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1
frame = read_glb(CHASSIS)
block, head, clutch, stator, rad, header, silencer = (
    'PART_' + s
    for s in (
        'ENGINE_TR400_BLOCK',
        'ENGINE_CYLINDER_HEAD_FINS',
        'ENGINE_CLUTCH_COVER',
        'ENGINE_STATOR_COVER',
        'COOLING_RADIATOR',
        'EXHAUST_HEADER_TWIN_SKIN',
        'EXHAUST_SILENCER',
    )
)
groups = {k: [] for k in (block, head, clutch, stator, rad, header, silencer)}
palette = {}
for name, color, rough, metal in [
    ('Case', '202225', 0.48, 0.15),
    ('Graphite', '242629', 0.52, 0.15),
    ('Enamel', '1B1C1E', 0.44, 0.15),
    ('Rubber', '141619', 0.67, 0.01),
    ('Machined', 'D4D7DC', 0.20, 0.95),
    ('Nickel', 'ABB1BA', 0.265, 0.91),
    ('Oxide', '42454A', 0.39, 0.76),
    ('Inox', 'C9C5BC', 0.32, 0.92),
    ('Flute', 'C9C5BC', 0.32, 0.92),
    ('Pipe', 'C9C5BC', 0.32, 0.92),
    ('Badge', '222426', 0.36, 0.42),
    ('Brass', 'B79866', 0.3, 0.86),
]:
    m = bpy.data.materials.new(name)
    m.diffuse_color = [((v / 255 + 0.055) / 1.055) ** 2.4 for v in bytes.fromhex(color)] + [1]
    m.metallic, m.roughness = metal, rough
    palette[name] = m


def xyz(p):
    f, h, x = p
    return Vector((x, -f, h)) * 0.001


def basis(w):
    u = w.cross(Vector((0, 0, 1)) if abs(w.z) < 0.9 else Vector((1, 0, 0))).normalized()
    return u, w.cross(u)


cache = {}


def loft(label, rings, mat='Case', bevel=0, loop=False, sub=False, key=None, location=(0, 0, 0), strip=False):
    """Sweep closed sections. Preserve continuous machining UVs on exhaust skins."""
    me = cache.get(key) or bpy.data.meshes.new(label)
    ob = bpy.data.objects.new(label, me)
    scene.collection.objects.link(ob)
    groups[part].append(ob)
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
    if not loop:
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


def turn(center, profile, mat='Case', bevel=0.55, axis=(0, 0, 1), bore=False, n=36):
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
    loft('Web ' + mat, [[xyz((f, h, x + d)) for f, h in points] for d in (-width / 2, width / 2)], mat, bevel)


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


part = block
# Central split crankcase and webbed sump, relieved for the pivot cheeks.
outline = [
    (-131, 315),
    (-139, 365),
    (-134, 411),
    (-111, 463),
    (-72, 498),
    (-32, 505),
    (2, 487),
    (36, 468),
    (130, 452),
    (170, 430),
    (193, 401),
    (197, 354),
    (178, 304),
    (151, 270),
    (102, 250),
    (24, 248),
    (-16, 254),
    (-48, 282),
    (-110, 292),
]
casing(
    outline,
    [(-94, 0.90), (-91, 0.96), (-76, 1), (-47, 1), (47, 1), (76, 1), (91, 0.96), (94, 0.90)],
    (36, 370),
)
casing(outline, [(-5, 1.006), (-3, 1.025), (3, 1.025), (5, 1.006)], (36, 370), 'Graphite')
for i in range(6):
    x = (i - 2.5) * 22
    plate([(-4, 271), (134, 273), (113, 244), (15, 241)], x, 5, 'Case', 1.4)
turn((50, 246, 0), [(-8, 11, 1), (0, 11, 1), (2, 15)], 'Oxide', 0.6, (0, 1, 0))
for f, h, x, r, inner in [
    (227, 422, 79.91, 17.5, 8),
    (-188, 514, 92.91, 17, 8),
    (-194, 332, 96.91, 16.65, 13.35),
]:
    turn((f, h, 0), [(-x, inner), (-x, r), (x, r), (x, inner)], 'Graphite', 0.65, bore=True, n=48)
for s in (-1, 1):
    # Scallop the upper seat to clear the perimeter spar above the bearing.
    plate(
        [(-203, 514), (-201, 506), (-196, 502), (-194, 509), (-197, 517), (-201, 521)],
        s * 93.16,
        1.5,
        'Graphite',
        0.28,
    )
    for web in [
        [(141, 426), (177, 440), (224, 436), (216, 410), (161, 365)],
        [(-99, 408), (-70, 475), (-179, 526), (-185, 500), (-139, 443)],
        [(-96, 381), (-118, 305), (-185, 319), (-173, 337)],
    ]:
        plate(web, 63 * s, 23, 'Graphite', 3)
    plate([(-131, 467), (-181, 510), (-125, 486), (-94, 460)], 77 * s, 4, 'Case', 1)
    for f, h in [(-98, 425), (-67, 468), (151, 391)]:
        turn((f, h, 86 * s), [(-14, 12), (10, 12)], 'Graphite', 1, (0, 0, s))
        screw(f, h, 96, s, 1.17)
    # Raised oilway casting, milled cap and filler.
    turn((-32, 449, 89 * s), [(-12, 36), (8, 35), (16, 30), (17, 24)], 'Case', 1.5, (0, 0, s))
    turn((-32, 449, 105 * s), [(0, 18), (3, 18), (3, 13, 1), (10, 13, 1)], 'Oxide', 0.6, (0, 0, s))
    turn((-32, 449, 115 * s), [(0, 9), (0.8, 9)], 'Nickel', 0.25, (0, 0, s))
    plate([(-39, 448), (-25, 448), (-25, 450), (-39, 450)], 116 * s, 0.7, 'Oxide', 0.22)
    hose(
        [(-115, 396, s * 79), (-114, 452, s * 89), (-78, 490, s * 84), (5, 507, s * 62), (34, 536, s * 55)],
        5.2,
    )
    turn((-114, 435, 85 * s), [(-5, 6.8), (5, 6.8)], 'Nickel', 0.7, (0, 1, s * 0.18))

# Asymmetric covers, variable draft and a round stator inspection plug.
for s in (-1, 1):
    part = clutch if s < 0 else stator
    rim = (
        [
            (-56, 371),
            (-60, 413),
            (-46, 440),
            (-12, 445),
            (24, 436),
            (70, 443),
            (116, 437),
            (161, 419),
            (183, 395),
            (191, 359),
            (174, 322),
            (144, 293),
            (100, 265),
            (52, 246),
            (19, 245),
            (-8, 259),
            (-29, 284),
            (-45, 333),
        ]
        if s < 0
        else [
            (-119, 368),
            (-111, 407),
            (-72, 430),
            (-22, 432),
            (33, 450),
            (104, 448),
            (160, 426),
            (185, 393),
            (187, 350),
            (158, 300),
            (128, 281),
            (63, 273),
            (-32, 265),
            (-78, 277),
            (-107, 313),
        ]
    )
    center = (58, 352) if s < 0 else (35, 360)
    for steps, mat in [
        ([(81, 0.97), (89, 1.04), (93, 1.04), (95, 1.01)], 'Rubber'),
        ([(92, 1), (95, 1.028), (103, 1.028), (106, 1.01)], 'Graphite'),
        ([(101, 0.98), (111, 0.98), (122, 0.93), (130, 0.86), (135, 0.72), (137, 0.54), (137, 0.31)], 'Case'),
    ]:
        casing(rim, [(x * s, k) for x, k in steps], center, mat)
    for i, (f, h) in enumerate(rim):
        if i % 2 and i not in (3, 9, 13):
            continue
        f, h = [(a - b) * 0.954 + b for a, b in zip((f, h), center)]
        turn((f, h, s * 103), [(-11, 10), (0, 10), (9, 9.4), (10, 8)], 'Graphite', 0.85, (0, 0, s), n=24)
        screw(f, h, 113, s, 0.92)
    if s < 0:
        # Radiused inverted triangle and a raised split T with recessed reveals.
        for radius, x, mat in [(36, 137, 'Enamel'), (32, 139, 'Nickel'), (29, 140.5, 'Rubber')]:
            corners = [
                (58 + radius * cos(t), 352 + radius * sin(t)) for t in (pi / 6, 5 * pi / 6, 3 * pi / 2)
            ]
            rounded_tri = []
            for i, b in enumerate(corners):
                a, c = corners[i - 1], corners[(i + 1) % 3]
                for j in range(7):
                    t = j / 6
                    rounded_tri.append(
                        tuple(
                            b[k] + 0.165 * ((a[k] - b[k]) * (1 - t) ** 2 + (c[k] - b[k]) * t * t)
                            for k in (0, 1)
                        )
                    )
            plate(rounded_tri, -x, 3.5, mat, 0.55)
        for sign in (-1, 1):
            plate(
                [(58 + sign * u, 352 + v) for u, v in [(1, 9), (17, 9), (14, 5), (4, 5), (3, -11), (1, -15)]],
                -142.8,
                1.6,
                'Machined',
                0.32,
            )
            plate(
                [(58 + sign * u, 352 + v) for u, v in [(5, 4), (12, 4), (5, -2)]], -142.8, 1.6, 'Nickel', 0.3
            )
    else:
        turn((112, 364, 121), [(0, 59), (10, 58), (18, 51), (19, 44), (22, 43)], 'Graphite', 1.2, n=64)
        turn((112, 364, 142), [(0, 37), (3, 37), (5, 34), (6, 29)], 'Nickel', 0.65, n=64)
        turn((112, 364, 148), [(0, 27), (1, 27), (1, 23), (0, 23)], 'Machined', 0.25, bore=True, n=64)
        plate([(93, 362), (131, 362), (131, 366), (93, 366)], 148.4, 1, 'Oxide', 0.4)

part = head
# All head castings share a forward-canted cylinder axis.
tilt = radians(11)


def barrel(u, v, x):
    return (77 + u * cos(tilt) + v * sin(tilt), 439 + v * cos(tilt) - u * sin(tilt), x)


def deck(steps, mat, bev=0, sub=False):
    loft(
        'Head ' + mat,
        [[xyz(barrel(u, z, x)) for u, x in rounded(a, b, r)] for z, a, b, r in steps],
        mat,
        bev,
        sub=sub,
    )


deck(
    [
        (-24, 76, 71, 20),
        (-14, 83, 78, 20),
        (6, 81, 76, 17),
        (34, 72, 66, 20),
        (116, 70, 64, 23),
        (142, 77, 72, 20),
        (165, 74, 72, 21),
    ],
    'Case',
    sub=True,
)
for z in (8, 31, 49, 67, 85, 103, 121, 139):
    a = 86 + min(10, max(0, z - 75) * 0.17)
    b = a - 2
    deck([(z - 3, a - 2, b - 2, 17), (z + 3, a - 2, b - 2, 17)], 'Graphite', 1.1)
    # Only the milled perimeter exposes bright metal.
    rings = [
        [xyz(barrel(u, v, x)) for u, x in rounded(a + d, b + d, 17 + d)]
        for v, d in [(z - 1.8, -3), (z - 1.8, 0), (z + 1.8, 0), (z + 1.8, -3)]
    ]
    loft('Skimmed lip', rings, 'Machined', 0.45, True)
for s in (-1, 1):
    for u in (-60, 58):
        turn(barrel(u, 0, s * 65), [(0, 9), (144, 9)], 'Enamel', 0.8, (sin(tilt), cos(tilt), 0), n=24)
    for z in (18, 148):
        for u in (-72, 72):
            turn(barrel(u, z, s * 70), [(-12, 11), (13, 11)], 'Graphite', 0.8, (0, 0, s), n=24)
            f, h, _ = barrel(u, z, 0)
            screw(f, h, 83, s)
deck([(142, 94, 88, 19), (149, 96, 89, 18), (154, 92, 87, 18)], 'Enamel', 1)
deck([(153, 93, 88, 18), (157, 93, 88, 18)], 'Oxide', 0.8)
deck(
    [
        (156, 94, 89, 16),
        (160, 97, 91, 17),
        (181, 98, 91, 19),
        (203, 96, 89, 18),
        (214, 91, 83, 22),
        (218, 82, 74, 22),
    ],
    'Graphite',
    sub=True,
)
for s in (-1, 1):
    for u in (-78, 78):
        turn(barrel(u, 177, 82 * s), [(-16, 21), (6, 21), (11, 17), (12, 11)], 'Case', 1, (0, 0, s))
        f, h, _ = barrel(u, 177, 0)
        screw(f, h, 94, s, 1.22)
    for u in (-53, 53):
        turn(
            barrel(u, 209, 49 * s),
            [(0, 14), (9, 14), (11, 9), (17, 9, 1)],
            'Oxide',
            0.7,
            (sin(tilt), cos(tilt), 0),
            n=24,
        )
# Raised plaque. Texture is projected in its local plane, including the return.
for a, b, r, x, w, mat in [(65, 28, 6, -91, 7, 'Enamel'), (62, 26, 5, -95, 3, 'Badge')]:
    plate([barrel(u, 183 + v, 0)[:2] for u, v in rounded(a, b, r)], x, w, mat, 0.65)

part = rad


# Sloping core ahead of the stays. Deep side tanks and a louvred stone guard.
def radiator(d, v, x):
    return (366 + d * cos(tilt) + v * sin(tilt), 577 + v * cos(tilt) - d * sin(tilt), x)


def panel(d, v, x, a, b, w, mat, bevel):
    plate([radiator(d + i, v + j, 0)[:2] for i, j in [(a, b), (-a, b), (-a, -b), (a, -b)]], x, w, mat, bevel)


panel(0, 0, 0, 14, 85, 205, 'Rubber', 2.7)
for sign in (-1, 1):
    panel(1, 0, sign * 110, 19, 95, 21, 'Enamel', 4.5)
    panel(1, sign * 89, 0, 18, 6, 224, 'Case', 2)
    panel(3, 0, sign * 121, 20, 75, 5, 'Graphite', 1.7)
    for v in (-62, 62):
        f, h, _ = radiator(4, v, 0)
        screw(f, h, 123, sign, 0.94)
    for v in (-51, 55):
        # Isolator ferrules on the inner rear face.
        turn(radiator(-19, v, sign * 89), [(-7, 11), (3, 11)], 'Oxide', 0.8, (1, 0, 0))
for i in range(-23, 24):
    panel(15, 3.5 * i, 0, 1.6, 0.56, 202, 'Oxide', 0.28)
for i in range(-8, 9):
    panel(18, 0, 12 * i, 1.2, 85, 2.3, 'Case', 0.55)
for s in (-1, 1):
    hose([(350, 555, 53 * s), (310, 563, 44 * s), (254, 590, 43 * s), (192, 595, 44 * s)], 10.5)
    turn((329, 560, 49 * s), [(-6, 11.4), (6, 11.4)], 'Nickel', 0.55, (1, -0.2, 0.2 * s), n=24)
turn(radiator(0, 94, 104), [(0, 13), (9, 13), (10, 17), (16, 17)], 'Oxide', 0.8, (sin(tilt), cos(tilt), 0))

part = header
# Twin rolled skins, with a separate inner flue. The external bend passes forward
# of the cradle crossbar and crosses to the right below the lower engine lug.
route = [
    (188, 541, 0),
    (263, 535, 0),
    (312, 505, -12),
    (312, 436, -30),
    (280, 343, -56),
    (234, 236, -94),
    (178, 194, -118),
    (110, 189, -126),
    (-96, 192, -147),
    (-234, 208, -204),
    (-310, 240, -248),
    (-368, 270, -264),
]


def sweep(points, radius, wall, mat, n):
    pts = list(map(xyz, points))
    path = [pts[0]]
    for a, b, c in zip(pts, pts[1:], pts[2:]):
        p, q = b.lerp(a, 0.46), b.lerp(c, 0.46)
        for i in range(11):
            t = i / 10
            path.append(p * (1 - t) ** 2 + b * (2 * t * (1 - t)) + q * t * t)
    path.append(pts[-1])
    outer, inner = [], []
    prev = None
    for i, p in enumerate(path):
        w = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        if not i:
            u, v = basis(w)
        else:
            u = prev.rotation_difference(w) @ u
            v = w.cross(u)
        prev = w
        for rings, r in ((outer, radius), (inner, radius - wall)):
            rings.append(
                [p + (u * cos(j * 2 * pi / n) + v * sin(j * 2 * pi / n)) * (r * 0.001) for j in range(n)]
            )
    loft('Double wall ' + mat, outer + inner[::-1], mat, 0.65, True, strip=mat == 'Pipe')


sweep(route, 25.8, 2.2, 'Pipe', 48)
sweep(route, 20.5, 1.7, 'Oxide', 24)
axis = (1, -0.08, 0)
turn((198, 540, 0), [(-8, 19), (-8, 36), (6, 36), (6, 29), (13, 29), (13, 19)], 'Oxide', 1, axis, True, 48)
for s in (-1, 1):
    turn((201, 540, s * 34), [(-10, 10), (3, 10), (5, 7, 1), (12, 7, 1)], 'Nickel', 0.5, axis, n=24)
for f in (212, 218, 226):
    turn(
        (f, 541 - (f - 188) * 0.08, 0),
        [(-1.6, 25), (-1.6, 27), (1.6, 27), (1.6, 25)],
        'Inox',
        0.55,
        axis,
        True,
    )


# Offset the formed shield along the lateral sweep of the lower bend.
def shield_face(f):
    return -188 + 0.104 * f


def guard(outline, offsets, mat, bevel):
    loft(
        'Lower guard ' + mat,
        [[xyz((f, h, shield_face(f) + offset)) for f, h in outline] for offset in offsets],
        mat,
        bevel,
    )


guard(
    [(-116, 208), (-93, 225), (105, 221), (159, 207), (173, 190), (130, 161), (-89, 165), (-112, 179)],
    [0, 9],
    'Inox',
    3.5,
)
guard([(-63, 201), (86, 202), (116, 193), (68, 189), (-68, 193)], [-2, 1], 'Nickel', 1)
for f in (-88, 140):
    x = shield_face(f)
    turn((f, 192, x), [(8, 10), (27, 10)], 'Oxide', 1)
    screw(f, 192, -x, -1)
part = silencer
direction = (-0.862, 0.507, 0)
w = xyz(direction).normalized()
u = Vector((0, 0, 1)).cross(w).normalized()
v = w.cross(u)
origin = xyz(route[-1])


def can(t, y=0, x=0):
    p = origin * 1000 + w * t + v * y + u * x
    return (-p.y, p.z, p.x)


# Tapered oval brushed jacket and spun end caps.
rings = []
for t, a, b in [
    (0, 31, 32),
    (12, 34, 37),
    (28, 45, 54),
    (51, 53, 65),
    (74, 54, 66),
    (332, 54, 66),
    (364, 53, 65),
    (384, 50, 62),
    (400, 46, 59),
]:
    rings.append([xyz(can(t, b * sin(j * pi / 32), a * cos(j * pi / 32))) for j in range(64)])
loft('Oval jacket', rings, 'Flute', 1.5, strip=True)
for t, a, b in [(40, 51, 61), (359, 54, 67), (394, 49, 62)]:
    rings = [
        [xyz(can(t + z, (b + d) * sin(j * pi / 32), (a + d) * cos(j * pi / 32))) for j in range(64)]
        for z, d in [(-2, -3), (-2, 1), (2, 1), (2, -3)]
    ]
    loft('Rolled hem', rings, 'Inox', 0.65, True)
turn(can(0), [(-21, 25), (-21, 30), (8, 34), (11, 34), (11, 25)], 'Oxide', 0.9, direction, True)
turn(can(0), [(-16, 28), (-16, 32), (1, 34), (1, 29)], 'Nickel', 0.6, direction, True)
turn(can(394), [(-1, 31), (-1, 46), (13, 45), (23, 39), (23, 31)], 'Oxide', 1, direction, True, 64)
turn(can(402), [(0, 26), (0, 32), (21, 33), (26, 31), (26, 26)], 'Inox', 1, direction, True, 64)
turn(can(402), [(-2, 26), (3, 26)], 'Rubber', 0.55, direction, n=48)
for i in range(8):
    a = i * pi / 4
    turn(can(407, 39 * sin(a), 39 * cos(a)), [(-3, 3), (3, 3)], 'Nickel', 0.5, direction, n=16)


# Brushed side guard, inset vents and lateral button fasteners.
def shield(outline, x, width, mat, bev):
    plate([can(t, y)[:2] for t, y in outline], -x, width, mat, bev)


shield([(70, 24), (102, 41), (316, 42), (357, 14), (328, -4), (122, -7), (81, 3)], 318, 8, 'Inox', 2.7)
for i in range(4):
    t = 123 + i * 45
    shield([(t, 28), (t + 28, 28), (t + 43, 8), (t + 19, 8)], 322.1, 1.8, 'Oxide', 0.7)
    shield([(t, 29), (t + 28, 29), (t + 32, 26), (t + 3, 26)], 323.3, 1.8, 'Nickel', 0.6)
for t in (96, 330):
    f, h, _ = can(t, 16)
    screw(f, h, 322, -1, 0.86)
# Upper hanger runs outside the swept volume of the rear axle.
# Two formed ribs converge on the approved seat-rail fastener at (-419,673).
plate([(-482, 384), (-505, 402), (-438, 653), (-424, 683), (-407, 676), (-427, 600)], -229, 12, 'Oxide', 3)
plate([(-560, 436), (-540, 418), (-428, 626), (-412, 666), (-431, 666)], -229, 11, 'Oxide', 3)
plate([(-570, 433), (-560, 463), (-489, 416), (-481, 389)], -229, 14, 'Oxide', 3)
turn((-419, 673, -229), [(-9, 16), (8, 16), (13, 12), (65, 12), (67, 15), (75.87, 15)], 'Oxide', 0.85)
screw(-419, 673, 238, -1, 1.45)
for t in (147, 224):
    f, h, _ = can(t, 48)
    turn((f, h, -229), [(-6, 13), (6, 13)], 'Oxide', 0.9)
    screw(f, h, 235, -1, 1.13)

engine = []
for name, objects in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.make_single_user(type='SELECTED_OBJECTS', object=True, obdata=True)
    bpy.ops.object.join()
    ob = bpy.context.object
    ob.name = ob.data.name = name
    bpy.ops.object.origin_set(type='ORIGIN_CENTER_OF_VOLUME')
    com = ob.location.copy()
    ob['massCenter'] = [com.x, com.z, -com.y]
    assert tuple(ob.scale) == (1, 1, 1)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    assert all(e.is_manifold for e in bm.edges)
    bad = [e for e in bm.edges if abs(e.calc_face_angle() - pi / 2) < radians(0.5)]
    print(name, 'triangles', len(ob.data.loop_triangles), 'pivot', com, 'right angles', len(bad), flush=True)
    assert not bad
    bm.free()
    engine.append(ob)


def check_guard(ob):
    # The flange bands and standoffs intentionally touch the pipe. Isolate
    # the lower formed shield by finish and height before materials are baked.
    me = ob.data
    verts = [v.co for v in me.vertices]
    faces = {'Pipe': [], 'Inox': []}
    for p in me.polygons:
        mat = me.materials[p.material_index].name
        if mat in faces and p.center.z + ob.location.z < 0.30:
            faces[mat].append(p.vertices[:])
    assert all(faces.values())
    pipe, shield = [BVHTree.FromPolygons(verts, polygons) for polygons in faces.values()]
    assert not pipe.overlap(shield), 'Outer header clips heat shield'
    print('Lower shield clear of outer header', flush=True)


check_guard(bpy.data.objects[header])
fitment(frame, engine)
for ob in frame:
    bpy.data.objects.remove(ob, do_unlink=True)
bpy.ops.wm.save_as_mainfile(filepath=str(D / 'block.blend'))
