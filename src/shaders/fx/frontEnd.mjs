import { runningGear, driveId } from './runningGear.mjs'
import * as T from 'three'

const carried = [
  'PART_WHEEL_FRONT_17_ALLOY',
  'PART_TIRE_FRONT_METZELER',
  'PART_BRAKE_FRONT_DISC_300MM',
  'PART_BRAKE_FRONT_CALIPER_BYBRE',
  'PART_BRAKE_ABS_TONE_RING_F',
  'PART_BODY_FENDER_FRONT',
]

// Work in the local space of the seven catalog meshes, so selection and explode
// can still own their root transforms. Travel is measured along the rake.
export function frontEnd(find, warmup) {
  const needle = find('PART_INSTRUMENTS_SPEEDO_LCD')?.getObjectByName('Needle')
  const lcd = find('PART_INSTRUMENTS_SPEEDO_LCD')?.getObjectByName('LCD')?.material
  const led = find('PART_LIGHTING_HEADLIGHT_LED')?.getObjectByName('DRL')?.material
  const legs = ['L', 'R'].map((side) =>
    find('PART_SUSP_FRONT_FORK_USD_' + side)?.getObjectByName('Slider' + side),
  )
  if (!needle || !lcd || !led || !legs.every(Boolean)) return null
  const homes = legs.map((o) => o.position.clone())
  const axis = new T.Vector3(...needle.userData.axis)
  const stroke = new T.Vector3(...legs[0].userData.axis).multiplyScalar(legs[0].userData.stroke)
  const brightness = [led.emissiveIntensity, lcd.emissiveIntensity]
  // Bodywork can arrive after the instrument and headlight modules.
  let tail, tailIntensity
  const rest = needle.quaternion.clone()
  const q = new T.Quaternion()
  const smooth = T.MathUtils.smoothstep
  return {
    stroke,
    update(time, travel) {
      const guide = find('PART_BODY_TAIL_TIDY_LED')?.getObjectByName('TailGuide')?.material
      if (guide !== tail) {
        if (tail) tail.emissiveIntensity = tailIntensity
        tail = guide
        tailIntensity = tail?.emissiveIntensity
      }
      if (tail) tail.emissiveIntensity = tailIntensity * smooth(time, 0, 0.22)
      const sweep = smooth(time, 0, 0.75) - smooth(time, 0.82, 1.55)
      needle.quaternion.copy(rest).multiply(q.setFromAxisAngle(axis, -needle.userData.sweep * sweep))
      if (warmup) warmup.value = smooth(time, 0, 0.55)
      led.emissiveIntensity = brightness[0] * smooth(time, 0, 0.32)
      lcd.emissiveIntensity = brightness[1] * smooth(time, 0.45, 1.25)
      legs.forEach((o, i) => o.position.copy(homes[i]).addScaledVector(stroke, travel))
    },
    dispose() {
      this.update(0, 0)
      if (tail) tail.emissiveIntensity = tailIntensity
      if (warmup) warmup.value = 1
      ;[led.emissiveIntensity, lcd.emissiveIntensity] = brightness
    },
  }
}

// Called after PartsRig has reset and posed the catalog roots for this frame.
export function viewerFront(
  { partRegistry, explodeState },
  { useShowroom },
  { suspensionState, drivetrainState },
) {
  let gear,
    previousDrive,
    distance = 0
  let rig,
    previous,
    time = -1
  const shift = new T.Vector3()
  const find = (id) => partRegistry.get(id)?.object
  return {
    update(dt, speed) {
      const current = find('PART_INSTRUMENTS_SPEEDO_LCD')
      const state = useShowroom.getState()
      if (current !== previous || (!rig && partRegistry.get('PART_INSTRUMENTS_SPEEDO_LCD')?.compiled)) {
        rig?.dispose()
        previous = current
        const light = partRegistry.get('PART_LIGHTING_HEADLIGHT_LED')
        rig = frontEnd(find, light?.materials.find((r) => r.material.name === 'DRL')?.u?.warmup)
        state.setDemoReady('ignition', !!rig)
        time = -1
      }
      const drive = partRegistry.get(driveId)
      if (drive?.object !== previousDrive || (!gear && drive?.compiled)) {
        gear?.dispose()
        previousDrive = drive?.object
        gear = drive?.compiled ? runningGear(find) : null
        state.setDemoReady('drivetrain', !!gear)
        distance = 0
      }
      if (gear) {
        // A supplied multiplier owns this step, including coast after switch-off.
        // Otherwise use the viewer's audio clock, or the original binary toggle.
        if (speed === undefined && drivetrainState) distance = drivetrainState.distance
        else {
          const factor = speed ?? (state.demos.drivetrain ? 1 : 0)
          if (Number.isFinite(factor)) distance += Math.min(dt, 0.1) * 0.85 * factor
        }
        drive.object.position
          .copy(drive.basePosition)
          .addScaledVector(drive.explodeLocal, explodeState.amount)
        gear.update(distance, suspensionState.travel)
      }
      if (!rig) return
      time = state.demos.ignition ? (time < 0 ? 0 : time + dt) : -1
      const travel = suspensionState.travel
      rig.update(time, travel)
      for (const id of carried) {
        const rec = partRegistry.get(id)
        if (!rec) continue
        const offset = shift.copy(rig.stroke).applyQuaternion(rec.parentInverse).divide(rec.parentScale)
        rec.object.position
          .copy(rec.basePosition)
          .addScaledVector(rec.explodeLocal, explodeState.amount)
          .addScaledVector(offset, travel)
      }
    },
    dispose() {
      rig?.dispose()
      gear?.dispose()
      if (gear) useShowroom.getState().setDemoReady('drivetrain', false)
      useShowroom.getState().setDemoReady('ignition', false)
    },
  }
}
