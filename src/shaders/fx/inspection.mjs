import { runningGear, travelAngle } from './runningGear.mjs'
import { frontEnd } from './frontEnd.mjs'
import * as T from 'three'

const zero = new T.Vector3()
const unitX = new T.Vector3(1, 0, 0)
const unitY = new T.Vector3(0, 1, 0)
const delta = {
  PART_FRAME_PERIMETER_MAIN: [0, 0.08, 0.24],
  PART_FRAME_SUBFRAME_REAR: [0, 0.26, -0.28],
  PART_CHASSIS_SWINGARM_ALU: [0, -0.17, -0.16],
}
const uniform = (value) => ({ value })
const ease = (t, a, b) => T.MathUtils.smoothstep(t, a, b)
const center = (o) => new T.Box3().setFromObject(o).getCenter(new T.Vector3())

function surface(mesh, rig) {
  const original = mesh.material,
    geometry = mesh.geometry
  const mat = original.clone()
  mat.onBeforeCompile = original.onBeforeCompile
  mat.customProgramCacheKey = () => original.customProgramCacheKey()
  mesh.material = mat
  const release = new Float32Array(geometry.attributes.position.count)
  if (rig) {
    if (release.length !== rig.vertices) throw Error('Stale chassis rig for ' + mesh.name)
    for (const [a, b, sign] of rig.release) release.fill(sign, a, b)
  }
  geometry.setAttribute('releaseX', new T.BufferAttribute(release, 1))
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox
  const u = patchSurface(mat, true)
  u.span.value.set(min.z, Math.max(0.001, max.z - min.z))
  return {
    u,
    dispose() {
      mesh.material = original
      geometry.deleteAttribute('releaseX')
      mat.dispose()
    },
  }
}

// Share the same shader patch between standalone inspection and the viewer driver.
export function patchSurface(mat, releaseHardware = false) {
  const previous = mat.onBeforeCompile
  const cacheKey = mat.customProgramCacheKey()
  const u = {
    scanColor: uniform(new T.Color().setRGB(0.18, 0.72, 1)),
    sweep: uniform(1),
    rim: uniform(0),
    nearby: uniform(0),
    ghost: uniform(0),
    lift: uniform(0),
    span: uniform(new T.Vector2(0, 1)),
    clock: uniform(0),
  }
  const lacquer = mat.name.startsWith('Carnival Red /')
  const guide = mat.name === 'DRL'
  const display = mat.name === 'LCD'
  if (guide) u.warmup = { value: 1 }
  // Alpha hashing keeps an opaque depth buffer for intersecting ghosts.
  mat.alphaHash = true
  mat.customProgramCacheKey = () =>
    cacheKey +
    (lacquer ? '-lacquer' : guide ? '-guide' : display ? '-lcd' : '') +
    (releaseHardware ? '-inspection-rig' : '-inspection')
  mat.onBeforeCompile = (s, r) => {
    previous.call(mat, s, r)
    Object.assign(s.uniforms, u)
    s.vertexShader =
      (releaseHardware ? 'attribute float releaseX; uniform float lift;' : '') +
      'varying float planeZ;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        ${releaseHardware ? 'transformed.x += releaseX*lift;' : ''}
        planeZ=position.z;`,
      )
    s.fragmentShader =
      `varying float planeZ;
      uniform float rim,nearby,ghost,clock,sweep;
      uniform vec2 span;
      uniform vec3 scanColor;
      ` +
      s.fragmentShader
        .replace(
          '#include <alphahash_fragment>',
          `
        diffuseColor.a *= mix(1.,.26,ghost);
        #include <alphahash_fragment>`,
        )
        .replace(
          '#include <opaque_fragment>',
          `
        float edge=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
        float stripe=exp(-pow(abs((planeZ-span.x)/span.y-(1.4*sweep-.2))*24.,2.));
        float luminance=dot(outgoingLight,vec3(.2126,.7152,.0722));
        outgoingLight=mix(outgoingLight,vec3(.33,.57,.76)*(.27+luminance+edge),ghost);
        outgoingLight+=scanColor*rim*(edge*(1.35+.09*sin(clock*4.))+stripe*.86);
        outgoingLight+=vec3(1.,.43,.1)*nearby*edge*.8;
        #include <opaque_fragment>`,
        )
    if (lacquer) {
      // Follow the painted surface through explode and inspection. Filter
      // subpixel flakes but keep the larger clearcoat ripple independent.
      s.vertexShader =
        'varying vec3 paintP;\n' +
        s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n paintP=position;')
      s.fragmentShader =
        'varying vec3 paintP;\n' +
        s.fragmentShader.replace(
          '#include <clearcoat_normal_fragment_maps>',
          `#include <clearcoat_normal_fragment_maps>
        #if defined(USE_CLEARCOAT) && defined(USE_CLEARCOATMAP)
          float coatMask=texture2D(clearcoatMap,vClearcoatMapUv).r;
          vec3 cellP=paintP*4100.;
          vec3 seed=fract(floor(cellP)*vec3(.1031,.1030,.0973));
          seed+=dot(seed,seed.yzx+33.33);
          vec3 flake=fract((seed.xxy+seed.yxx)*seed.zyx)-.5;
          float fade=1.-smoothstep(.6,5.,length(fwidth(cellP)));
          normal=normalize(normal+mat3(viewMatrix)*flake*(.046*coatMask*fade));
          vec3 peel=sin(paintP.yzx*1640.+sin(paintP.zxy*970.));
          clearcoatNormal=normalize(clearcoatNormal+mat3(viewMatrix)*peel*(.004*coatMask));
        #endif`,
        )
    }
    if (guide) {
      s.vertexShader =
        'varying float guideX;\n' +
        s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n guideX=position.x;')
      s.fragmentShader =
        'varying float guideX; uniform float warmup;\n' +
        s.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
         totalEmissiveRadiance *= 1.-smoothstep(warmup-.06,warmup,.93*abs(guideX)/.079);`,
        )
    }
    if (display) {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         #ifdef USE_EMISSIVEMAP
           vec2 grid=vEmissiveMapUv*1024.;
           float strength=1.-smoothstep(.18,.5,max(fwidth(grid.x),fwidth(grid.y)));
           vec2 cell=smoothstep(vec2(.0),vec2(.12),fract(grid));
           totalEmissiveRadiance *= mix(1.,.82+.18*cell.x*cell.y,strength);
         #endif`,
      )
    }
  }
  mat.needsUpdate = true
  return u
}

function ribbon(scene, a, b) {
  const spline = new T.QuadraticBezierCurve3()
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { t: uniform(0) },
    vertexShader: `varying float along;void main(){along=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying float along;uniform float t;
      void main(){float pulse=pow(fract(along*3.-t),5.);
        gl_FragColor=vec4(vec3(1.,.43,.09)*(1.+pulse),.19+.72*pulse);}`,
  })
  const obj = new T.Mesh(new T.BufferGeometry(), material)
  obj.name = 'Interaction path'
  obj.raycast = () => {}
  scene.add(obj)
  return {
    update(t) {
      material.uniforms.t.value = t
      const p = center(a),
        q = center(b)
      if (p.distanceToSquared(spline.v0) + q.distanceToSquared(spline.v2) < 1e-9) return
      spline.v0.copy(p)
      spline.v2.copy(q)
      spline.v1.lerpVectors(p, q, 0.5).y += 0.075
      spline.updateArcLengths()
      obj.geometry.dispose()
      obj.geometry = new T.TubeGeometry(spline, 40, 0.00135, 6, false)
    },
    dispose() {
      scene.remove(obj)
      obj.geometry.dispose()
      material.dispose()
    },
  }
}

// Optional demo references must be pivoted local nodes in the relevant subassemblies.
export function inspection(scene, root, catalog, rig, demo = {}) {
  const parts = new Map(),
    links = []
  const records = new Map((catalog?.parts ?? []).map((p) => [p.id, p]))
  root.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.name.startsWith('PART_')) return
    const id = mesh.name,
      record = records.get(id)
    const vector = new T.Vector3(...(record?.explode_vector ?? delta[id] ?? zero.toArray()))
    const attached = []
    mesh.traverse((child) => {
      if (child !== mesh && child.userData.parentPart === id) attached.push(surface(child, rig?.[child.name]))
    })
    parts.set(id, {
      attached,
      mesh,
      ...surface(mesh, rig?.[id]),
      home: mesh.position.clone(),
      rest: mesh.quaternion.clone(),
      vector,
      lead: /COVER|FENDER|PANEL/.test(id),
    })
  })
  const light = parts.get('PART_LIGHTING_HEADLIGHT_LED')
  const gear = runningGear((id) => parts.get(id)?.mesh)
  const front = frontEnd((id) => parts.get(id)?.mesh, light?.attached.find((a) => a.u.warmup)?.u.warmup)
  let selected = null,
    isolate = false,
    explode = 0,
    x = 0,
    v = 0,
    time = 0,
    started = 0,
    compression = 0
  let ignition = -1,
    spin = 0,
    distance = 0
  const clear = () => links.splice(0).forEach((l) => l.dispose())
  const forks = (demo.forks ?? []).map((o) => [o, o.position.clone()])
  const wheels = (demo.wheels ?? []).map(({ node, radius }) => [node, node.quaternion.clone(), radius])
  const needle = demo.needle?.quaternion.clone()
  const shock = demo.shock?.scale.y
  const brightness = [demo.drl?.emissiveIntensity, demo.lcd?.emissiveIntensity]
  const chainStart = demo.chainMap?.offset.x ?? 0
  const warmup = demo.drl?.userData.warmup
  return {
    select(id, solo = false) {
      clear()
      selected = parts.get(id)
      isolate = solo
      started = time
      const neighbors = new Set((records.get(id)?.interacts_with ?? []).map((x) => x.target_id))
      for (const [key, p] of parts) {
        p.u.nearby.value = +(!!selected && neighbors.has(key))
        if (p.u.nearby.value && selected !== p) links.push(ribbon(scene, selected.mesh, p.mesh))
      }
    },
    explode(on) {
      explode = +on
    },
    spin(metersPerSecond) {
      spin = metersPerSecond
    },
    suspension(amount) {
      compression = T.MathUtils.clamp(amount, 0, 1)
    },
    keyOff() {
      ignition = -1
    },
    keyOn() {
      ignition = time
    },
    update(seconds) {
      const dt = Math.min(seconds, 0.1)
      time += dt
      // Exact critically damped spring, independent of render frame rate.
      const error = x - explode,
        k = 10,
        c = v + k * error,
        e = Math.exp(-k * dt)
      x = explode + (error + c * dt) * e
      v = (v - k * c * dt) * e
      distance += spin * dt
      for (const p of parts.values()) {
        const { mesh, u } = p
        const active = p === selected
        u.rim.value = T.MathUtils.damp(u.rim.value, +active, 18, dt)
        u.ghost.value = T.MathUtils.damp(u.ghost.value, +(!!selected && isolate && !active), 10, dt)
        u.sweep.value = active ? Math.min(1, (time - started) / 0.7) : 1
        u.clock.value = time
        u.lift.value = 0.029 * ease(x, 0, 0.44)
        for (const child of p.attached) {
          for (const k of ['nearby', 'rim', 'ghost', 'sweep', 'clock', 'lift']) child.u[k].value = u[k].value
        }
        mesh.position.copy(p.home).addScaledVector(p.vector, p.lead ? ease(x, 0.04, 0.77) : ease(x, 0.19, 1))
        if (mesh.name === 'PART_CHASSIS_SWINGARM_ALU')
          mesh.quaternion
            .copy(p.rest)
            .multiply(new T.Quaternion().setFromAxisAngle(unitX, travelAngle(compression)))
      }
      front?.update(ignition < 0 ? -1 : time - ignition, compression)
      if (front) parts.get('PART_BODY_FENDER_FRONT')?.mesh.position.addScaledVector(front.stroke, compression)
      gear?.update(distance, compression, front?.stroke)
      for (const link of links) link.update(time)
      const rake = (24.6 * Math.PI) / 180
      for (const [o, base] of forks)
        o.position
          .copy(base)
          .addScaledVector(new T.Vector3(0, Math.cos(rake), -Math.sin(rake)), compression * 0.14)
      if (demo.shock) demo.shock.scale.y = shock * (1 - 0.17 * compression)
      for (const [o, q, r] of wheels)
        o.quaternion.copy(q).multiply(new T.Quaternion().setFromAxisAngle(unitX, distance / r))
      if (demo.chainMap) demo.chainMap.offset.x = chainStart + ((distance / (demo.chainPeriod ?? 1)) % 1)
      if (ignition >= 0) {
        const t = time - ignition
        if (demo.needle)
          demo.needle.quaternion
            .copy(needle)
            .multiply(
              new T.Quaternion().setFromAxisAngle(
                unitY,
                -(demo.needleArc ?? Math.PI * 1.5) * (ease(t, 0, 0.75) - ease(t, 0.82, 1.55)),
              ),
            )
        if (warmup) warmup.value = ease(t, 0, 0.55)
        if (demo.drl) demo.drl.emissiveIntensity = 5 * ease(t, 0, 0.45)
        if (demo.lcd) demo.lcd.emissiveIntensity = 1.4 * ease(t, 0.45, 1.25)
      }
    },
    dispose() {
      clear()
      gear?.dispose()
      front?.dispose()
      for (const [node, base] of forks) node.position.copy(base)
      for (const [node, q] of wheels) node.quaternion.copy(q)
      if (demo.shock) demo.shock.scale.y = shock
      if (demo.needle) demo.needle.quaternion.copy(needle)
      if (demo.chainMap) demo.chainMap.offset.x = chainStart
      if (demo.drl) demo.drl.emissiveIntensity = brightness[0]
      if (demo.lcd) demo.lcd.emissiveIntensity = brightness[1]
      if (warmup) warmup.value = 1
      for (const p of parts.values()) {
        p.mesh.position.copy(p.home)
        p.mesh.quaternion.copy(p.rest)
        for (const child of p.attached) child.dispose()
        p.dispose()
      }
    },
  }
}
