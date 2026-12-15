import * as T from 'three'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'

// Tangents must follow machining direction. Header UV.y runs from the exhaust port.
export function finish(kind, normalMap = null) {
  const recipes = {
    red: { color: 0x8c161a, metalness: 0.2, roughness: 0.15 },
    black: { color: 0x191b20, metalness: 0.2, roughness: 0.16 },
    fork: { color: 0xc89b3c, metalness: 0.88, roughness: 0.26, anisotropy: 0.7 },
    exhaust: { color: 0xc9c5bc, metalness: 0.92, roughness: 0.32, anisotropy: 0.55 },
    header: {
      color: 0xc9c5bc,
      metalness: 0.92,
      roughness: 0.32,
      anisotropy: 0.55,
      iridescence: 0.34,
      iridescenceIOR: 1.4,
    },
    casting: { color: 0x202225, metalness: 0.15, roughness: 0.48 },
    fin: { color: 0xd4d7dc, metalness: 0.95, roughness: 0.2, anisotropy: 0.5 },
    lens: { color: 0xf6f8fb, transmission: 0.98, ior: 1.52, roughness: 0.065, thickness: 0.003 },
    reflector: { color: 0xd4d7dc, metalness: 0.98, roughness: 0.105, flatShading: true },
    drl: { color: 0xc6d2dd, emissive: 0xd3ebff, emissiveIntensity: 5 },
    glass: { color: 0xb5c6d8, transmission: 0.91, ior: 1.5, roughness: 0.18, thickness: 0.002 },
    lcd: { color: 0x13191c, emissive: 0x97c6d4, emissiveIntensity: 1.4 },
  }
  if (!recipes[kind]) throw Error('Unknown finish ' + kind)
  const mat = new T.MeshPhysicalMaterial({ ...recipes[kind], normalMap })
  const paint = ['red', 'black'].includes(kind)
  if (paint) Object.assign(mat, { clearcoat: 1, clearcoatRoughness: 0.05, ior: 1.5 })
  if (kind === 'drl') mat.userData.warmup = { value: 1 }
  mat.customProgramCacheKey = () => 'speed400-' + kind
  mat.onBeforeCompile = (shader) => {
    const v = 'varying vec3 studioP; varying vec2 studioUV;\n'
    shader.vertexShader =
      v +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      studioP=(modelMatrix*vec4(position,1.)).xyz; studioUV=uv;`,
      )
    shader.fragmentShader =
      v +
      `
      float flake(vec3 p) {
        p=fract(p*.1031); p+=dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z)-.5;
      }
      vec3 grain(vec3 p){return vec3(flake(p),flake(p+13.),flake(p+41.));}
    ` +
      shader.fragmentShader
    function after(chunk, code) {
      const key = '#include <' + chunk + '>'
      shader.fragmentShader = shader.fragmentShader.replace(key, key + '\n' + code)
    }
    if (paint || kind === 'casting') {
      after(
        'normal_fragment_maps',
        `
        vec3 fleck=grain(floor(studioP*4700.));
        normal=normalize(normal+mat3(viewMatrix)*fleck*${paint ? '.034' : '.079'});
        roughnessFactor=clamp(roughnessFactor+fleck.x*.048,.06,1.);`,
      )
      if (paint)
        after(
          'clearcoat_normal_fragment_maps',
          `
        vec3 ripple=sin(studioP.zxy*1980.+sin(studioP.yzx*1260.));
        clearcoatNormal=normalize(clearcoatNormal+.006*mat3(viewMatrix)*ripple);`,
        )
    }
    if (kind === 'header')
      after(
        'color_fragment',
        `
      float heat=1.-smoothstep(.02,.31,studioUV.y);
      diffuseColor.rgb*=mix(vec3(1.),mix(vec3(1.,.69,.35),vec3(.37,.46,.9),
        smoothstep(.42,.92,heat)),heat*.62);`,
      )
    if (kind === 'drl') {
      shader.uniforms.drlWarmup = mat.userData.warmup
      shader.fragmentShader = 'uniform float drlWarmup;\n' + shader.fragmentShader
      after(
        'emissivemap_fragment',
        `
        float front=drlWarmup*1.16-.08;
        totalEmissiveRadiance*=1.-smoothstep(front-.075,front+.075,studioUV.x);`,
      )
    }
    if (kind === 'lcd')
      after(
        'emissivemap_fragment',
        `
      vec2 cell=abs(fract(studioUV*vec2(320.,144.))-.5);
      totalEmissiveRadiance*=1.-.28*smoothstep(.38,.5,max(cell.x,cell.y));`,
      )
  }
  return mat
}

function cyclorama() {
  const shader = { ...Reflector.ReflectorShader }
  shader.vertexShader =
    'varying vec2 floorPos;\n' +
    shader.vertexShader.replace('void main() {', 'void main() { floorPos=position.xy;')
  shader.fragmentShader = `
    varying vec2 floorPos;
    varying vec4 vUv;
    uniform sampler2D tDiffuse;
    void main(){
      vec2 p=floorPos;
      float d=length(p*vec2(1.25,.78));
      float noise=fract(52.982*fract(dot(floor(p*1550.),vec2(.06711,.00583))));
      vec3 reflection=vec3(0.);
      for (int i=0;i<13;i++) {
        float a=float(i)*2.4+noise;
        vec2 offset=.0025*sqrt(float(i))*vec2(cos(a),sin(a));
        reflection+=texture2D(tDiffuse,vUv.xy/vUv.w+offset).rgb/13.;
      }
      vec3 floorRGB=vec3(.046,.052,.064)*(.22+.78*exp(-d*d*.37)+.048*(noise-.5));
      vec2 tire=vec2(p.x,abs(p.y)-.6885);
      float shade=exp(-dot(tire*tire,vec2(185.,88.)));
      floorRGB+=reflection*.092*exp(-d*d*.7);
      gl_FragColor=vec4(floorRGB*(1.-.87*shade),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  const floor = new Reflector(new T.PlaneGeometry(50, 50), {
    textureWidth: 1024,
    textureHeight: 1024,
    shader,
  })
  floor.name = 'Studio floor'
  floor.rotation.x = -Math.PI / 2
  return floor
}

// Periodic high-pass noise excludes low frequencies before quantization.
function ditherPass() {
  let seed = 400
  const samples = Float32Array.from(
    { length: 4096 },
    () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32,
  )
  const data = Uint8Array.from(samples, (v, i) => {
    const x = i % 64,
      y = i >> 6,
      at = (u, w) => samples[(u & 63) + 64 * (w & 63)]
    return Math.min(
      255,
      Math.max(0, 128 + 198 * (v - 0.25 * (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)))),
    )
  })
  const noise = new T.DataTexture(data, 64, 64, T.RedFormat)
  noise.wrapS = noise.wrapT = T.RepeatWrapping
  noise.needsUpdate = true
  const pass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, noise: { value: null } },
    vertexShader:
      'varying vec2 st; void main(){st=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D tDiffuse,noise; varying vec2 st;
      void main(){gl_FragColor=texture2D(tDiffuse,st);
        gl_FragColor.rgb+=(texture2D(noise,gl_FragCoord.xy/64.).r-.5)/255.;}`,
  })
  pass.uniforms.noise.value = noise
  return pass
}

export async function showroom(renderer, scene, camera, url = '/assets/hdri/studio_showroom_4k.exr') {
  const front =
    typeof window !== 'undefined' && renderer.domElement
      ? (await import('./fx/viewerFront.mjs')).connectFrontEnd()
      : null
  const environment = await new EXRLoader().loadAsync(url)
  environment.mapping = T.EquirectangularReflectionMapping
  const prior = [renderer.toneMapping, scene.environment, scene.background]
  renderer.toneMapping = T.AgXToneMapping
  scene.environment = environment
  scene.background = new T.Color(0x151922)
  const floor = cyclorama()
  scene.add(floor)
  const size = renderer.getSize(new T.Vector2())
  const composer = new EffectComposer(renderer)
  const ao = new GTAOPass(scene, camera, size.x, size.y)
  ao.updateGtaoMaterial({ radius: 0.045, thickness: 0.008 })
  const dof = new BokehPass(scene, camera, { focus: 1.6, aperture: 0.0012, maxblur: 0.004 })
  dof.enabled = false
  const dither = ditherPass()
  for (const pass of [
    new RenderPass(scene, camera),
    ao,
    dof,
    new UnrealBloomPass(size, 0.18, 0.35, 1.12),
    new OutputPass(),
    dither,
  ])
    composer.addPass(pass)
  const sphere = new T.Sphere(),
    eye = new T.Vector3()
  let target = null
  return {
    focus(part) {
      target = part
      dof.enabled = !!part
    },
    resize(w, h) {
      composer.setSize(w, h)
    },
    render(dt) {
      front?.update(dt)
      if (target) {
        new T.Box3().setFromObject(target).getBoundingSphere(sphere)
        const f = dof.uniforms.focus
        f.value = T.MathUtils.damp(
          f.value,
          Math.max(camera.near, camera.getWorldPosition(eye).distanceTo(sphere.center) - sphere.radius * 0.3),
          9,
          dt,
        )
      }
      composer.render(dt)
    },
    dispose() {
      front?.dispose()
      scene.remove(floor)
      floor.geometry.dispose()
      floor.dispose()
      environment.dispose()
      dither.uniforms.noise.value.dispose()
      composer.passes.forEach((p) => p.dispose())
      composer.dispose()
      ;[renderer.toneMapping, scene.environment, scene.background] = prior
    },
  }
}
