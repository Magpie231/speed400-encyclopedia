/**
 * Drivetrain Spin: how fast the running gear is turning and how far it has rolled.
 *
 * One clock for picture and sound. The render loop advances it, the running-gear rig
 * poses the wheels, sprockets and chain from `distance`, and the audio engine plays
 * the chain loop at `speed` times its recorded rate, so tooth for tooth they agree.
 */

/** Surface speed at full spin, m/s. The asset pipeline's rig uses the same figure, and
 *  scripts/audio/sfx_common.py builds drivetrain_xring_spin at the tooth rate it gives. */
export const DRIVE_SPEED_MPS = 0.85;
const SPIN_UP_SECONDS = 1.3;
const COAST_DOWN_SECONDS = 2.4;

export const drivetrainState = {
  /** Fraction of full speed, 0..1, eased at both ends. */
  speed: 0,
  /** Distance rolled at the tyre, metres. */
  distance: 0,
};

let ramp = 0;

/** Advance by `dt` seconds: spin up while on, coast down when off. */
export function stepDrivetrain(on: boolean, dt: number): void {
  ramp = on ? Math.min(1, ramp + dt / SPIN_UP_SECONDS) : Math.max(0, ramp - dt / COAST_DOWN_SECONDS);
  drivetrainState.speed = ramp * ramp * (3 - 2 * ramp);
  drivetrainState.distance += drivetrainState.speed * DRIVE_SPEED_MPS * dt;
}
