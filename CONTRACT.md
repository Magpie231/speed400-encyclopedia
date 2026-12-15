# CONTRACT.md — Triumph Speed 400 3D Interactive Encyclopedia (Production Bible)

This document is the single source of truth shared across **Gemini** (art direction & reference plates), **ChatGPT Astra 6.3** (3D asset pipeline, shaders & visual QA), and **Claude Fable** (interactive runtime, OEM data & HUD). Every agent must obey the paths, coordinate system, node naming, and Ban List below.

## 1. Tech Stack & Runtime Targets

- **Framework:** Vite + React + TypeScript + Three.js / React Three Fiber (`@react-three/fiber`, `@react-three/drei`)
- **Asset Delivery:** glTF 2.0 (`.glb`) with Draco mesh compression + KTX2 textures (UASTC for Normals/ORM, ETC1S for Albedo)
- **Target Visual Bar:** AAA showroom quality (ForzaVista / Gran Turismo Scapes), crisp at 4K (`3840x2160`) with physically based clearcoat, brushed/anisotropic metals, grounded studio softbox lighting, and zero harsh edge faceting.

## 2. Metric Scale & Coordinate Lock

| Parameter | Locked Value | Notes |
| :--- | :--- | :--- |
| World Unit | `1 Blender unit = 1.0 meter` | Applied transforms (`Scale = 1,1,1`) on export |
| Up Axis / Forward | `+Y` up, `+Z` forward | Standard glTF 2.0 orientation |
| Ground Plane | `Y = 0.0` | Front and rear tire contact patches rest flush on `Y = 0.0` |
| Wheelbase Center | `Z = 0.0` | Rear axle at `Z = -0.6885 m`, front axle at `Z = +0.6885 m` |
| Overall Length | `2.056 m` | Triumph Speed 400 factory spec |
| Wheelbase | `1.377 m` | Triumph Speed 400 factory spec |
| Seat Height | `0.790 m` | Triumph Speed 400 factory spec |
| Height (w/o mirrors) | `1.075–1.084 m` | Hard metric authority over any callout line on ortho sheets |
| Steering Rake / Trail | `24.6°` / `0.102 m` | Front fork geometry anchor |
| Wheels & Tires | `17"` rims | Front `110/70 R17` (17x3"), Rear `150/60 R17` (17x4") Metzeler Sportec M9RR |
| Brakes & Forks | `43 mm` USD forks | Front `300 mm` disc + ByBre 4-piston radial; Rear `230 mm` disc + floating caliper |

## 3. Strict Directory Ownership

| Directory / File | Owner | Access Rule |
| :--- | :--- | :--- |
| `CONTRACT.md`, `README.md`, `prompts/` | Shared | Read by all; updated only via explicit user/PR approval |
| `refs/` | Gemini | **Read-only** for Astra 6.3 and Fable |
| `pipeline/`, `qa/`, `public/assets/`, `src/shaders/` | Astra 6.3 | Astra-only write scope |
| `data/`, `src/app/`, `src/components/`, `src/store/` | Claude Fable | Fable-only write scope |

## 4. Mesh Node Naming = Data Key Registry (`PART_*`)

Every clickable mesh node in `public/assets/models/<module>.glb` and the compiled `speed400_master.glb` **must** match an exact ID in `data/parts_catalog.json`. Pivots must sit at each part's mechanical center of mass for clean exploded-view animation.

### `01_chassis_frame`
- `PART_FRAME_PERIMETER_MAIN` — Hybrid spine/perimeter tubular steel main frame
- `PART_FRAME_SUBFRAME_REAR` — Bolt-on tubular steel rear subframe
- `PART_CHASSIS_SWINGARM_ALU` — Twin-sided cast aluminum alloy swingarm

### `02_powertrain_tr400`
- `PART_ENGINE_TR400_BLOCK` — 398.15 cc TR-series liquid-cooled DOHC single crankcase
- `PART_ENGINE_CYLINDER_HEAD_FINS` — Cylinder head & barrel with machined silver cooling fins
- `PART_ENGINE_CLUTCH_COVER` — Right-side powder-coated clutch cover with Triumph emblem
- `PART_ENGINE_STATOR_COVER` — Left-side powder-coated stator/alternator cover
- `PART_COOLING_RADIATOR` — Front-mounted concealed liquid radiator & shroud
- `PART_EXHAUST_HEADER_TWIN_SKIN` — Stainless twin-skin exhaust header pipe
- `PART_EXHAUST_SILENCER` — Brushed stainless upswept right-side silencer

### `03_front_end_steering`
- `PART_SUSP_FRONT_FORK_USD_L` — Left 43 mm anodized gold Big Piston USD fork leg
- `PART_SUSP_FRONT_FORK_USD_R` — Right 43 mm anodized gold Big Piston USD fork leg
- `PART_STEERING_TRIPLE_CLAMP` — Upper & lower triple clamps + steering stem
- `PART_CONTROLS_HANDLEBAR` — Tapered aluminum handlebar, grips & switchgear
- `PART_CONTROLS_MIRRORS_BAREND` — Left & right circular bar-end mirrors
- `PART_LIGHTING_HEADLIGHT_LED` — Round LED headlight with DRL signature & bezel
- `PART_INSTRUMENTS_SPEEDO_LCD` — Dual-format analog speedometer + integrated LCD cluster

### `04_wheels_brakes_rear`
- `PART_WHEEL_FRONT_17_ALLOY` — 10-spoke 17x3" cast aluminum front rim
- `PART_TIRE_FRONT_METZELER` — Metzeler Sportec M9RR 110/70 R17 front tire
- `PART_BRAKE_FRONT_DISC_300MM` — 300 mm fixed stainless front brake rotor
- `PART_BRAKE_FRONT_CALIPER_BYBRE` — ByBre 4-piston radially mounted front caliper
- `PART_BRAKE_ABS_TONE_RING_F` — Front Bosch dual-channel ABS wheel speed tone ring
- `PART_WHEEL_REAR_17_ALLOY` — 10-spoke 17x4" cast aluminum rear rim
- `PART_TIRE_REAR_METZELER` — Metzeler Sportec M9RR 150/60 R17 rear tire
- `PART_BRAKE_REAR_DISC_230MM` — 230 mm fixed stainless rear brake rotor
- `PART_BRAKE_REAR_CALIPER_BYBRE` — ByBre single-piston floating rear caliper
- `PART_SUSP_REAR_MONOSHOCK` — Gas monoshock RSU with external piggyback reservoir
- `PART_DRIVE_CHAIN_SPROCKET` — X-ring final drive chain & rear sprocket

### `05_bodywork_ergonomics`
- `PART_BODY_FUEL_TANK_13L` — 13 L sculpted Carnival Red / Phantom Black steel fuel tank
- `PART_BODY_SEAT_RIBBED` — Two-tier stitched ribbed black seat
- `PART_BODY_FENDER_FRONT` — Front mudguard & fork brace mount
- `PART_BODY_SIDE_PANELS` — Sculpted side covers with Speed 400 badge
- `PART_BODY_TAIL_TIDY_LED` — Rear grab rail, LED taillight & license plate hanger

## 5. PBR Material Calibration Standards

Reference `refs/materials_macro_sheet.png` for visual grain and hue; enforce physically plausible PBR ranges:

| Surface | Albedo (sRGB) | Metallic | Roughness | Shader Notes |
| :--- | :--- | :--- | :--- | :--- |
| Powder-coat engine casings | `#1B1C1E`–`#242629` | `0.15` | `0.42–0.55` | Micro-pebble normal detail |
| Machined fins / raw alloy | `#D4D7DC` | `0.95` | `0.18–0.28` | Directional brushed micro-normal |
| Anodized gold USD forks | `#C89B3C` | `0.88` | `0.22–0.30` | Longitudinal anisotropic brushing |
| Carnival Red clearcoat tank | `#8C161A` | `0.20` | `0.12–0.18` | `clearcoat: 1.0`, `clearcoatRoughness: 0.05` |
| Brushed stainless exhaust | `#C9C5BC` | `0.92` | `0.28–0.38` | Subtle warm heat-tint near header flange |
| Ribbed seat vinyl | `#1E2022` | `0.00` | `0.58–0.70` | Stitched seam normal + AO crease |
| Metzeler tire rubber | `#161719` | `0.00` | `0.62–0.78` | Molded tread normal + sidewall markings |

## 6. Reference Plates (`refs/`)

- `refs/speed400_ortho_4view.png` — 4-view orthographic blueprint (Right, Left, Front, Rear). Use for Stage 1 blockout and Stage 5 silhouette overlay.
- `refs/materials_macro_sheet.png` — 3x2 flat-lit macro PBR material swatch matrix.
- `refs/decals/speed400_decal_sheet.png` — Flat `#000000` matte decal atlas (Triumph wordmark, `TR SERIES 400cc` badge, speedo/LCD cluster, `BYBRE` mark). **QA note:** Re-typeset the small LCD tachometer numerals (`0–10`) programmatically in SVG/Pillow when baking the cluster texture.

## 7. Ban List (Hard Failures)

- **NO** raw Three.js primitive kitbashing for hero motorcycle geometry (no bare `CylinderGeometry` engines or un-beveled boxes).
- **NO** pure `#000000` black or `#FFFFFF` white albedos (breaks PBR energy conservation).
- **NO** baked lighting or specular reflections painted into Albedo textures.
- **NO** razor-sharp 90° edges on hero hard-surface parts (every machined edge/flange requires bevels + weighted normals).
- **NO** unnamed or auto-numbered meshes (`Cube.001`, `Cylinder.014`) in any exported `.glb`.
- **NO** cross-directory edits outside each agent's ownership boundaries.

## 8. PR & Visual QA Gate

Every Astra sub-assembly PR must include:
1. Compiled `.glb` in `public/assets/models/<module>.glb` passing `gltf-validator` with 0 errors.
2. Node-audit pass confirming 100% of expected `PART_*` IDs from Section 4 exist with valid pivots.
3. A 2x3 4K contact sheet in `qa/<module>_contact_sheet.png` (Beauty 3/4 Front, Beauty 3/4 Rear, Ortho Side Overlay, Macro Closeup, Clay+Wireframe, Roughness/Metallic diagnostic).
