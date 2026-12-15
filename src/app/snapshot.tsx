import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { useShowroom } from '../store/useShowroom';

type Capture = () => Promise<Blob | null>;

let frameRenderer: (() => void) | null = null;
let capture: Capture | null = null;

/** Whoever owns the final render (the showroom post chain) registers it here; `null` restores the plain render. */
export function setFrameRenderer(render: (() => void) | null): void {
  frameRenderer = render;
}

/**
 * Lives inside the Canvas. A WebGL canvas is cleared after it is presented, so a
 * snapshot draws one fresh frame and reads the canvas back in the same task.
 */
export function SnapshotBridge() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    const own: Capture = () => {
      if (frameRenderer) frameRenderer();
      else gl.render(scene, camera);
      return new Promise((resolve) => gl.domElement.toBlob(resolve, 'image/png'));
    };
    capture = own;
    return () => {
      if (capture === own) capture = null;
    };
  }, [gl, scene, camera]);

  return null;
}

/** PNG of the 3D view at the canvas's pixel resolution (HUD panels are never in it). */
export function captureSnapshot(): Promise<Blob | null> {
  return capture ? capture() : Promise.resolve(null);
}

/** Capture and save as `speed400-<part or view>-<timestamp>.png`. Resolves false if nothing was captured. */
export async function downloadSnapshot(): Promise<boolean> {
  const blob = await captureSnapshot();
  if (!blob) return false;
  const { selectedId, viewMode } = useShowroom.getState();
  const subject = (selectedId ?? viewMode).toLowerCase().replace(/^part_/, '').replace(/_/g, '-');
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `speed400-${subject}-${stamp}.png`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
