"""Stage 1. Formed tank, upholstered saddle, mudguard and rear bodywork."""

from pathlib import Path
import sys
from math import sin, cos, pi, radians
import bpy, bmesh
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from assembly import CHASSIS, ENGINE, FRONT, DIST, read_glb
from machining import tools
import bodywork as bw
from body_fit import verify

D = DIST / bw.MODULE
D.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1
refs = sum([read_glb(m) for m in (CHASSIS, ENGINE, FRONT, bw.WHEELS)], [])
for ob in refs:
    ob.hide_select = True
groups = {k: [] for k in [*bw.ROOTS, *bw.CHILDREN]}
palette = {}
for name, c, r, m in [
    ('Tank', '8C161A', 0.15, 0.2),
    ('Seat', '222227', 0.64, 0.0),
    ('Welt', '16171B', 0.61, 0),
    ('Rubber', '18191D', 0.68, 0),
    ('Lacquer', '18191E', 0.18, 0.25),
    ('Case', '25272C', 0.42, 0.29),
    ('Backing', '121519', 0.54, 0.18),
    ('Alloy', 'B8BBC1', 0.29, 0.91),
    ('Fender', 'A7ACB1', 0.39, 0.73),
    ('Nickel', 'DBDDE0', 0.21, 0.95),
    ('Oxide', '46474B', 0.34, 0.73),
    ('Badge', 'C9CBCD', 0.32, 0.81),
    ('Lens', 'A60D19', 0.095, 0),
    ('LED', 'F04632', 0.18, 0),
    ('Amber', 'E48B21', 0.21, 0.12),
    ('Reflector', '9C1418', 0.22, 0.42),
    ('Plate', 'D5D6D4', 0.31, 0.31),
]:
    mat = palette[name] = bpy.data.materials.new(name)
    mat.diffuse_color = [((v / 255 + 0.055) / 1.055) ** 2.4 for v in bytes.fromhex(c)] + [1]
    mat.roughness, mat.metallic = r, m
xyz, basis, loft, turn, screw, plate, rounded, casing, hose = tools(scene, palette, groups, lambda: part)
F, H, X = map(Vector, [(1, 0, 0), (0, 1, 0), (0, 0, 1)])
a = radians(24.6)
W = H * cos(a) - F * sin(a)
U = F * cos(a) + H * sin(a)


def pad(center, u, v, outline, width, mat='Case', bev=1):
    loft(
        'Pressed ' + mat,
        [[xyz(center + u * x + v * y + u.cross(v) * z) for x, y in outline] for z in (-width / 2, width / 2)],
        mat,
        bev,
    )


def bolt(q, axis, r=4, mat='Nickel'):
    turn(
        q,
        [
            (-0.45, 1.29 * r),
            (0.75, 1.29 * r),
            (0.95, r),
            (r * 0.75, r),
            (r * 0.87, r * 0.9),
            (r * 0.87, r * 0.46, 1),
            (r * 0.33, r * 0.46, 1),
        ],
        mat,
        0.18,
        axis,
        n=24,
    )


def skin(name, profiles, levels):
    """Continuous quad cage. The seam runs down the centre of the underside."""
    rows = [
        [xyz((f, h, x)) for x, h in reversed(side[1:-1])] + [xyz((f, h, -x)) for x, h in side]
        for f, side in profiles
    ]
    # Start each loop at its inner return directly below the spine.
    rows = [row[-1:] + row[:-1] for row in rows]
    n = len(rows[0])
    k = len(rows)
    loft(name, rows, name)
    ob = groups[part][-1]
    me = ob.data
    # Arc-length coordinates on the control net survive subdivision, so
    # transverse seams, badges and paint can be evaluated on the final form.
    uv = me.uv_layers.new(name='Form')
    u = np.r_[
        0,
        np.cumsum(
            [
                max(3, np.mean([(p - q).length * 1000 for p, q in zip(one, two)]))
                for one, two in zip(rows, rows[1:])
            ]
        ),
    ]
    v = np.r_[
        0,
        np.cumsum(
            np.mean([[1000 * (p - q).length for p, q in zip(row, row[1:] + row[:1])] for row in rows], axis=0)
        ),
    ]
    for p in me.polygons:
        for li in p.loop_indices:
            i, j = divmod(me.loops[li].vertex_index, n)
            if p.index >= (k - 1) * n:
                x, _, z = me.vertices[me.loops[li].vertex_index].co
                coord = (-1 - i + x, z)
            else:
                if p.index % n == n - 1 and j == 0:
                    j = n
                coord = (u[i] / 1000, v[j] / 1000)
            uv.data[li].uv = coord
    crease = me.attributes.new('crease_edge', 'FLOAT', 'EDGE')
    for e in me.edges:
        i, j = [v // n for v in e.vertices]
        if i == j and i in (0, k - 1):
            crease.data[e.index].value = 0.34
    mod = ob.modifiers.new('Continuous pressed surface', 'SUBSURF')
    mod.subdivision_type = 'CATMULL_CLARK'
    mod.levels = levels
    mod.uv_smooth = 'NONE'
    bpy.context.view_layer.update()
    ob.data = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    ob.modifiers.clear()
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    print(name, 'envelope litres', bm.calc_volume() * 1000, 'U,V mm', u[-1], v[-1], flush=True)
    bm.free()
    return ob


part = bw.TANK
# Stations control the rolled flange, shoulder, knee depression, and tunnel.
# f, bottom, crown, width/2, centre clearance, perimeter clearance, inset
tank = []
for f, b, t, w, sp, rail, dent in [
    (-151, 748, 791, 52, 742, 738, 0),
    (-148, 740, 803, 73, 736, 730, 0),
    (-127, 733, 831, 98, 744, 720, 2),
    (-82, 724, 867, 123, 760, 722, 10),
    (-18, 713, 900, 145, 778, 720, 23),
    (53, 703, 932, 159, 791, 745, 26),
    (103, 695, 953, 173, 804, 751, 16),
    (132, 689, 966, 180, 813, 761, 4),
    (179, 678, 975, 187, 826, 767, 0),
    (235, 673, 974, 184, 841, 779, 0),
    (279, 685, 966, 170, 852, 795, 0),
    (312, 710, 946, 149, 860, 800, 0),
    (334, 748, 915, 116, 874, 813, 0),
    (336, 792, 897, 77, 872, 829, 0),
    (337, 858, 884, 52, 871, 864, 0),
]:
    h = t - b
    # At the nose the tunnel narrows toward the steering stem.
    rim = min(w - 16 - dent * 0.44, 132 if f < 230 else 132 - (f - 230) * 0.32)
    low = min(0.83 * w, rim)
    rail = max(b + 14, rail)
    sp = max(sp, rail + 9)
    recess = 0.37 * max(0, t - sp - 10)
    side = [
        (0, t),
        (0.21 * w, t - 0.006 * h),
        (0.52 * w, t - 0.04 * h),
        (0.78 * w, t - 0.127 * h),
        (0.94 * w, t - 0.25 * h),
        (w, t - 0.384 * h),
        (w - dent * 0.42, b + 0.51 * h),
        (w * 0.99 - dent, b + 0.36 * h),
        (w * 0.973 - dent, b + 0.235 * h),
        (w * 0.93 - dent * 0.26, b + 0.12 * h),
        (max(low + 6, w * 0.84), b + 5),
        (low + 2, b),
        (low, b + 1),
        (rim, b + 8),
        (rim, rail - 3),
        (rim - 3, rail + recess * 0.6),
        (min(rim - 6, 95), sp + recess * 0.78),
        (min(rim - 7, 65), sp + recess * 0.95),
        (min(rim - 8, 32), sp + recess),
        (0, sp + recess),
    ]
    if f <= -148:
        side = [(w * sin(pi * i / 19), (b + t) / 2 + (t - b) * cos(pi * i / 19) / 2) for i in range(20)]
    if f >= 334:
        # Round off the nose above the end of the spine.
        side = [
            (w * sin(pi * i / 19), (max(b, 858) + t) / 2 + (t - max(b, 858)) * cos(pi * i / 19) / 2)
            for i in range(20)
        ]
    tank.append((f, side))
shell = skin('Tank', tank, 3)
# Rubber isolators against the two tab heads.
for s in (-1, 1):
    q = Vector((77, 711, s * 125.86))
    turn(q, [(0, 3.7), (0, 5.2), (2, 7.5), (14, 8), (16, 4)], 'Rubber', 0.36, s * X, n=40)
# Brushed filler with hinged release, tool recess and flush outer screws.
q = Vector((201, 973, 0))
turn(q, [(-12, 50), (-1, 52), (1, 52), (2, 49)], 'Rubber', 0.62, H, n=96)
turn(q, [(0.5, 32), (0.5, 50), (2, 51), (4, 50), (4.5, 38), (4.5, 32)], 'Alloy', 0.45, H, True, 96)
turn(q, [(2, 34), (6, 34), (7, 31)], 'Oxide', 0.46, H, n=96)
turn(q, [(5, 31), (9, 31), (11, 26), (11, 6)], 'Nickel', 0.7, H, n=96)
pad(q + H * 12, F, X, rounded(24, 9, 6), 4, 'Alloy', 1.8)
turn(q + F * 24 + H * 11, [(-11, 4), (11, 4)], 'Oxide', 0.64, X, n=36)
turn(q - F * 13 + H * 14, [(-1, 6), (0.6, 6)], 'Oxide', 0.36, H, n=40)
pad(q - F * 13 + H * 14.6, F, X, rounded(3.8, 0.88, 0.7), 0.45, 'Backing', 0.15)
for j in range(8):
    angle = (j + 0.5) * pi / 4
    bolt(q + H * 4.1 + 41.5 * (F * cos(angle) + X * sin(angle)), H, 2.65, 'Oxide')

part = bw.SEAT
# Rider depression and raised pillion are a single foam surface.
stations = np.array(
    [
        (-798, 813, 845, 56),
        (-790, 812, 850, 93),
        (-754, 812, 865, 119),
        (-703, 809, 870, 137),
        (-620, 789, 866, 143),
        (-568, 765, 855, 149),
        (-521, 742, 833, 152),
        (-467, 719, 804, 155),
        (-422, 711, 793, 155),
        (-362, 706, 790.183, 150),
        (-308, 706, 790.183, 144),
        (-240, 710, 794, 131),
        (-192, 714, 800, 116),
        (-163, 720, 803, 100),
        (-154, 741, 791, 78),
    ]
)


def seat_profile(f):
    b, t, w = [np.interp(f, stations[:, 0], v) for v in stations[:, 1:].T]
    return b, t, w


profiles = []
for f in sorted(
    set([*stations[:, 0], *[x + i for x in range(-738, -195, 48) for i in (-20, -6, -2, 2, 6, 20)]])
):
    b, t, w = seat_profile(f)
    rib = (
        (6.2 if (f + 738) % 48 in (2, 46) else 1.2 if (f + 738) % 48 in (6, 42) else 0)
        if -757 < f < -186
        else 0
    )
    side = [
        (0, t - rib),
        (0.27 * w, t - 0.4 - rib),
        (0.57 * w, t - 2 - rib),
        (0.77 * w, t - 5 - rib * 0.9),
        (0.86 * w, t - 9 - rib * 0.45),
        (0.945 * w, t - min(15, (t - b) * 0.32) - rib * 0.08),
        (w, t - min(23, (t - b) * 0.4)),
        (w, 0.4 * t + 0.6 * b),
        (0.99 * w, b + min(10, (t - b) * 0.21)),
        (0.93 * w, b + 3),
        (0.76 * w, b),
        (0, b),
    ]
    profiles.append((f, side))
foam = skin('Seat', profiles, 2)
for s in (-1, 1):
    pts = []
    for f in range(-786, -159, 6):
        b, t, w = seat_profile(f)
        pts.append((f, t - 15, s * w * 0.937))
    hose(pts, 1.44, 'Welt', n=10, steps=2)
# Pan isolators sit on the two cross rails.
for f, h in [(-419, 690.12), (-600, 762.12)]:
    for s in (-1, 1):
        turn(
            Vector((f, h, s * 71)),
            [(0, 6), (1, 9), (seat_profile(f)[0] - h + 7, 10)],
            'Rubber',
            0.75,
            H,
            n=36,
        )

part = bw.FENDER
axle = Vector((688.5, 292.9, 0))
rings = []
for angle in [-43, -42, -40, -36, -28, -19, -8, 3, 16, 27, 34, 40, 43, 44, 45]:
    d = F * (-sin(radians(angle))) + H * cos(radians(angle))
    k = np.interp(angle, [-43, -40, -28, 28, 39, 45], [0.44, 0.78, 1, 1, 0.89, 0.48])
    half = [
        (0, 321),
        (26, 319),
        (46, 312),
        (58, 302),
        (64, 288),
        (66, 278),
        (66, 275),
        (62, 275),
        (60, 288),
        (54, 299),
        (44, 307),
        (25, 314),
        (0, 316),
    ]
    rings.append(
        [
            xyz(axle + d * (r - 7 + (319 - r) * (1 - k * k)) + X * x * k)
            for x, r in half + [(-x, r) for x, r in half[-2:0:-1]]
        ]
    )
# A strip of quads connects the two skins at each tip without
# triangulating across the concavity of the rolled guard.
caps = [(17, 18, 19), (5, 6, 7)]
for j in range(-5, 5):
    caps.append((j % 24, (j + 1) % 24, 11 - j, 12 - j))
loft('Rolled arch', rings, 'Fender', sub=True, caps=caps)
for s in (-1, 1):
    # Fork-foot bolt seat to outboard guard rib, behind the fork sleeve.
    q = axle + 112 * s * X
    for j in (88,):
        turn(q + W * j - U * 27, [(10.98, 2), (10.98, 3.25), (13, 6), (22, 6)], 'Oxide', 0.38, X * s, n=36)
    pad(
        q + X * 22 * s,
        W,
        U,
        [(66, -32), (69, -22), (95, -22), (103, -37), (94, -47), (74, -38)],
        5,
        'Case',
        2,
    )
    hose(
        [
            q + X * 22 * s + W * 85 - U * 32,
            q + X * 17 * s + W * 115 - U * 49,
            q + X * 12 * s + W * 250 - U * 54,
            q + W * 285 - U * 54,
            axle + X * 72 * s + W * 289 - U * 54,
        ],
        6.6,
        'Case',
        n=20,
    )
    pad(axle + X * 67 * s, W, U, [(273, -72), (299, -82), (312, -47), (296, 14), (278, 12)], 9, 'Oxide', 2)
    bolt(axle + X * 72 * s + W * 297 - U * 42, X * s, 6)

part = bw.SIDES
# Curved triangular covers with recessed vent surrounds, brushed sill and badge.
for s in (-1, 1):
    side = X * s
    outline = [
        (-410, 668),
        (-395, 687),
        (-344, 700),
        (-243, 702),
        (-100, 691),
        (-72, 678),
        (-81, 649),
        (-175, 550),
        (-195, 531),
        (-239, 526),
        (-283, 536),
        (-382, 629),
    ]
    casing(
        outline,
        [(154 * s, 0.87), (156 * s, 0.995), (167 * s, 1), (178 * s, 0.88), (183 * s, 0.54)],
        (-239, 621),
        'Lacquer',
    )
    for f, h, x in [(-316, 680, 130), (-142, 687, 122.64), (-239, 550, 132)]:
        turn(Vector((f, h, 0)), [(x + 5, 8), (156, 11), (163, 9)], 'Rubber', 1, side, n=36)
    # Lower return follows the slope of the rail.
    casing(
        [(-388, 691), (-350, 707), (-164, 713), (39, 698), (19, 677), (-35, 657), (-91, 650), (-186, 682)],
        [(142 * s, 0.85), (148 * s, 1), (159 * s, 0.97), (164 * s, 0.88)],
        (-167, 687),
        'Case',
    )
    pad(Vector((-219, 656, s * 181)), F, H, rounded(111, 25, 19, 6), 10, 'Oxide', 3.4)
    pad(Vector((-219, 656, s * 187)), F, H, rounded(101, 19, 16, 6), 3.6, 'Badge', 1.55)
    for i in range(2):
        c = Vector((-230 + 11 * i, 611 - i * 28, s * 182))
        pad(c, F, H, rounded(62 - 16 * i, 9, 8), 5, 'Backing', 2)
        for k in range(-14 + 4 * i, 15 - 4 * i):
            pad(
                c + F * k * 4 + side * 2.45,
                F,
                H,
                [(-2.5, -5), (-1, -5), (2.5, 5), (1, 5)],
                0.9,
                'Oxide',
                0.26,
            )
    bolt(Vector((-321, 629, s * 181)), side, 4, 'Nickel')
    bolt(Vector((-183, 566, s * 178)), side, 4, 'Nickel')

part = bw.TAIL
# Die-cast grab hoop, seated outside the pillion on two pairs of standoffs.
for s in (-1, 1):
    for f, h, x, y in [(-617, 757, 133.15, 165), (-730, 786, 109.15, 157)]:
        turn(Vector((f, h, 0)), [(x, 5.2), (x, 7), (x + 4, 10), (y, 12)], 'Oxide', 0.8, X * s, n=40)
        bolt(Vector((f, h, (y + 11) * s)), X * s, 6)
    pad(
        Vector((-660, 767, 166 * s)),
        F,
        H,
        [(-92, 8), (-71, 31), (48, 4), (77, -11), (60, -23), (32, -22)],
        12,
        'Oxide',
        3.8,
    )
hose(
    [
        (-593, 745, 165),
        (-630, 761, 165),
        (-731, 789, 163),
        (-797, 814, 152),
        (-848, 888, 114),
        (-858, 892, 65),
        (-858, 892, -65),
        (-848, 888, -114),
        (-797, 814, -152),
        (-731, 789, -163),
        (-630, 761, -165),
        (-593, 745, -165),
    ],
    11.8,
    'Alloy',
    n=32,
    steps=10,
)


def tail_form(data, mat):
    loft(
        'Tail ' + mat,
        [[xyz((f, h + j, x)) for x, j in rounded(w, r, min(r - 1, 13), 6)] for f, h, w, r in data],
        mat,
        sub=True,
    )


tail_form(
    [
        (-766, 764, 66, 9),
        (-801, 767, 92, 10),
        (-821, 774, 116, 23),
        (-849, 778, 120, 33),
        (-863, 778, 114, 29),
    ],
    'Case',
)
tail_form([(-858, 778, 115, 30), (-865, 778, 117, 31), (-869, 778, 109, 27)], 'Backing')
for s in (-1, 1):
    turn(Vector((-778, 772, s * 43)), [(0, 8), (5.86, 9)], 'Rubber', 0.4, H, n=24)
part = 'TailLens'
# Closed, thin curved window. The guide and reflectors sit behind it.
tail_form([(-877, 778, 108, 26), (-878, 778, 110, 27), (-883, 778, 104, 26), (-885, 778, 87, 23)], 'Lens')
part = 'TailGuide'
rings = []
for side in (-1, 1):
    for i in range(17):
        theta = pi * (i / 16 if side < 0 else 1 - i / 16)
        v = H * cos(theta) + side * X * sin(theta)
        q = Vector((-873, 778, side * 83)) + v * 11
        rings.append([xyz(q + (v * cos(j * pi / 8) + F * sin(j * pi / 8)) * 3.2) for j in range(16)])
loft('Return light pipe', rings, 'LED', 0.45)
for i in range(-9, 10):
    pad(Vector((-873, 782, i * 8)), X, H, rounded(2.6, 5, 2), 3, 'LED', 1)
part = bw.TAIL
# Cantilevered plate hanger, plate lamp and compact indicators.
for s in (-1, 1):
    plate(
        [
            (-802, 765),
            (-856, 758),
            (-1016.87, 681),
            (-1022.87, 656),
            (-1000.87, 660),
            (-855, 728),
            (-817, 732),
        ],
        s * 39,
        9,
        'Case',
        2.25,
    )
    bolt(Vector((-852, 742, s * 44)), X * s, 5)
    p = Vector((-974, 684, 0))
    turn(p, [(31, 12), (53, 12), (60, 8), (130, 7), (139, 11), (147, 11)], 'Rubber', 1.2, X * s, n=32)
    q = p + X * s * 150
    turn(q, [(-11, 13), (-8, 16), (6, 16), (8, 14)], 'Case', 1.4, -F, n=48)
    turn(q, [(7, 13), (9, 14), (14, 11), (15, 8)], 'Amber', 0.66, -F, n=48)
    for i in (-1, 0, 1):
        pad(q - F * 15.2 + X * i * 5, H, X, rounded(4.5, 1, 0.72), 1.5, 'Amber', 0.4)
pad(Vector((-1007.87, 669, 0)), H, X, rounded(14, 64, 8), 27, 'Backing', 4)
Y = H * cos(0.38) + F * sin(0.38)
N = F * cos(0.38) - H * sin(0.38)
c = Vector((-bw.PLATE_SETBACK, 602, 0))
pad(c, Y, X, rounded(66, 99, 7), 9, 'Case', 2)
pad(c - N * 5, Y, X, rounded(61, 94, 5), 2.4, 'Plate', 0.9)
for s in (-1, 1):
    bolt(c - N * 6 + Y * 45 + X * s * 71, -N, 4)
pad(c + Y * 68 - N * 5, Y, X, rounded(10, 42, 5), 23, 'Case', 3)
pad(c + Y * 58 - N * 12, Y, X, rounded(3, 34, 2), 8, 'Nickel', 1)
pad(c - Y * 70 - N * 3, Y, X, rounded(8, 44, 3), 5, 'Reflector', 1)
parts = []
for name, objects in groups.items():
    assert objects, name
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.make_single_user(type='SELECTED_OBJECTS', object=True, obdata=True)
    if len(objects) > 1:
        bpy.ops.object.join()
    ob = bpy.context.object
    ob.name = ob.data.name = name
    bpy.ops.object.origin_set(type='ORIGIN_CENTER_OF_VOLUME')
    x, y, z = ob.location
    ob['massCenter'] = [x, z, -y]
    if name in bw.CHILDREN:
        ob['parentPart'] = bw.CHILDREN[name]
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    assert all(e.is_manifold for e in bm.edges), name
    print(
        name,
        len(ob.data.loop_triangles),
        'triangles',
        'open',
        sum(not e.is_manifold for e in bm.edges),
        '90',
        sum(abs(e.calc_face_angle(0) - pi / 2) < pi / 360 for e in bm.edges),
        flush=True,
    )
    bm.free()
    parts.append(ob)
verify(refs, parts)
for ob in refs:
    bpy.data.objects.remove(ob, do_unlink=True)
bpy.ops.wm.save_as_mainfile(filepath=str(D / 'block.blend'))
