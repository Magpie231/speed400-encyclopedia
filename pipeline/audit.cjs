// The Khronos web validator does not decode Draco. Verify the payload separately.
const fs = require('node:fs')
const { createHash } = require('node:crypto')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { id, model: path, textures, work, powertrain } = require('./asset.cjs')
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
assert.equal(expected.length, powertrain ? 7 : 3)
assert.deepEqual(g.nodes.map((x) => x.name).sort(), expected)
assert.deepEqual(g.meshes.map((x) => x.name).sort(), expected)
assert.deepEqual(g.scenes[g.scene].nodes.slice().sort(), expected.map((_, i) => i))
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
    assert(!node.matrix && !node.children)
    near(node.scale || [1, 1, 1], [1, 1, 1])
    near(node.rotation || [0, 0, 0, 1], [0, 0, 0, 1])
    const arm = node.name === 'PART_CHASSIS_SWINGARM_ALU'
    near(node.translation, arm ? [0, 0.387, -0.202] : node.extras.massCenter)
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
    for (const [name, n] of Object.entries({ POSITION: 3, NORMAL: 3, TEXCOORD_0: 2, TANGENT: 4 })) {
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
      sum.map((v, i) => v / (4 * volume) + node.translation[i]),
      node.extras.massCenter,
      0.001,
    )
    if (arm) {
      let count = 0
      for (let i = 0; i < pos.length; i += 3)
        if (Math.abs(Math.hypot(pos[i + 1], pos[i + 2]) - 0.013) < 0.0001) count++
      assert(count >= 48, 'Missing pivot bore')
    }
    // Feed the actual decoded geometry to the Cycles QA renderer.
    for (const [name, arr] of Object.entries({ ...arrays, indices }))
      fs.writeFileSync(work + node.name + '.' + name, Buffer.from(arr.buffer))
    console.log(node.name, geo.num_faces(), node.translation)
    for (const obj of [face, geo, buf, dec]) m.destroy(obj)
  }
  console.log('triangles', triangles, 'bytes', src.length)
  execFileSync('python3', ['pipeline/check_edges.py', ...expected], { stdio: 'inherit' })
  execFileSync(process.execPath, ['pipeline/validate.cjs', path], { stdio: 'inherit' })
  fs.writeFileSync(work + 'audited.sha256', createHash('sha256').update(src).digest('hex'))
}
audit()
