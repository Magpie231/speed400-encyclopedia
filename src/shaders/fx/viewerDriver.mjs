import {
  fastenerLift,
  patchSurface,
  releaseAttribute,
  ribbon,
  setGhost,
  surfaceState,
} from './inspection.mjs'

// Register before PartsRig scans the scene. The viewer supplies per-part material clones.
export function createViewerDriver(now = () => performance.now() / 1000) {
  const active = new WeakMap()
  return {
    capture(material) {
      if (!material?.isMeshStandardMaterial) return null
      if (active.has(material)) return active.get(material)
      const state = surfaceState(material)
      const original = {
        onBeforeCompile: material.onBeforeCompile,
        onBeforeRender: material.onBeforeRender,
        customProgramCacheKey: material.customProgramCacheKey,
        ...state,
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
        state,
        u,
        hero: false,
        amount: 0,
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
      record.amount = ghost
      setGhost(record, ghost, record.hero)
      u.scanColor.value.copy(accent)
    },
    restore(record) {
      const { material, original } = record
      if (active.get(material) !== record) return
      Object.assign(material, original)
      material.needsUpdate = true
      active.delete(material)
    },
    connect(partRegistry, explodeState, loadRig) {
      return connectInteractions(partRegistry, explodeState, loadRig, active, now)
    },
  }
}

// Bind only after PartsRig has cloned the materials and the decoder has
// established vertex order. The registry may replace a proxy on any frame.
function connectInteractions(registry, explode, loadRig, active, now) {
  const rigs = new Map(),
    bindings = new Map(),
    paths = new Map()
  let selected
  function bind(record, rig) {
    const released = []
    record.object.traverse((mesh) => {
      const meta = rig[mesh.name]
      const visual = active.get(mesh.material)
      if (!meta?.release.length || !visual) return
      const geometry = mesh.geometry
      const prior = geometry.getAttribute('releaseX')
      try {
        geometry.setAttribute('releaseX', releaseAttribute(geometry, meta))
      } catch (error) {
        console.warn('Fastener rig unavailable', mesh.name, error)
        return
      }
      visual.u.hardware.value = true
      mesh.material.needsUpdate = true
      released.push(() => {
        if (prior) geometry.setAttribute('releaseX', prior)
        else geometry.deleteAttribute('releaseX')
        visual.u.hardware.value = false
        mesh.material.needsUpdate = true
      })
    })
    return () => released.forEach((fn) => fn())
  }
  function mark(record, hero) {
    for (const visual of record?.materials ?? []) {
      if (!visual.u) continue
      visual.hero = hero
      if (hero) visual.started = now()
      setGhost(visual, visual.amount, hero)
    }
  }
  function clear() {
    for (const path of paths.values()) path.link.dispose()
    paths.clear()
  }
  return {
    update({ selectedId, photoMode }) {
      for (const [record, dispose] of bindings) {
        if (registry.get(record.part.id) === record) continue
        dispose()
        bindings.delete(record)
      }
      const lift = fastenerLift(explode.amount)
      for (const record of registry.values()) {
        if (!record.compiled) continue
        const key = record.part.subsystem
        if (!rigs.has(key)) {
          rigs.set(key, null)
          loadRig(key)
            .then((rig) => rigs.set(key, rig))
            .catch((error) => console.warn('Fastener rig unavailable', key, error))
        }
        const rig = rigs.get(key)
        if (rig && !bindings.has(record)) bindings.set(record, bind(record, rig))
        for (const visual of record.materials) if (visual.u) visual.u.lift.value = lift
      }
      const next = registry.get(selectedId)
      if (next !== selected) {
        mark(selected, false)
        clear()
        selected = next
        mark(selected, true)
      }
      if (!selected || photoMode) return clear()
      let scene = selected.object
      while (scene.parent && !scene.isScene) scene = scene.parent
      if (!scene.isScene) return clear()
      const t = now()
      for (const { target_id: id, relationship } of selected.part.interacts_with) {
        const target = registry.get(id)
        let path = paths.get(id)
        if (path && (path.target !== target || path.scene !== scene || !target.pickable)) {
          path.link.dispose()
          paths.delete(id)
          path = null
        }
        if (!target?.pickable || target === selected) continue
        if (!path) {
          path = { target, scene, link: ribbon(scene, selected.object, target.object, relationship) }
          paths.set(id, path)
        }
        path.link.update(t)
      }
    },
    dispose() {
      clear()
      mark(selected, false)
      for (const dispose of bindings.values()) dispose()
      bindings.clear()
      rigs.clear()
    },
  }
}
