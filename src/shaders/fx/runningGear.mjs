import * as T from 'three'

export const driveId = 'PART_DRIVE_CHAIN_SPROCKET'
const frontIds = [
  'PART_WHEEL_FRONT_17_ALLOY',
  'PART_TIRE_FRONT_METZELER',
  'PART_BRAKE_FRONT_DISC_300MM',
  'PART_BRAKE_ABS_TONE_RING_F',
]
const rearIds = ['PART_WHEEL_REAR_17_ALLOY', 'PART_TIRE_REAR_METZELER', 'PART_BRAKE_REAR_DISC_230MM', driveId]
const axis = new T.Vector3(1, 0, 0)
const pivot = new T.Vector3(0, 0.387, -0.202)
const axle = new T.Vector3(0, 0.3059, -0.6885)
const relative = axle.clone().sub(pivot)
export function travelAngle(fraction) {
  return (
    Math.asin((relative.y + fraction * 0.13) / relative.length()) - Math.asin(relative.y / relative.length())
  )
}

// Sample the exported guide by arc length. Each pair of pins defines a
// rigid transform, shared by the two side plates, roller and pin of one link.
function conveyor(chain) {
  const { links } = chain.userData
  const drivePath = chain.userData.drivePath.slice()
  drivePath.splice(8, 0, -0.204, 0.4254)
  const ids = Uint8Array.from(chain.geometry.attributes._link.array, Math.round)
  const streams = ['position', 'normal', 'tangent'].map((key) => {
    const attr = chain.geometry.attributes[key]
    return { attr, base: attr.array.slice() }
  })
  const points = new Float64Array(drivePath)
  const lengths = new Float64Array(points.length / 2 + 1)
  function poses(phase, shift, travel) {
    points.set(drivePath)
    // Rear tangent and rear wrap move with the axle. The top guide rises
    // over the swingarm while the countershaft and lower guide stay fixed.
    for (let i = 0; i < points.length; i += 2) {
      if (i === 0 || i >= points.length - 192) {
        points[i] += shift.z
        points[i + 1] += shift.y
      }
    }
    points[3] += 0.04 * travel
    points[5] += 0.02 * travel
    points[7] += 0.0075 * travel
    for (let i = 0; i < points.length; i += 2) {
      const k = (i + 2) % points.length
      lengths[i / 2 + 1] = lengths[i / 2] + Math.hypot(points[k] - points[i], points[k + 1] - points[i + 1])
    }
    const length = lengths[points.length / 2]
    const pins = Array.from({ length: links }, (_, i) => {
      const arc = (T.MathUtils.euclideanModulo(i + phase, links) * length) / links
      let j = 0
      while (j < lengths.length - 2 && lengths[j + 1] <= arc) j++
      const t = (arc - lengths[j]) / (lengths[j + 1] - lengths[j])
      const k = (2 * j + 2) % points.length
      return {
        y: T.MathUtils.lerp(points[2 * j + 1], points[k + 1], t) - axle.y,
        z: T.MathUtils.lerp(points[2 * j], points[k], t) - axle.z,
      }
    })
    for (let i = 0; i < links; i++) {
      const p = pins[i],
        q = pins[(i + 1) % links]
      p.angle = Math.atan2(q.z - p.z, q.y - p.y)
    }
    return pins
  }
  const rest = poses(0, new T.Vector3(), 0)
  let lastPhase = 0,
    lastTravel = 0
  return (phase, shift, travel) => {
    if (lastPhase === phase && lastTravel === travel) return
    lastPhase = phase
    lastTravel = travel
    const transforms = poses(phase, shift, travel).map((p, i) => {
      const r = rest[i],
        c = Math.cos(p.angle - r.angle),
        s = Math.sin(p.angle - r.angle)
      return { c, s, y: p.y - c * r.y + s * r.z, z: p.z - s * r.y - c * r.z }
    })
    for (const { attr, base } of streams) {
      const position = attr === streams[0].attr
      for (let i = 0, j = 0; i < ids.length; i++, j += attr.itemSize) {
        const a = transforms[ids[i]],
          y = base[j + 1],
          z = base[j + 2]
        attr.array[j + 1] = a.c * y - a.s * z + (position ? a.y : 0)
        attr.array[j + 2] = a.s * y + a.c * z + (position ? a.z : 0)
      }
      attr.needsUpdate = true
    }
    chain.geometry.boundingBox = null
    chain.geometry.computeBoundingSphere()
  }
}

export function runningGear(find) {
  const drive = find(driveId),
    shock = find('PART_SUSP_REAR_MONOSHOCK')
  const rod = shock?.getObjectByName('DamperRod'),
    coil = shock?.getObjectByName('Coil')
  const counter = drive?.getObjectByName('Countershaft'),
    chain = drive?.getObjectByName('RollerChain')
  const front = frontIds.map(find),
    rear = rearIds.map(find)
  const fc = find('PART_BRAKE_FRONT_CALIPER_BYBRE'),
    rc = find('PART_BRAKE_REAR_CALIPER_BYBRE')
  if (![...front, ...rear, fc, rc, rod, coil, counter, chain].every(Boolean)) return null
  const output = counter.position.clone(),
    move = conveyor(chain)
  const shift = new T.Vector3(),
    bottom = new T.Vector3()
  const top = new T.Vector3(0, 0.65, -0.193),
    lower = rod.position.clone().add(top).sub(pivot)
  const length = rod.position.length(),
    down = rod.position.clone().normalize()
  const spring = coil.geometry.attributes.position,
    base = spring.array.slice()
  let lastTravel = 0
  function compress(angle, travel) {
    if (lastTravel === travel) return
    lastTravel = travel
    bottom.copy(lower).applyAxisAngle(axis, angle).add(pivot).sub(top)
    const span = bottom.length()
    shock.quaternion.setFromUnitVectors(down, bottom.normalize())
    rod.position.copy(down).multiplyScalar(span)
    // Move the seats along the shock axis, leaving the spring radius intact.
    for (let i = 0; i < base.length; i += 3) {
      const u = base[i + 1] * down.y + base[i + 2] * down.z
      const delta = (span - length) * T.MathUtils.clamp((u - 0.073) / (length - 0.121), 0, 1)
      spring.array[i + 1] = base[i + 1] + down.y * delta
      spring.array[i + 2] = base[i + 2] + down.z * delta
    }
    spring.needsUpdate = true
    coil.geometry.boundingBox = null
    coil.geometry.computeBoundingSphere()
  }
  return {
    // PartsRig already poses the axle attachments in the viewer. Standalone
    // inspection supplies the fork stroke and poses them here after explode.
    update(distance, travel, stroke) {
      const angle = travelAngle(travel)
      shift.copy(relative).applyAxisAngle(axis, angle).sub(relative)
      for (const o of front) o.rotation.x = distance / 0.2929
      const spin = distance / 0.3059
      for (const o of rear) o.rotation.x = spin
      if (stroke) {
        for (const o of [...front, fc]) o.position.addScaledVector(stroke, travel)
        for (const o of [...rear.slice(0, -1), rc]) o.position.add(shift)
      }
      drive.position.add(shift)
      chain.rotation.x = -spin
      chain.position.copy(shift).negate().applyAxisAngle(axis, -spin)
      counter.position.copy(output).sub(shift).applyAxisAngle(axis, -spin)
      counter.rotation.x = spin * (43 / 15 - 1)
      move((spin * 43) / (2 * Math.PI), shift, travel)
      compress(angle, travel)
    },
    dispose() {
      this.update(0, 0)
    },
  }
}
