const fs = require('node:fs')
const assert = require('node:assert/strict')
const draco = require('draco3d')
const { model: target, textures, work, powertrain } = require('./asset.cjs')
const src = fs.readFileSync(work + 'source.glb')
const end = 20 + src.readUInt32LE(12)
const g = JSON.parse(src.subarray(20, end))
const prior = g.bufferViews
const binary = []
let size = 0
g.bufferViews = []
function attach(bytes) {
  const view = { buffer: 0, byteOffset: size, byteLength: bytes.length }
  binary.push(bytes, Buffer.alloc(-bytes.length & 3))
  size += (bytes.length + 3) & ~3
  return g.bufferViews.push(view) - 1
}
function data(a) {
  const v = prior[a.bufferView]
  const type = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType]
  const count = a.count * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type]
  assert(!v.byteStride || v.byteStride === (count / a.count) * type.BYTES_PER_ELEMENT)
  const array = new type(
    src.buffer,
    src.byteOffset + end + 8 + (v.byteOffset || 0) + (a.byteOffset || 0),
    count,
  )
  delete a.bufferView
  delete a.byteOffset
  return array
}
function uint(i) {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(i)
  return b
}
async function compile() {
  const m = await draco.createEncoderModule({})
  for (const mesh of g.meshes) {
    assert.equal(mesh.primitives.length, 1)
    const p = mesh.primitives[0],
      attributes = {}
    const builder = new m.MeshBuilder(),
      model = new m.Mesh(),
      enc = new m.Encoder()
    const ids = new Uint32Array(data(g.accessors[p.indices]))
    builder.AddFacesToMesh(model, ids.length / 3, ids)
    for (const [name, id] of Object.entries(p.attributes)) {
      const a = g.accessors[id],
        values = data(a)
      const kind = {
        POSITION: m.POSITION,
        NORMAL: m.NORMAL,
        TEXCOORD_0: m.TEX_COORD,
        TANGENT: m.GENERIC,
      }[name]
      attributes[name] = builder.AddFloatAttributeToMesh(
        model,
        kind,
        a.count,
        values.length / a.count,
        values,
      )
      enc.SetAttributeQuantization(kind, { POSITION: 19, NORMAL: 13, TEXCOORD_0: 17, TANGENT: 15 }[name])
    }
    enc.SetSpeedOptions(4, 4)
    // Sequential encoding preserves the exported vertex/index counts and seam splits.
    enc.SetEncodingMethod(m.MESH_SEQUENTIAL_ENCODING)
    const encoded = new m.DracoInt8Array()
    const n = enc.EncodeMeshToDracoBuffer(model, encoded)
    assert(n > 0)
    const bytes = Buffer.alloc(n)
    for (let i = 0; i < n; i++) bytes[i] = encoded.GetValue(i)
    p.extensions = { KHR_draco_mesh_compression: { bufferView: attach(bytes), attributes } }
    p.material = 0
    for (const o of [encoded, model, builder, enc]) m.destroy(o)
  }
  g.extensionsRequired = ['KHR_draco_mesh_compression', 'KHR_texture_basisu']
  g.extensionsUsed = [...g.extensionsRequired, 'KHR_materials_clearcoat', 'KHR_materials_anisotropy']
  const names = ['albedo', 'normal', 'orm', 'finish']
  g.images = names.map((name) => ({
    name,
    mimeType: 'image/ktx2',
    bufferView: attach(fs.readFileSync(textures + name + '.ktx2')),
  }))
  g.textures = names.map((name, source) => ({ name, extensions: { KHR_texture_basisu: { source } } }))
  g.materials = [
    {
      name: 'Chassis • enamel / graphite casting / machined alloy',
      pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2 } },
      normalTexture: { index: 1 },
      occlusionTexture: { index: 2 },
      extensions: {
        KHR_materials_clearcoat: {
          clearcoatFactor: 1,
          clearcoatTexture: { index: 3 },
          clearcoatRoughnessFactor: 1,
          clearcoatRoughnessTexture: { index: 3 },
        },
        KHR_materials_anisotropy: { anisotropyStrength: 1, anisotropyTexture: { index: 3 } },
      },
    },
  ]
  if (powertrain) {
    g.materials[0].name = 'TR400 • powder coat / machined fins / brushed stainless'
    const ext = g.materials[0].extensions
    ext.KHR_materials_clearcoat.clearcoatFactor = 0.12
    g.extensionsUsed.push('KHR_materials_iridescence')
    ext.KHR_materials_iridescence = {
      iridescenceFactor: 1,
      iridescenceIor: 1.4,
      iridescenceTexture: { index: 3 },
      iridescenceThicknessMaximum: 330,
    }
  }
  g.buffers = [{ byteLength: size }]
  const json = Buffer.from(JSON.stringify(g))
  const padded = Buffer.concat([json, Buffer.alloc(-json.length & 3, 32)])
  fs.writeFileSync(
    target,
    Buffer.concat([
      Buffer.from('glTF'),
      uint(2),
      uint(28 + padded.length + size),
      uint(padded.length),
      Buffer.from('JSON'),
      padded,
      uint(size),
      Buffer.from('BIN\0'),
      ...binary,
    ]),
  )
}
compile()
