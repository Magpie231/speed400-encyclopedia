import { Canvas } from '@react-three/fiber';
import { AgXToneMapping } from 'three';
import { Hud } from '../components/Hud';
import { useShowroom } from '../store/useShowroom';
import { BikeAssets } from './BikeAssets';
import { CameraRig, HOME_POSITION } from './CameraRig';
import { PartsRig } from './PartsRig';
import { StudioRig } from './StudioRig';

const CLICK_SLOP_PX = 5;

export function App() {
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
        <StudioRig />
        <PartsRig>
          <BikeAssets />
        </PartsRig>
        <CameraRig />
      </Canvas>
      <Hud />
    </div>
  );
}
