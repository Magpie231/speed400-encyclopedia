import { useLoader, useThree } from '@react-three/fiber';
import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import type { WebGLRenderer } from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { SUBSYSTEMS, type Subsystem } from '../store/catalog';
import { useShowroom } from '../store/useShowroom';
import { DevProxyBike } from './DevProxyBike';
import { requestPartScan } from './partRegistry';

const BASE = import.meta.env.BASE_URL;
const MODELS = `${BASE}assets/models/`;
const MASTER_URL = `${MODELS}speed400_master.glb`;
const moduleUrl = (subsystem: Subsystem) => `${MODELS}${subsystem}.glb`;

const GLB_MAGIC = [0x67, 0x6c, 0x54, 0x46]; // "glTF"

/**
 * True only if `url` serves a file starting with `magic`. Reading the first
 * bytes (rather than trusting the status code) rejects both the dev server's
 * index.html fallback for missing files and un-pulled Git LFS pointer files.
 */
export async function probeAsset(url: string, magic: readonly number[]): Promise<boolean> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok || !response.body) return false;
    const reader = response.body.getReader();
    const { value } = await reader.read();
    void reader.cancel().catch(() => undefined);
    return !!value && magic.every((byte, index) => value[index] === byte);
  } catch {
    return false;
  }
}

interface Sources {
  master: boolean;
  modules: Subsystem[];
}

async function probeModels(): Promise<Sources> {
  if (await probeAsset(MASTER_URL, GLB_MAGIC)) return { master: true, modules: [] };
  const present = await Promise.all(SUBSYSTEMS.map((s) => probeAsset(moduleUrl(s), GLB_MAGIC)));
  return { master: false, modules: SUBSYSTEMS.filter((_, index) => present[index]) };
}

let draco: DRACOLoader | undefined;
let ktx2: KTX2Loader | undefined;

function configureLoader(loader: GLTFLoader, gl: WebGLRenderer): void {
  draco ??= new DRACOLoader().setDecoderPath(`${BASE}decoders/draco/`);
  ktx2 ??= new KTX2Loader().setTranscoderPath(`${BASE}decoders/basis/`).detectSupport(gl);
  loader.setDRACOLoader(draco);
  loader.setKTX2Loader(ktx2);
}

function GlbAsset({ url }: { url: string }) {
  const gl = useThree((state) => state.gl);
  const gltf = useLoader(GLTFLoader, url, (loader) => configureLoader(loader, gl));

  useLayoutEffect(() => {
    requestPartScan();
    return requestPartScan;
  }, [gltf]);

  return <primitive object={gltf.scene} />;
}

/** If a GLB fails to decode, report it so that sub-assembly falls back to the proxy. */
class AssetBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[speed400] model failed to load, using dev proxy instead', error);
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Chooses what stands on the turntable:
 *   1. `speed400_master.glb` if it exists;
 *   2. otherwise each `<module>.glb` that exists, with the dev proxy filling in
 *      the sub-assemblies Astra has not merged yet;
 *   3. otherwise the full dev proxy.
 */
export function BikeAssets() {
  const [sources, setSources] = useState<Sources | null>(null);
  const setAssetSource = useShowroom((state) => state.setAssetSource);

  useEffect(() => {
    let cancelled = false;
    void probeModels().then((found) => {
      if (!cancelled) setSources(found);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const proxied = useMemo(
    () => (sources ? (sources.master ? [] : SUBSYSTEMS.filter((s) => !sources.modules.includes(s))) : []),
    [sources],
  );

  useEffect(() => {
    if (!sources) return;
    setAssetSource(
      proxied.length === SUBSYSTEMS.length ? 'proxy' : proxied.length === 0 ? 'glb' : 'mixed',
    );
  }, [sources, proxied, setAssetSource]);

  if (!sources) return null;

  const dropMaster = () => setSources({ master: false, modules: [] });
  const dropModule = (subsystem: Subsystem) =>
    setSources((current) =>
      current ? { ...current, modules: current.modules.filter((s) => s !== subsystem) } : current,
    );

  return (
    <>
      {sources.master && (
        <AssetBoundary onError={dropMaster}>
          <Suspense fallback={null}>
            <GlbAsset url={MASTER_URL} />
          </Suspense>
        </AssetBoundary>
      )}
      {sources.modules.map((subsystem) => (
        <AssetBoundary key={subsystem} onError={() => dropModule(subsystem)}>
          <Suspense fallback={null}>
            <GlbAsset url={moduleUrl(subsystem)} />
          </Suspense>
        </AssetBoundary>
      ))}
      {proxied.length > 0 && <DevProxyBike subsystems={proxied} />}
    </>
  );
}
