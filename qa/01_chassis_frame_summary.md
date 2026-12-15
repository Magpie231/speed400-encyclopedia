# Speed 400 chassis and showroom integration

The model contains **275,504 triangles** in three independently selectable meshes and occupies **36,780,964 bytes** (35.08 MiB). It embeds four 4096 × 4096 KTX2 maps. Its SHA-256 is `afb4878ae570851a41eef39629ed343b6c6dc0c6679205fd5b19807e1bb385bf`.

| Verified glTF node and mesh | Triangles | Pivot in metres (X, Y, Z) |
| --- | ---: | --- |
| `PART_FRAME_PERIMETER_MAIN` | 131,332 | 0, 0.60093, 0.03549 |
| `PART_FRAME_SUBFRAME_REAR` | 69,496 | 0, 0.69321, −0.48005 |
| `PART_CHASSIS_SWINGARM_ALU` | 74,676 | 0, 0.38700, −0.20200 |

The swingarm rotates around its transverse bearing axis per Astra v2.0. Each node carries an assembly-space `extras.massCenter` derived from mesh volume for exploded views. The two frame origins use those volume centers. The reference plates show a complete bike. Hidden joints, tube sections and wall thicknesses are visual estimates. These dimensions are unsuitable for fabrication.

## Verification

- [Khronos validator report](01_chassis_frame_validation.json) records zero errors. All eight warnings concern unsupported KTX2 image recognition. Independent Draco and Basis decoders and Three.js r180 and r187 loaded all three meshes and all four 13-level mip chains.
- Source and decoded edge checks found no un-beveled right angles. The decoded geometry has no degenerate triangles. All nodes have identity rotation and unit scale.
- The 277 larger UV islands measure at least 2,102 px/m. Small hardware and bevel islands use reduced density. The normal-map round trip measured 0.90 RMS on an 8-bit channel scale.
- [Six-pass contact sheet](01_chassis_frame_contact_sheet.png) uses the decoded geometry, KTX2 surfaces and studio EXR. The 35% profile registration uses the right-side wheel centers and ground line. Both beauty views use a temporary plinth under the isolated chassis.

## Runtime handoff

Use [showroom and finish](../src/shaders/showroom.mjs) for the AgX studio, physical finishes, GTAO, bloom, focus and dithering. Connect [inspection](../src/shaders/fx/inspection.mjs) to the [vertex rig](../public/assets/models/01_chassis_frame.rig.json) for selection, neighboring parts, ghosting, fastener release, exploded view and swingarm travel. The key-on, fork, wheel, chain and shock hooks require their respective modules. [Build instructions](../pipeline/README.md) include the controller API.

The inspection and loader regressions passed with Three.js r180 and r187. Both loader runs used the catalog from `main` at `28f18c7`. The three catalog IDs, interaction counts and exploded offsets match. The swingarm produces 130 mm of vertical travel at the rear axle. The [viewer driver](../src/shaders/fx/viewerDriver.mjs) type-checks against the viewer’s `PartVisualDriver` interface. Its shader compiled and linked under Mesa with Three.js r180 and r187. Registration remains in the viewer owner's scope. Other modules' demo hooks used stand-in transforms. The complete motorcycle and in-app HDR output were not visually tested.

## Visual review

Inspected the final 3840 × 2160 sheet at native pixel size after correcting the side-view orientation and removing duplicate subframe fasteners. The axle, seat rails and steering head register with the profile. The macro shows a single socket head per mount and continuous highlights on the bevels. The wireframe and channel passes show the cast section transitions and distinct metal surfaces. No visible normal-map banding or decal halos appeared.
