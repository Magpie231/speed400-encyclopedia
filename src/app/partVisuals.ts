import { Color, type Material, type MeshStandardMaterial } from 'three';

/**
 * Seam between the interaction state and how it is drawn.
 *
 * PartsRig computes, per part and per frame, a smoothed `glow` (0..1 — hover,
 * selection, interacting-neighbour accent) and `ghost` (0..1 — X-ray / filtered
 * out). A PartVisualDriver turns those numbers into pixels.
 *
 * The driver below is the built-in fallback: a small Fresnel rim plus an opacity ghost. When Astra's
 * Module 06 (`src/shaders/`: Fresnel rim, scan sweep, X-ray ghost) lands, it
 * replaces this by calling `setPartVisualDriver()` with a driver that feeds the
 * same three values into its shader uniforms. Nothing else in the app changes.
 */
export interface MaterialRecord {
  material: MeshStandardMaterial;
  color: Color;
  /** Original emissive colour premultiplied by its intensity. */
  emissive: Color;
  opacity: number;
  transparent: boolean;
  depthWrite: boolean;
  /** Uniforms of the Fresnel rim patched into the material's shader. */
  rimColor: { value: Color };
  rim: { value: number };
}

export interface PartVisualDriver {
  /** Called once when a part's material is first seen. */
  capture(material: Material): MaterialRecord | null;
  /** Called every frame for every material of every part. */
  apply(record: MaterialRecord, glow: number, ghost: number, accent: Color): void;
  /** Put the material back exactly as captured. */
  restore(record: MaterialRecord): void;
}

export const ACCENT_SELECTED = new Color('#ffb24a');
export const ACCENT_RELATED = new Color('#49c6ff');
export const ACCENT_HOVER = new Color('#dfe9f5');

const GHOST_TINT = new Color('#5f7f9f');
const GHOST_EMISSIVE = new Color('#0c1d2c');
const GHOST_OPACITY = 0.05;

/**
 * Adds a view-dependent rim to a standard/physical material: light gathers on
 * silhouette edges and leaves the lit PBR surface underneath untouched.
 */
function patchRim(material: MeshStandardMaterial, rimColor: { value: Color }, rim: { value: number }): void {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.uRimColor = rimColor;
    shader.uniforms.uRim = rim;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRim;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float rimFacing = saturate( dot( normalize( normal ), normalize( vViewPosition ) ) );
          totalEmissiveRadiance += uRimColor * uRim * ( 0.05 + 2.4 * pow( 1.0 - rimFacing, 2.5 ) );
        }`,
      );
  };
  const previousKey = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${previousKey}|speed400-rim`;
  material.needsUpdate = true;
}

function isStandard(material: Material): material is MeshStandardMaterial {
  return (material as MeshStandardMaterial).isMeshStandardMaterial === true;
}

export const emissiveFallbackDriver: PartVisualDriver = {
  capture(material) {
    if (!isStandard(material)) return null;
    const emissive = material.emissive.clone().multiplyScalar(material.emissiveIntensity);
    material.emissive.copy(emissive);
    material.emissiveIntensity = 1;
    const rimColor = { value: new Color() };
    const rim = { value: 0 };
    patchRim(material, rimColor, rim);
    return {
      material,
      rimColor,
      rim,
      color: material.color.clone(),
      emissive,
      opacity: material.opacity,
      transparent: material.transparent,
      depthWrite: material.depthWrite,
    };
  },

  apply(record, glow, ghost, accent) {
    const { material } = record;

    // Rim accent: light on the silhouette, on top of the PBR surface.
    record.rimColor.value.copy(accent);
    record.rim.value = glow;
    material.emissive.copy(record.emissive);
    if (ghost > 0.001) material.emissive.lerp(GHOST_EMISSIVE, ghost);

    // X-ray ghost: desaturate toward slate and fade, without writing depth.
    material.color.copy(record.color);
    if (ghost > 0.001) material.color.lerp(GHOST_TINT, ghost * 0.85);
    material.opacity = record.opacity + (GHOST_OPACITY - record.opacity) * ghost;

    const transparent = record.transparent || ghost > 0.01;
    if (material.transparent !== transparent) {
      material.transparent = transparent;
      material.needsUpdate = true;
    }
    material.depthWrite = ghost > 0.5 ? false : record.depthWrite;
  },

  restore(record) {
    const { material } = record;
    record.rim.value = 0;
    material.emissive.copy(record.emissive);
    material.color.copy(record.color);
    material.opacity = record.opacity;
    material.depthWrite = record.depthWrite;
    if (material.transparent !== record.transparent) {
      material.transparent = record.transparent;
      material.needsUpdate = true;
    }
  },
};

let activeDriver: PartVisualDriver = emissiveFallbackDriver;

export function getPartVisualDriver(): PartVisualDriver {
  return activeDriver;
}

/** Module 06 hook: swap the fallback for the real showroom shaders. */
export function setPartVisualDriver(driver: PartVisualDriver): void {
  activeDriver = driver;
}
