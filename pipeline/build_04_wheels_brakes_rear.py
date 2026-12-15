"""Stage 1. Revolved, cast and pierced running gear. Metric assembly frame."""

import sys
from pathlib import Path
from math import pi, cos, sin
import bpy, bmesh
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from assembly import DIST, CHASSIS, ENGINE, FRONT, read_glb
from machining import tools
import running_gear as rg
from wheel_fit import verify

D = DIST / rg.MODULE
D.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1
refs = read_glb(CHASSIS) + read_glb(ENGINE) + read_glb(FRONT)
for ob in refs:
    ob.hide_select = True
groups = {name: [] for name in [*rg.ROOTS, *rg.CHILDREN]}
palette = {}
for name, color, rough, metal in [
    ('Case', '222429', 0.42, 0.3),
    ('Rim', '181A1E', 0.316, 0.62),
    ('Enamel', '111417', 0.33, 0.21),
    ('Rubber', '161719', 0.69, 0),
    ('Seal', '202225', 0.61, 0.01),
    ('Oxide', '43474C', 0.39, 0.72),
    ('Nickel', 'A6ACB1', 0.27, 0.92),
    ('Chrome', 'D4D7DC', 0.18, 0.96),
    ('Track', 'BFC0BD', 0.29, 0.92),
    ('Zinc', '887F68', 0.34, 0.85),
    ('Paint', '303337', 0.29, 0.37),
    ('Logo', '1C1E20', 0.44, 0.22),
    ('Spring', '272930', 0.24, 0.48),
    ('Adjuster', 'A78546', 0.27, 0.85),
    ('Lining', '6F5951', 0.68, 0.26),
]:
    m = bpy.data.materials.new(name)
    m.diffuse_color = [((v / 255 + 0.055) / 1.055) ** 2.4 for v in bytes.fromhex(color)] + [1]
    m.metallic, m.roughness = metal, rough
    palette[name] = m
xyz, basis, loft, turn, screw, plate, rounded, casing, hose = tools(scene, palette, groups, lambda: part)
X = Vector((0, 0, 1))
front, rear = map(Vector, [rg.FRONT_AXLE, rg.REAR_AXLE])


def circle(angle):
    return Vector((cos(angle), sin(angle), 0))


def pad(center, u, v, outline, width, mat='Case', bev=1, sub=False):
    loft(
        'Cast ' + mat,
        [[xyz(center + u * i + v * j + u.cross(v) * k) for i, j in outline] for k in (-width / 2, width / 2)],
        mat,
        bev,
        sub=sub,
    )


def cap(q, axis, r=5, mat='Nickel'):
    turn(
        q,
        [
            (-0.6, r * 1.27),
            (0.8, r * 1.27),
            (1, r),
            (r * 0.72, r),
            (r * 0.82, 0.92 * r),
            (r * 0.82, 0.45 * r, 1),
            (r * 0.3, 0.45 * r, 1),
        ],
        mat,
        0.17,
        axis,
        n=18,
    )


def pierced(center, inner, outer, count, width, rows, mat, slots=False):
    """Annular grid. Each cell has a continuous return wall through the disc."""
    verts, faces, ids = [], [], {}

    def node(a, r, x):
        p = xyz(center + circle(a) * r + X * x)
        key = tuple(round(v, 6) for v in p)
        if key not in ids:
            ids[key] = len(verts)
            verts.append(p)
        return ids[key]

    def bridge(one, two):
        for i in range(len(one)):
            faces.append((one[i - 1], one[i], two[i], two[i - 1]))

    step = 2 * pi / count
    dr = (outer - inner) / rows
    for row in range(rows):
        r = inner + (row + 0.5) * dr
        for i in range(count):
            a = (i + row * 0.22) * step
            outer_loops = []
            holes = []
            for side in (-1, 1):
                border, hole = [], []
                for j in range(16):
                    t = j * pi / 8
                    u, v = cos(t), sin(t)
                    k = max(abs(u), abs(v))
                    x = side * width / 2
                    border.append(node(a + step * (0.5 * u / k + 0.11 * v / k), r + 0.5 * dr * v / k, x))
                    if slots:
                        hole.append(node(a + step * 0.255 * u / k, r + dr * 0.34 * v / k, x))
                    else:
                        hole.append(node(a + u * 2.65 / r, r + v * 2.65, x))
                bridge(border, hole)
                holes.append(hole)
                outer_loops.append(border)
            bridge(*holes)
            for k in range(16):
                if (row == 0 and 10 <= k < 14) or (row == rows - 1 and 2 <= k < 6):
                    faces.append(
                        (outer_loops[0][k], outer_loops[0][k + 1], outer_loops[1][k + 1], outer_loops[1][k])
                    )
    me = bpy.data.meshes.new('Pierced ' + mat)
    me.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    assert all(e.is_manifold for e in bm.edges)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(me.name, me)
    scene.collection.objects.link(ob)
    groups[part].append(ob)
    me.materials.append(palette[mat])
    for f in me.polygons:
        f.use_smooth = True
    mod = ob.modifiers.new('Break drilled edges', 'BEVEL')
    mod.limit_method = 'ANGLE'
    mod.angle_limit = 0.78
    mod.segments = 2
    mod.width = 0.00034 if slots else 0.00046
    mod.harden_normals = True
    mod.use_clamp_overlap = True
    ob.modifiers.new('Ground lands', 'WEIGHTED_NORMAL').keep_sharp = True
    bpy.context.view_layer.update()
    ob.data = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    ob.modifiers.clear()


def rim(c, b, stop):
    # Drop centre, bead seat and rolled flange in one continuous turned profile.
    half = [
        (0, 195),
        (b - 19, 195),
        (b - 12, 196.4),
        (b - 4, 205),
        (b + 3, 206),
        (b + 5, 208),
        (b + 5, 222),
        (b + 4, 224),
        (b + 1.4, 224),
        (b + 0.5, 222),
        (b + 0.5, 215.9),
        (b - 12, 215.9),
        (b - 18, 204),
        (0, 204),
    ]
    profile = half + [(-x, r) for x, r in half[-2:0:-1]]
    turn(c, profile, 'Rim', 0.55, bore=True, n=128)
    for side in (-1, 1):
        w = X * side
        turn(c, [(b + 4.6, 217), (b + 5.3, 217), (b + 5.3, 219), (b + 4.6, 219)], 'Oxide', 0.22, w, True, 128)
        turn(
            c, [(15, 22), (15, 42), (24, 41), (30, 34), (35, 33), (40, 24), (40, 22)], 'Rim', 1.2, w, True, 64
        )
        turn(c, [(38, 10), (38, 21), (stop - 4, 17), (stop, 17), (stop, 10)], 'Oxide', 0.8, w, True, 48)
        turn(c, [(stop - 7, 17), (stop - 7, 18), (stop - 4, 18), (stop - 4, 17)], 'Nickel', 0.4, w, True, 48)
    turn(
        c,
        [(-36, 10), (-36, 24), (-25, 27), (-13, 39), (13, 39), (25, 27), (36, 24), (36, 10)],
        'Enamel',
        1.4,
        bore=True,
        n=72,
    )
    for i in range(10):
        a = (i + 0.5) * pi / 5
        rings = []
        for r, skew, width, depth in [
            (33, -4, 14, 18),
            (49, -9, 12.8, 16),
            (92, -12, 9, 10),
            (152, -3, 7, 8.5),
            (180, 6, 7, 9),
            (193, 13, 10, 12),
            (199, 16, 13, 15),
        ]:
            center = c + circle(a) * r + circle(a + pi / 2) * skew
            rings.append(
                [xyz(center + circle(a + pi / 2) * y + X * z) for y, z in rounded(width, depth, 3, 3)]
            )
        loft('Tapered rib', rings, 'Rim', 0.95)
        for s in (-1, 1):
            q = c + circle(a) * 184 + circle(a + pi / 2) * 8 + X * s * 9
            pad(q, circle(a), circle(a + pi / 2), [(-13, -3), (14, -8), (14, 5)], 5, 'Rim', 1.5)
    turn(
        c + circle(0.1) * 195, [(0, 6), (6, 6), (9, 4), (24, 4), (25, 3.5)], 'Seal', 0.55, -circle(0.1), n=24
    )
    turn(c + circle(0.1) * 174, [(0, 4.2), (9, 4.2)], 'Nickel', 0.5, -circle(0.1), n=20)


for is_front, c, wheel, tire, rotor in [
    (True, front, rg.FW, rg.FT, rg.FD),
    (False, rear, rg.RW, rg.RT, rg.RD),
]:
    part = wheel
    rim(c, 38.1 if is_front else 50.8, 87.88 if is_front else 130.87)
    if is_front:
        turn(c, [(-137, 9.65), (137, 9.65)], 'Nickel', 0.8, n=48)
        for s in (-1, 1):
            cap(c + X * s * 137, X * s, 8)
    part = tire
    b = 38.1 if is_front else 50.8
    prof = rg.profile(is_front)
    # Close beneath the carcass with a recessed inner return.
    turn(
        c,
        prof
        + [
            (b - 6, 216.1),
            (b - 8, 220),
            (b - 12, 233),
            (0, 240),
            (-b + 12, 233),
            (-b + 8, 220),
            (-b + 6, 216.1),
        ],
        'Rubber',
        0,
        bore=True,
        n=256,
    )
    part = rotor
    s = 1 if is_front else -1
    x = 66 if is_front else -88
    o = c + X * x
    r = 150 if is_front else 115
    inner = r - (36 if is_front else 29)
    pierced(o, inner, r, 32 if is_front else 24, 4.6, 3 if is_front else 2, 'Track')
    turn(
        o,
        [(-2, inner - 6), (-2, inner + 0.45), (2, inner + 0.45), (2, inner - 6)],
        'Oxide',
        0.48,
        bore=True,
        n=112,
    )
    turn(o, [(-2, 24), (-2, 54), (2, 54), (2, 24)], 'Oxide', 0.55, bore=True, n=72)
    for i in range(6):
        a = pi * i / 3
        u, v = circle(a), circle(a + pi / 2)
        pad(o, u, v, [(46, -13), (inner, -5), (inner, 15), (inner - 11, 13), (61, 5), (48, 9)], 4, 'Oxide', 1)
        q = o + u * (inner - 5) + v * 5
        turn(q, [(-3.1, 3.3), (-3.1, 7), (3.1, 7), (3.1, 3.3)], 'Nickel', 0.45, bore=True, n=24)
        q = c + u * 39
        turn(q, [(34.8, 6), (abs(x) - 2.1, 6)], 'Rim', 0.7, X * s, n=24)
        cap(q + X * (x + s * 2), X * s, 5.2)
    if is_front:
        part = rg.ABS
        pierced(front + X * 76, 55, 75, 48, 1.7, 1, 'Enamel', True)
        for i in range(6):
            a = (i + 0.5) * pi / 3
            u, v = circle(a), circle(a + pi / 2)
            pad(front + X * 76, u, v, [(46, -4), (56, -7), (56, 7), (46, 4)], 1.7, 'Enamel', 0.55)
            turn(front + u * 50, [(68.08, 3), (75, 3)], 'Oxide', 0.4, n=16)
            cap(front + u * 50 + X * 77, X, 3.2)

# Each brake has two separate cheeks, friction pads and a bridge beyond the OD.
for is_front, c, side, rad, at in [(True, front, 1, 150, 66), (False, rear, -1, 115, 88)]:
    part = rg.FC if is_front else rg.RC
    u = Vector(rg.RADIAL) if is_front else circle(1.07)
    v = Vector((-u.y, u.x, 0))
    w = X * side
    n = 42 if is_front else 32

    def brake(r, t, x):
        return c + u * r + v * t + w * x

    for k in (-1, 1):
        pad(brake(rad - 12, 0, at + 5.35 * k), u, v, rounded(13, n - 8, 5), 5, 'Lining', 0.7)
        pad(brake(rad - 12, 0, at + 9 * k), u, v, rounded(14, n - 5, 4), 2.6, 'Nickel', 0.7)
        contour = [
            (-26, -n + 11),
            (-12, -n),
            (9, -n),
            (23, -n + 10),
            (25, n - 12),
            (15, n),
            (0, n + 1),
            (-21, n - 5),
            (-27, n - 16),
        ]
        # Closed subdivision cage around the piston bores.
        shell = []
        for x, scale in [(9, 0.91), (10, 0.99), (16, 1), (22, 0.95), (23, 0.82)]:
            shell.append([xyz(brake(rad - 10 + r * scale, t * scale, at + x * k)) for r, t in contour])
        loft('Piston housing', shell, 'Case', sub=True)
        for t in [-17, 17] if is_front else [0]:
            turn(brake(rad - 12, t, at), [(10, 15), (18, 17), (22, 16), (23, 14)], 'Case', 1.3, w * k, n=36)
        pad(brake(rad + 7, (n - 9) * k, at), u, v, rounded(5, 10, 3), 39, 'Case', 1.7)
        cap(brake(rad + 7, (n - 9) * k, at + 20), w, 4)
    if is_front:
        for d in (-43, 43):
            p = brake(139.39, d, 98)
            # Heads are part of SliderL. Seat on the annulus beyond each head.
            turn(p, [(0, 4.6), (0, 10), (14, 10), (14, 4.6)], 'Paint', 0.7, u, True, 32)
            pad(brake(149, d * 0.82, 91), u, v, rounded(7, 11, 3), 14, 'Case', 1.4)
        pad(brake(136, 0, 88.5), u, v, rounded(10.6, 31.5, 5), 5, 'Logo', 1.25)
        for t in (-29, 29):
            cap(brake(154, t, 89), w, 4.1)
        turn(brake(147, -47, 80), [(-6, 6), (2, 7), (8, 6, 1), (13, 5)], 'Nickel', 0.55, -v, n=24)
        hose(
            [brake(147, -59, 80), brake(144, -81, 80), brake(119, -105, 83), brake(98, -125, 87)], 3.3, 'Seal'
        )
    else:
        turn(c, [(114, 18.35), (114, 27), (125, 27), (125, 18.35)], 'Case', 1, w, True, 48)
        pad(
            c + w * 118, u, v, [(22, -10), (84, -8), (111, -26), (121, -10), (99, 13), (23, 11)], 9, 'Case', 2
        )
        for t in (-18, 18):
            turn(brake(107, t, 105), [(0, 7), (16, 7)], 'Case', 1, w, n=24)
            cap(brake(107, t, 121), w, 5)
        cap(brake(111, 0, 111), w, 6, 'Oxide')

# Twin clevis bearings. The piston and lower spring seat move with the rod.
top, bottom = map(Vector, [rg.UPPER, rg.LOWER])
down = (bottom - top).normalized()
length = (bottom - top).length
for p, part, width, s in [(top, rg.SHOCK, 16.35, 1), (bottom, 'DamperRod', 15.85, -1)]:
    turn(p, [(-width, 6.1), (-width, 10), (width, 10), (width, 6.1)], 'Nickel', 0.6, bore=True, n=48)
    turn(p, [(-13, 10), (-13, 15), (13, 15), (13, 10)], 'Case', 1, bore=True, n=48)
    turn(p, [(10, 10), (18, 10), (26, 13), (32, 13)], 'Oxide', 1, s * down, n=36)
part = rg.SHOCK
turn(top, [(29, 15), (37, 19), (55, 19), (58, 16), (137, 16), (147, 13)], 'Case', 1.3, down, n=56)
for h in range(40, 61, 3):
    turn(top, [(h, 18), (h + 0.6, 19.6), (h + 1.4, 19.6), (h + 2, 18)], 'Nickel', 0, down, True, 48)
turn(top, [(53, 17), (53, 26), (64, 26), (64, 17)], 'Adjuster', 0.8, down, True, 60)
for i in range(12):
    t = pi * i / 6
    radial = down.cross(X) * cos(t) + X * sin(t)
    pad(top + down * 58 + radial * 26, down, radial, rounded(5, 2.4, 1), 6, 'Adjuster', 0.8)
turn(top, [(64, 16), (64, 29), (69, 29), (69, 16)], 'Nickel', 0.75, down, True, 64)
res = top - X * 53
turn(res, [(45, 15), (51, 20), (127, 20), (134, 17), (136, 12)], 'Paint', 1.5, down, n=48)
for j in (54, 122):
    turn(res, [(j, 19), (j, 20.5), (j + 4, 20.5), (j + 4, 19)], 'Adjuster', 0.5, down, True, 48)
hose([top + down * 42 - X * 12, res + down * 41, res + down * 66], 6.5, 'Oxide')
cap(res + down * 45, -down, 8, 'Adjuster')
part = 'DamperRod'
turn(bottom, [(25, 10), (40, 10), (44, 8), (138, 8)], 'Chrome', 0.55, -down, n=40)
turn(bottom, [(35, 11), (35, 25), (39, 29), (44, 29), (44, 9)], 'Nickel', 0.7, -down, n=60)
turn(bottom, [(43, 10), (43, 17), (53, 17), (60, 13), (60, 10)], 'Seal', 0.9, -down, True, 40)
part = 'Coil'
rings = []
for i in range(281):
    t = i / 280
    theta = t * 2 * pi * 7.5
    radial = X * cos(theta) + down.cross(X) * sin(theta)
    center = top + down * (73 + (length - 121) * t) + radial * 24
    rings.append([xyz(center + (radial * cos(j * pi / 8) + down * sin(j * pi / 8)) * 4.1) for j in range(16)])
loft('Helical spring', rings, 'Spring', 0.35)

# Final drive. The two sprockets and the chain use separate local motions.
for part, c, r, teeth in [
    (rg.DRIVE, rear + rg.OUTPUT[2] * X, rg.LARGE, 43),
    ('Countershaft', Vector(rg.OUTPUT), rg.SMALL, 15),
]:
    outer, inner = r - 4, r * 0.77
    turn(c, [(-3, inner), (-3, outer), (3, outer), (3, inner)], 'Oxide', 0.6, bore=True, n=teeth * 3)
    for j in range(teeth):
        u = circle(2 * pi * j / teeth)
        pad(
            c + u * (r - 1.5),
            u,
            Vector((-u.y, u.x, 0)),
            [(-4, -4), (-1, -3), (5, -1.6), (5, 1.6), (-1, 3), (-4, 4)],
            5.5,
            'Oxide',
            0.48,
        )
    if part == rg.DRIVE:
        turn(c, [(-23, 21.3), (-23, 44), (-8, 51), (-4, 55), (4, 55), (4, 21.3)], 'Rim', 1, bore=True, n=64)
        for i in range(6):
            a = pi * i / 3
            u, v = circle(a), circle(a + pi / 2)
            for side in (-1, 1):
                pad(
                    c,
                    u,
                    v,
                    [(48, -6 * side), (88, 14 * side), (88, 28 * side), (50, 10 * side)],
                    6,
                    'Oxide',
                    0.95,
                )
            turn(c + u * 43, [(4, 9), (6, 9), (7, 6.5, 1), (14, 6.5, 1), (15, 5.8, 1)], 'Nickel', 0.5, n=24)
            turn(c + u * 43, [(15, 3.8), (17, 3.8)], 'Oxide', 0.45, n=20)
            turn(rear + u * 30, [(40.15, 8.4), (65, 8.4)], 'Case', 0.9, n=24)
    else:
        turn(c, [(-10, 13), (-4, 32), (4, 32), (5, 11, 1), (10, 11, 1)], 'Oxide', 0.8, n=36)
        cap(c + X * 10, X, 7)

# Reuse one bevelled plate and pin set for each link parity. The exported
# vertex attribute keeps a rigid link together as the path changes in Three.js.
part = 'RollerChain'
path = np.array(rg.chain_path())
delta = np.roll(path, -1, axis=0) - path
run = np.r_[0, np.cumsum(np.linalg.norm(delta, axis=1))]


def sample(q):
    d = q % run[-1]
    i = np.searchsorted(run, d, side='right') - 1
    f, h = path[i] + delta[i] * ((d - run[i]) / (run[i + 1] - run[i]))
    return Vector((f, h, rg.OUTPUT[2]))


print('Chain path mm', run[-1], flush=True)
for j in range(104):
    p = sample(j * run[-1] / 104)
    q = sample((j + 1) * run[-1] / 104)
    u = (q - p).normalized()
    v = Vector((-u.y, u.x, 0))
    start = len(groups[part])
    for s in (-1, 1):
        outline = [
            (-8, -5),
            (-3, -3.9),
            (3, -3.9),
            (8, -5),
            (11, -4),
            (12.4, -2),
            (12.4, 2),
            (11, 4),
            (8, 5),
            (3, 3.9),
            (-3, 3.9),
            (-8, 5),
            (-11, 4),
            (-12.4, 2),
            (-12.4, -2),
            (-11, -4),
        ]
        pad(
            (p + q) * 0.5 + X * (s * (5.15 + 1.9 * (j % 2))),
            u,
            v,
            outline,
            1.55,
            'Zinc' if j % 2 else 'Oxide',
            0.31,
        )
    turn(
        p,
        [
            (-8.8, 2.9),
            (-8.45, 3.25),
            (-7.8, 3.25),
            (-7.45, 2.85),
            (7.45, 2.85),
            (7.8, 3.25),
            (8.45, 3.25),
            (8.8, 2.9),
        ],
        'Nickel',
        0,
        n=12,
    )
    turn(p, [(-4.15, 3.45), (-3.7, 4.25), (3.7, 4.25), (4.15, 3.45)], 'Oxide', 0, n=12)
    for ob in groups[part][start:]:
        ob.data = ob.data.copy()
        attr = ob.data.attributes.new('_LINK', 'FLOAT', 'POINT')
        attr.data.foreach_set('value', np.full(len(ob.data.vertices), j, dtype='f'))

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
    if name in rg.CHILDREN:
        ob['parentPart'] = rg.CHILDREN[name]
    if name in rg.PIVOTS:
        scene.cursor.location = xyz(rg.PIVOTS[name])
        bpy.ops.object.origin_set(type='ORIGIN_CURSOR')

    if name == 'RollerChain':
        ob['drivePath'] = [v * 0.001 for p in path for v in p]
        ob['links'] = 104
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    assert all(e.is_manifold for e in bm.edges), name
    print(name, len(ob.data.loop_triangles), 'triangles', flush=True)
    bm.free()
    parts.append(ob)
verify(refs, parts)
for ob in refs:
    bpy.data.objects.remove(ob, do_unlink=True)
bpy.ops.wm.save_as_mainfile(filepath=str(D / 'block.blend'))
