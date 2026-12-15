import * as T from 'three'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { inspection } from '../src/shaders/fx/inspection.mjs'
import { finish } from '../src/shaders/showroom.mjs'
const scene = new T.Scene()
const rig = JSON.parse(fs.readFileSync('public/assets/models/01_chassis_frame.rig.json'))
for (const [name, meta] of Object.entries(rig)) {
  const g = new T.BufferGeometry()
  const bytes = fs.readFileSync('pipeline/dist/' + name + '.POSITION')
  g.setAttribute(
    'position',
    new T.BufferAttribute(new Float32Array(bytes.buffer, bytes.byteOffset, meta.vertices * 3), 3),
  )
  const mesh = new T.Mesh(g, finish('casting'))
  scene.add(mesh)
  mesh.name = name
}
const arm = scene.getObjectByName('PART_CHASSIS_SWINGARM_ALU')
const demo = {
  drl: finish('drl'),
  lcd: finish('lcd'),
  shock: new T.Group(),
  needle: new T.Group(),
  forks: [new T.Group()],
  chainMap: new T.Texture(),
  wheels: [{ node: new T.Group(), radius: 0.3059 }],
}
const fx = inspection(
  scene,
  scene,
  { parts: [{ id: arm.name, interacts_with: [{ target_id: 'PART_FRAME_PERIMETER_MAIN' }] }] },
  rig,
  demo,
)
const s = { ...T.ShaderLib.physical, uniforms: {} }
arm.material.onBeforeCompile(s)
fx.select(arm.name, true)
fx.suspension(1)
fx.explode(true)
fx.keyOn()
fx.spin(0.5)
fx.update(0.1)
assert(demo.drl.userData.warmup.value > 0 && demo.drl.userData.warmup.value < 1)
assert(demo.needle.quaternion.angleTo(new T.Quaternion()) > 0)
assert(demo.shock.scale.y < 1 && demo.forks[0].position.y > 0)
assert(Math.abs(demo.wheels[0].node.rotation.x - 0.05 / 0.3059) < 1e-5)
assert.equal(demo.chainMap.offset.x, 0.05)
for (let i = 0; i < 120; i++) fx.update(1 / 60)
assert.equal(s.uniforms.sweep.value, 1)
assert.equal(demo.lcd.emissiveIntensity, 1.4)
assert.equal(demo.needle.quaternion.angleTo(new T.Quaternion()), 0)
assert(arm.rotation.x > 0.18 && arm.position.y < -0.16)
assert.equal(scene.children.length, 4)
fx.select(null)
fx.suspension(0)
fx.explode(false)
for (let i = 0; i < 150; i++) fx.update(1 / 60)
assert.equal(scene.children.length, 3)
assert(arm.position.length() < 1e-6 && arm.rotation.x === 0)
fx.dispose()
assert.equal(demo.chainMap.offset.x, 0)
assert(demo.wheels[0].node.rotation.x === 0)
console.log('Inspection regression passed')
