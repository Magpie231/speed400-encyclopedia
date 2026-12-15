import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { Worker } from 'node:worker_threads'
import { resolveObjectURL } from 'node:buffer'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { showroom } from '../src/shaders/showroom.mjs'
import { createViewerDriver } from '../src/shaders/fx/viewerDriver.mjs'
import { viewerFront } from '../src/shaders/fx/frontEnd.mjs'
import { inspection } from '../src/shaders/fx/inspection.mjs'
// Node adapter for the unmodified Three.js decoder workers and local library assets.
global.self = global
global.ProgressEvent = class extends Event {
  constructor(k, args) {
    super(k)
    Object.assign(this, args)
  }
}
const fetchOld = fetch
global.fetch = async (req, ...opts) => {
  const url = typeof req === 'string' ? req : req.url
  if (url.startsWith('https://local.invalid/')) {
    return new Response(
      fs.readFileSync(
        new URL(import.meta.resolve('three/addons/libs/' + url.slice('https://local.invalid/'.length))),
      ),
    )
  }
  return fetchOld(req, ...opts)
}
global.Worker = class {
  constructor(url) {
    this.pending = resolveObjectURL(url)
      .text()
      .then((src) => {
        const w = new Worker(
          `const {parentPort}=require('node:worker_threads');
 global.self=global;global.postMessage=(data,list)=>parentPort.postMessage(data,list);
 global.addEventListener=(k,fn)=>parentPort.on(k,data=>fn({data}));
 global.location={href:'file:///worker.js'};
 parentPort.on('message',data=>global.onmessage?.({data}));
 ` + src,
          { eval: true },
        )
        w.on('message', (data) => this.onmessage?.({ data }))
        return w
      })
  }
  postMessage(...args) {
    this.pending.then((w) => w.postMessage(...args))
  }
  addEventListener(k, fn) {
    this.pending.then((w) => w.on(k, (data) => fn({ data })))
  }
  terminate() {
    this.pending.then((w) => w.terminate())
  }
}
const body = process.env.ACTIVE_MODULE === '05_bodywork_ergonomics'
const wheels = body || process.env.ACTIVE_MODULE === '04_wheels_brakes_rear'
const front = wheels || process.env.ACTIVE_MODULE === '03_front_end_steering'
const powertrain = front || process.env.ACTIVE_MODULE === '02_powertrain_tr400'
const draco = new DRACOLoader().setDecoderPath('https://local.invalid/draco/gltf/')
const ktx = new KTX2Loader()
  .setTranscoderPath('https://local.invalid/basis/')
  .detectSupport({ extensions: { has: (k) => k === 'EXT_texture_compression_bptc' } })
try {
  const loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx)
  const bytes = fs.readFileSync('public/assets/models/01_chassis_frame.glb')
  const { scene } = await loader.parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    '',
  )
  assert.equal(scene.children.length, 3)
  if (powertrain) {
    const data = fs.readFileSync('public/assets/models/02_powertrain_tr400.glb')
    const engine = await loader.parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.length),
      '',
    )
    assert.equal(engine.scene.children.length, 7)
    for (const mesh of [...engine.scene.children]) {
      assert(mesh.material.isMeshPhysicalMaterial)
      assert.equal(mesh.material.iridescenceIOR, 1.4)
      assert.equal(mesh.material.iridescenceMap.mipmaps.length, 13)
      assert(mesh.geometry.getAttribute('tangent'))
      scene.add(mesh)
    }
  }
  if (front) {
    const b = fs.readFileSync('public/assets/models/03_front_end_steering.glb')
    const asset = await loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '')
    assert.equal(asset.scene.children.length, 7)
    scene.add(...asset.scene.children.slice())
    const lens = scene.getObjectByName('Lens').material
    assert.equal(lens.ior, 1.52)
    assert(lens.transmission > 0.95)
    assert.equal(scene.getObjectByName('LCD').material.emissiveMap.mipmaps.length, 13)
  }
  if (wheels) {
    const bytes = fs.readFileSync('public/assets/models/04_wheels_brakes_rear.glb')
    const asset = await loader.parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      '',
    )
    assert.equal(asset.scene.children.length, 11)
    scene.add(...asset.scene.children.slice())
  }
  if (body) {
    const bytes = fs.readFileSync('public/assets/models/05_bodywork_ergonomics.glb')
    const asset = await loader.parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      '',
    )
    assert.equal(asset.scene.children.length, 5)
    scene.add(...asset.scene.children.slice())
    const lens = scene.getObjectByName('TailLens')
    assert.equal(lens.material.ior, 1.52)
    assert.equal(lens.material.transmission, 0.96)
    assert.equal(scene.getObjectByName('PART_BODY_FUEL_TANK_13L').material.clearcoat, 1)
    assert.equal(scene.children.length, 33)
  }
  for (const m of scene.children) {
    console.log(m.name, m.geometry.attributes.position.count, m.position.toArray(), m.material.type)
    for (const k of [
      'map',
      'normalMap',
      'metalnessMap',
      'aoMap',
      'roughnessMap',
      'clearcoatMap',
      'anisotropyMap',
    ]) {
      const tex = m.material[k]
      assert.equal(tex.image.width, 4096)
      assert.equal(tex.mipmaps.length, 13)
    }
  }
  const rig = JSON.parse(fs.readFileSync('public/assets/models/01_chassis_frame.rig.json'))
  if (powertrain) {
    Object.assign(rig, JSON.parse(fs.readFileSync('public/assets/models/02_powertrain_tr400.rig.json')))
    for (const mesh of scene.children) if (rig[mesh.name]) assert(rig[mesh.name].release.length > 0)
    if (front)
      Object.assign(rig, JSON.parse(fs.readFileSync('public/assets/models/03_front_end_steering.rig.json')))
  }
  if (wheels)
    Object.assign(rig, JSON.parse(fs.readFileSync('public/assets/models/04_wheels_brakes_rear.rig.json')))
  if (body)
    Object.assign(rig, JSON.parse(fs.readFileSync('public/assets/models/05_bodywork_ergonomics.rig.json')))
  const path = process.env.PARTS_CATALOG ?? 'data/parts_catalog.json'
  const catalog = process.env.PARTS_CATALOG || fs.existsSync(path) ? JSON.parse(fs.readFileSync(path)) : null
  const parts = catalog?.parts.filter(
    (p) =>
      (body && p.subsystem === '05_bodywork_ergonomics') ||
      (wheels && p.subsystem === '04_wheels_brakes_rear') ||
      (front && p.subsystem === '03_front_end_steering') ||
      p.subsystem === '01_chassis_frame' ||
      (powertrain && p.subsystem === '02_powertrain_tr400'),
  )
  if (powertrain) assert.equal(parts.length, body ? 33 : wheels ? 28 : front ? 17 : 10)
  const home = new Map(scene.children.map((m) => [m.name, m.position.clone()]))
  const fx = inspection(scene, scene, catalog, rig)
  if (front) {
    const needle = scene.getObjectByName('Needle')
    const led = scene.getObjectByName('DRL').material
    const lcd = scene.getObjectByName('LCD').material
    const shader = { ...T.ShaderLib.standard, uniforms: {} }
    led.onBeforeCompile(shader)
    fx.update(0)
    assert.equal(led.emissiveIntensity, 0)
    if (body) {
      assert.equal(scene.getObjectByName('TailGuide').material.emissiveIntensity, 0)
      const paint = { ...T.ShaderLib.physical, uniforms: {} }
      scene.getObjectByName('PART_BODY_FUEL_TANK_13L').material.onBeforeCompile(paint)
      assert(paint.fragmentShader.includes('coatMask') && paint.fragmentShader.includes('clearcoatNormal'))
    }
    fx.keyOn()
    for (let i = 0; i < 8; i++) fx.update(0.1)
    const peak = new T.Quaternion().setFromAxisAngle(
      new T.Vector3(...needle.userData.axis),
      (-214 * Math.PI) / 180,
    )
    assert(needle.quaternion.angleTo(peak) < 0.001)
    assert(led.emissiveIntensity > 1.05 && shader.uniforms.warmup.value === 1)
    assert(lcd.emissiveIntensity > 0 && lcd.emissiveIntensity < 0.85)
    fx.suspension(1)
    for (let i = 0; i < 8; i++) fx.update(0.1)
    assert(needle.quaternion.angleTo(new T.Quaternion()) < 1e-6)
    const rake = (24.6 * Math.PI) / 180
    for (const side of ['L', 'R']) {
      const leg = scene.getObjectByName('Slider' + side)
      assert(leg.position.distanceTo(new T.Vector3(0, 0.14 * Math.cos(rake), -0.14 * Math.sin(rake))) < 1e-7)
    }
    if (body) {
      const guard = scene.getObjectByName('PART_BODY_FENDER_FRONT')
      const tire = scene.getObjectByName('PART_TIRE_FRONT_METZELER')
      const lift = guard.position.clone().sub(home.get(guard.name))
      assert(lift.distanceTo(tire.position.clone().sub(home.get(tire.name))) < 1e-7)
      assert(Math.abs(lift.length() - 0.14) < 1e-7)
      assert.equal(scene.getObjectByName('TailGuide').material.emissiveIntensity, 6.4)
    }
    fx.keyOff()
    fx.suspension(0)
    fx.update(0)
    assert.equal(led.emissiveIntensity + lcd.emissiveIntensity, 0)
    if (body) assert.equal(scene.getObjectByName('TailGuide').material.emissiveIntensity, 0)
    console.log('Key-on sweep, backlight, DRL and 140 mm compression passed')
  }
  const arm = scene.getObjectByName('PART_CHASSIS_SWINGARM_ALU')
  const rearAxle = new T.Vector3(0, 0.3059, -0.6885)
  const local = arm.worldToLocal(rearAxle.clone())
  for (const fraction of [0.25, 0.5, 1, 0]) {
    fx.suspension(fraction)
    fx.update(1 / 60)
    const axle = arm.localToWorld(local.clone())
    assert(Math.abs(axle.y - rearAxle.y - fraction * 0.13) < 1e-7)
  }
  assert(arm.rotation.x === 0)
  if (wheels) {
    const get = (name) => scene.getObjectByName(name)
    const chain = get('RollerChain'),
      output = get('Countershaft'),
      rod = get('DamperRod')
    const pin = arm.worldToLocal(rod.getWorldPosition(new T.Vector3()))
    const origin = output.getWorldPosition(new T.Vector3())
    const vertices = chain.geometry.attributes.position
    const rest = vertices.array.slice()
    assert.equal(new Set(chain.geometry.attributes._link.array.map(Math.round)).size, 104)
    fx.spin(0.85)
    for (let i = 0; i <= 8; i++) {
      fx.suspension(i / 8)
      fx.update(0.05)
      scene.updateMatrixWorld(true)
      const axle = arm.localToWorld(local.clone())
      assert(rod.getWorldPosition(new T.Vector3()).distanceTo(arm.localToWorld(pin.clone())) < 1e-6)
      assert(output.getWorldPosition(new T.Vector3()).distanceTo(origin) < 1e-6)
      assert(get('PART_DRIVE_CHAIN_SPROCKET').position.distanceTo(axle) < 1e-6)
      const d = (i + 1) * 0.05 * 0.85
      for (const m of scene.children) {
        if (/TIRE|WHEEL|DISC|RING_F|DRIVE_CHAIN/.test(m.name)) {
          const front = m.name.includes('FRONT') || m.name.endsWith('RING_F')
          assert(Math.abs(m.rotation.x - d / (front ? 0.2929 : 0.3059)) < 1e-6)
          if (!front) assert(m.position.distanceTo(axle) < 1e-6)
        }
        if (m.name.includes('CALIPER')) assert.equal(m.rotation.x, 0)
      }
      assert(!vertices.array.every((v, j) => v === rest[j]))
      if (process.env.WHEEL_SWEEP) {
        const world = vertices.clone().applyMatrix4(chain.matrixWorld)
        fs.writeFileSync(process.env.WHEEL_SWEEP + '/chain-' + i + '.bin', Buffer.from(world.array.buffer))
      }
    }
    fx.spin(-0.85)
    fx.suspension(0)
    for (let i = 0; i <= 8; i++) fx.update(0.05)
    assert(vertices.array.every((v, j) => Math.abs(v - rest[j]) < 1e-6))
    fx.spin(0)
    console.log('Wheel and rotor spin, chain motion, fixed output and both shock seats passed')
  }
  if (parts) {
    assert.deepEqual(parts.map((p) => p.id).sort(), [...home.keys()].sort())
    for (const part of parts) {
      fx.select(part.id, true)
      fx.update(1 / 60)
      const expected = part.interacts_with.filter((n) => home.has(n.target_id))
      assert.equal(scene.children.filter((c) => c.name === 'Interaction path').length, expected.length)
    }
    fx.select(null)
    fx.explode(true)
    if (powertrain) {
      const cover = scene.getObjectByName('PART_ENGINE_CLUTCH_COVER')
      const fins = scene.getObjectByName('PART_ENGINE_CYLINDER_HEAD_FINS')
      const shader = { ...T.ShaderLib.physical, uniforms: {} }
      cover.material.onBeforeCompile(shader)
      fx.update(0.06)
      assert(shader.uniforms.lift.value > 0)
      assert(cover.position.x < home.get(cover.name).x)
      assert(fins.position.equals(home.get(fins.name)))
    }
    for (let i = 0; i < 180; i++) fx.update(1 / 60)
    for (const { id, explode_vector } of parts) {
      const actual = scene.getObjectByName(id).position.clone().sub(home.get(id))
      assert(actual.distanceTo(new T.Vector3(...explode_vector)) < 1e-6)
    }
    fx.explode(false)
    for (let i = 0; i < 180; i++) fx.update(1 / 60)
    for (const mesh of scene.children) assert(mesh.position.distanceTo(home.get(mesh.name)) < 1e-6)
    console.log('Catalog part IDs, interaction counts and explode offsets passed')
  }
  fx.dispose()
  for (const mesh of scene.children) assert(mesh.position.equals(home.get(mesh.name)))
  // Reproduce the viewer's material cloning and PartVisualDriver lifecycle.
  let seconds = 0
  const driver = createViewerDriver(() => seconds)
  if (front) {
    const led = scene.getObjectByName('DRL').material
    const lampRecord = driver.capture(led)
    const partRegistry = new Map(
      scene.children.map((object) => [
        object.name,
        {
          object,
          compiled: true,
          materials: [lampRecord],
          basePosition: object.position.clone(),
          explodeLocal: new T.Vector3(),
          parentInverse: new T.Quaternion(),
          parentScale: new T.Vector3(1, 1, 1),
        },
      ]),
    )
    const wheel = new T.Group()
    const basePosition = new T.Vector3(0, 0.2929, 0.6885)
    partRegistry.set('PART_WHEEL_FRONT_17_ALLOY', {
      object: wheel,
      basePosition,
      explodeLocal: new T.Vector3(0.1, 0, 0),
      parentInverse: new T.Quaternion(),
      parentScale: new T.Vector3(1, 1, 1),
    })
    const state = {
      demos: { ignition: false },
      setDemoReady(key, value) {
        if (key === 'drivetrain') {
          this.driveReady = value
          return
        }
        assert.equal(key, 'ignition')
        this.ready = value
      },
    }
    const suspensionState = { travel: 1 }
    const adapter = viewerFront(
      { partRegistry, explodeState: { amount: 0.5 } },
      { useShowroom: { getState: () => state } },
      { suspensionState },
    )
    adapter.update(0)
    assert(state.ready && led.emissiveIntensity === 0)
    if (wheels) {
      assert(state.driveReady)
      state.demos.drivetrain = true
      adapter.update(0.05)
      assert(Math.abs(wheel.rotation.x - (0.85 * 0.05) / 0.2929) < 1e-6)
      state.demos.drivetrain = false
      adapter.update(0.1, 0.5)
      adapter.update(0.1, 0)
      assert(Math.abs(wheel.rotation.x - (0.85 * 0.1) / 0.2929) < 1e-6)
    }
    state.demos.ignition = true
    for (let i = 0; i < 10; i++) adapter.update(0.1)
    assert(lampRecord.u.warmup.value === 1 && led.emissiveIntensity > 1.05)
    const expected = basePosition.clone().add(scene.getObjectByName('SliderL').position)
    expected.x += 0.05
    assert(wheel.position.distanceTo(expected) < 1e-7)
    if (body) {
      assert.equal(scene.getObjectByName('TailGuide').material.emissiveIntensity, 6.4)
      const guard = scene.getObjectByName('PART_BODY_FENDER_FRONT')
      assert(
        guard.position
          .clone()
          .sub(home.get(guard.name))
          .distanceTo(scene.getObjectByName('SliderL').position) < 1e-7,
      )
    }
    state.demos.ignition = false
    suspensionState.travel = 0
    adapter.update(0.1)
    assert(led.emissiveIntensity === 0 && wheel.position.z === basePosition.z)
    if (body) assert.equal(scene.getObjectByName('TailGuide').material.emissiveIntensity, 0)
    adapter.dispose()
    assert(!state.ready)
    driver.restore(lampRecord)
    console.log('Viewer ignition and front wheel offsets passed')
  }
  const mat = arm.material.clone()
  const saved = [mat.onBeforeCompile, mat.onBeforeRender, mat.customProgramCacheKey, mat.alphaHash]
  const rec = driver.capture(mat)
  assert.equal(driver.capture(mat), rec)
  const shader = { ...T.ShaderLib.physical, uniforms: {} }
  mat.onBeforeCompile(shader)
  mat.onBeforeRender(null, scene, null, arm.geometry, arm)
  assert(!shader.vertexShader.includes('releaseX'))
  const accent = new T.Color('#ffb24a')
  driver.apply(rec, 0.6, 0, accent)
  assert.equal(shader.uniforms.sweep.value, 0)
  seconds = 0.35
  driver.apply(rec, 0.8, 0.25, accent)
  assert.equal(shader.uniforms.sweep.value, 0.5)
  assert.equal(shader.uniforms.ghost.value, 0.25)
  assert.equal(shader.uniforms.rim.value, 0.8)
  assert(shader.uniforms.scanColor.value.equals(accent))
  seconds = 0.8
  driver.apply(rec, 0, 1, accent)
  assert.equal(shader.uniforms.sweep.value, 1)
  assert(!mat.alphaHash && mat.transparent && !mat.depthWrite && mat.map === arm.material.map)
  assert.equal(mat.stencilFunc, T.NotEqualStencilFunc)
  driver.apply(rec, 0, 0, accent)
  assert(!mat.transparent && mat.depthWrite && !mat.stencilWrite)
  driver.restore(rec)
  assert.deepEqual([mat.onBeforeCompile, mat.onBeforeRender, mat.customProgramCacheKey, mat.alphaHash], saved)
  mat.dispose()
  if (body) {
    const viewerScene = new T.Scene()
    viewerScene.add(scene)
    const registry = new Map()
    for (const part of parts) {
      const object = scene.getObjectByName(part.id)
      const materials = []
      object.traverse((mesh) => {
        if (!mesh.isMesh) return
        mesh.material = mesh.material.clone()
        materials.push(driver.capture(mesh.material))
      })
      registry.set(part.id, { part, object, materials, compiled: true, pickable: true })
    }
    const explode = { amount: 0 }
    const loaded = new Set()
    const links = driver.connect(registry, explode, async (id) => {
      assert(!loaded.has(id))
      loaded.add(id)
      return JSON.parse(fs.readFileSync('public/assets/models/' + id + '.rig.json'))
    })
    const frame = { selectedId: null, photoMode: false }
    links.update(frame)
    await Promise.resolve()
    explode.amount = 1
    links.update(frame)
    assert.equal(loaded.size, 5)
    let total = 0,
      ranges = 0
    const ribbons = () => viewerScene.children.filter((c) => c.name === 'Interaction path')
    const accent = new T.Color('#ffb24a')
    for (const record of registry.values()) {
      record.object.traverse((mesh) => {
        const meta = rig[mesh.name]
        if (!meta?.release.length) return
        const release = mesh.geometry.attributes.releaseX
        assert.equal(release.count, meta.vertices)
        const compiled = { ...T.ShaderLib.physical, uniforms: {} }
        mesh.material.onBeforeCompile(compiled)
        assert(compiled.vertexShader.includes('releaseX*lift'))
        assert.equal(compiled.uniforms.lift.value, 0.029)
        for (const [start, end, sign] of meta.release) {
          assert(release.array.subarray(start, end).every((v) => v === sign))
          ranges++
        }
      })
      frame.selectedId = record.part.id
      for (const other of registry.values()) for (const v of other.materials) driver.apply(v, 0.4, 1, accent)
      links.update(frame)
      for (const v of record.materials) {
        assert(!v.material.transparent && v.material.depthWrite && !v.material.alphaHash)
        assert.equal(v.material.stencilZPass, T.ReplaceStencilOp)
        assert.equal(v.u.ghost.value, 0)
      }
      const expected = record.part.interacts_with.map((e) => e.target_id).sort()
      assert.deepEqual(
        ribbons()
          .map((o) => o.userData.target)
          .sort(),
        expected,
      )
      total += expected.length
      const path = ribbons()[0]
      const before = path.material.uniforms.source.value.clone()
      record.object.position.x += 0.2
      seconds += 0.05
      links.update(frame)
      assert(Math.abs(path.material.uniforms.source.value.x - before.x - 0.2) < 1e-5)
      assert.equal(path.material.uniforms.t.value, seconds)
      record.object.position.x -= 0.2
    }
    assert.equal(total, 107)
    frame.photoMode = true
    links.update(frame)
    assert.equal(ribbons().length, 0)
    frame.photoMode = false
    explode.amount = 0
    links.update(frame)
    assert(ribbons().length)
    links.dispose()
    assert.equal(ribbons().length, 0)
    for (const record of registry.values()) {
      record.object.traverse((mesh) => assert(!mesh.geometry?.attributes.releaseX))
      for (const visual of record.materials) {
        driver.restore(visual)
        assert(!visual.material.stencilWrite && !visual.material.transparent && visual.material.depthWrite)
      }
    }
    assert.equal(scene.getObjectByName('TailLens').material.transmission, 0.96)
    console.log(total, 'viewer paths and', ranges, 'fastener ranges passed')
  }
  console.log('GLTFLoader, Draco, KTX2, and rig passed')
} finally {
  draco.dispose()
  ktx.dispose()
}

// Exercise setup without a canvas. Rendering is covered separately by visual QA.
const url =
  'data:application/octet-stream;base64,' +
  fs.readFileSync('public/assets/hdri/studio_showroom_4k.exr').toString('base64')
const renderer = {
  getSize: (v) => v.set(1280, 720),
  getPixelRatio: () => 1,
  toneMapping: T.NoToneMapping,
}
const scene = new T.Scene()
const room = await showroom(renderer, scene, new T.PerspectiveCamera(), url)
console.log('EXR', scene.environment.image.width, scene.environment.image.height, renderer.toneMapping)
assert.equal(scene.environment.image.width, 4096)
assert.equal(renderer.toneMapping, T.AgXToneMapping)
room.focus(scene.children[0])
room.resize(3840, 2160)
room.focus(null)
room.dispose()
assert.equal(scene.children.length, 0)
assert.equal(renderer.toneMapping, T.NoToneMapping)
console.log('Studio controller passed')
