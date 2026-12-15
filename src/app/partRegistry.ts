import { Box3, Color, Vector3, type Object3D, type Quaternion } from 'three';
import type { Part } from '../store/catalog';
import type { MaterialRecord } from './partVisuals';

/** Runtime handle on one clickable `PART_*` node, whatever produced it (GLB or dev proxy). */
export interface PartRecord {
  part: Part;
  object: Object3D;
  /** Local position with the bike assembled. */
  basePosition: Vector3;
  /** Local rotation with the bike assembled and at rest. */
  baseQuaternion: Quaternion;
  /** Turns a bike-space offset into the node's parent space (inverse parent rotation, parent scale). */
  parentInverse: Quaternion;
  parentScale: Vector3;
  /** True for compiled .glb geometry, false for a dev proxy stand-in. */
  compiled: boolean;
  /** `explode_vector` (metres, bike space) expressed in the node's parent space. */
  explodeLocal: Vector3;
  /** World-space bounds with the bike assembled. */
  restBox: Box3;
  materials: MaterialRecord[];
  glow: number;
  ghost: number;
  accent: Color;
  pickable: boolean;
}

export const partRegistry = new Map<string, PartRecord>();

/** How far apart the bike currently is: 0 assembled, 1 fully exploded (smoothed). */
export const explodeState = { amount: 0 };

let scanRequested = true;

/** Call after adding or removing geometry that may contain `PART_*` nodes. */
export function requestPartScan(): void {
  scanRequested = true;
}

export function consumeScanRequest(): boolean {
  const requested = scanRequested;
  scanRequested = false;
  return requested;
}

const size = new Vector3();

/**
 * World-space centre and bounding radius of a part at a given explode amount.
 * Used by the camera so it can aim at where a part is going, not where it is.
 */
export function partFocus(id: string, explodeAmount: number, center: Vector3): number | null {
  const record = partRegistry.get(id);
  if (!record || record.restBox.isEmpty()) return null;
  record.restBox.getCenter(center);
  center.addScaledVector(
    new Vector3(...record.part.explode_vector),
    explodeAmount,
  );
  return record.restBox.getSize(size).length() / 2;
}
