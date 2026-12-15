import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, type ComponentRef } from 'react';
import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import { useShowroom } from '../store/useShowroom';
import { partFocus } from './partRegistry';

/** Below this viewport width the drawer becomes a bottom sheet (see hud.css). */
const DRAWER_MIN_VIEWPORT = 900;
/** Bottom-sheet height as a fraction of the viewport. Mirrors `max-height: 46vh` in hud.css. */
const SHEET_HEIGHT = 0.46;

/** Inspection drawer width in CSS px. Mirrors `--panel-w` in hud.css: clamp(300px, 17.5vw, 420px). */
export function drawerWidth(viewportWidth: number): number {
  return MathUtils.clamp(viewportWidth * 0.175, 300, 420);
}

export const HOME_POSITION = new Vector3(-2.25, 1.05, 2.45);
const HOME_TARGET = new Vector3(0, 0.56, 0);
const HOME_RADIUS = 1.12;
const EXPLODED_TARGET = new Vector3(0, 0.74, 0.08);
/** Small parts are framed with some of their surroundings, not as a screen-filling blob. */
const MIN_FOCUS_RADIUS = 0.2;
const EXPLODED_RADIUS = 2.25;
const BIKE_CENTER_X_DEADBAND = 0.06;
const MIN_DISTANCE = 0.4;
const MAX_DISTANCE = 9;
const FRAME_PADDING = 1.55;
const FOCUS_LAMBDA = 4.2;

interface Focus {
  target: Vector3;
  distance: number;
  /** Optional direction (target → camera) to swing round to. */
  direction: Vector3 | null;
}

const offset = new Vector3();
const center = new Vector3();

/** Systems map width in CSS px. Mirrors `--map-w` in hud.css: clamp(360px, 24vw, 620px), plus its margin. */
export function mapWidth(viewportWidth: number): number {
  return MathUtils.clamp(viewportWidth * 0.24, 360, 620) + 16;
}

interface Inset {
  /** Right edge: the inspection drawer. */
  x: number;
  /** Bottom edge: the narrow-screen sheet. */
  y: number;
  /** Left edge: the systems map. */
  left: number;
}

/** CSS px of the viewport covered by open panels. Photo mode hides them all. */
function panelInset(drawer: boolean, map: boolean, photo: boolean, width: number, height: number): Inset {
  if (photo) return { x: 0, y: 0, left: 0 };
  const wide = width >= DRAWER_MIN_VIEWPORT;
  return {
    x: drawer && wide ? drawerWidth(width) : 0,
    y: drawer && !wide ? height * SHEET_HEIGHT : 0,
    left: map && wide ? mapWidth(width) : 0,
  };
}

/** Distance at which a sphere of `radius` fits the part of the viewport the panel leaves free. */
function fitDistance(
  camera: PerspectiveCamera,
  radius: number,
  freeWidth: number,
  freeHeight: number,
  fullHeight: number,
): number {
  // Half-angles subtended by the free area, which is centred by the view offset.
  const tanHalf = Math.tan(MathUtils.degToRad(camera.fov) / 2);
  const vertical = Math.atan((tanHalf * freeHeight) / fullHeight);
  const horizontal = Math.atan((tanHalf * freeWidth) / fullHeight);
  const distance = (radius / Math.sin(Math.min(vertical, horizontal))) * FRAME_PADDING;
  return MathUtils.clamp(distance, MIN_DISTANCE, MAX_DISTANCE);
}

/**
 * Showroom orbit + click-to-focus.
 *
 * - Damped orbit, clamped so the camera never drops below the Y = 0 floor.
 * - Selecting a part glides the orbit target and distance to frame its bounds.
 * - While the inspection panel is open the projection is shifted by half its size
 *   (left for the drawer, up for the narrow-screen bottom sheet), so the framed
 *   part sits in the free area, never under the panel.
 * - Any manual orbit input cancels an in-flight focus move immediately.
 */
export function CameraRig() {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const focus = useRef<Focus | null>(null);
  const userDriving = useRef(false);
  const shift = useRef({ x: 0, y: 0 });

  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const size = useThree((state) => state.size);

  const selectedId = useShowroom((state) => state.selectedId);
  const explode = useShowroom((state) => state.explode);
  const homeNonce = useShowroom((state) => state.homeNonce);
  const lastHome = useRef(homeNonce);
  const focusNonce = useShowroom((state) => state.focusNonce);
  const turntable = useShowroom((state) => state.turntable);

  const mapOpen = useShowroom((state) => state.mapOpen);
  const photoMode = useShowroom((state) => state.photoMode);
  const inset = panelInset(selectedId !== null, mapOpen, photoMode, size.width, size.height);

  useEffect(() => {
    const freeWidth = size.width - inset.x - inset.left;
    const freeHeight = size.height - inset.y;
    const radius = selectedId ? partFocus(selectedId, explode, center) : null;

    if (selectedId && radius !== null) {
      const target = center.clone();
      target.y = Math.max(target.y, 0.08);

      // If the part lives on the far side of the bike, come round to its side.
      let direction: Vector3 | null = null;
      const current = controls.current;
      if (current && Math.abs(target.x) > BIKE_CENTER_X_DEADBAND) {
        offset.copy(camera.position).sub(current.target);
        if (Math.sign(offset.x) !== Math.sign(target.x)) {
          direction = offset.clone().setX(-offset.x).normalize();
        }
      }
      focus.current = { target, distance: fitDistance(camera, Math.max(radius, MIN_FOCUS_RADIUS), freeWidth, freeHeight, size.height), direction };
    } else {
      // Whole-bike framing widens continuously with the explode slider.
      const radiusAll = MathUtils.lerp(HOME_RADIUS, EXPLODED_RADIUS, explode);
      focus.current = {
        target: HOME_TARGET.clone().lerp(EXPLODED_TARGET, explode),
        distance: (fitDistance(camera, radiusAll, freeWidth, freeHeight, size.height) / FRAME_PADDING) * 1.12,
        // "Reset view" also swings back to the opening three-quarter angle.
        direction: homeNonce !== lastHome.current ? HOME_POSITION.clone().sub(HOME_TARGET).normalize() : null,
      };
    }
    lastHome.current = homeNonce;
    // Runs once per focus request, and again when the viewport changes shape.
  }, [selectedId, explode, focusNonce, homeNonce, size.width, size.height]);

  useEffect(() => () => camera.clearViewOffset(), [camera]);

  useFrame((_, dt) => {
    const orbit = controls.current;
    if (!orbit) return;
    const delta = Math.min(dt, 0.1);

    // Keep the subject clear of the drawer.
    shift.current.x = MathUtils.damp(shift.current.x, (inset.x - inset.left) / 2, 5, delta);
    shift.current.y = MathUtils.damp(shift.current.y, inset.y / 2, 5, delta);
    if (Math.abs(shift.current.x) > 0.5 || shift.current.y > 0.5) {
      camera.setViewOffset(size.width, size.height, shift.current.x, shift.current.y, size.width, size.height);
    } else if (camera.view?.enabled) {
      camera.clearViewOffset();
    }

    // Never pivot around a point under the floor.
    if (orbit.target.y < 0.02) orbit.target.y = 0.02;

    const move = focus.current;
    if (move && !userDriving.current) {
      const k = 1 - Math.exp(-FOCUS_LAMBDA * delta);
      offset.copy(camera.position).sub(orbit.target);
      const distance = MathUtils.lerp(offset.length(), move.distance, k);
      offset.normalize();
      if (move.direction) offset.lerp(move.direction, k).normalize();

      orbit.target.lerp(move.target, k);
      camera.position.copy(orbit.target).addScaledVector(offset, distance);

      const settled =
        orbit.target.distanceToSquared(move.target) < 1e-6 &&
        Math.abs(distance - move.distance) < 1e-3 &&
        (!move.direction || offset.distanceToSquared(move.direction) < 1e-5);
      if (settled) focus.current = null;
      orbit.update();
    }
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.07}
      rotateSpeed={0.75}
      zoomSpeed={0.8}
      minDistance={MIN_DISTANCE}
      maxDistance={MAX_DISTANCE}
      minPolarAngle={0.12}
      maxPolarAngle={Math.PI / 2 - 0.035}
      target={HOME_TARGET}
      autoRotate={turntable && selectedId === null}
      autoRotateSpeed={0.55}
      onStart={() => {
        userDriving.current = true;
        focus.current = null;
      }}
      onEnd={() => {
        userDriving.current = false;
      }}
    />
  );
}
