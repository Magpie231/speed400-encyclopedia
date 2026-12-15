# Triumph Speed 400 — 3D Interactive Encyclopedia

A high-polish, 3D interactive showroom encyclopedia for the **Triumph Speed 400** motorcycle. Orbit, zoom, isolate, and click any visible mechanical component to inspect its real-world OEM part number, estimated replacement cost, primary engineering function, and live visual links to nearby interacting parts.

## 3-Way Production Pipeline

This repository is structured for parallel multi-agent development governed by `CONTRACT.md`:

- **Gemini (Art Direction & Reference Plates):** Authoring locked 4-view orthographic blueprints, flat-lit PBR material calibration swatches, and `#000000` matte decal atlases in `refs/`.
- **ChatGPT Astra 6.3 (3D Assets, Shaders & Visual QA):** Headless Blender (`bpy`) hard-surface sub-assembly modeling, 4K ORM/Normal/Clearcoat baking, KTX2/Draco `.glb` compilation, showroom & Fresnel/X-ray shaders, and automated 6-angle Visual QA contact sheets (`pipeline/`, `qa/`, `public/assets/`, `src/shaders/`).
- **Claude Fable (Interactive Runtime, OEM Data & HUD):** Vite + React Three Fiber showroom viewer, damped part-focus camera, raycast picker, exploded-view controller, nearby-part interaction graph, technical inspection HUD, and `data/parts_catalog.json` (`data/`, `src/app/`, `src/components/`, `src/store/`).

## Repository Layout

```text
speed400-encyclopedia/
├── CONTRACT.md                  # Shared Production Bible (scale, PART_* IDs, Ban List)
├── prompts/                     # Versioned agent prompt routines
│   ├── astra_asset_pipeline.md
│   └── fable_runtime_app.md
├── refs/                        # [GEMINI READ-ONLY] Orthos, PBR swatches, decals
├── pipeline/                    # [ASTRA ONLY] Headless Blender (bpy) builders & bakers
├── qa/                          # [ASTRA ONLY] 6-angle 4K verification contact sheets
├── public/assets/               # [ASTRA ONLY] Compiled .glb models, KTX2 textures, HDRI
├── src/shaders/                 # [ASTRA ONLY] Custom PBR, Fresnel & X-ray shaders
├── data/                        # [FABLE ONLY] parts_catalog.json & schema
└── src/                         # [FABLE ONLY] R3F app, components & state store
```

## Git LFS Setup

Binary 3D models, 4K textures, HDRIs, reference plates, and QA contact sheets are tracked via Git LFS (`.gitattributes`). After cloning:

```bash
git lfs install
git lfs pull
```

## Local Development

```bash
npm install
npm run dev
```

## OEM Data Sources

Part numbers, exploded microfiche structure, and approximate retail pricing in `data/parts_catalog.json` are sourced from publicly available Triumph Speed 400 OEM parts catalogs (including Bike-Parts-Triumph, Eurosports Parts, and Triumph dealer fiches).
