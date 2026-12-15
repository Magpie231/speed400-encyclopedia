// DOM adapter for the unmodified Khronos glTF Validator gh-pages build.
// Only emulate the local file picker, progress UI and report element.
const fs = require('node:fs')
const { id, work } = require('./asset.cjs')
global.self = global.window = global
global.location = { protocol: 'file:' }
global.Prism = { highlightAll() {} }
class HTMLElement extends EventTarget {
  get [Symbol.toStringTag]() {
    return this.constructor.name
  }
  style = {}
  className = ''
  getAttribute(k) {
    return this[k] || ''
  }
  setAttribute(k, v) {
    this[k] = v
  }
  classList = {
    add() {},
    remove() {},
    contains() {
      return false
    },
  }
}
class HTMLDivElement extends HTMLElement {}
class HTMLInputElement extends HTMLElement {}
class HTMLAnchorElement extends HTMLElement {}
class FileList extends Array {
  get [Symbol.toStringTag]() {
    return 'FileList'
  }
}
Object.assign(global, { HTMLDivElement, HTMLInputElement, HTMLAnchorElement, HTMLElement, FileList })
global.FileReader = class FileReader extends EventTarget {
  get [Symbol.toStringTag]() {
    return 'FileReader'
  }
  async readAsArrayBuffer(f) {
    this.result = await f.arrayBuffer()
    this.dispatchEvent(new Event('loadend'))
  }
}
const input = new HTMLInputElement()
input.files = new FileList(new File([fs.readFileSync(process.argv[2])], id + '.glb'))
const elements = { '#input': input, '#inputLink': new HTMLAnchorElement() }
global.document = { currentScript: null, querySelector: (k) => (elements[k] ??= new HTMLDivElement()) }
require('./dist/validator.dart.js')
input.dispatchEvent(new Event('change'))
const start = Date.now()
const timer = setInterval(() => {
  const report = elements['#output']?.textContent
  if (!report && Date.now() - start < 30000) return
  clearInterval(timer)
  if (!report) throw Error('Khronos validator did not emit a report')
  const { issues, validatorVersion } = JSON.parse(report)
  console.log('Validator', validatorVersion, 'errors', issues.numErrors, 'warnings', issues.numWarnings)
  fs.writeFileSync(work + 'validation.json', report + '\n')
  process.exitCode = issues.numErrors ? 1 : 0
}, 50)
