"""Stage 1. Positions and offsets in mm, (forward, height, left)."""

from pathlib import Path
import sys
from math import sin, cos, tan, radians, pi, sqrt
import bpy, bmesh
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from assembly import DIST, CHASSIS, ENGINE, FRONT, read_glb, front_fitment
from machining import tools

D = DIST / FRONT
D.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1
refs = read_glb(CHASSIS) + read_glb(ENGINE)
for ob in refs:
    ob.hide_select = True
left, right, clamp, bar, mirrors, lamp, gauge = roots = [
    'PART_' + s
    for s in (
        'SUSP_FRONT_FORK_USD_L',
        'SUSP_FRONT_FORK_USD_R',
        'STEERING_TRIPLE_CLAMP',
        'CONTROLS_HANDLEBAR',
        'CONTROLS_MIRRORS_BAREND',
        'LIGHTING_HEADLIGHT_LED',
        'INSTRUMENTS_SPEEDO_LCD',
    )
]
children = {
    'SliderL': left,
    'SliderR': right,
    'Needle': gauge,
    'LCD': gauge,
    'GaugeGlass': gauge,
    'Lens': lamp,
    'DRL': lamp,
}
groups = {k: [] for k in [*roots, *children]}
palette = {}
for name, color, rough, metal in [
    ('Case', '22252A', 0.46, 0.18),
    ('Enamel', '17191D', 0.36, 0.30),
    ('Rubber', '15161A', 0.64, 0.01),
    ('Oxide', '41454A', 0.35, 0.76),
    ('Machined', 'D4D7DC', 0.20, 0.95),
    ('Nickel', 'ABB1BA', 0.265, 0.91),
    ('Gold', 'C89B3C', 0.26, 0.88),
    ('Chrome', 'E0E5EA', 0.113, 0.99),
    ('Mirror', 'E1EBF8', 0.046, 1),
    ('Scarlet', 'C02621', 0.33, 0.15),
    ('Amber', 'E5871D', 0.24, 0.36),
    ('Dial', '17191B', 0.5, 0.05),
    ('Porcelain', 'E6ECEC', 0.29, 0.08),
    ('Lens', 'ECF5F7', 0.045, 0),
]:
    m = bpy.data.materials.new(name)
    m.diffuse_color = [((v / 255 + 0.055) / 1.055) ** 2.4 for v in bytes.fromhex(color)] + [1]
    m.metallic, m.roughness = metal, rough
    palette[name] = m
xyz, basis, loft, turn, screw, plate, rounded, casing, hose = tools(scene, palette, groups, lambda: part)
a = radians(24.6)
W = Vector((-sin(a), cos(a), 0))
U = Vector((cos(a), sin(a), 0))
X = Vector((0, 0, 1))
F = Vector((1, 0, 0))
H = Vector((0, 1, 0))
stem = Vector((790.5 - 808 * tan(a), 808, 0))
axle = Vector((688.5, 292.9, 0))
t0 = (stem - axle).dot(W)
lead = (axle - stem).dot(U)
pivots = {clamp: stem}


def pad(center, u, v, outline, depth, mat='Case', bev=1, sub=False):
    w = u.cross(v)
    loft(
        'Profile ' + mat,
        [[xyz(center + u * i + v * j + w * k) for i, j in outline] for k in (-depth / 2, depth / 2)],
        mat,
        bev,
        sub=sub,
    )


def bolt(center, w, r=5, mat='Nickel'):
    turn(
        center,
        [
            (-1, r * 1.27),
            (0.8, r * 1.27),
            (1, r),
            (r, r),
            (r + 0.35, r * 0.92),
            (r + 0.35, r * 0.46, 1),
            (r * 0.39, r * 0.46, 1),
        ],
        mat,
        0.18,
        w,
        n=24,
    )


part = clamp
# The capped frame stays enter the head casting. Terminate both journals inside the races.
for s in (-1, 1):
    turn(stem, [(70, 19), (73, 20.8), (108, 20.8), (115, 19)], 'Oxide', 0.9, W * s, n=64)
    turn(
        stem,
        [(s * 79.08, 20.88), (s * 79.08, 29.7), (s * 84, 29.7), (s * 84, 20.88)],
        'Nickel',
        0.6,
        W,
        True,
        64,
    )
    hub = stem + W * (s * 96)
    turn(hub, [(-12, 20.9), (-12, 32), (12, 32), (12, 20.9)], 'Case', 1.8, W, True, 64)
    for side in (-1, 1):
        pad(
            hub,
            U,
            X * side,
            [(-25, 13), (-17, 51), (lead - 25, 94), (lead + 20, 94), (lead + 13, 66), (23, 16)],
            21,
            'Case',
            3.2,
        )
        pad(
            hub + W * s * 10,
            U,
            X * side,
            [(-14, 27), (-6, 52), (lead - 15, 82), (lead + 9, 81), (12, 30)],
            5,
            'Enamel',
            1.8,
        )
        seat = hub + X * side * 112 + U * lead
        turn(seat, [(-13, 26.15), (-13, 34), (13, 34), (13, 26.15)], 'Case', 1.8, W, True, 72)
        pad(seat - U * 34, W, X, rounded(12, 12, 4), 18, 'Case', 1.5)
        bolt(seat - U * 36 + X * side * 12, X * side, 5.5)
turn(
    stem,
    [(108, 24), (111, 24), (111, 17, 1), (120, 17, 1), (121, 15), (121, 9), (116, 9)],
    'Machined',
    0.55,
    W,
    n=48,
)
for s, label, suffix in [(1, left, 'L'), (-1, right, 'R')]:
    part = label
    p = axle + 112 * s * X
    pivots[part] = p
    # Continuous longitudinal unwrap, including the chamfered lips and return bore.
    end = t0 + 114
    turn(
        p,
        [
            (262.5, 21.75),
            (262, 22.25),
            (262, 26.6),
            (263, 27.6),
            (279, 27.6),
            (286, 26),
            (end - 1, 26),
            (end, 25),
            (end, 22.25),
            (end - 0.5, 21.75),
        ],
        'Gold',
        0,
        W,
        True,
        96,
        True,
    )
    for j in (265, 274, end - 6):
        r = 27.62 if j < 280 else 26.02
        turn(
            p,
            [(j, r - 0.2), (j, r + 0.12), (j + 1.3, r + 0.12), (j + 1.3, r - 0.2)],
            'Oxide',
            0.15,
            W,
            True,
            64,
        )
    turn(
        p,
        [(249, 21.59), (249, 23), (254, 26), (259, 26), (259, 27), (262, 27), (262, 21.59)],
        'Rubber',
        0.55,
        W,
        True,
        64,
    )
    turn(
        p,
        [(end, 25), (end + 3, 25), (end + 4, 16, 1), (end + 10, 16, 1), (end + 11, 14)],
        'Nickel',
        0.6,
        W,
        n=48,
    )
    bolt(p + W * (end + 11), W, 7, 'Oxide')
    # Outboard reflector and moulded surround.
    for x, h, b, m in [(27, 45, 10, 'Rubber'), (29, 42, 8, 'Amber')]:
        pad(p + W * 349 + X * s * x, W, U, rounded(h, b, b - 0.6), 4, m, 1.3)
    part = 'Slider' + suffix
    pivots[part] = p
    turn(p, [(57, 19), (63, 21.5), (327, 21.5), (330, 20.5)], 'Chrome', 0.65, W, n=80)
    turn(p, [(21, 25), (48, 26), (58, 24), (66, 24), (67, 23), (67, 21.55), (53, 21.55)], 'Case', 1, W, n=56)
    turn(p, [(67, 21.53), (67, 23), (70, 23), (70, 21.53)], 'Nickel', 0.45, W, True, 56)
    # Bored feet and relieved webs leave the axle seat open.
    turn(p, [(-24, 10), (-24, 26), (17, 26), (22, 23), (22, 10)], 'Case', 1.9, X * s, True, 64)
    turn(p, [(21.8, 10), (21.8, 19), (24, 19), (24, 10)], 'Nickel', 0.65, X * s, True, 56)
    pad(p, W, U, [(13, -18), (43, -24), (44, 24), (16, 21)], 37, 'Case', 3.1)
    pad(p + W * 13 + U * 24, U, W, rounded(8, 13, 4), 31, 'Enamel', 1.4)
    bolt(p + W * 12 + U * 31, U, 5)
    for j in (41, 88):
        pad(p + W * j - U * 25, W, U, rounded(10, 10, 5), 13, 'Case', 2.2)
        bolt(p + W * j - U * 27 + X * s * 6.5, X * s, 4)
    if s == 1:
        # Radial lug pair in the disc plane, drilled toward the axle.
        radial = Vector((-0.92, sqrt(1 - 0.92**2), 0))
        tangent = Vector((radial.y, -radial.x, 0))
        for d in (-43, 43):
            q = p + radial * 117 + tangent * d - X * 14
            turn(q, [(-16, 5), (-16, 11), (16, 11), (16, 5)], 'Case', 1.1, radial, True, 40)
            pad(
                p - X * 14,
                radial,
                tangent,
                [(17, d * 0.27 - 11), (105, d - 10), (105, d + 10), (18, d * 0.27 + 12)],
                15,
                'Case',
                3,
            )
            bolt(q + radial * 16, radial, 6)
        pad(p - X * 14, radial, tangent, [(72, -39), (88, -43), (88, 43), (72, 39)], 12, 'Case', 2)

part = bar
for s in (-1, 1):
    anchor = stem + W * 108 + X * 47 * s + U * 14
    riser = Vector((352, 967, 47 * s))
    hose([anchor, riser], 14, 'Case', 32)
    pad(riser, F, H, rounded(25, 18, 8), 27, 'Case', 2)
    pad(riser + H * 12, F, H, rounded(25, 8, 5), 29, 'Oxide', 1.7)
    for d in (-16, 16):
        bolt(riser + H * 20 + F * d, H, 5)
# Double bend with a straight clamp land.
path = [(275, 1022, 378), (310, 1022, 195), (336, 1017, 143), (352, 967, 100), (352, 967, 63)]
hose([(f, h, -x) for f, h, x in path] + path[::-1], 11, 'Enamel', 32, 9)
turn((352, 967, 0), [(-84, 11), (-63, 14), (63, 14), (84, 11)], 'Case', 0.7, X)
for s in (-1, 1):
    part = bar
    p = Vector((310, 1022, s * 195))
    w = Vector((-35, 0, s * 183)).normalized()
    f = Vector((183, 0, s * 35)).normalized()

    def grip(t):
        return p + w * t

    turn(p, [(54, 15), (55, 21), (59, 21), (62, 16), (169, 16), (175, 18), (180, 18)], 'Rubber', 1, w, n=52)
    for t in range(69, 170, 5):
        turn(p, [(t, 15.7), (t + 0.55, 16.55), (t + 1.4, 16.55), (t + 2, 15.7)], 'Case', 0, w, True, 36)
    turn(p, [(180, 16), (183, 16), (184, 13), (201, 13), (205, 11)], 'Enamel', 0.8, w)
    bolt(grip(205), w, 6)
    pad(grip(31), f, H, rounded(23, 28, 12), 43, 'Case', 0, True)
    turn(p, [(27, 22), (28, 24), (30, 24), (31, 22)], 'Enamel', 0.5, w)
    for j in (-1, 1):
        pad(
            grip(31) - f * 21 + H * (10 * j),
            w,
            H,
            rounded(11, 7, 3),
            7,
            'Scarlet' if j == -s else 'Oxide',
            1.6,
        )
        pad(grip(31) - f * 24.6 + H * 10 * j, w, H, rounded(4, 0.9, 0.8), 0.55, 'Porcelain', 0.22)
    pad(grip(32) + H * 26, w, f, rounded(9, 5, 2), 6, 'Scarlet' if s < 0 else 'Oxide', 1.6)
    turn(p, [(-14, 15), (-10, 18), (7, 18), (9, 16)], 'Case', 1, w)
    perch = grip(-4) + f * 43 - H * 7
    pad(perch - f * 19, f, H, rounded(29, 12, 6), 24, 'Case', 2.4)
    turn(perch, [(-15, 9), (13, 9)], 'Enamel', 0.9, H)
    bolt(perch + H * 13, H, 6)
    # Forged lever with a radiused ball end.
    tip = grip(162) + f * 50 - H * 24
    hose([perch, perch + w * 26 + f * 22, grip(84) + f * 65 - H * 16, tip], 6.1, 'Enamel', 24, 10)
    turn(tip, [(i, sqrt(91 - i * i)) for i in range(-9, 10, 2)], 'Case', 0.5, w, n=24)
    if s < 0:
        q = grip(-19) + f * 28 + H * 9
        pad(q + H * 18, w, f, rounded(31, 18, 6), 35, 'Case', 3)
        pad(q + H * 38, w, f, rounded(32, 19, 6), 7, 'Enamel', 1.6)
        for d in (-24, 24):
            bolt(q + H * 41 + w * d, H, 3.5)
        turn(q - f * 18, [(-2, 8), (1, 8), (2, 6)], 'Nickel', 0.55, -f)
        turn(q - f * 20, [(0, 5), (1, 5)], 'Amber', 0.3, -f)
        turn(q, [(10, 8), (22, 9), (26, 7, 1), (31, 7, 1)], 'Nickel', 0.5, f, n=24)
    for j in (-1, 1):
        hose(
            [
                grip(10) + f * 16 + H * 6 * j,
                (360, 971, s * (155 + 8 * j)),
                (380, 945, s * 87),
                (437, 896, s * 50),
                (434, 792, s * 55),
            ],
            3.7,
            'Rubber',
        )
    part = mirrors
    base = grip(192)
    q = Vector((254, 1149, s * 384))
    face = Vector((-0.97, 0.10, -0.22 * s)).normalized()
    turn(base, [(-7, 17), (7, 17)], 'Case', 1, w)
    hose([base, base + H * 28 + w * 8, (295, 1129, s * 415), q - face * 22], 7, 'Enamel', 24, 10)
    turn(
        q,
        [(-31, 10), (-21, 14), (-17, 32), (-11, 44), (-6, 48.8), (3, 50), (4, 49), (4, 46), (0, 46)],
        'Case',
        0.9,
        face,
        n=80,
    )
    turn(q, [(0.5, 45.6), (2, 45.6), (2.65, 37), (3, 21)], 'Mirror', 0.48, face, n=80)
    turn(q, [(-5, 49.4), (-5, 50.2), (-2, 50.2), (-2, 49.6)], 'Oxide', 0.25, face, True, 80)

part = lamp
light = Vector((592, 831, 0))
for s in (-1, 1):
    # Triangulated stays, rubber isolators and headlight aim adjusters.
    top = (434, 889, 104 * s)
    bottom = (485, 772, 104 * s)
    mid = (550, 831, 104 * s)
    for start in (top, bottom):
        hose([start, mid], 8, 'Nickel')
        screw(start[0], start[1], 112, s, 1.2)
    turn(mid, [(-21, 13), (5, 15), (8, 12)], 'Oxide', 1, X * s)
    screw(550, 831, 112, s, 1.35)
turn(
    light,
    [
        (-98, 25),
        (-94, 43),
        (-81, 66),
        (-62, 83),
        (-34, 94),
        (-9, 95),
        (-9, 88),
        (-38, 85),
        (-64, 67),
        (-81, 36),
    ],
    'Enamel',
    2,
    F,
    n=96,
)
turn(light, [(-17, 85), (-17, 95), (-12, 97), (-2, 97), (2, 94), (3, 87), (0, 85)], 'Oxide', 1, F, True, 112)
turn(light, [(-8, 96.6), (-8, 97.5), (-3, 97.5), (-3, 96.6)], 'Machined', 0.34, F, True, 112)
turn(light, [(-24, 79), (-24, 86), (-1, 86), (-1, 79)], 'Case', 0.65, F, True, 96)
# Segmented reflector sectors with individual, optically stepped flutes.
for i in range(32):

    def sector(r, z, j):
        t = 2 * pi * (i + j) / 32
        return xyz(light + F * z + (X * cos(t) + H * sin(t)) * r)

    loft(
        'Reflector facet',
        [
            [sector(r, z, j) for j in (0.018, 0.54, 0.982)]
            + [sector(r, z - 2.8, j) for j in (0.982, 0.54, 0.018)]
            for r, z in [(19, -63), (40, -56), (60, -42), (79, -21)]
        ],
        'Chrome' if i % 2 else 'Machined',
        0.35,
    )
for j in (-1, 1):
    q = light + H * j * 36
    turn(q, [(-63, 19), (-37, 23), (-29, 21), (-29, 17), (-45, 17)], 'Case', 1, F, n=48)
    turn(q, [(-38, 16), (-31, 16), (-28, 14), (-26, 8)], 'Mirror', 0.6, F, n=48)
    for i in range(-2, 3):
        pad(q + H * i * 4 - F * 25, X, H, rounded(11 - abs(i), 0.85, 0.7), 1, 'Nickel', 0.29)
    hose(
        [light + X * j * 76 - F * 12 + H * 21, light - F * 12, light + X * j * 76 - F * 12 - H * 21],
        4,
        'Case',
    )
pad(light - F * 12, X, H, rounded(83, 7, 4), 10, 'Enamel', 1.6)
for r, depth, mat in [(24, -6, 'Machined'), (21, -4, 'Enamel')]:
    pad(light + F * depth, X, H, [(-r, r * 0.6), (r, r * 0.6), (0, -r)], 3, mat, 1.25)
pad(
    light - F * 2,
    X,
    H,
    [(-12, 8), (12, 8), (9, 5), (2, 5), (2, -8), (0, -12), (-2, -8), (-2, 5), (-9, 5)],
    1.3,
    'Machined',
    0.38,
)
part = 'DRL'
turn(light, [(-12, 73), (-12, 79), (-6, 79), (-4, 77), (-4, 75), (-6, 73)], 'Porcelain', 0.8, F, True, 128)
for s in (-1, 1):
    pad(light + X * s * 49 - F * 6, X, H, rounded(26, 2, 1.9, 7), 3, 'Porcelain', 0.65)
part = 'Lens'
# Two concentric spherical surfaces provide a physical return at the bezel.
turn(
    light,
    [(sqrt(310**2 - r * r) - 297, r) for r in range(2, 87, 7)]
    + [(sqrt(307.6**2 - r * r) - 297, r) for r in range(86, 1, -7)],
    'Lens',
    0.6,
    F,
    n=112,
)

part = gauge
origin = Vector((490, 989, 0))
normal = Vector((-0.62, sqrt(1 - 0.62**2), 0))
up = Vector((normal.y, 0.62, 0))
across = -X
for s in (-1, 1):
    hose(
        [stem + W * 104 + U * 14 + X * 47 * s, (452, 946, s * 32), origin - normal * 33 + X * 30 * s],
        8,
        'Case',
        24,
    )
    bolt(stem + W * 110 + U * 23 + X * 47 * s, W, 5.5)


# The face is projected from the plate. Blend the circular case into its LCD wing.
def face(scale, z, d, mat, bevel, rim=False):
    outline = [(cos(radians(i)) * 52, sin(radians(i)) * 52) for i in range(44, 320, 3)]
    outline.extend(
        [
            (48, -25),
            (83, -24),
            (89, -22),
            (94, -17),
            (96, -10),
            (94, 18),
            (92, 24),
            (88, 28),
            (81, 30),
            (46, 32),
        ]
    )
    if rim:
        loft(
            'Retaining rim',
            [
                [xyz(origin + normal * h + (across * i + up * j) * k) for i, j in outline]
                for h, k in [(6, 1), (6, 1.04), (14, 1.04), (14, 1.01)]
            ],
            mat,
            bevel,
            loop=True,
        )
        return
    pad(origin + normal * z, across, up, [(i * scale, j * scale) for i, j in outline], d, mat, bevel)


face(1.035, -16, 30, 'Case', 4)
turn(origin, [(-46, 33), (-43, 42), (-26, 52), (-15, 53)], 'Enamel', 2, normal, n=88)
face(1.035, 2, 9, 'Oxide', 1.9)
face(1, 6.5, 2, 'Dial', 0.45)
part = 'LCD'
pad(origin + normal * 7.7 + across * 51.4 + up * 1.8, across, up, rounded(33.5, 14.5, 4), 0.34, 'Dial', 0.12)
part = 'Needle'
pivot = origin + normal * 9.5
pivots[part] = pivot
pad(pivot, across, up, [(-0.36, -33), (0.36, -33), (1.35, 7), (0, 9), (-1.35, 7)], 1.2, 'Scarlet', 0.23)
turn(pivot, [(-1.96, 5), (1.1, 5), (1.6, 4.5)], 'Enamel', 0.4, normal)
turn(pivot, [(1.6, 3.6), (1.96, 3.6)], 'Nickel', 0.15, normal)
part = gauge
# Retaining lip with an open centre. No opaque geometry above the needle.
face(1, 0, 0, 'Case', 0.46, True)
part = 'GaugeGlass'
face(1.01, 13.3, 1.45, 'Lens', 0.46)

parts = []
for name, objects in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.make_single_user(type='SELECTED_OBJECTS', object=True, obdata=True)
    if len(objects) > 1:
        bpy.ops.object.join()
    ob = bpy.context.object
    ob.name = ob.data.name = name
    # Merge bevel returns that meet at the clamp limit before quantization.
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.000002)
    if len(bm.verts) != len(ob.data.vertices):
        bm.to_mesh(ob.data)
    bm.free()
    bpy.ops.object.origin_set(type='ORIGIN_CENTER_OF_VOLUME')
    com = ob.location.copy()
    ob['massCenter'] = [com.x, com.z, -com.y]
    if name in children:
        ob['parentPart'] = children[name]
    if name in pivots:
        scene.cursor.location = xyz(pivots[name])
        bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    if name == 'Needle':
        ob['axis'] = [0.0, normal.y, normal.x]
        ob['sweep'] = radians(214)
    if name.startswith('Slider') or name == clamp:
        ob['axis'] = [0.0, W.y, W.x]
        if name != clamp:
            ob['stroke'] = 0.14
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    assert all(e.is_manifold for e in bm.edges)
    bad = [e for e in bm.edges if abs(e.calc_face_angle() - pi / 2) < radians(0.5)]
    print(
        name,
        len(ob.data.loop_triangles),
        'triangles',
        len(bad),
        'right angles',
        [
            (ob.data.materials[e.link_faces[0].material_index].name, ob.location + e.verts[0].co)
            for e in bad[:2]
        ],
        flush=True,
    )
    assert not bad
    bm.free()
    parts.append(ob)
front_fitment(refs, parts)
for ob in refs:
    bpy.data.objects.remove(ob, do_unlink=True)
bpy.ops.wm.save_as_mainfile(filepath=str(D / 'block.blend'))
