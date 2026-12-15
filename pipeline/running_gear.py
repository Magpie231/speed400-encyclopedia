"""Wheel geometry and running-gear datums, in mm (forward, height, left)."""

from math import sin, cos, pi, sqrt, atan2, acos, hypot

MODULE = '04_wheels_brakes_rear'
FW, FT, FD, FC, ABS, RW, RT, RD, RC, SHOCK, DRIVE = ROOTS = [
    'PART_' + s
    for s in (
        'WHEEL_FRONT_17_ALLOY',
        'TIRE_FRONT_METZELER',
        'BRAKE_FRONT_DISC_300MM',
        'BRAKE_FRONT_CALIPER_BYBRE',
        'BRAKE_ABS_TONE_RING_F',
        'WHEEL_REAR_17_ALLOY',
        'TIRE_REAR_METZELER',
        'BRAKE_REAR_DISC_230MM',
        'BRAKE_REAR_CALIPER_BYBRE',
        'SUSP_REAR_MONOSHOCK',
        'DRIVE_CHAIN_SPROCKET',
    )
]
CHILDREN = {'DamperRod': SHOCK, 'Coil': SHOCK, 'Countershaft': DRIVE, 'RollerChain': DRIVE}
FRONT_AXLE = (688.5, 292.9, 0)
REAR_AXLE = (-688.5, 305.9, 0)
UPPER = (-193, 650, 0)
LOWER = (-292, 439, 0)
OUTPUT = (-104.284, 404.838, 85)
PITCH = 15.875
LARGE, SMALL = [PITCH * n / (2 * pi) for n in (43, 15)]
RADIAL = (-0.92, sqrt(1 - 0.92**2), 0)
TANGENT = (RADIAL[1], 0.92, 0)
PIVOTS = {
    FW: FRONT_AXLE,
    FT: FRONT_AXLE,
    FD: FRONT_AXLE,
    ABS: FRONT_AXLE,
    RW: REAR_AXLE,
    RT: REAR_AXLE,
    RD: REAR_AXLE,
    DRIVE: REAR_AXLE,
    SHOCK: UPPER,
    'Coil': UPPER,
    'DamperRod': LOWER,
    'Countershaft': OUTPUT,
    'RollerChain': REAR_AXLE,
}


def profile(front):
    """From negative to positive bead via the crown. Smooth tangent shoulders."""
    w = 55 if front else 75
    b = 38.1 if front else 50.8
    radius = 292.9 if front else 305.9
    half = [(w * sin(pi * i / 48), radius - (radius - 247) * (1 - cos(pi * i / 48))) for i in range(25)]
    half.extend(
        [(w - 0.35, 242), (w - 1.8, 237), (b + 5, 227), (b - 0.5, 224), (b - 0.7, 220), (b - 1, 216.1)]
    )
    return [(-x, r) for x, r in half[:0:-1]] + half


def chain_path(rear=REAR_AXLE):
    """Closed outer tangents with a low return guide below the engine mount."""
    a, b = rear, OUTPUT
    d = hypot(b[0] - a[0], b[1] - a[1])
    u = atan2(b[1] - a[1], b[0] - a[0]) + acos((LARGE - SMALL) / d)

    def arc(center, r, angle):
        return (center[0] + r * cos(angle), center[1] + r * sin(angle))

    # Lower guide moves with the swingarm at its rear and tapers to the fixed shoe.
    g = (-193, 303)
    low = atan2(g[1] - a[1], g[0] - a[0]) - acos(LARGE / hypot(g[0] - a[0], g[1] - a[1]))
    exit_angle = atan2(g[1] - b[1], g[0] - b[0]) + acos(SMALL / hypot(g[0] - b[0], g[1] - b[1]))
    p = arc(b, SMALL, exit_angle)
    end = arc(a, LARGE, low)
    return (
        [arc(a, LARGE, u), (-310, 432), (-255, 431), (-217, 425.4), (-180, 425.4)]
        + [arc(b, SMALL, u + (exit_angle - u) * i / 48) for i in range(48)]
        + [p, (-173, 311), g, (-228, 304), end]
        + [arc(a, LARGE, low + (u - 2 * pi - low) * i / 96) for i in range(1, 96)]
    )


# Atlas coordinates start at the bottom left. U is always the running direction.
TIRE_STRIPS = {FT: (12, 3880), RT: (552, 4032)}
DISC_STRIPS = {FD: (1250, 150, 36, 2120), RD: (1250, 115, 29, 1640)}


def tread_v(front):
    points = profile(front)
    vs = [12 if front else 552]
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        vs.append(vs[-1] + hypot(x1 - x0, y1 - y0) * 2.1)
    return vs
