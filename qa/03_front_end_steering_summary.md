# Front end and steering QA

The [front end GLB](../public/assets/models/03_front_end_steering.glb) contains **269,532 triangles** and occupies **34,916,184 bytes (33.30 MiB)**. The seven selectable roots own seven additional meshes for moving parts and optics. The totals below include those children. SHA-256 is `978422577391b6f52a9fd3add518b8a41d7e27b3082eb76981feb7464f271883`.

| Verified catalog root | Triangles | Pivot in metres (X, Y, Z) |
| --- | ---: | --- |
| `PART_SUSP_FRONT_FORK_USD_L` | 37,064 | 0.112, 0.2929, 0.6885 |
| `PART_SUSP_FRONT_FORK_USD_R` | 30,876 | −0.112, 0.2929, 0.6885 |
| `PART_STEERING_TRIPLE_CLAMP` | 31,892 | 0, 0.808, 0.420569 |
| `PART_CONTROLS_HANDLEBAR` | 64,568 | −0.012512, 1.001860, 0.325665 |
| `PART_CONTROLS_MIRRORS_BAREND` | 21,600 | 0, 1.131516, 0.264660 |
| `PART_LIGHTING_HEADLIGHT_LED` | 65,336 | 0, 0.831433, 0.543707 |
| `PART_INSTRUMENTS_SPEEDO_LCD` | 18,196 | −0.010405, 0.973669, 0.496818 |

## Mounting and movement

Blender imported the hash-checked chassis and powertrain as read-only geometry for both the build and the final Cycles check. Neither reference ships in module 03. The frame stays enter the concealed centre of the head tube, so the two stem journals terminate inside the bearing seats. Both decoded seating faces are within 0.081 mm of the frame races.

- The 24.6° rake and 102 mm trail set the stem axis. Both fork centres pass through the axle at Z = +0.6885 m. The radial lugs are on the left. The audit checks the decoded journals, 43 mm stanchions and transverse bores.
- Static triangle tests found no intersections with 01 or 02. A conservative triangle sweep checks both lowers continuously against those references over 140 mm of compression. The sleeve check covers 15 positions in 10 mm increments. All tests use straight-ahead steering. These visual dimensions are unsuitable for fabrication.
- The viewer runs a centre-out DRL sweep, a 214° needle movement from 0 to 180 km/h and back, and an LCD fade. The suspension control carries the axle parts along the same vector as both sliders. Standalone inspection exposes `keyOn()`, `keyOff()` and `suspension(fraction)`.

## Validation and integration

The [Khronos report](03_front_end_steering_validation.json) records zero errors and eight KTX2 MIME and image-recognition warnings. The decoder checks verified the embedded texture bytes against the files, all 13 mip levels, Draco face and attribute counts, catalog hierarchy, unit transforms and pivots. The edge checks found no open edges, degenerate triangles or sharp right angles.

The 87 measured hero islands exceeded 2,411 px/m. Smaller hardware uses lower density. Four 4096 × 4096 atlases carry the colour, tangent normals, occlusion, roughness, metalness and directional finish. The normal round trip measured 0.91 RMS in 8-bit channel values.

Three.js r180 and r187 loaded the assembled 17 parts. Rig tests covered the sweep peak and return, lighting, travel, exploded offsets, interaction links and return to rest. The production build against `2c281f4` passed data validation, the asset audit, TypeScript and Vite. Chromium loaded all three GLBs, enabled Ignition Key-On and displayed the lit DRL. The viewer uses proxies for the remaining wheel, brake and bodywork modules.

## Visual review

Inspected the [3840 × 2160 contact sheet](03_front_end_steering_contact_sheet.png) at native resolution. The front view shows the lit guide around the reflector facets, bright chrome below the gold sleeves and the radiator behind the fork legs. The rear view shows the switchgear, master cylinder, mirror reflections and clamp hardware. The 35% right-side overlay follows the plate at the axle, rake and headlight. The mirror stems and instrument housing differ slightly in silhouette. The wheelbase and rake use the contract dimensions.

The instrument macro shows all eleven LCD labels and a continuous red needle down to zero. The glass retains a soft reflection. The isolated wireframe and surface diagnostic show the complete fork feet, embossed edges, grips and mirror housings. The final browser capture also showed the lit headlight with the Key-On switch active.
