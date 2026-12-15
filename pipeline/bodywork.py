"""Catalog names and mounting datums in millimetres (forward, height, left)."""

MODULE = '05_bodywork_ergonomics'
TANK, SEAT, FENDER, SIDES, TAIL = ROOTS = [
    'PART_BODY_' + s for s in ('FUEL_TANK_13L', 'SEAT_RIBBED', 'FENDER_FRONT', 'SIDE_PANELS', 'TAIL_TIDY_LED')
]
CHILDREN = {'TailLens': TAIL, 'TailGuide': TAIL}
WHEELS = '04_wheels_brakes_rear'
# From wheelbase midpoint to plate centre. The lower reflector extends
# another 33.73 mm to the rear extremity at Z = -1074.6 mm.
PLATE_SETBACK = 1040.87
