import { patchSurface } from './inspection.mjs'

// Register before PartsRig scans the scene. The viewer supplies per-part material clones.
export function createViewerDriver(now = () => performance.now() / 1000) {
  const active = new WeakMap()
  return {
    capture(material) {
      if (!material?.isMeshStandardMaterial) return null
      if (active.has(material)) return active.get(material)
      const original = {
        onBeforeCompile: material.onBeforeCompile,
        onBeforeRender: material.onBeforeRender,
        customProgramCacheKey: material.customProgramCacheKey,
        alphaHash: material.alphaHash,
      }
      const u = patchSurface(material)
      let lastGeometry
      material.onBeforeRender = function (renderer, scene, camera, geometry, ...args) {
        original.onBeforeRender.call(this, renderer, scene, camera, geometry, ...args)
        if (lastGeometry === geometry) return
        if (!geometry.boundingBox) geometry.computeBoundingBox()
        const { min, max } = geometry.boundingBox
        u.span.value.set(min.z, Math.max(0.001, max.z - min.z))
        lastGeometry = geometry
      }
      const record = {
        material,
        original,
        u,
        started: -Infinity,
        color: material.color.clone(),
        emissive: material.emissive.clone().multiplyScalar(material.emissiveIntensity),
        opacity: material.opacity,
        transparent: material.transparent,
        depthWrite: material.depthWrite,
        rimColor: u.scanColor,
        rim: u.rim,
      }
      active.set(material, record)
      return record
    },
    apply(record, glow, ghost, accent) {
      const { u } = record
      const t = now()
      if (glow > 0.01 && u.rim.value <= 0.01) record.started = t
      u.clock.value = t
      u.sweep.value = Math.min(1, (t - record.started) / 0.7)
      u.rim.value = glow
      u.ghost.value = ghost
      u.scanColor.value.copy(accent)
    },
    restore(record) {
      const { material, original } = record
      if (active.get(material) !== record) return
      Object.assign(material, original)
      material.needsUpdate = true
      active.delete(material)
    },
  }
}
