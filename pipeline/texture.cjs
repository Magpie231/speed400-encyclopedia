// Run one Basis job per process to release the WASM heap between 4K maps.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const name = process.argv[2],
  color = name === 'albedo'
const { work, textures } = require('./asset.cjs')
const target = textures + name + '.ktx2'
require('./dist/basis_encoder.cjs')().then((m) => {
  m.initializeBasis()
  const file = new m.KTX2File(new Uint8Array(fs.readFileSync(target)))
  assert(
    file.isValid() && file.getWidth() === 4096 && file.getHeight() === 4096 && file.getLevels() === 13,
  )
  assert(color ? file.isETC1S() : file.isUASTC())
  assert.equal(file.isSRGB(), color)
  assert(file.startTranscoding())
  const rgba = new Uint8Array(4096 * 4096 * 4)
  assert(file.transcodeImage(rgba, 0, 0, 0, 13, 0, -1, -1))
  fs.writeFileSync(work + name + '.rgba', rgba)
  file.close()
  file.delete()
})
