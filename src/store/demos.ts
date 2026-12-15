import { useShowroom, type DemoKey } from './useShowroom';

/**
 * Kinematic demos. The HUD owns the on/off state; the animation itself belongs to
 * the asset pipeline (rigged .glb nodes driven from src/shaders/ or a useFrame hook).
 *
 * An animation driver needs three calls:
 *
 *   setDemoReady('drivetrain', true)   // once its rig is loaded: enables the HUD toggle hint
 *   useDemo('drivetrain')              // inside React: re-renders when the toggle flips
 *   getDemo('drivetrain')              // inside useFrame: read without subscribing
 */
export const DEMOS: readonly { key: DemoKey; label: string; hint: string }[] = [
  { key: 'ignition', label: 'Ignition Key-On', hint: 'Instrument sweep and lighting self-check' },
  { key: 'drivetrain', label: 'Drivetrain Spin', hint: 'Crank, clutch, chain and rear wheel turning together' },
  { key: 'suspension', label: 'Suspension Travel', hint: 'Rear suspension cycling through its 130 mm of wheel travel' },
];

/** Subscribe a component to one demo's on/off state. */
export function useDemo(key: DemoKey): boolean {
  return useShowroom((state) => state.demos[key]);
}

/** Read one demo's state without subscribing (for useFrame loops). */
export function getDemo(key: DemoKey): boolean {
  return useShowroom.getState().demos[key];
}

/** Declare that the animation for a demo is loaded and will respond to its toggle. */
export function setDemoReady(key: DemoKey, ready: boolean): void {
  useShowroom.getState().setDemoReady(key, ready);
}
