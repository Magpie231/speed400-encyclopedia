import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { showroom, type ShowroomController } from '../shaders/showroom.mjs';
import { useShowroom } from '../store/useShowroom';
import { partRegistry } from './partRegistry';
import { drivetrainState } from './drivetrain';
import { setFrameRenderer } from './snapshot';

/**
 * Mounts the asset pipeline's showroom (src/shaders/showroom.mjs): the studio EXR,
 * the reflective cyclorama floor and its post chain (GTAO, depth of field, bloom,
 * AgX output, dither). While it is active it owns the frame's final render.
 *
 * `onFail` is called if the showroom cannot be built, so the app can fall back to
 * the procedural studio.
 */
export function ShowroomFx({ url, onFail }: { url: string; onFail: () => void }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const controller = useRef<ShowroomController | null>(null);
  const focused = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let made: ShowroomController | null = null;
    // The showroom's bloom threshold and AgX output are tuned for unit exposure.
    const exposure = gl.toneMappingExposure;
    gl.toneMappingExposure = 1;
    showroom(gl, scene, camera, url).then(
      (created) => {
        if (cancelled) return created.dispose();
        made = created;
        const { width, height } = gl.domElement.getBoundingClientRect();
        created.resize(width, height);
        controller.current = created;
        setFrameRenderer(() => created.render(0, drivetrainState.speed));
      },
      (error: unknown) => {
        console.error('[speed400] showroom failed to start, using the procedural studio', error);
        if (!cancelled) onFail();
      },
    );
    return () => {
      cancelled = true;
      controller.current = null;
      focused.current = null;
      setFrameRenderer(null);
      made?.dispose();
      gl.toneMappingExposure = exposure;
    };
    // onFail is a stable setter.
  }, [gl, scene, camera, url]);

  useEffect(() => {
    controller.current?.resize(size.width, size.height);
  }, [size]);

  // Priority 1: runs after every simulation step and replaces R3F's default render.
  useFrame((state, dt) => {
    const active = controller.current;
    if (!active) return state.gl.render(state.scene, state.camera);

    // Depth of field tracks the selected part (once its geometry is registered).
    const selectedId = useShowroom.getState().selectedId;
    const target = selectedId ? partRegistry.get(selectedId)?.object ?? null : null;
    const key = target ? selectedId : null;
    if (key !== focused.current) {
      focused.current = key;
      active.focus(target);
    }
    // The running gear turns at the shared drivetrain speed, the same value the chain sound plays at.
    active.render(Math.min(dt, 0.1), drivetrainState.speed);
  }, 1);

  return null;
}
