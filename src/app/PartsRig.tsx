import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  Box3,
  Color,
  MathUtils,
  Quaternion,
  Vector3,
  type Group,
  type Intersection,
  type Mesh,
  type Object3D,
} from 'three';
import { getPart, relatedIdsOf } from '../store/catalog';
import { stepDrivetrain } from './drivetrain';
import { runningGearNeedsRest } from './runningGearDriver';
import { useShowroom } from '../store/useShowroom';
import {
  AXLE_CARRIED,
  SWINGARM_ID,
  axleOffset,
  stepSuspension,
  swingarmQuaternion,
} from './kinematics';
import {
  consumeScanRequest,
  explodeState,
  partRegistry,
  requestPartScan,
  type PartRecord,
} from './partRegistry';
import {
  ACCENT_HOVER,
  ACCENT_RELATED,
  ACCENT_SELECTED,
  getPartVisualDriver,
  type MaterialRecord,
} from './partVisuals';

const CLICK_SLOP_PX = 5;
const parentQuat = new Quaternion();
const parentScale = new Vector3();
const parentPos = new Vector3();
const travelQuat = new Quaternion();
const axleShift = new Vector3();
const carried = new Vector3();

function isUnder(object: Object3D, root: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (o === root) return true;
  return false;
}

/** Find every `PART_*` node under `root` and (re)build the registry. */
function scan(root: Group): void {
  const driver = getPartVisualDriver();
  for (const [id, record] of partRegistry) {
    if (!isUnder(record.object, root)) partRegistry.delete(id);
  }

  root.updateWorldMatrix(true, true);
  const found: Object3D[] = [];
  root.traverse((object) => {
    if (getPart(object.name) && partRegistry.get(object.name)?.object !== object) found.push(object);
  });

  for (const object of found) {
    const part = getPart(object.name)!;
    if (partRegistry.has(part.id)) {
      console.warn(`[speed400] duplicate node for ${part.id}; keeping the first one`);
      continue;
    }

    const materials: MaterialRecord[] = [];
    const seen = new Set<unknown>();
    object.traverse((child) => {
      child.userData.partId = part.id;
      const mesh = child as Mesh;
      if (!mesh.isMesh) return;
      // GLB parts may share one material; give each part its own copy so
      // highlighting one never tints another.
      if (!object.userData.ownMaterials) {
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map((m) => m.clone())
          : mesh.material.clone();
      }
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (seen.has(material)) continue;
        seen.add(material);
        const record = driver.capture(material);
        if (record) materials.push(record);
      }
    });

    const explodeLocal = new Vector3(...part.explode_vector);
    const parentInverse = new Quaternion();
    const scale = new Vector3(1, 1, 1);
    if (object.parent) {
      object.parent.matrixWorld.decompose(parentPos, parentQuat, parentScale);
      parentInverse.copy(parentQuat).invert();
      scale.copy(parentScale);
      explodeLocal.applyQuaternion(parentInverse).divide(scale);
    }

    partRegistry.set(part.id, {
      part,
      object,
      basePosition: object.position.clone(),
      baseQuaternion: object.quaternion.clone(),
      parentInverse,
      parentScale: scale,
      compiled: object.userData.devProxy !== true,
      explodeLocal,
      restBox: new Box3().setFromObject(object),
      materials,
      glow: 0,
      ghost: 0,
      accent: new Color(ACCENT_HOVER),
      pickable: true,
    });
  }

  // New geometry (first frame, or a GLB replacing the proxy): re-frame the selection on it.
  // The suspension demo needs the compiled swingarm: its node origin is the pivot axis.
  useShowroom.getState().setDemoReady('suspension', partRegistry.get(SWINGARM_ID)?.compiled === true);

  if (found.length && useShowroom.getState().selectedId) {
    useShowroom.setState((state) => ({ focusNonce: state.focusNonce + 1 }));
  }
}

/** Nearest hit that belongs to a part the user is currently allowed to pick. */
function pick(intersections: Intersection[]): string | null {
  for (const hit of intersections) {
    const id = hit.object.userData.partId as string | undefined;
    if (id && partRegistry.get(id)?.pickable) return id;
  }
  return null;
}

function targetsFor(
  record: PartRecord,
  selectedId: string | null,
  hoveredId: string | null,
  related: ReadonlySet<string>,
  isolate: boolean,
  pulse: number,
): { glow: number; ghost: number; accent: Color } {
  const id = record.part.id;
  if (!record.pickable) return { glow: 0, ghost: 1, accent: record.accent };
  if (id === selectedId) return { glow: 0.55 + 0.25 * pulse, ghost: 0, accent: ACCENT_SELECTED };
  if (related.has(id)) {
    return { glow: id === hoveredId ? 0.6 : 0.4, ghost: isolate ? 0.55 : 0, accent: ACCENT_RELATED };
  }
  const ghost = isolate && selectedId ? 1 : 0;
  if (id === hoveredId) return { glow: 0.3, ghost: ghost * 0.6, accent: ACCENT_HOVER };
  return { glow: 0, ghost, accent: record.accent };
}

/**
 * Owns every `PART_*` node below it: picking, hover, explode offsets and the
 * selected / related / ghost visual state. Geometry source is irrelevant — the
 * dev proxy and Astra's compiled GLBs are handled identically.
 */
export function PartsRig({ children }: { children: ReactNode }) {
  const root = useRef<Group>(null);
  const canvas = useThree((state) => state.gl.domElement);

  useEffect(
    () =>
      useShowroom.subscribe((state, previous) => {
        if (state.hoveredId !== previous.hoveredId) {
          canvas.style.cursor = state.hoveredId ? 'pointer' : '';
        }
      }),
    [canvas],
  );

  useEffect(
    () => () => {
      partRegistry.clear();
      requestPartScan(); // StrictMode remounts: rebuild on the next frame
      canvas.style.cursor = '';
    },
    [canvas],
  );

  useFrame((_, dt) => {
    const group = root.current;
    if (!group) return;
    if (consumeScanRequest()) scan(group);

    const { selectedId, hoveredId, viewMode, explode, activeSubsystems, demos, demoReady, photoMode, drivetrainSpin } =
      useShowroom.getState();
    const related = relatedIdsOf(selectedId);
    const driver = getPartVisualDriver();
    const delta = Math.min(dt, 0.1);
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.0032);

    explodeState.amount = MathUtils.damp(
      explodeState.amount,
      explode,
      4.5,
      delta,
    );
    if (Math.abs(explodeState.amount) < 1e-4) explodeState.amount = 0;

    stepDrivetrain(drivetrainSpin, delta);

    // Rear suspension: the swingarm turns about its pivot and the axle-mounted parts ride with it.
    const travel = stepSuspension(demos.suspension && demoReady.suspension && !runningGearNeedsRest(), delta);
    if (travel > 0) {
      swingarmQuaternion(travel, travelQuat);
      axleOffset(travel, axleShift);
    }

    for (const record of partRegistry.values()) {
      record.object.position
        .copy(record.basePosition)
        .addScaledVector(record.explodeLocal, explodeState.amount);
      if (record.part.id === SWINGARM_ID && record.compiled) {
        record.object.quaternion.copy(record.baseQuaternion);
        if (travel > 0) record.object.quaternion.multiply(travelQuat);
      } else if (travel > 0 && AXLE_CARRIED.has(record.part.id)) {
        record.object.position.add(
          carried.copy(axleShift).applyQuaternion(record.parentInverse).divide(record.parentScale),
        );
      }

      record.pickable = activeSubsystems.includes(record.part.subsystem);
      const target = targetsFor(record, selectedId, hoveredId, related, viewMode === 'isolate', pulse);
      if (photoMode) target.glow = 0; // clean paint and metal: no selection or hover accents
      if (target.glow > 0) record.accent.lerp(target.accent, 1 - Math.exp(-14 * delta));
      record.glow = MathUtils.damp(record.glow, target.glow, 12, delta);
      record.ghost = MathUtils.damp(record.ghost, target.ghost, 9, delta);

      for (const material of record.materials) {
        driver.apply(material, record.glow, record.ghost, record.accent);
      }
    }
  });

  const onClick = (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > CLICK_SLOP_PX) return;
    const id = pick(event.intersections);
    if (!id) return; // only filtered-out geometry under the cursor: let it fall through
    event.stopPropagation();
    useShowroom.getState().select(id);
  };

  const onPointerMove = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    // Orbiting with a button held is not hovering: no highlight flicker or hover ticks.
    if (event.buttons) return;
    useShowroom.getState().hover(pick(event.intersections));
  };

  const onPointerOut = (event: ThreeEvent<PointerEvent>) => {
    useShowroom.getState().hover(pick(event.intersections));
  };

  return (
    <group ref={root} onClick={onClick} onPointerMove={onPointerMove} onPointerOut={onPointerOut}>
      {children}
    </group>
  );
}
