import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { Worker } from 'node:worker_threads'
import { resolveObjectURL } from 'node:buffer'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { showroom } from '../src/shaders/showroom.mjs'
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
  const fx = inspection(scene, scene, null, rig)
  fx.suspension(1)
  fx.update(1 / 60)
  fx.dispose()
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
