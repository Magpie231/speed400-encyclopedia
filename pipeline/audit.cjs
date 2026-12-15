// The Khronos web validator does not decode Draco. Verify the payload separately.
const fs = require('node:fs')
const { createHash } = require('node:crypto')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { id, model: path, textures, work, powertrain, front, wheels, body } = require('./asset.cjs')
fs.mkdirSync(work, { recursive: true })
const src = fs.readFileSync(path)
const end = 20 + src.readUInt32LE(12)
const g = JSON.parse(src.subarray(20, end))
const expected = [
  ...fs
    .readFileSync('CONTRACT.md', 'utf8')
    .split('### `' + id + '`')[1]
    .split('###')[0]
    .matchAll(/`(PART_\w+)`/g),
]
  .map((m) => m[1])
  .sort()
assert.equal(expected.length, body ? 5 : wheels ? 11 : powertrain || front ? 7 : 3)
const children = body
  ? { TailLens: 'PART_BODY_TAIL_TIDY_LED', TailGuide: 'PART_BODY_TAIL_TIDY_LED' }
  : front
    ? {
        SliderL: 'PART_SUSP_FRONT_FORK_USD_L',
        SliderR: 'PART_SUSP_FRONT_FORK_USD_R',
        DRL: 'PART_LIGHTING_HEADLIGHT_LED',
        Lens: 'PART_LIGHTING_HEADLIGHT_LED',
        Needle: 'PART_INSTRUMENTS_SPEEDO_LCD',
        GaugeGlass: 'PART_INSTRUMENTS_SPEEDO_LCD',
        LCD: 'PART_INSTRUMENTS_SPEEDO_LCD',
      }
    : wheels
      ? {
          DamperRod: 'PART_SUSP_REAR_MONOSHOCK',
          Coil: 'PART_SUSP_REAR_MONOSHOCK',
          Countershaft: 'PART_DRIVE_CHAIN_SPROCKET',
          RollerChain: 'PART_DRIVE_CHAIN_SPROCKET',
        }
      : {}
const names = [...expected, ...Object.keys(children)].sort()
assert.deepEqual(g.nodes.map((x) => x.name).sort(), names)
assert.deepEqual(g.meshes.map((x) => x.name).sort(), names)
assert.deepEqual(g.scenes[g.scene].nodes.map((i) => g.nodes[i].name).sort(), expected)
for (const n of g.nodes) {
  assert.deepEqual(
    (n.children || []).map((i) => g.nodes[i].name).sort(),
    Object.keys(children)
      .filter((k) => children[k] === n.name)
      .sort(),
  )
  assert.equal(n.extras.parentPart, children[n.name])
}
function bytes(id) {
  const v = g.bufferViews[id],
    start = end + 8 + (v.byteOffset || 0)
  return src.subarray(start, start + v.byteLength)
}
assert.deepEqual(g.images.map((img) => img.name).sort(), ['albedo', 'finish', 'normal', 'orm'])
for (const img of g.images) {
  assert(bytes(img.bufferView).equals(fs.readFileSync(textures + img.name + '.ktx2')))
}
function near(a, b, tol = 0.00001) {
  assert(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < tol), JSON.stringify([a, b]))
}
async function audit() {
  const m = await require('draco3d').createDecoderModule({})
  let triangles = 0
  for (const node of g.nodes) {
    const mesh = g.meshes[node.mesh]
    assert.equal(mesh.name, node.name)
    assert(!node.matrix)
    near(node.scale || [1, 1, 1], [1, 1, 1])
    near(node.rotation || [0, 0, 0, 1], [0, 0, 0, 1])
    const arm = node.name === 'PART_CHASSIS_SWINGARM_ALU'
    const parent = g.nodes.find((n) => n.name === children[node.name])
    const world = node.translation.map((v, i) => v + (parent?.translation[i] ?? 0))
    const angle = (24.6 * Math.PI) / 180
    const axis = [0, Math.cos(angle), -Math.sin(angle)]
    if (node.name.startsWith('Slider') || node.name.includes('FORK_USD')) {
      near(world, [node.name.endsWith('L') ? 0.112 : -0.112, 0.2929, 0.6885])
      if (parent) {
        near(node.extras.axis, axis)
        near([node.extras.stroke], [0.14])
      }
    } else if (node.name === 'PART_STEERING_TRIPLE_CLAMP') {
      near(world, [0, 0.808, 0.7905 - 0.808 * Math.tan(angle)])
      near(node.extras.axis, axis)
    } else if (node.name === 'Needle') {
      const h = Math.sqrt(1 - 0.62 ** 2)
      near(world, [0, 0.989 + 0.0095 * h, 0.49 - 0.0095 * 0.62])
      near(node.extras.axis, [0, h, -0.62])
      near([node.extras.sweep], [(214 * Math.PI) / 180])
    } else if (wheels && !node.name.includes('CALIPER')) {
      if (node.name === 'Coil' || node.name.endsWith('MONOSHOCK')) near(world, [0, 0.65, -0.193])
      else if (node.name === 'DamperRod') near(world, [0, 0.439, -0.292])
      else if (node.name === 'Countershaft') near(world, [0.085, 0.404838, -0.104284])
      else
        near(
          world,
          node.name.includes('FRONT') || node.name.endsWith('RING_F')
            ? [0, 0.2929, 0.6885]
            : [0, 0.3059, -0.6885],
        )
    } else near(world, arm ? [0, 0.387, -0.202] : node.extras.massCenter)
    assert.equal(mesh.primitives.length, 1)
    const p = mesh.primitives[0],
      ext = p.extensions.KHR_draco_mesh_compression
    const dec = new m.Decoder(),
      buf = new m.DecoderBuffer(),
      geo = new m.Mesh()
    const encoded = bytes(ext.bufferView)
    buf.Init(new Int8Array(encoded), encoded.length)
    const status = dec.DecodeBufferToMesh(buf, geo)
    assert(status.ok(), status.error_msg())
    assert.equal(geo.num_faces() * 3, g.accessors[p.indices].count)
    triangles += geo.num_faces()
    const arrays = {}
    for (const [name, n] of Object.entries({
      POSITION: 3,
      NORMAL: 3,
      TEXCOORD_0: 2,
      TANGENT: 4,
      ...(node.name === 'RollerChain' ? { _LINK: 1 } : {}),
    })) {
      assert.equal(g.accessors[p.attributes[name]].count, geo.num_points())
      const attr = dec.GetAttributeByUniqueId(geo, ext.attributes[name])
      const values = new m.DracoFloat32Array()
      assert(dec.GetAttributeFloatForAllPoints(geo, attr, values))
      assert.equal(values.size(), geo.num_points() * n)
      const data = (arrays[name] = new Float32Array(values.size()))
      for (let i = 0; i < data.length; i++) data[i] = values.GetValue(i)
      assert(data.every(Number.isFinite))
      if (name === 'NORMAL' || name === 'TANGENT') {
        for (let i = 0; i < data.length; i += n)
          assert(Math.abs(Math.hypot(data[i], data[i + 1], data[i + 2]) - 1) < 0.001)
      }
      if (name === 'TEXCOORD_0') assert(data.every((x) => x >= 0 && x <= 1))
      m.destroy(values)
    }
    const pos = arrays.POSITION
    if (body && node.name === 'PART_BODY_SEAT_RIBBED') {
      let crown = -Infinity
      for (let i = 0; i < pos.length; i += 3) {
        if (Math.abs(pos[i] + world[0]) < 0.016 && Math.abs(pos[i + 2] + world[2] + 0.335) < 0.024)
          crown = Math.max(crown, pos[i + 1] + world[1])
      }
      near([crown], [0.79], 0.0005)
      console.log('Rider seat height', crown)
    }
    if (node.name === 'RollerChain') {
      assert.equal(node.extras.links, 104)
      assert.deepEqual(
        [...new Set(arrays._LINK.map(Math.round))].sort((a, b) => a - b),
        Array.from({ length: 104 }, (_, i) => i),
      )
    }
    if (wheels && /TIRE|DISC/.test(node.name)) {
      let radius = 0,
        bottom = Infinity
      for (let i = 0; i < pos.length; i += 3) {
        bottom = Math.min(bottom, pos[i + 1] + world[1])
        radius = Math.max(radius, Math.hypot(pos[i + 1], pos[i + 2]))
      }
      if (node.name.includes('TIRE')) near([bottom, radius], [0, world[1]], 0.000003)
      else near([radius], [node.name.includes('300') ? 0.15 : 0.115])
    }
    const face = new m.DracoInt32Array(),
      indices = new Uint32Array(geo.num_faces() * 3)
    const sum = [0, 0, 0]
    let volume = 0
    for (let i = 0; i < geo.num_faces(); i++) {
      dec.GetFaceFromMesh(geo, i, face)
      const [a, b, c] = [0, 1, 2].map((k) => 3 * (indices[i * 3 + k] = face.GetValue(k)))
      const v =
        pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) +
        pos[a + 1] * (pos[b + 2] * pos[c] - pos[b] * pos[c + 2]) +
        pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c])
      volume += v
      for (let j = 0; j < 3; j++) sum[j] += v * (pos[a + j] + pos[b + j] + pos[c + j])
    }
    assert(volume > 0)
    near(
      sum.map((v, i) => v / (4 * volume) + world[i]),
      node.extras.massCenter,
      0.001,
    )
    if (
      front &&
      (node.name.startsWith('Slider') || node.name.includes('FORK_USD') || node.name.includes('TRIPLE_CLAMP'))
    ) {
      // Measure the decoded surfaces around the audited origins, including
      // the transverse axle bore and the cylindrical lands along the rake.
      let bore = 0,
        land = 0
      const radius = node.name.startsWith('Slider')
        ? 0.0215
        : node.name.includes('TRIPLE_CLAMP')
          ? 0.0208
          : 0.026
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i],
          y = pos[i + 1],
          z = pos[i + 2]
        if (Math.abs(Math.hypot(y, z) - 0.01) < 0.000012) bore++
        if (Math.abs(Math.hypot(x, y * Math.sin(angle) + z * Math.cos(angle)) - radius) < 0.000012) land++
      }
      assert(land >= 150, 'Missing coaxial land on ' + node.name)
      if (node.name.startsWith('Slider')) assert(bore >= 128, 'Missing transverse axle bore')
    }
    if (arm) {
      let count = 0
      for (let i = 0; i < pos.length; i += 3)
        if (Math.abs(Math.hypot(pos[i + 1], pos[i + 2]) - 0.013) < 0.0001) count++
      assert(count >= 48, 'Missing pivot bore')
    }
    // Feed the actual decoded geometry to the Cycles QA renderer.
    for (const [name, arr] of Object.entries({ ...arrays, indices }))
      fs.writeFileSync(work + node.name + '.' + name, Buffer.from(arr.buffer))
    console.log(node.name, geo.num_faces(), world)
    for (const obj of [face, geo, buf, dec]) m.destroy(obj)
  }
  console.log('triangles', triangles, 'bytes', src.length)
  execFileSync('python3', ['pipeline/check_edges.py', ...names], { stdio: 'inherit' })
  execFileSync(process.execPath, ['pipeline/validate.cjs', path], { stdio: 'inherit' })
  fs.writeFileSync(work + 'audited.sha256', createHash('sha256').update(src).digest('hex'))
}
audit()
