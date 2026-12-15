// Capture the app's real R3F frames, including the inspection and studio passes.
// Vite keeps the same registry, store and snapshot bridge as the interactive UI.
import { createRequire } from 'node:module'
import { resolve, join } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const root = resolve(process.env.VIEWER_ROOT || '.')
const out = resolve('pipeline/dist/06')
mkdirSync(out, { recursive: true })
const from = (dir) => createRequire(join(dir, 'package.json'))
const { createServer } = await import(from(root).resolve('vite'))
const deps = from(resolve(process.env.BROWSER_DEPS || '.'))
const { default: puppeteer } = await import(deps.resolve('puppeteer-core'))
const executablePath =
  process.env.CHROME_PATH ||
  (await (await import(deps.resolve('@sparticuz/chromium'))).default.executablePath())
const server = await createServer({
  root,
  cacheDir: join(out, 'vite-cache'),
  server: { host: '127.0.0.1', port: 0, open: false },
})
await server.listen()
const failures = []
let browser
try {
  browser = await puppeteer.launch({
    executablePath,
    protocolTimeout: 360000,
    args: (process.env.CHROME_FLAGS || '').split(' ').filter(Boolean),
  })
  const page = await browser.newPage()
  page.on('pageerror', (err) => {
    failures.push(err.message)
    console.error(err)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error' || /WebGL: INVALID|Fastener rig unavailable/.test(msg.text()))
      failures.push(msg.text())
    if (['error', 'warn', 'warning'].includes(msg.type())) console.log(msg.text().slice(0, 1800))
  })
  const width = process.env.PREVIEW ? 1600 : 3840
  const height = (width * 9) / 16
  await page.setViewport({ width, height, deviceScaleFactor: 1 })
  await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' })
  await page.evaluate(async () => {
    const { partRegistry, explodeState } = await import('/src/app/partRegistry.ts')
    const { useShowroom } = await import('/src/store/useShowroom.ts')
    const { captureSnapshot } = await import('/src/app/snapshot.tsx')
    window.qa = { shots: {}, registry: partRegistry, store: useShowroom, captureSnapshot, explodeState }
  })
  await page.waitForFunction(
    () => {
      const { registry, store } = window.qa
      return (
        registry.size === 33 &&
        [...registry.values()].every((r) => r.compiled) &&
        store.getState().demoReady.ignition &&
        store.getState().demoReady.drivetrain &&
        registry.get('PART_BODY_FENDER_FRONT').object.geometry.attributes.releaseX
      )
    },
    { timeout: 90000 },
  )
  const ready = await page.evaluate(() => {
    const { registry } = window.qa
    let scene = registry.values().next().value.object
    while (scene.parent) scene = scene.parent
    const { camera, gl } = scene.__r3f.root.getState()
    const ctx = gl.getContext()
    window.qa = { ...window.qa, scene, camera, gl, ctx }
    const original = scene.onBeforeRender
    scene.onBeforeRender = function (renderer, scene, camera, target, ...args) {
      original.call(this, renderer, scene, camera, target, ...args)
      if (target?.stencilBuffer && !scene.overrideMaterial && camera === window.qa.camera)
        window.qa.samples = target.samples
    }
    const info = ctx.getExtension('WEBGL_debug_renderer_info')
    return {
      gpu: ctx.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? ctx.RENDERER),
      width: gl.domElement.width,
      height: gl.domElement.height,
    }
  })
  console.log('Ready', ready)
  assert.equal(ready.width, width)
  assert.equal(ready.height, height)
  const views = [
    ['front', [-2.79, 1.21, 2.04], [0, 0.56, 0.04], 26],
    ['rear', [2.64, 1.47, -2.25], [0, 0.56, -0.08], 26],
    ['night', [-0.54, 1.02, 1.46], [0, 0.79, 0.567], 26],
    ['tail', [0.41, 0.94, -1.72], [0, 0.775, -0.85], 24],
    ['explode', [-4.1, 3.21, 4.48], [0, 0.66, 0.24], 31],
    ['isolate', [-2.6, 1.69, 2.2], [0, 0.607, 0.084], 26.8],
    ['macro', [-1.18, 1.26, 0.208], [-0.12, 0.809, 0.105], 22],
  ]
  for (const [name, eye, aim, fov] of views) {
    const result = await page.evaluate(
      async ({ name, eye, aim, fov }) => {
        const { registry, store, scene, camera, gl, ctx, captureSnapshot } = window.qa
        const id = 'PART_CONTROLS_HANDLEBAR'
        const solo = name === 'isolate'
        const exploded = name === 'explode'
        const night = name === 'night' || name === 'tail'
        const frames = async (n) => {
          for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame)
        }
        store.setState({
          viewMode: solo ? 'isolate' : exploded ? 'exploded' : 'assembled',
          selectedId: solo ? id : null,
          explode: +exploded,
          demos: { ignition: night || name === 'rear', drivetrain: false, suspension: false },
        })
        scene.environmentIntensity = night ? 0.16 : 1
        await frames(3)
        const until = performance.now() + 35000
        while (true) {
          if (performance.now() > until) throw Error('Inspection did not settle for ' + name)
          const settled = [...registry.values()].every(
            (r) => Math.abs(r.ghost - (solo && r.part.id !== id ? (r.glow > 0.1 ? 0.55 : 1) : 0)) < 0.0006,
          )
          if (settled && Math.abs(window.qa.explodeState.amount - +exploded) < 0.0001) break
          await frames(2)
        }
        if (night || solo || name === 'rear') await new Promise((r) => setTimeout(r, 900))
        camera.clearViewOffset()
        camera.fov = fov
        camera.aspect = gl.domElement.width / gl.domElement.height
        camera.position.set(...eye)
        camera.lookAt(...aim)
        camera.updateProjectionMatrix()
        camera.updateMatrixWorld(true)
        const image = captureSnapshot()
        const paths = scene.children.filter((o) => o.name === 'Interaction path')
        const phase = paths[0]?.material.uniforms.t.value
        const data = {
          samples: window.qa.samples,
          error: ctx.getError(),
          paths: paths.length,
          expected: solo ? registry.get(id).part.interacts_with.length : 0,
          ghosts: [...registry.values()].filter(
            (r) =>
              r.object.material.transparent && !r.object.material.depthWrite && !r.object.material.alphaHash,
          ).length,
          hero: registry.get(id).object.material.stencilWriteMask,
          lift: registry.get('PART_BODY_FENDER_FRONT').materials[0].u.lift.value,
          tail: scene.getObjectByName('TailGuide').material.emissiveIntensity,
          drl: scene.getObjectByName('DRL').material.emissiveIntensity,
        }
        const blob = await image
        if (solo) {
          await frames(2)
          data.pulses = paths[0]?.material.uniforms.t.value > phase
        }
        window.qa.shots[name] = await createImageBitmap(blob)
        const png = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onerror = reject
          reader.onload = () => resolve(reader.result.split(',')[1])
          reader.readAsDataURL(blob)
        })
        return { data, png }
      },
      { name, eye, aim, fov },
    )
    const { data, png } = result
    console.log(name, data)
    writeFileSync(join(out, name + '.png'), Buffer.from(png, 'base64'))
    assert(data.samples === 4 || data.samples === 2 || data.samples === 0)
    assert.equal(data.error, 0)
    assert.equal(data.paths, data.expected)
    assert.equal(data.ghosts, name === 'isolate' ? 32 : 0)
    assert.equal(data.lift, name === 'explode' ? 0.029 : 0)
    if (name === 'isolate') assert(data.pulses && data.hero === 1)
    if (name === 'night' || name === 'tail') assert(data.tail > 1 && data.drl > 1)
    assert.deepEqual(failures, [])
  }
  // Exercise the real store and wheel rig, including the viewer's audio clock.
  const coast = await page.evaluate(async () => {
    const { registry, store } = window.qa
    const { drivetrainState: drive } = await import('/src/app/drivetrain.ts')
    const wheel = registry.get('PART_WHEEL_FRONT_17_ALLOY').object
    const next = () => new Promise(requestAnimationFrame)
    const wait = async (condition) => {
      const limit = performance.now() + 45000
      while (!condition()) {
        if (performance.now() > limit) throw Error('Drivetrain transition stalled')
        await next()
      }
    }
    store.getState().toggleDemo('drivetrain')
    await wait(() => drive.speed > 0.7)
    const start = drive.distance
    store.getState().toggleDemo('drivetrain')
    await wait(() => drive.speed === 0)
    await next()
    const error = wheel.rotation.x - drive.distance / 0.2929
    return { metres: drive.distance - start, angleError: error }
  })
  assert(coast.metres > 0 && Math.abs(coast.angleError) < 1e-6)
  console.log('Coast-down', coast)
  assert.deepEqual(failures, [])
  // Assemble the sheet from fresh frames only. Crop the two low-key camera
  // views separately so both lights are visible at their actual intensities.
  const data = await page.evaluate(async () => {
    const { shots, samples } = window.qa
    const sheet = document.createElement('canvas')
    sheet.width = 3840
    sheet.height = 2160
    const c = sheet.getContext('2d', { alpha: false })
    c.imageSmoothingQuality = 'high'
    const rect = (x, y, w, h, fill) => {
      c.fillStyle = fill
      c.fillRect(x, y, w, h)
    }
    const label = (text, x, y, size, color, weight = 400, end = false) => {
      c.fillStyle = color
      c.font = weight + ' ' + size + 'px "DejaVu Sans",sans-serif'
      c.textAlign = end ? 'right' : 'left'
      c.fillText(text, x, y)
    }
    const bg = '#0c1118',
      bright = '#f0f4f8',
      blue = '#86d3ec',
      pale = '#afc2d4'
    rect(0, 0, 3840, 2160, bg)
    rect(34, 35, 7, 46, blue)
    label('SPEED 400', 62, 77, 50, bright, 700)
    label('06    /    FINAL SHOWROOM', 445, 74, 34, pale)
    label(
      '33 PARTS     /     ' + (samples ? samples + '× MSAA' : 'SMAA') + '     /     3840 × 2160',
      3796,
      72,
      27,
      blue,
      600,
      true,
    )
    function place(key, x, y, w, h) {
      const image = shots[key]
      const cw = (image.height * w) / h
      c.drawImage(image, (image.width - cw) / 2, 0, cw, image.height, x, y, w, h)
    }
    const captions = [
      ['front', 'Front three-quarter', 'AGX   /   STUDIO'],
      ['rear', 'Rear three-quarter', 'BRUSHED ALLOY'],
      ['night', 'Ignition Key-On', 'DRL   /   TAIL'],
      ['explode', 'Exploded view', 'FASTENER RELEASE'],
      ['isolate', 'Isolate and interaction paths', 'BRAKE   /   CLUTCH'],
      ['macro', 'Clearcoat and hardware', 'CARNIVAL RED'],
    ]
    captions.forEach(([key, title, tag], i) => {
      const x = 32 + 1264 * (i % 3),
        y = 118 + 1012 * Math.floor(i / 3)
      if (key === 'night') {
        place('night', x, y, 620, 936)
        place('tail', x + 628, y, 620, 936)
      } else place(key, x, y, 1248, 936)
      label('0' + (i + 1), x + 9, y + 983, 28, blue, 700)
      label(title, x + 78, y + 983, 31, bright, 600)
      label(tag, x + 1236, y + 981, 23, pale, 400, true)
    })
    Object.values(shots).forEach((image) => image.close())
    return sheet.toDataURL().split(',')[1]
  })
  writeFileSync(
    process.env.PREVIEW ? join(out, 'proof.png') : 'qa/06_showroom_final_contact_sheet.png',
    Buffer.from(data, 'base64'),
  )
} finally {
  await browser?.close()
  await server.close()
}
