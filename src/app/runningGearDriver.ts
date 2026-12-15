import type { Object3D } from 'three';
import { driveId, runningGear } from '../shaders/fx/runningGear.mjs';
import { drivetrainState } from './drivetrain';
import { suspensionState } from './kinematics';
import { explodeState, partRegistry } from './partRegistry';

/**
 * Poses module 04's running gear (wheels, discs, ABS ring, sprockets, the 104-link chain,
 * damper rod and coil) from the viewer's own drivetrain and suspension state.
 *
 * The asset pipeline's built-in driver (src/shaders/fx/frontEnd.mjs) poses the same rig,
 * but only at a fixed speed with an instant start and stop. The store keeps that driver's
 * `demos.drivetrain` flag off, so it holds the gear at zero distance and still handles
 * suspension; this runs straight after it each frame and applies the spin with its
 * run-up and coast-down. Call it once per frame, after that driver and before drawing.
 */
const MOVED = [
  'PART_WHEEL_FRONT_17_ALLOY',
  'PART_TIRE_FRONT_METZELER',
  'PART_BRAKE_FRONT_DISC_300MM',
  'PART_BRAKE_ABS_TONE_RING_F',
  'PART_WHEEL_REAR_17_ALLOY',
  'PART_TIRE_REAR_METZELER',
  'PART_BRAKE_REAR_DISC_230MM',
  'PART_SUSP_REAR_MONOSHOCK',
  driveId,
];

let gear: ReturnType<typeof runningGear> = null;
let driveObject: Object3D | undefined;
/** Building at rest was tried for this drive object and the rig's parts were not all there. */
let unavailable = false;
const find = (id: string) => partRegistry.get(id)?.object;

/**
 * True while module 04 is loaded but its rig is not built yet. The suspension demo must
 * settle to rest and wait: a cycling suspension is never exactly at zero travel.
 */
export function runningGearNeedsRest(): boolean {
  const drive = partRegistry.get(driveId);
  return drive?.compiled === true && !unavailable && (!gear || drive.object !== driveObject);
}

/**
 * @param sceneAlreadyUpdated true when called after three has updated world matrices for
 *   this frame (from `scene.onBeforeRender`); the moved parts are then updated here.
 */
export function poseRunningGear(sceneAlreadyUpdated: boolean): void {
  const drive = partRegistry.get(driveId);
  if (drive?.object !== driveObject) {
    driveObject = drive?.object;
    gear = null;
    unavailable = false;
  }
  if (!drive?.compiled) return;
  // The rig records its rest shapes when it is built, so build it only at rest.
  // (PartsRig holds the suspension demo at rest until this has happened.)
  if (!gear && !unavailable && suspensionState.travel === 0) {
    gear = runningGear(find);
    unavailable = !gear;
  }
  if (!gear) return;

  drive.object.position.copy(drive.basePosition).addScaledVector(drive.explodeLocal, explodeState.amount);
  gear.update(drivetrainState.distance, suspensionState.travel);
  if (sceneAlreadyUpdated) for (const id of MOVED) find(id)?.updateMatrixWorld(true);
}
