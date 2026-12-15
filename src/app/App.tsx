import { Canvas } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import { AgXToneMapping } from 'three';
import { Hud } from '../components/Hud';
import { useShowroom } from '../store/useShowroom';
import { BikeAssets, probeAsset } from './BikeAssets';
import { CameraRig, HOME_POSITION } from './CameraRig';
import { FrontEndRig } from './FrontEndRig';
import { PartsRig } from './PartsRig';
import { ShowroomFx } from './ShowroomFx';
import { SnapshotBridge } from './snapshot';
import { StudioRig } from './StudioRig';

const CLICK_SLOP_PX = 5;

/** The pipeline's studio EXR. Its presence switches the showroom shaders on. */
const HDRI_URL = `${import.meta.env.BASE_URL}assets/hdri/studio_showroom_4k.exr`;
const EXR_MAGIC = [0x76, 0x2f, 0x31, 0x01];
type Studio = 'probing' | 'showroom' | 'fallback';

export function App() {
  const [studio, setStudio] = useState<Studio>('probing');

  useEffect(() => {
    let cancelled = false;
    void probeAsset(HDRI_URL, EXR_MAGIC).then((present) => {
      if (!cancelled) setStudio(present ? 'showroom' : 'fallback');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="showroom">
      <Canvas
        className="showroom__canvas"
        dpr={[1, 2]}
        camera={{ position: HOME_POSITION.toArray(), fov: 32, near: 0.05, far: 60 }}
        gl={{ antialias: true, toneMapping: AgXToneMapping, toneMappingExposure: 1.15 }}
        onPointerMissed={(event) => {
          // A click on empty studio clears the selection; a drag-release does not.
          const moved = (event as MouseEvent & { delta?: number }).delta ?? 0;
          if (event.type === 'click' && moved <= CLICK_SLOP_PX) useShowroom.getState().select(null);
        }}
      >
        {/* Never both: each sets the scene's environment and background. */}
        {studio === 'showroom' && <ShowroomFx url={HDRI_URL} onFail={() => setStudio('fallback')} />}
        {studio === 'fallback' && <StudioRig />}
        <PartsRig>
          <BikeAssets />
        </PartsRig>
        {/* The showroom renderer drives the front-end rig itself; without it, this does. */}
        {studio === 'fallback' && <FrontEndRig />}
        <CameraRig />
        <SnapshotBridge />
      </Canvas>
      <Hud />
    </div>
  );
}
