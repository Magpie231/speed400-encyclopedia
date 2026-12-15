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
// A reserved stencil bit protects every covered hero sample, even where a
// translucent part is geometrically closer to the eye.
export const contourMask = {
  stencilWrite: true,
  stencilWriteMask: 0,
  stencilFuncMask: 1,
  stencilRef: 1,
  stencilFunc: T.NotEqualStencilFunc,
  stencilZPass: T.KeepStencilOp,
}
const heroMask = {
  ...contourMask,
  stencilFunc: T.AlwaysStencilFunc,
  stencilWriteMask: 1,
  stencilZPass: T.ReplaceStencilOp,
}

export function surfaceState(mat) {
  const keys = ['transparent', 'depthWrite', 'alphaHash', ...Object.keys(contourMask)]
  if (mat.isMeshPhysicalMaterial) keys.push('transmission')
  return Object.fromEntries(keys.map((key) => [key, mat[key]]))
}

export function setGhost({ material, u, state }, amount, hero = false) {
  const ghost = !hero && amount > 0.01
  u.ghost.value = ghost ? amount : 0
  const transparent = ghost || state.transparent
  const transmission = ghost && material.isMeshPhysicalMaterial ? 0 : state.transmission
  const change = material.transparent !== transparent || material.transmission !== transmission
  const mask = ghost ? contourMask : hero ? heroMask : state
  for (const key in contourMask) material[key] = mask[key]
  material.transparent = transparent
  material.alphaHash = false
  material.depthWrite = ghost ? false : state.depthWrite
  if (material.isMeshPhysicalMaterial) material.transmission = transmission
  if (change) material.needsUpdate = true
}

export function releaseAttribute(geometry, rig) {
  const count = geometry.attributes.position.count
  if (count !== rig.vertices) throw Error('Stale fastener rig for ' + geometry.name)
  const release = new Float32Array(count)
  for (const [a, b, sign] of rig.release) {
    if (!(a >= 0 && a < b && b <= count && Math.abs(sign) === 1)) throw Error('Invalid fastener range')
    release.fill(sign, a, b)
  }
  return new T.BufferAttribute(release, 1)
}

export const fastenerLift = (amount) => 0.029 * ease(amount, 0, 0.44)

function surface(mesh, rig) {
  const original = mesh.material,
    geometry = mesh.geometry
  const mat = original.clone()
  mat.onBeforeCompile = original.onBeforeCompile
  mat.customProgramCacheKey = () => original.customProgramCacheKey()
  mesh.material = mat
  const prior = geometry.getAttribute('releaseX')
  const hardware = !!rig?.release.length
  if (hardware) geometry.setAttribute('releaseX', releaseAttribute(geometry, rig))
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox
  const u = patchSurface(mat, hardware)
  u.span.value.set(min.z, Math.max(0.001, max.z - min.z))
  return {
    u,
    material: mat,
    state: surfaceState(mat),
    dispose() {
      mesh.material = original
      if (prior) geometry.setAttribute('releaseX', prior)
      else if (hardware) geometry.deleteAttribute('releaseX')
      mat.dispose()
    },
  }
}

// Share the same shader patch between standalone inspection and the viewer driver.
export function patchSurface(mat, releaseHardware = false) {
  const previous = mat.onBeforeCompile
  const cacheKey = mat.customProgramCacheKey()
  const u = {
    hardware: uniform(releaseHardware),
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
  mat.alphaHash = false
  mat.customProgramCacheKey = () =>
    cacheKey +
    (lacquer ? '-lacquer' : guide ? '-guide' : display ? '-lcd' : '') +
    (u.hardware.value ? '-inspection-rig' : '-inspection')
  mat.onBeforeCompile = (s, r) => {
    previous.call(mat, s, r)
    Object.assign(s.uniforms, u)
    s.vertexShader =
      (u.hardware.value ? 'attribute float releaseX; uniform float lift;' : '') +
      'varying float planeZ;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        ${u.hardware.value ? 'transformed.x += releaseX*lift;' : ''}
        planeZ=position.z;`,
      )
    s.fragmentShader =
      `varying float planeZ;
      uniform float rim,nearby,ghost,clock,sweep;
      uniform vec2 span;
      uniform vec3 scanColor;
      ` +
      s.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        float edge=pow(clamp(1.-abs(dot(normal,normalize(vViewPosition))),0.,1.),3.);
        float stripe=exp(-pow(abs((planeZ-span.x)/span.y-(1.4*sweep-.2))*24.,2.));
        float ghostFade=smoothstep(.01,.53,ghost);
        float line=smoothstep(.09,.78,edge);
        float linked=max(nearby,smoothstep(.15,.4,rim));
        vec3 blueprint=mix(vec3(.035,.18,.34),vec3(.14,.70,1.12),line);
        outgoingLight+=scanColor*rim*(edge*(1.35+.09*sin(clock*4.))+stripe*.86);
        outgoingLight+=vec3(1.,.43,.1)*nearby*edge*.8;
        outgoingLight=mix(outgoingLight,blueprint*(1.+.43*linked),ghostFade);
        #include <opaque_fragment>
        if(ghost>0.) gl_FragColor.a*=mix(.24,(.022+.24*line)*(1.+.65*linked),ghostFade);`,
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

// Local offsets in metres from the bar and mirror pivots in module 03.
// The brake and clutch actuators are on opposite sides of the bar.
function attachment(object, other) {
  if (!object.isMesh) return null
  if (object.name === 'PART_CONTROLS_HANDLEBAR') {
    if (other.name === 'PART_BRAKE_FRONT_CALIPER_BYBRE') return new T.Vector3(-0.175, 0.029, 0.044)
    if (other.name === 'PART_ENGINE_CLUTCH_COVER') return new T.Vector3(0.212, 0.013, 0.027)
    if (other.name === 'PART_CONTROLS_MIRRORS_BAREND') return new T.Vector3(-0.371, 0.02, -0.05)
    return new T.Vector3(0.0125, -0.035, 0.026)
  }
  if (object.name === 'PART_CONTROLS_MIRRORS_BAREND') return new T.Vector3(-0.384, 0.017, -0.011)
  return null
}

// A camera-facing strip follows a quadratic curve. Only the endpoints
// change as the bike moves, so no per-frame tube meshes are allocated.
export function ribbon(scene, a, b, relationship = '') {
  const hydraulic =
    [a, b].some((o) => o.name === 'PART_CONTROLS_HANDLEBAR') &&
    [a, b].some((o) => o.name === 'PART_BRAKE_FRONT_CALIPER_BYBRE')
  const signal = /feeds|controls|modulated|signal|powered/.test(relationship)
  const color = new T.Color(hydraulic ? 0x20dfff : signal ? 0x86a6ff : 0xffac45)
  const uniforms = {
    t: uniform(0),
    ink: uniform(color),
    source: uniform(new T.Vector3()),
    dest: uniform(new T.Vector3()),
    direction: uniform(/ by$| via$/.test(relationship) ? -1 : 1),
  }
  const material = new T.ShaderMaterial({
    ...contourMask,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms,
    vertexShader: `varying vec2 flow;
      uniform vec3 source,dest; uniform float direction;
      void main(){
        flow=uv;
        vec3 a=(viewMatrix*vec4(source,1.)).xyz;
        vec3 b=(viewMatrix*vec4(dest,1.)).xyz;
        vec2 chord=b.xy-a.xy;
        vec2 side=normalize(vec2(-chord.y,chord.x)+vec2(1e-6));
        vec2 arc=direction*side*clamp(length(chord)*.27,.032,.2);
        vec3 p=mix(a,b,uv.x);
        p.xy+=arc*4.*uv.x*(1.-uv.x);
        vec2 tangent=chord+arc*4.*(1.-2.*uv.x);
        vec2 width=normalize(vec2(-tangent.y,tangent.x)+vec2(1e-6));
        p.xy+=width*(uv.y-.5)*clamp(-p.z*.004,.0025,.013);
        gl_Position=projectionMatrix*vec4(p,1.);
      }`,
    fragmentShader: `varying vec2 flow; uniform float t,direction;uniform vec3 ink;
      void main(){
        float phase=fract(flow.x*direction*2.4-t*1.25);
        float pulse=smoothstep(.42,.95,phase)*(1.-smoothstep(.95,1.,phase));
        float d=abs(flow.y*2.-1.);
        float core=1.-smoothstep(.1,.44,d);
        float alpha=(.17+.54*core+.4*pulse)*(1.-smoothstep(.5,1.,d));
        gl_FragColor=vec4(ink*(1.1+2.3*pulse)+core*pulse*.6,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const obj = new T.Mesh(new T.PlaneGeometry(1, 1, 48, 1), material)
  obj.name = 'Interaction path'
  obj.userData = { source: a.name, target: b.name, relationship }
  obj.raycast = () => {}
  obj.frustumCulled = false
  obj.renderOrder = 10
  scene.add(obj)
  const bounds = new T.Box3()
  const start = attachment(a, b),
    end = attachment(b, a)
  function anchor(object, local, out) {
    if (local) object.localToWorld(out.copy(local))
    else {
      object.updateWorldMatrix(true, false)
      bounds.setFromObject(object).getCenter(out)
    }
  }
  return {
    update(t) {
      uniforms.t.value = t
      anchor(a, start, uniforms.source.value)
      anchor(b, end, uniforms.dest.value)
    },
    dispose() {
      obj.removeFromParent()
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
      const neighbors = new Map(
        (records.get(id)?.interacts_with ?? []).map((x) => [x.target_id, x.relationship]),
      )
      for (const [key, p] of parts) {
        p.u.nearby.value = +(!!selected && neighbors.has(key))
        if (p.u.nearby.value && selected !== p)
          links.push(ribbon(scene, selected.mesh, p.mesh, neighbors.get(key)))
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
        setGhost(p, T.MathUtils.damp(u.ghost.value, +(!!selected && isolate && !active), 10, dt), active)
        u.sweep.value = active ? Math.min(1, (time - started) / 0.7) : 1
        u.clock.value = time
        u.lift.value = fastenerLift(x)
        for (const child of p.attached) {
          setGhost(child, u.ghost.value, active)
          for (const k of ['nearby', 'rim', 'sweep', 'clock', 'lift']) child.u[k].value = u[k].value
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
