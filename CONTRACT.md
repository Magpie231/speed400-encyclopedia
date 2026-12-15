# CONTRACT.md — Speed 400 Encyclopedia Production Bible

> **Status: DRAFT — incomplete.** The part registry (section 5) holds only sub-assembly 1 of 6.
> Sub-assemblies 2–6 and any later sections are pending the rest of the task brief.
> Do not build against the registry until this banner is removed.

This file pins every rule shared between the three agents working on this repo.
If a rule here conflicts with a prompt in `prompts/`, this file wins.

## 1. Pipeline roles

| Agent | Role |
|---|---|
| **Gemini** | Reference plates: 4-view orthos, material swatches, decals |
| **ChatGPT Astra 6.3** | Headless Blender (`bpy`) assets, PBR shaders, QA contact sheets |
| **Claude Fable** | Three.js / R3F runtime, part-interaction graph, HUD |

## 2. Tech stack

- Vite + React + TypeScript
- Three.js via React Three Fiber: `@react-three/fiber`, `@react-three/drei`
- Asset loading: Draco (geometry) and KTX2 (textures) loaders
- Asset format: glTF 2.0 binary (`.glb`)

## 3. Metric scale and coordinate lock

| Rule | Value |
|---|---|
| Scale | `1 Blender unit = 1.0 meter` |
| Up axis | Y-up (glTF 2.0) |
| Forward | Bike faces `+Z` |
| Ground | Tire contact patches at `Y = 0.0` |
| Origin | Wheelbase centered on `Z = 0` |
| Rear axle | `Z = -0.6885` |
| Front axle | `Z = +0.6885` |

Blender is Z-up internally; the lock above describes the **exported glTF**. The exporter must
produce these axes (`+Y up`), and all checks are made against the compiled `.glb`.

### Real Triumph Speed 400 dimensions

| Dimension | Value |
|---|---|
| Overall length | `2.056 m` |
| Wheelbase | `1.377 m` |
| Seat height | `0.790 m` |
| Rake | `24.6°` |
| Wheels | 17" front and rear |
| Front tire | `110/70 R17` |
| Rear tire | `150/60 R17` |
| Front forks | 43 mm USD |
| Front disc | 300 mm |
| Rear disc | 230 mm |

## 4. Directory ownership

Each folder has exactly one writer. Agents must not create, edit or delete files outside their own folders.

| Path | Owner | Contents |
|---|---|---|
| `refs/`, `refs/decals/` | **GEMINI READ-ONLY** | 4-view orthos, material swatches, decals |
| `pipeline/` | **ASTRA ONLY** | Headless Blender (`bpy`) builders, bakers, glTF compiler |
| `qa/` | **ASTRA ONLY** | 6-angle 4K verification contact sheets |
| `public/assets/models/` | **ASTRA ONLY** | Compiled `.glb` sub-assemblies + `speed400_master.glb` |
| `public/assets/textures/` | **ASTRA ONLY** | 4K KTX2 (Albedo, ORM, Normal, Clearcoat) |
| `public/assets/hdri/` | **ASTRA ONLY** | Studio softbox HDRI |
| `src/shaders/` | **ASTRA ONLY** | Custom PBR, Fresnel selection and X-ray ghost shaders |
| `data/` | **FABLE ONLY** | `parts_catalog.json` and its JSON schema |
| `src/app/` | **FABLE ONLY** | R3F Canvas, lighting rig wiring, camera focus controller |
| `src/components/` | **FABLE ONLY** | Encyclopedia inspection HUD and interaction graph UI |
| `src/store/` | **FABLE ONLY** | Selection, hover, explode and isolate state |

**GEMINI READ-ONLY** means Gemini's plates are the only content in `refs/`, and Astra and Fable
may read them but never modify them.

`CONTRACT.md`, `README.md`, `prompts/` and the root config files are changed only by the repo owner.

## 5. Mesh node naming = data key

- Every clickable mesh node in a compiled `.glb` is named `PART_<SUBSYSTEM>_<COMPONENT>`
  (upper case, underscores).
- Each such name matches exactly one key in `data/parts_catalog.json`, and each catalog key
  matches exactly one node: the mapping is 1-to-1.
- Non-clickable geometry must not use the `PART_` prefix.

### Part registry

Target: ~28 hero clickable parts across 6 sub-assemblies.

#### `01_chassis_frame`

- `PART_FRAME_PERIMETER_MAIN`
- `PART_FRAME_SUBFRAME_REAR`
- `PART_CHASSIS_SWINGARM_ALU`

#### Sub-assemblies 2–6

_Pending — not yet specified._
