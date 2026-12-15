# Speed 400 chassis pipeline

This build follows [Astra v2.0 at dc4211e](https://github.com/Magpie231/speed400-encyclopedia/blob/dc4211e4781edfffd46825c56b0d4b2cf2f4ebc5/prompts/astra_asset_pipeline.md). Run from the repository root with the LFS references hydrated.

Use Blender 5.2 with Cycles, NumPy and Pillow available to its Python interpreter, system Python 3 with NumPy, DejaVu Sans, Node 24, Three.js r180 or r187, draco3d 1.5.7, and the native Basis Universal 1.16.4 CLI with Zstandard support on PATH. The app can supply Three.js and draco3d through its normal Node dependency resolution. The bootstrap script verifies SHA-256 for the upstream WASM transcoder and the Khronos validator. Work files go into the ignored pipeline/dist directory.

```sh
bash pipeline/chassis.sh
```

1. Build the metric meshes in Blender and check for open edges and unchamfered right angles. Bolt meshes use shared data before assembly. Each final part is independently pickable.
2. Pack UV islands with four pixels on each boundary. Bake AO, signed curvature and inward thickness. The smaller hardware islands receive 76% of the large-island density. No graphics from the decal sheet apply to this chassis.
3. Encode one 4K atlas set with 13 mip levels. The GLB embeds the same KTX2 files provided separately in public/assets/textures. The finish map shares red and green between clearcoat weight/roughness and the anisotropy direction, with blue controlling anisotropy strength. Decoded maps feed the Cycles inspection. The node audit decodes Draco, checks counts, normals, tangents, UVs, volumes, pivots, and matching texture bytes. The Khronos web validator runs locally using a Node file-picker adapter.
4. Generate the linear studio EXR and load it using showroom.mjs. The exported showroom(renderer, scene, camera) returns a controller with render(dt), resize(width, height), focus(part), and dispose(). Call focus(null) to disable depth of field. The finish(kind, normalMap) factory accepts red, black, fork, exhaust, header, casting, fin, lens, reflector, drl, glass, and lcd. Use UV.y from the exhaust port outward. Supply actual lamp and instrument meshes from their respective modules.
5. Generate the rig after compilation. Load the model with Three.js GLTFLoader configured with DRACOLoader and KTX2Loader. Pass its scene, the parts catalog and the rig JSON to inspection(scene, root, catalog, rig, demo). Use select(id, isolate), explode(boolean), suspension(0..1), keyOn(), spin(metersPerSecond), update(deltaSeconds), and dispose(). Call update before rendering. Pass pivoted demo references for forks, shock, needle, drl and lcd materials, wheels with node and radius, chainMap and chainPeriod as available. The rig references vertex order, so regenerate it after mesh changes.
6. Render the audited surfaces under the studio EXR. The 35% overlay registers to wheel centers at x=425 and 1088 and ground at y=765. Inspect all six panels before signing off. The temporary plinth supports the isolated display and is excluded from the asset.

For a validation-only run after bootstrap, use `node pipeline/audit.cjs`. The automated animation test consumes the decoded buffers written by the audit. Rerun the full build after changing geometry or maps.

The loader test uses the Three.js decoder workers under Node, checks every material texture and mip chain, and exercises EXR loading and controller setup without a canvas. The inspection regression uses a small catalog fixture to test the interaction link when the full catalog is unavailable. It also checks suspension travel, key-on timing, wheel rotation, chain scrolling and return from exploded view.

## Viewer integration

The viewer shell's `BikeAssets` and `StudioRig` already probe the chassis GLB and studio EXR at their exported paths. The driver in `src/shaders/fx/viewerDriver.mjs` implements the `PartVisualDriver` interface from the viewer branch. Register it once before the viewer's first parts scan in the app entry point.

```ts
import { setPartVisualDriver } from './partVisuals'
import { createViewerDriver } from '../shaders/fx/viewerDriver.mjs'

setPartVisualDriver(createViewerDriver())
```

The driver uses the viewer's existing per-part clones, interpolated accents, glow and ghost values. Keep `PartsRig` as the sole owner of viewer transforms. The standalone `inspection` controller owns its own transforms and materials and should be used on a separate scene. Its `suspension` input sets a fraction of 130 mm vertical travel at the rear axle.

The loader regression automatically reads `data/parts_catalog.json` when present. To test a catalog from a separate checkout, set `PARTS_CATALOG` to its path before running `node pipeline/test_loaders.mjs`. It checks all three IDs, catalog offsets, local interaction counts, driver restoration, and the rear axle at rest, quarter, half and full travel.

## TR400 powertrain

Run `bash pipeline/powertrain.sh` from the repository root with the same tools as the chassis build. System Python also needs Pillow. Hydrate the reference plates and approved chassis GLB, textures and rig first. The script sets `ACTIVE_MODULE=02_powertrain_tr400` for the shared export, audit, rig and render stages. It keeps intermediate files in `pipeline/dist/02_powertrain_tr400/`. With the variable unset the shared commands still target the chassis.

1. The chassis audit decodes the approved Draco buffers. Blender checks the GLB hash before reconstructing the three reference meshes, then removes them before saving the seven-part powertrain. The build checks the three opposed engine seats, the silencer spacer and triangle intersections at nine swingarm positions. It also checks the lower guard against the outer header and separates the exhaust triangles from a conservative box enclosing the entire swingarm sweep.
2. The bake reserves longitudinal UV strips for both skins of the outer pipe and the silencer jacket, and projects the badge onto its raised face. The badge extractor fills only the exterior matte, extends border colours by twelve pixels and resamples premultiplied RGBA. The remaining UVs use eight pixels of island separation. Small hardware, occluded faces and recessed fin decks use less atlas space.
3. The exporter preserves volume centres and compresses the mesh and four maps. Run `ACTIVE_MODULE=02_powertrain_tr400 node pipeline/audit.cjs` to repeat the contract, decoder, edge and Khronos checks on an existing build.
4. The showroom uses the shared AgX controller and studio EXR. The GLB carries the physical finishes. Its finish texture uses red for port iridescence and a 0.12-scaled coat, green for coat roughness and blue for brush strength. Red and green together encode the anisotropy direction along the UV tangent. The warm and blue colour variation remains visible on renderers without thin-film support.
5. For standalone inspection, put both GLB scenes under one root and pass `{ ...chassisRig, ...powertrainRig }` with the catalog to `inspection`. Regenerate the rig whenever vertex order changes. The loader regression checks both assets together and verifies the cover moves before the head, then returns to its catalog position.
6. The full Cycles pass imports both decoded GLBs, repeats the fit checks, and renders the studio views, 35% overlay, macro and two isolated diagnostics. Run `PREVIEW=1` only for camera checks. It writes a separate preview under the work directory. Review the final contact sheet at native resolution before publishing.

## Front end and steering

Run `bash pipeline/front_end.sh` with the same tools and hydrated reference files as the powertrain, plus both approved GLBs and their KTX2 sets. `PREVIEW=1` produces camera proofs in `pipeline/dist/03_front_end_steering/`. To repeat just the contract, pivot, edge and validation checks, use `ACTIVE_MODULE=03_front_end_steering node pipeline/audit.cjs`.

1. The build imports both approved assemblies and removes them before export. Two short coaxial journals enter the bearing races because the frame stays extend into the concealed middle of the head tube. Static triangle checks cover all 14 meshes. Bounds on each lower triangle sweep continuously over the stroke against 01 and 02. A separate test samples each slider against its sleeve every 10 mm.
2. Longitudinal UV strips keep the tube brushing parallel to travel. The instrument projection uses the dial and bezel from the decal plate. The extractor extends edge colour through the matte and resizes premultiplied pixels. Pillow replaces the tachometer labels, removes the printed needle and repairs its zero mark. The LCD insert gets its own atlas region.
3. The GLB has seven catalog roots. Each fork carries a slider, the lamp carries Lens and DRL, and the cluster carries GaugeGlass, LCD and Needle. The audit checks the exact hierarchy, child offsets, axes, stroke and sweep in addition to the common decoder checks.
4. The viewer uses the shared studio environment. The GLB provides separate transmissive surfaces and emissive materials. The material driver adds a centre-out DRL sweep and a filtered pixel grid on the LCD.
5. The browser showroom binds the existing ignition and suspension state after the parts scan. The fork lowers and axle attachments follow the travel fraction while preserving exploded offsets. Standalone `inspection` discovers the same nodes under the catalog roots. Use `keyOn()`, `keyOff()`, `suspension(0..1)` and `update(dt)`. Supply all loaded rig JSON objects merged by key for hardware release.
6. The Cycles pass checks the decoded asset against both read-only references and renders the mounted views, registered right profile, lit instruments, isolated wireframe and channel diagnostic. Inspect the 3840 × 2160 sheet before release.

## Wheels, brakes and rear suspension

Run `bash pipeline/wheels.sh` after hydrating the plates, the first three GLBs and their KTX2 and rig files. It uses the same tools as module 03. The work directory is `pipeline/dist/04_wheels_brakes_rear/`. To repeat just the asset audit, run `ACTIVE_MODULE=04_wheels_brakes_rear node pipeline/audit.cjs`.

1. Blender imports the three approved assemblies, checks the static clearances and removes those references from the export. Dimensions in `running_gear.py` are millimetres in forward, height, left order. The shaft position is inferred from the stator cover. See the [fitment notes](../qa/04_wheels_brakes_rear_summary.md) for the enclosed gearbox overlap.
2. The atlas reserves continuous strips for the tires and rotor lands. The tread and raised lettering use tangent normals. The BYBRE extraction pads the white ink into transparent pixels before premultiplied resampling. The inside of the bead and small hardware use lower texel density.
3. The audit decodes all 15 meshes. It checks the eleven catalog roots, four child transforms, rotor radii, ground contact and 104 link IDs in addition to the shared checks.
4. The studio reads the embedded KTX2 finish map. The disc lands use circumferential UV tangents with the anisotropy strength in blue. The AgX controller supplies the studio EXR, contact shading and floor reflection.
5. The showroom connects the Drivetrain Spin and Suspension Travel switches. The standalone controller uses `spin(metresPerSecond)`, `suspension(fraction)` and `update(seconds)`. The sprocket is the drive root. Countershaft and RollerChain cancel its axle movement and spin before applying their own poses. Each link follows the exported path by arc length. The shock pivots about its upper eye while DamperRod and Coil follow the lower mount.
6. The loader test writes nine animated chain positions when `WHEEL_SWEEP` points at the work directory. Regenerate these after changing the rig. Stage 6 tests them against the decoded swingarm, frame and engine, then renders the mounted views and isolated diagnostics. Use `PREVIEW=1` for camera checks.

## Bodywork and ergonomics

Run `bash pipeline/bodywork.sh` with the reference plates and modules 01–04 hydrated from LFS. Use the tools listed above, including Pillow for system Python. The working files live in `pipeline/dist/05_bodywork_ergonomics/`. Run `ACTIVE_MODULE=05_bodywork_ergonomics node pipeline/audit.cjs` to repeat the GLB audit alone.

1. The build imports the four decoded assemblies as fitment references. The tank and foam use Catmull-Clark cages. The tank tunnel follows the frame spine. The plate setback in `bodywork.py` sets overall length. The script checks the mount positions, stationary intersections and front stroke before removing the references.
2. The unwrap follows the tank and seat cross sections. `body_maps.py` samples the subdivided positions to lay out the livery, heritage decals and saddle seams. It extends ink into transparent pixels and filters premultiplied colors before compositing. The shared Cycles bake supplies AO, curvature and thickness.
3. The compiler embeds the four 4K KTX2 maps and compresses the geometry with Draco. The audit measures seat height and checks the five catalog roots plus the TailLens and TailGuide children. Both children belong to the tail selection.
4. The AgX studio uses the shared softbox EXR. The finish map masks the tank clearcoat and its roughness in red and green. The inspection shader filters the underlying flake normals by pixel footprint and adds a separate ripple to the clearcoat.
5. With the five modules loaded, use the existing Ignition Key-On and Suspension Travel controls. The tail guide warms up over 220 ms. The fender moves with the fork sliders. Standalone callers use `keyOn()`, `keyOff()`, `suspension(0..1)` and `update(seconds)`. Rebuild the rig whenever the Draco vertex order changes.
6. The Cycles check repeats the fit tests on decoded geometry and renders all 33 catalog parts together. Inspect the two assembled views, the right-side overlay, the tank close-up and the two isolated diagnostics. See [bodywork QA](../qa/05_bodywork_ergonomics_summary.md) for measurements and test coverage.

## Final showroom and interaction QA

The viewer registers `createViewerDriver()` before the first parts scan. Its `connect(partRegistry, explodeState, loadRig)` hook runs after the mechanical pose through `connectFrontEnd()`. The hook loads one rig per compiled module, binds signed release ranges to the decoded geometries and tracks the selected part's outgoing catalog edges. Dispose the connection on unmount. The existing viewer bridge handles both setup and cleanup.

- Use `update(deltaSeconds, speed)` on the front-end connection or `render(deltaSeconds, speed)` on the showroom. A multiplier of 1 advances the tire at 0.85 m/s, 0.5 halves the speed and 0 holds the current phase. An explicit multiplier also works during coast-down with the switch off. Without a multiplier the bridge follows the app's integrated drivetrain distance. Callers without a shared clock retain the original toggle behavior.
- The current app also calls `poseRunningGear` after the shader driver. Both read the same distance. When migrating to a custom multiplier, use one pose writer so the later app callback cannot replace the requested phase.
- The HDR scene pass requests 4× or 2× MSAA according to joint color and depth-stencil support. It resolves once before screen effects. Browsers without a matching sample count use SMAA before AgX output. The controller exposes the actual MSAA sample count as `samples`.
- The showroom reserves stencil bit 0 for the selected part. A standalone inspection renderer needs a stencil attachment for the same per-sample exclusion. Transparent ghosts retain depth testing, skip depth writes and use Three.js back-to-front object sorting. The viewer suppresses depth of field during Isolate to preserve the blueprint contours.

After hydrating all five GLBs, rig files and the studio EXR, use the app dependencies, the pipeline tools listed above, and a WebGL 2 Chromium build. The screenshot runner resolves `puppeteer-core` from `BROWSER_DEPS` or the project root. Set `CHROME_PATH` to your browser executable or install `@sparticuz/chromium` alongside Puppeteer. Set `CHROME_FLAGS` for platform-specific GPU options. Run from the repository root.

```sh
for module in 01_chassis_frame 02_powertrain_tr400 03_front_end_steering 04_wheels_brakes_rear 05_bodywork_ergonomics
do
  ACTIVE_MODULE="$module" node pipeline/audit.cjs || exit 1
done
node pipeline/test_inspection.mjs
ACTIVE_MODULE=05_bodywork_ergonomics node pipeline/test_loaders.mjs
node pipeline/verify_showroom.mjs
```

The runner starts a loopback Vite server and uses the app's own R3F snapshot bridge. It saves the source frames in `pipeline/dist/06/` and the [final sheet](../qa/06_showroom_final_contact_sheet.png) in `qa/`. Use `PREVIEW=1` for a smaller source resolution and a proof sheet in the work directory. Set `VIEWER_ROOT` only for a separate app checkout containing the same shaders. See the [verification notes](../qa/06_showroom_summary.md).
