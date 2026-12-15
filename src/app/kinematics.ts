import { MathUtils, Quaternion, Vector3 } from 'three';

/**
 * Rear suspension travel for the compiled chassis.
 *
 * The swingarm node in 01_chassis_frame.glb has its origin on the transverse pivot
 * bearing axis, so compressing the suspension is a rotation of that node about X.
 * The geometry constants are the ones in src/shaders/fx/inspection.mjs (which keeps
 * its `travelAngle` private): full travel lifts the rear axle 130 mm vertically.
 */
export const SWINGARM_ID = 'PART_CHASSIS_SWINGARM_ALU';
export const REAR_TRAVEL_M = 0.13;

/** Parts carried on the rear axle. PartsRig moves these with it; the chain and sprockets are
 *  moved by the pipeline's running-gear rig, and the shock is compressed by it. */
export const AXLE_CARRIED: ReadonlySet<string> = new Set([
  'PART_WHEEL_REAR_17_ALLOY',
  'PART_TIRE_REAR_METZELER',
  'PART_BRAKE_REAR_DISC_230MM',
  'PART_BRAKE_REAR_CALIPER_BYBRE',
]);

/** Rear axle relative to the pivot, metres: (Y, Z) = (axle height - pivot height, axle Z - pivot Z). */
const AXLE_Y = 0.3059 - 0.387;
const AXLE_Z = -(0.6885 - 0.202);
const ARM_LENGTH = Math.hypot(AXLE_Y, AXLE_Z);
const REST_ANGLE = Math.asin(AXLE_Y / ARM_LENGTH);
const X_AXIS = new Vector3(1, 0, 0);
const CYCLE_SECONDS = 3.2;

/** Swingarm rotation about +X (radians) for a travel fraction 0..1. */
export function swingarmAngle(fraction: number): number {
  return Math.asin((AXLE_Y + MathUtils.clamp(fraction, 0, 1) * REAR_TRAVEL_M) / ARM_LENGTH) - REST_ANGLE;
}

export function swingarmQuaternion(fraction: number, out: Quaternion): Quaternion {
  return out.setFromAxisAngle(X_AXIS, swingarmAngle(fraction));
}

/** How far the rear axle has moved from rest, in bike space, for a travel fraction 0..1. */
export function axleOffset(fraction: number, out: Vector3): Vector3 {
  const angle = swingarmAngle(fraction);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return out.set(0, AXLE_Y * cos - AXLE_Z * sin - AXLE_Y, AXLE_Y * sin + AXLE_Z * cos - AXLE_Z);
}

/** Current travel fraction, 0 (rest) to 1 (130 mm at the axle). Read by anything that follows the swingarm. */
export const suspensionState = { travel: 0 };

let phase = 0;
let running = false;

/** Advance the demo: cycles rest -> full travel -> rest while on, and settles to rest when off. */
export function stepSuspension(on: boolean, dt: number): number {
  if (on) {
    // Pick the cycle up from wherever the arm is, so switching on mid-settle never jumps.
    if (!running) phase = Math.acos(1 - 2 * suspensionState.travel) / (Math.PI * 2);
    running = true;
    phase = (phase + dt / CYCLE_SECONDS) % 1;
    suspensionState.travel = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  } else {
    running = false;
    suspensionState.travel = MathUtils.damp(suspensionState.travel, 0, 6, dt);
    if (suspensionState.travel < 1e-4) suspensionState.travel = 0;
  }
  return suspensionState.travel;
}
