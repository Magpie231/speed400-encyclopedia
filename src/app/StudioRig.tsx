import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import { Suspense, useEffect, useState } from 'react';
import { probeAsset } from './BikeAssets';

export const STUDIO_BACKDROP = '#0b0d10';

/** Astra's studio HDRI (prompts/astra_asset_pipeline.md, Stage 4). Used when present. */
const HDRI_URL = `${import.meta.env.BASE_URL}assets/hdri/studio_showroom_4k.exr`;
const EXR_MAGIC = [0x76, 0x2f, 0x31, 0x01];

/**
 * Procedural softbox stand-in: an overhead strip bank, a warm key and cool rim
 * either side, and nothing in front — the dark gap is the negative fill that
 * gives paint and metal their reflection ribbons.
 */
function ProceduralSoftboxes() {
  return (
    <Environment resolution={512} frames={1}>
      <color attach="background" args={['#050607']} />
      <Lightformer form="rect" intensity={5} position={[0, 4.5, 0.4]} rotation-x={Math.PI / 2} scale={[5.5, 1.6, 1]} />
      <Lightformer form="rect" intensity={2.4} position={[0, 4.2, -2.6]} rotation-x={Math.PI / 2} scale={[4, 0.8, 1]} />
      <Lightformer form="rect" intensity={2.6} color="#fff1e0" position={[-5, 1.8, 1.5]} rotation-y={Math.PI / 2} scale={[5, 2.6, 1]} />
      <Lightformer form="rect" intensity={1.7} color="#c3d6ff" position={[5, 1.6, -2]} rotation-y={-Math.PI / 2} scale={[5, 2.4, 1]} />
      <Lightformer form="rect" intensity={1.3} color="#c3d6ff" position={[0, 1.4, -6]} scale={[7, 1.8, 1]} />
    </Environment>
  );
}

export function StudioRig() {
  const [hdri, setHdri] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void probeAsset(HDRI_URL, EXR_MAGIC).then((present) => {
      if (!cancelled) setHdri(present);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <color attach="background" args={[STUDIO_BACKDROP]} />
      <fog attach="fog" args={[STUDIO_BACKDROP, 4.5, 13]} />

      {hdri ? (
        <Suspense fallback={<ProceduralSoftboxes />}>
          <Environment files={HDRI_URL} />
        </Suspense>
      ) : (
        <ProceduralSoftboxes />
      )}

      {/* A little direct light so matte parts keep their form under any HDRI. */}
      <directionalLight position={[-3, 5, 4]} intensity={0.55} />
      <directionalLight position={[4, 3, -5]} intensity={0.35} color="#c3d6ff" />

      {/* Cyclorama floor at the CONTRACT ground plane, Y = 0. */}
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.001, 0]}>
        <circleGeometry args={[20, 96]} />
        <meshStandardMaterial color="#0e1013" roughness={0.9} metalness={0} envMapIntensity={0.25} />
      </mesh>
      <ContactShadows position={[0, 0.002, 0]} scale={7} far={1.6} blur={2.6} opacity={0.7} resolution={1024} />
    </>
  );
}
