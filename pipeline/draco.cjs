const fs = require('node:fs')
const assert = require('node:assert/strict')
const draco = require('draco3d')
const { model: target, textures, work, powertrain, front, wheels, body } = require('./asset.cjs')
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
    const streams = Object.fromEntries(
      Object.entries(p.attributes).map(([key, id]) => [key, data(g.accessors[id])]),
    )
    // MikkTSpace may cancel exactly at the poles of small chamfer returns.
    // Complete their tangent frames with a perpendicular to the exported normal.
    const t = streams.TANGENT
    for (let i = 0; i < t.length; i += 4) {
      if (Math.hypot(t[i], t[i + 1], t[i + 2]) > 0) continue
      const [x, y, z] = streams.NORMAL.subarray((i * 3) / 4, (i * 3) / 4 + 3)
      const axis = Math.abs(z) < 0.9 ? [-y, x, 0] : [0, -z, y]
      t.set(
        axis.map((v) => v / Math.hypot(...axis)),
        i,
      )
    }
    for (const [name, id] of Object.entries(p.attributes)) {
      const a = g.accessors[id],
        values = streams[name]
      const kind = {
        POSITION: m.POSITION,
        NORMAL: m.NORMAL,
        TEXCOORD_0: m.TEX_COORD,
        TANGENT: m.GENERIC,
        _LINK: m.GENERIC,
      }[name]
      attributes[name] = builder.AddFloatAttributeToMesh(
        model,
        kind,
        a.count,
        values.length / a.count,
        values,
      )
      enc.SetAttributeQuantization(
        kind,
        { POSITION: 19, NORMAL: 13, TEXCOORD_0: 17, TANGENT: 15, _LINK: 15 }[name],
      )
    }
    enc.SetSpeedOptions(4, 4)
    // Sequential encoding preserves face order and attribute seams.
    enc.SetEncodingMethod(m.MESH_SEQUENTIAL_ENCODING)
    const encoded = new m.DracoInt8Array()
    enc.SetTrackEncodedProperties(true)
    const n = enc.EncodeMeshToDracoBuffer(model, encoded)
    assert(n > 0)
    // Draco coalesces identical vertex attributes even with sequential faces.
    const points = enc.GetNumberOfEncodedPoints()
    assert(points > 0 && points <= g.accessors[p.attributes.POSITION].count)
    for (const a of Object.values(p.attributes)) g.accessors[a].count = points
    g.accessors[p.indices].max = [points - 1]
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
  if (front) {
    g.materials[0].name = 'Anodized gold / chrome / switchgear'
    g.extensionsUsed.push(
      'KHR_materials_transmission',
      'KHR_materials_ior',
      'KHR_materials_emissive_strength',
    )
  }
  if (wheels) g.materials[0].name = 'Cast alloy / molded rubber / ground stainless'
  if (body) {
    g.materials[0].name = 'Carnival Red / Phantom Black / stitched vinyl'
    g.extensionsUsed.push(
      'KHR_materials_transmission',
      'KHR_materials_ior',
      'KHR_materials_emissive_strength',
    )
  }
  if (front || wheels || body) {
    const scene = g.scenes[g.scene]
    for (const [i, node] of g.nodes.entries()) {
      const parent = node.extras.parentPart
      if (!parent) continue
      const root = g.nodes.find((n) => n.name === parent)
      ;(root.children ??= []).push(i)
      node.translation = node.translation.map((v, j) => v - root.translation[j])
      scene.nodes = scene.nodes.filter((j) => j !== i)
      const name = node.name
      let mat
      if (name === 'TailLens') {
        mat = {
          name,
          pbrMetallicRoughness: {
            baseColorFactor: [0.78, 0.028, 0.041, 1],
            roughnessFactor: 0.075,
            metallicFactor: 0,
          },
          extensions: {
            KHR_materials_transmission: { transmissionFactor: 0.96 },
            KHR_materials_ior: { ior: 1.52 },
          },
        }
      } else if (name === 'TailGuide') {
        mat = {
          name,
          pbrMetallicRoughness: {
            baseColorFactor: [0.52, 0.019, 0.025, 1],
            metallicFactor: 0,
            roughnessFactor: 0.24,
          },
          emissiveFactor: [1, 0.016, 0.009],
          extensions: { KHR_materials_emissive_strength: { emissiveStrength: 6.4 } },
        }
      } else if (name === 'Lens' || name === 'GaugeGlass') {
        const lens = name === 'Lens'
        mat = {
          name,
          pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: lens ? 0.045 : 0.083 },
          extensions: {
            KHR_materials_transmission: { transmissionFactor: 0.99 },
            KHR_materials_ior: { ior: lens ? 1.52 : 1.38 },
          },
        }
      } else if (name === 'DRL' || name === 'LCD') {
        const led = name === 'DRL'
        mat = {
          name,
          pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.36 },
          emissiveFactor: led ? [0.76, 0.91, 1] : [0.86, 0.96, 1],
          emissiveTexture: led ? undefined : { index: 0 },
          extensions: { KHR_materials_emissive_strength: { emissiveStrength: led ? 4.8 : 0.85 } },
        }
      }
      if (mat) g.meshes[node.mesh].primitives[0].material = g.materials.push(mat) - 1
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
