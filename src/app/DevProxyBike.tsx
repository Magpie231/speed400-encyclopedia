import { RoundedBox } from '@react-three/drei';
import { useLayoutEffect, useMemo } from 'react';
import {
  CatmullRomCurve3,
  ExtrudeGeometry,
  Path,
  Quaternion,
  Shape as Shape2D,
  TubeGeometry,
  Vector3,
} from 'three';
import { PARTS, type Subsystem } from '../store/catalog';
import { requestPartScan } from './partRegistry';

/**
 * DEV-MODE PROXY — not shipping art.
 *
 * Placeholder volumes at approximate CONTRACT.md metric coordinates, one named
 * group per `PART_*` ID, so picking, camera focus, exploded view and the HUD
 * work end-to-end before Astra's compiled GLBs exist. BikeAssets swaps this out
 * per sub-assembly as soon as the real `.glb` is on disk.
 *
 * Coordinate lock (CONTRACT.md §2): metres, +Y up, +Z forward, ground at Y = 0,
 * axles at Z = ±0.6885. The rider's left is +X, right is −X.
 */

type V3 = [number, number, number];

const MATERIALS = {
  powder: { color: '#202225', metalness: 0.15, roughness: 0.5 },
  frame: { color: '#1b1c1e', metalness: 0.4, roughness: 0.45 },
  alloy: { color: '#d4d7dc', metalness: 0.95, roughness: 0.24 },
  silver: { color: '#b9bcc2', metalness: 0.7, roughness: 0.38 },
  wheel: { color: '#2a2c30', metalness: 0.6, roughness: 0.4 },
  gold: { color: '#c89b3c', metalness: 0.88, roughness: 0.26 },
  red: { color: '#8c161a', metalness: 0.2, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 },
  stainless: { color: '#c9c5bc', metalness: 0.92, roughness: 0.33 },
  chrome: { color: '#e3e5e8', metalness: 1, roughness: 0.08 },
  vinyl: { color: '#1e2022', metalness: 0, roughness: 0.64 },
  rubber: { color: '#161719', metalness: 0, roughness: 0.7 },
  plastic: { color: '#1a1b1d', metalness: 0, roughness: 0.55 },
  lens: { color: '#dfe8f0', metalness: 0, roughness: 0.1, emissive: '#cfe2ff', emissiveIntensity: 0.22 },
  tail: { color: '#5a0d10', metalness: 0, roughness: 0.3, emissive: '#ff2a2a', emissiveIntensity: 0.8 },
  lcd: { color: '#9fb3ad', metalness: 0, roughness: 0.3, emissive: '#9fb3ad', emissiveIntensity: 0.25 },
} as const;

type Mat = keyof typeof MATERIALS;

type Shape =
  | { k: 'box'; p: V3; s: V3; m: Mat; r?: V3; radius?: number }
  | { k: 'rod'; a: V3; b: V3; rad: number; m: Mat; rad2?: number }
  | { k: 'ring'; p: V3; ri: number; ro: number; t: number; m: Mat }
  | { k: 'torus'; p: V3; R: number; tube: number; m: Mat; widen?: number; arc?: number; start?: number }
  | { k: 'tube'; pts: V3[]; rad: number; m: Mat }
  | { k: 'blob'; p: V3; s: V3; m: Mat }
  | { k: 'spokes'; p: V3; n: number; ri: number; ro: number; w: number; m: Mat };

// ---------------------------------------------------------------- metric anchors
const FRONT_AXLE: V3 = [0, 0.293, 0.6885]; // 110/70 R17 rolling radius
const REAR_AXLE: V3 = [0, 0.306, -0.6885]; // 150/60 R17 rolling radius
const RAKE = (24.6 * Math.PI) / 180;
const FORK_TILT: V3 = [-RAKE, 0, 0];

/** Point `s` metres up the fork axis from the front axle, at lateral offset `x`. */
const fork = (s: number, x = 0): V3 => [
  x,
  FRONT_AXLE[1] + Math.cos(RAKE) * s,
  FRONT_AXLE[2] - Math.sin(RAKE) * s,
];
const both = (build: (side: 1 | -1) => Shape[]): Shape[] => [...build(1), ...build(-1)];

function forkLeg(x: number): Shape[] {
  return [
    { k: 'rod', a: fork(0.3, x), b: fork(0.72, x), rad: 0.027, m: 'gold' },
    { k: 'rod', a: fork(0.04, x), b: fork(0.31, x), rad: 0.0215, m: 'chrome' },
    { k: 'box', p: fork(0, x), s: [0.045, 0.07, 0.06], r: FORK_TILT, m: 'powder' },
  ];
}

function wheel(axle: V3, rimR: number, widen: number, hub: number): Shape[] {
  return [
    { k: 'torus', p: axle, R: rimR, tube: 0.014, widen, m: 'wheel' },
    { k: 'rod', a: [-hub, axle[1], axle[2]], b: [hub, axle[1], axle[2]], rad: 0.034, m: 'wheel' },
    { k: 'spokes', p: axle, n: 10, ri: 0.03, ro: rimR - 0.006, w: 0.014, m: 'wheel' },
  ];
}

// ---------------------------------------------------------------- proxy volumes
const PROXY: Record<string, Shape[]> = {
  // 01_chassis_frame
  PART_FRAME_PERIMETER_MAIN: [
    { k: 'rod', a: [0, 0.7475, 0.4455], b: [0, 0.929, 0.362], rad: 0.028, m: 'frame' },
    ...both((s) => [
      { k: 'tube', pts: [[s * 0.035, 0.86, 0.39], [s * 0.1, 0.8, 0.16], [s * 0.13, 0.73, -0.1], [s * 0.13, 0.52, -0.19], [s * 0.12, 0.39, -0.15]], rad: 0.019, m: 'frame' },
      { k: 'tube', pts: [[s * 0.035, 0.79, 0.41], [s * 0.085, 0.6, 0.34], [s * 0.1, 0.43, 0.3]], rad: 0.016, m: 'frame' },
    ]),
    { k: 'rod', a: [-0.13, 0.52, -0.19], b: [0.13, 0.52, -0.19], rad: 0.014, m: 'frame' },
  ],
  PART_FRAME_SUBFRAME_REAR: [
    ...both((s) => [
      { k: 'tube', pts: [[s * 0.13, 0.73, -0.12], [s * 0.125, 0.765, -0.45], [s * 0.1, 0.8, -0.78]], rad: 0.014, m: 'frame' },
      { k: 'tube', pts: [[s * 0.13, 0.54, -0.2], [s * 0.127, 0.66, -0.37], [s * 0.125, 0.75, -0.5]], rad: 0.012, m: 'frame' },
    ]),
    { k: 'rod', a: [-0.1, 0.8, -0.78], b: [0.1, 0.8, -0.78], rad: 0.012, m: 'frame' },
  ],
  PART_CHASSIS_SWINGARM_ALU: [
    ...both((s): Shape[] => [
      { k: 'rod', a: [s * 0.115, 0.4, -0.15], b: [s * 0.115, 0.306, -0.6885], rad: 0.026, m: 'silver' },
    ]),
    { k: 'box', p: [0, 0.385, -0.25], s: [0.23, 0.045, 0.06], m: 'silver' },
    { k: 'rod', a: [-0.135, 0.4, -0.15], b: [0.135, 0.4, -0.15], rad: 0.02, m: 'silver' },
  ],

  // 02_powertrain_tr400
  PART_ENGINE_TR400_BLOCK: [
    { k: 'box', p: [0, 0.38, 0.05], s: [0.26, 0.24, 0.36], m: 'powder' },
    { k: 'box', p: [0, 0.25, 0.06], s: [0.2, 0.06, 0.26], m: 'powder' },
    { k: 'box', p: [0, 0.42, -0.08], s: [0.24, 0.2, 0.16], m: 'powder' },
  ],
  PART_ENGINE_CYLINDER_HEAD_FINS: [
    { k: 'box', p: [0, 0.565, 0.15], s: [0.17, 0.15, 0.17], r: [0.15, 0, 0], m: 'powder' },
    ...[0.51, 0.54, 0.57, 0.6, 0.63].map(
      (y): Shape => ({ k: 'box', p: [0, y, 0.142 + (y - 0.565) * 0.15], s: [0.215, 0.008, 0.215], r: [0.15, 0, 0], radius: 0.003, m: 'alloy' }),
    ),
    { k: 'box', p: [0, 0.668, 0.166], s: [0.18, 0.07, 0.2], r: [0.15, 0, 0], m: 'powder' },
  ],
  PART_ENGINE_CLUTCH_COVER: [
    { k: 'rod', a: [-0.13, 0.37, 0.02], b: [-0.175, 0.37, 0.02], rad: 0.115, rad2: 0.1, m: 'powder' },
    { k: 'rod', a: [-0.175, 0.37, 0.02], b: [-0.182, 0.37, 0.02], rad: 0.032, m: 'alloy' },
  ],
  PART_ENGINE_STATOR_COVER: [
    { k: 'rod', a: [0.13, 0.38, 0.09], b: [0.172, 0.38, 0.09], rad: 0.092, rad2: 0.08, m: 'powder' },
    { k: 'rod', a: [0.172, 0.38, 0.09], b: [0.178, 0.38, 0.09], rad: 0.028, m: 'alloy' },
  ],
  PART_COOLING_RADIATOR: [
    { k: 'box', p: [0, 0.6, 0.335], s: [0.25, 0.24, 0.035], r: [-0.12, 0, 0], radius: 0.008, m: 'plastic' },
    { k: 'box', p: [0, 0.6, 0.337], s: [0.215, 0.2, 0.038], r: [-0.12, 0, 0], radius: 0.004, m: 'silver' },
  ],
  PART_EXHAUST_HEADER_TWIN_SKIN: [
    { k: 'tube', pts: [[-0.03, 0.56, 0.25], [-0.06, 0.42, 0.33], [-0.1, 0.25, 0.27], [-0.14, 0.19, 0.05], [-0.16, 0.2, -0.18], [-0.185, 0.24, -0.3]], rad: 0.021, m: 'stainless' },
  ],
  PART_EXHAUST_SILENCER: [
    { k: 'rod', a: [-0.19, 0.245, -0.3], b: [-0.22, 0.4, -0.8], rad: 0.055, rad2: 0.05, m: 'stainless' },
    { k: 'rod', a: [-0.22, 0.4, -0.8], b: [-0.2212, 0.406, -0.819], rad: 0.044, m: 'powder' },
  ],

  // 03_front_end_steering
  PART_SUSP_FRONT_FORK_USD_L: forkLeg(0.1),
  PART_SUSP_FRONT_FORK_USD_R: forkLeg(-0.1),
  PART_STEERING_TRIPLE_CLAMP: [
    { k: 'box', p: fork(0.5), s: [0.25, 0.035, 0.075], r: FORK_TILT, radius: 0.008, m: 'powder' },
    { k: 'box', p: fork(0.7), s: [0.25, 0.028, 0.08], r: FORK_TILT, radius: 0.008, m: 'powder' },
    { k: 'rod', a: [0, 0.929, 0.362], b: [0, 0.947, 0.3537], rad: 0.018, m: 'alloy' },
  ],
  PART_CONTROLS_HANDLEBAR: [
    { k: 'tube', pts: [[-0.36, 1.0, 0.33], [-0.2, 1.005, 0.36], [-0.07, 0.985, 0.385], [0.07, 0.985, 0.385], [0.2, 1.005, 0.36], [0.36, 1.0, 0.33]], rad: 0.012, m: 'powder' },
    ...both((s): Shape[] => [
      { k: 'box', p: [s * 0.06, 0.962, 0.388], s: [0.03, 0.05, 0.035], m: 'powder' },
      { k: 'rod', a: [s * 0.25, 1.004, 0.35], b: [s * 0.37, 1.0, 0.328], rad: 0.017, m: 'rubber' },
      { k: 'box', p: [s * 0.215, 1.006, 0.356], s: [0.04, 0.04, 0.045], m: 'plastic' },
    ]),
  ],
  PART_CONTROLS_MIRRORS_BAREND: both((s): Shape[] => [
    { k: 'rod', a: [s * 0.37, 1.0, 0.328], b: [s * 0.4, 1.085, 0.33], rad: 0.006, m: 'powder' },
    { k: 'rod', a: [s * 0.4, 1.13, 0.336], b: [s * 0.4, 1.13, 0.322], rad: 0.055, m: 'powder' },
    { k: 'rod', a: [s * 0.4, 1.13, 0.322], b: [s * 0.4, 1.13, 0.3205], rad: 0.049, m: 'chrome' },
  ]),
  PART_LIGHTING_HEADLIGHT_LED: [
    { k: 'rod', a: [0, 0.845, 0.47], b: [0, 0.845, 0.565], rad: 0.07, rad2: 0.088, m: 'powder' },
    { k: 'rod', a: [0, 0.845, 0.565], b: [0, 0.845, 0.573], rad: 0.092, m: 'chrome' },
    { k: 'rod', a: [0, 0.845, 0.573], b: [0, 0.845, 0.579], rad: 0.082, m: 'lens' },
  ],
  PART_INSTRUMENTS_SPEEDO_LCD: [
    { k: 'rod', a: [0.035, 0.97, 0.46], b: [0.035, 0.998, 0.439], rad: 0.052, m: 'powder' },
    { k: 'rod', a: [0.035, 0.998, 0.439], b: [0.035, 1.0004, 0.4372], rad: 0.046, m: 'plastic' },
    { k: 'box', p: [-0.045, 0.985, 0.449], s: [0.07, 0.03, 0.05], r: [-0.6435, 0, 0], radius: 0.006, m: 'powder' },
    { k: 'box', p: [-0.045, 0.9975, 0.4396], s: [0.058, 0.002, 0.04], r: [-0.6435, 0, 0], radius: 0.0008, m: 'lcd' },
  ],

  // 04_wheels_brakes_rear
  PART_WHEEL_FRONT_17_ALLOY: wheel(FRONT_AXLE, 0.208, 2.6, 0.05),
  PART_TIRE_FRONT_METZELER: [{ k: 'torus', p: FRONT_AXLE, R: 0.238, tube: 0.055, m: 'rubber' }],
  PART_BRAKE_FRONT_DISC_300MM: [{ k: 'ring', p: [0.068, FRONT_AXLE[1], FRONT_AXLE[2]], ri: 0.095, ro: 0.15, t: 0.005, m: 'stainless' }],
  PART_BRAKE_FRONT_CALIPER_BYBRE: [
    { k: 'box', p: [0.07, 0.338, 0.5535], s: [0.055, 0.095, 0.06], r: FORK_TILT, radius: 0.01, m: 'powder' },
  ],
  PART_BRAKE_ABS_TONE_RING_F: [{ k: 'ring', p: [0.05, FRONT_AXLE[1], FRONT_AXLE[2]], ri: 0.05, ro: 0.068, t: 0.003, m: 'stainless' }],
  PART_WHEEL_REAR_17_ALLOY: wheel(REAR_AXLE, 0.205, 3.6, 0.06),
  PART_TIRE_REAR_METZELER: [{ k: 'torus', p: REAR_AXLE, R: 0.231, tube: 0.075, m: 'rubber' }],
  PART_BRAKE_REAR_DISC_230MM: [{ k: 'ring', p: [-0.082, REAR_AXLE[1], REAR_AXLE[2]], ri: 0.07, ro: 0.115, t: 0.005, m: 'stainless' }],
  PART_BRAKE_REAR_CALIPER_BYBRE: [
    { k: 'box', p: [-0.082, 0.411, -0.6685], s: [0.045, 0.05, 0.085], radius: 0.008, m: 'powder' },
  ],
  PART_SUSP_REAR_MONOSHOCK: [
    { k: 'rod', a: [0, 0.4, -0.286], b: [0, 0.72, -0.114], rad: 0.018, m: 'powder' },
    { k: 'rod', a: [0, 0.43, -0.27], b: [0, 0.69, -0.13], rad: 0.034, m: 'alloy' },
    { k: 'rod', a: [0.05, 0.6, -0.2], b: [0.05, 0.7, -0.15], rad: 0.02, m: 'gold' },
  ],
  PART_DRIVE_CHAIN_SPROCKET: [
    { k: 'ring', p: [0.08, REAR_AXLE[1], REAR_AXLE[2]], ri: 0.045, ro: 0.105, t: 0.006, m: 'alloy' },
    { k: 'ring', p: [0.08, 0.4, -0.1], ri: 0.012, ro: 0.035, t: 0.006, m: 'alloy' },
    { k: 'rod', a: [0.08, 0.435, -0.1], b: [0.08, 0.411, -0.6885], rad: 0.007, m: 'stainless' },
    { k: 'rod', a: [0.08, 0.365, -0.1], b: [0.08, 0.201, -0.6885], rad: 0.007, m: 'stainless' },
  ],

  // 05_bodywork_ergonomics
  PART_BODY_FUEL_TANK_13L: [
    { k: 'blob', p: [0, 0.855, 0.1], s: [0.155, 0.105, 0.27], m: 'red' },
    { k: 'rod', a: [0, 0.953, 0.14], b: [0, 0.964, 0.14], rad: 0.035, m: 'alloy' },
  ],
  PART_BODY_SEAT_RIBBED: [
    { k: 'box', p: [0, 0.755, -0.3], s: [0.27, 0.07, 0.36], radius: 0.03, m: 'vinyl' },
    { k: 'box', p: [0, 0.79, -0.59], s: [0.23, 0.07, 0.26], radius: 0.03, m: 'vinyl' },
  ],
  PART_BODY_FENDER_FRONT: [
    { k: 'torus', p: FRONT_AXLE, R: 0.305, tube: 0.012, widen: 4.6, arc: 1.9, start: 0.55, m: 'silver' },
    { k: 'box', p: fork(0.345), s: [0.2, 0.02, 0.05], r: FORK_TILT, radius: 0.006, m: 'silver' },
  ],
  PART_BODY_SIDE_PANELS: both((s): Shape[] => [
    { k: 'box', p: [s * 0.145, 0.62, -0.22], s: [0.025, 0.15, 0.26], radius: 0.01, m: 'plastic' },
    { k: 'box', p: [s * 0.159, 0.63, -0.2], s: [0.004, 0.03, 0.1], radius: 0.0015, m: 'alloy' },
  ]),
  PART_BODY_TAIL_TIDY_LED: [
    { k: 'tube', pts: [[-0.12, 0.8, -0.5], [-0.13, 0.84, -0.74], [0, 0.85, -0.83], [0.13, 0.84, -0.74], [0.12, 0.8, -0.5]], rad: 0.011, m: 'powder' },
    { k: 'box', p: [0, 0.8, -0.8], s: [0.12, 0.035, 0.04], radius: 0.01, m: 'tail' },
    { k: 'rod', a: [0, 0.76, -0.8], b: [0, 0.55, -1.03], rad: 0.014, m: 'plastic' },
    { k: 'box', p: [0, 0.52, -1.045], s: [0.17, 0.13, 0.012], r: [0.35, 0, 0], radius: 0.004, m: 'plastic' },
  ],
};

/** IDs the proxy can stand in for. data/validate.mjs checks this covers the whole catalog. */
export const PROXY_PART_IDS: readonly string[] = Object.keys(PROXY);

// ---------------------------------------------------------------- rendering
const UP = new Vector3(0, 1, 0);

function ProxyMaterial({ m }: { m: Mat }) {
  return <meshPhysicalMaterial {...MATERIALS[m]} />;
}

function Rod({ a, b, rad, rad2, m }: Extract<Shape, { k: 'rod' }>) {
  const { position, quaternion, length } = useMemo(() => {
    const from = new Vector3(...a);
    const to = new Vector3(...b);
    const axis = to.clone().sub(from);
    return {
      position: from.clone().add(to).multiplyScalar(0.5),
      quaternion: new Quaternion().setFromUnitVectors(UP, axis.clone().normalize()),
      length: axis.length(),
    };
  }, [a, b]);
  return (
    <mesh position={position} quaternion={quaternion}>
      <cylinderGeometry args={[rad2 ?? rad, rad, length, 32]} />
      <ProxyMaterial m={m} />
    </mesh>
  );
}

function Ring({ p, ri, ro, t, m }: Extract<Shape, { k: 'ring' }>) {
  const geometry = useMemo(() => {
    const outline = new Shape2D().absarc(0, 0, ro, 0, Math.PI * 2, false);
    outline.holes.push(new Path().absarc(0, 0, ri, 0, Math.PI * 2, true));
    const extruded = new ExtrudeGeometry(outline, { depth: t, bevelEnabled: false, curveSegments: 48 });
    extruded.translate(0, 0, -t / 2);
    return extruded;
  }, [ri, ro, t]);
  return (
    <mesh position={p} rotation={[0, Math.PI / 2, 0]} geometry={geometry}>
      <ProxyMaterial m={m} />
    </mesh>
  );
}

function Tube({ pts, rad, m }: Extract<Shape, { k: 'tube' }>) {
  const geometry = useMemo(() => {
    const curve = new CatmullRomCurve3(pts.map((point) => new Vector3(...point)), false, 'centripetal');
    return new TubeGeometry(curve, pts.length * 12, rad, 14, false);
  }, [pts, rad]);
  return (
    <mesh geometry={geometry}>
      <ProxyMaterial m={m} />
    </mesh>
  );
}

function Spokes({ p, n, ri, ro, w, m }: Extract<Shape, { k: 'spokes' }>) {
  return (
    <group position={p}>
      {Array.from({ length: n }, (_, i) => (
        <group key={i} rotation={[(i / n) * Math.PI * 2, 0, 0]}>
          <mesh position={[0, (ri + ro) / 2, 0]}>
            <boxGeometry args={[w, ro - ri, w * 1.7]} />
            <ProxyMaterial m={m} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function ProxyShape({ shape }: { shape: Shape }) {
  switch (shape.k) {
    case 'box':
      return (
        <RoundedBox
          args={shape.s}
          radius={shape.radius ?? Math.min(...shape.s) * 0.18}
          smoothness={3}
          position={shape.p}
          rotation={shape.r ?? [0, 0, 0]}
        >
          <ProxyMaterial m={shape.m} />
        </RoundedBox>
      );
    case 'rod':
      return <Rod {...shape} />;
    case 'ring':
      return <Ring {...shape} />;
    case 'tube':
      return <Tube {...shape} />;
    case 'spokes':
      return <Spokes {...shape} />;
    case 'blob':
      return (
        <mesh position={shape.p} scale={shape.s}>
          <sphereGeometry args={[1, 48, 32]} />
          <ProxyMaterial m={shape.m} />
        </mesh>
      );
    case 'torus':
      // Wheel plane (YZ): arc angle 0 points forward, π/2 is straight up.
      return (
        <mesh position={shape.p} rotation={[0, -Math.PI / 2, shape.start ?? 0]} scale={[1, 1, shape.widen ?? 1]}>
          <torusGeometry args={[shape.R, shape.tube, 20, 72, shape.arc ?? Math.PI * 2]} />
          <ProxyMaterial m={shape.m} />
        </mesh>
      );
  }
}

/**
 * Renders proxy volumes for every catalog part whose sub-assembly is listed in
 * `subsystems`. Each part is a group named with its exact `PART_*` ID.
 */
export function DevProxyBike({ subsystems }: { subsystems: readonly Subsystem[] }) {
  const parts = useMemo(
    () => PARTS.filter((part) => subsystems.includes(part.subsystem) && PROXY[part.id]),
    [subsystems],
  );

  useLayoutEffect(() => {
    requestPartScan();
    return requestPartScan;
  }, [parts]);

  return (
    <group name="DEV_PROXY_BIKE">
      {parts.map((part) => (
        <group key={part.id} name={part.id} userData={{ ownMaterials: true, devProxy: true }}>
          {PROXY[part.id].map((shape, index) => (
            <ProxyShape key={index} shape={shape} />
          ))}
        </group>
      ))}
    </group>
  );
}
