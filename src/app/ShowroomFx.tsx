import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { showroom, type ShowroomController } from '../shaders/showroom.mjs';
import { useShowroom } from '../store/useShowroom';
import { partRegistry } from './partRegistry';
import { poseRunningGear } from './runningGearDriver';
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
  const posePending = useRef(false);

  // The showroom updates the pipeline's rigs inside render(), just before it draws. The
  // running gear's spin has to be applied after that and before the first draw, and the
  // scene's onBeforeRender is the one point in between.
  useEffect(() => {
    const previous = scene.onBeforeRender;
    scene.onBeforeRender = function (...args) {
      previous.apply(this, args);
      if (!posePending.current) return; // later passes of the same frame
      posePending.current = false;
      poseRunningGear(true);
    };
    return () => {
      scene.onBeforeRender = previous;
    };
  }, [scene]);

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
        setFrameRenderer(() => {
          posePending.current = true;
          created.render(0);
        });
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
    posePending.current = true;
    if (!active) return state.gl.render(state.scene, state.camera);

    // Depth of field tracks the selected part (once its geometry is registered).
    const selectedId = useShowroom.getState().selectedId;
    const target = selectedId ? partRegistry.get(selectedId)?.object ?? null : null;
    const key = target ? selectedId : null;
    if (key !== focused.current) {
      focused.current = key;
      active.focus(target);
    }
    active.render(Math.min(dt, 0.1));
  }, 1);

  return null;
}
