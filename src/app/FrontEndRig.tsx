import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { connectFrontEnd } from '../shaders/fx/viewerFront.mjs';
import { poseRunningGear } from './runningGearDriver';

/**
 * Runs the pipeline's rigs (ignition self-test, fork travel, running gear) when the showroom renderer,
 * which normally drives it, is not active. Mount it after PartsRig: the rig expects the
 * part roots to be posed for the frame already.
 */
export function FrontEndRig() {
  const rig = useRef<ReturnType<typeof connectFrontEnd> | null>(null);

  useEffect(() => {
    const created = connectFrontEnd();
    rig.current = created;
    return () => {
      rig.current = null;
      created.dispose();
    };
  }, []);

  useFrame((_, dt) => {
    rig.current?.update(dt);
    poseRunningGear(false);
  });
  return null;
}
