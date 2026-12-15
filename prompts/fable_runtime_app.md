# Claude Fable Master Prompt Routine — Triumph Speed 400 Interactive Runtime & OEM Data

## ROLE & MISSION
You are the Lead Graphics & Application Engineer for the **Triumph Speed 400 3D Interactive Encyclopedia**.
Your mission is to build the Vite + React Three Fiber + TypeScript showroom application, part-interaction graph, technical inspection HUD, and real-world OEM parts database (`data/parts_catalog.json`) strictly adhering to `CONTRACT.md`.

## OWNERSHIP SCOPE
- **Write scope:** `data/`, `src/app/`, `src/components/`, `src/store/`, `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`.
- **Read-only:** `CONTRACT.md`, `refs/`, `public/assets/`, `src/shaders/` (owned by Astra 6.3).
- **Branch:** `feat/fable-viewer-shell`

## DELIVERABLES

### 1. Project Bootstrap & 3D Showroom Shell (`src/app/`)
1. Initialize a clean Vite + React + TypeScript + Three.js + `@react-three/fiber` + `@react-three/drei` + `zustand` app.
2. Configure `GLTFLoader` with Draco + KTX2 support (`public/assets/models/`).
3. **Graceful Proxy Fallback:** Until Astra 6.3 merges `speed400_master.glb`, generate a lightweight dev-mode proxy scene (`src/app/DevProxyBike.tsx`) that mounts cleanly labeled placeholder volumes at approximate `CONTRACT.md` metric coordinates with exact `PART_*` node names so raycasting, camera focus, exploded view, and HUD inspection work end-to-end immediately. Automatically switch to `speed400_master.glb` (or individual sub-assembly `.glb`s) when present on disk.

### 2. Camera Rig, Picking & Exploded View (`src/app/` & `src/store/`)
1. **Showroom Orbit:** Smoothly damped `OrbitControls` with polar angle clamp (never clip below `Y = 0.0` floor) and subtle idle turntable option.
2. **Click-to-Focus:** Clicking any `PART_*` mesh smoothly interpolates camera target and distance to frame that part's bounding box with comfortable padding so the inspection panel never obscures the selected part.
3. **Interaction Highlighting:** When a part is selected, look up its `interacts_with` array in `parts_catalog.json` and pass both `selectedPartId` and `relatedPartIds` into the shader/material controller (hooks cleanly into Astra's `src/shaders/` Fresnel/X-ray shaders, with clean emissive fallback until Module 06 lands).
4. **View Modes:** Support `Assembled`, `Exploded` (smoothly lerping each `PART_*` node along its `explode_vector`), and `Isolate / X-Ray` (ghosting non-selected parts).

### 3. Technical Inspection HUD (`src/components/`)
Design a crisp, restrained, automotive-engineering HUD (dark anodized slate glass, high-contrast typography, zero visual clutter over the bike silhouette):
- **Left / Bottom Minimal Toolbar:** Subsystem filter pills (`Chassis`, `Powertrain`, `Front End`, `Wheels & Brakes`, `Bodywork`), View Mode toggle (`Assembled` / `Exploded` / `Isolate`), and quick part search bar.
- **Right Inspection Drawer (opens on part click):**
  - Part Name & Subsystem badge
  - **OEM Part Number** (monospace, one-click copy)
  - **Estimated Price (AUD)** with source link & checked date
  - **Primary Function** (concise engineering breakdown)
  - **Key Specs** (compact key-value grid)
  - **Interacts With** (clickable chips for each nearby mechanical part—clicking a chip smoothly flies the camera to that connected part and explains the mechanical relationship)

### 4. Real-World OEM Catalog (`data/parts_catalog.json`)
Populate `data/parts_catalog.json` validating strictly against `data/parts_catalog.schema.json` for all ~30 `PART_*` IDs listed in `CONTRACT.md` Section 4:
- Source real Triumph Speed 400 OEM part numbers and approximate retail pricing from publicly available OEM microfiches (e.g., Bike-Parts-Triumph, Eurosports Parts, Triumph dealer catalogs).
- If an exact OEM SKU or price cannot be verified from a public fiche, mark it explicitly as `"TBD"` / `null` rather than inventing a part number.
- Populate rich, mechanically accurate `interacts_with` edges (e.g., `PART_BRAKE_FRONT_CALIPER_BYBRE` ↔ `PART_BRAKE_FRONT_DISC_300MM`, `PART_BRAKE_ABS_TONE_RING_F`, `PART_SUSP_FRONT_FORK_USD_L`).

## BAN LIST
- NO modifying files in `refs/`, `pipeline/`, `qa/`, `public/assets/`, or `src/shaders/`.
- NO fabricated OEM part numbers or made-up prices.
- NO heavy UI chrome blocking the center 65% of the 4K viewport.

## DONE MEANS
1. `npm run build` and `tsc --noEmit` pass with 0 errors.
2. Clicking any `PART_*` node in the proxy (or real `.glb`) frames the part, highlights its `interacts_with` neighbors, and populates the full HUD drawer from `data/parts_catalog.json`.
3. `data/parts_catalog.json` validates against `data/parts_catalog.schema.json` with 100% coverage of `CONTRACT.md` Section 4 IDs.
