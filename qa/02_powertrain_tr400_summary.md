# TR400 powertrain QA

The [powertrain GLB](../public/assets/models/02_powertrain_tr400.glb) contains **280,884 triangles** in seven selectable meshes. It occupies **37,130,908 bytes (35.41 MiB)** including four 4096 × 4096 KTX2 maps. SHA-256 is `4f68f9c408511117e7217ee2710a726fb7a1d35c7c4a3318bf1dbaa41d00a189`.

| Verified glTF node and mesh | Triangles | Volume pivot in metres (X, Y, Z) |
| --- | ---: | --- |
| `PART_ENGINE_TR400_BLOCK` | 38,844 | 0, 0.37393, 0.01878 |
| `PART_ENGINE_CYLINDER_HEAD_FINS` | 55,224 | −0.00077, 0.54467, 0.09752 |
| `PART_ENGINE_CLUTCH_COVER` | 40,276 | −0.10568, 0.35339, 0.05845 |
| `PART_ENGINE_STATOR_COVER` | 40,444 | 0.10764, 0.35823, 0.03941 |
| `PART_COOLING_RADIATOR` | 26,608 | 0.00066, 0.57750, 0.36045 |
| `PART_EXHAUST_HEADER_TWIN_SKIN` | 47,120 | −0.11813, 0.29141, 0.06723 |
| `PART_EXHAUST_SILENCER` | 32,368 | −0.26299, 0.38564, −0.54489 |

## Fit against the approved chassis

Both the Blender build and Cycles QA reconstruct the approved chassis from its audited Draco buffers. Only the seven powertrain nodes ship in this module. The checks use the three frame lug axes and the right seat-rail fastener. The decoded mounting faces and silencer spacer sit about 0.09 mm from their seats.

The triangle checks found no intersections with the chassis at nine poses spanning 130 mm of rear axle travel. A separate test bounds every swingarm vertex throughout that rotation, including between poses. Every header triangle clears the resulting box by at least 27 mm along one axis. Every silencer triangle clears it by at least 19 mm. These are conservative lower bounds in the model. Concealed details and dimensions are visual estimates from the reference plates and are unsuitable for fabrication.

## Geometry, surfaces and viewer

- The [Khronos report](02_powertrain_tr400_validation.json) records zero errors. The eight warnings concern KTX2 MIME types and image recognition. The pipeline separately decoded the Draco geometry and Basis textures, checked all four embedded images against their external files and verified unit scale, identity rotation and volume pivots. The edge audit found no unmatched edges, degenerate triangles or sharp right angles.
- The 200 priority UV islands measured at least 2,116 px/m. Small hardware, enclosed faces and fin troughs use lower density. The normal map round trip measured 0.99 RMS in 8-bit channel values.
- Both Three.js r180 and r187 loaded the assembled ten parts and 13 mip levels. Catalog IDs, interaction links, fastener release, staged cover movement, exploded offsets, return to rest and rear axle travel passed. The inspection and viewer shader variants linked under Mesa with anisotropy, iridescence and clearcoat enabled.
- The viewer at `ede9e0e` passed data validation, the asset audit, TypeScript and the production build. Vite flagged the viewer bundle size. The built GLBs match the input hashes. Modules 03–05 still use proxy geometry.

See the [build guide](../pipeline/README.md#tr400-powertrain) for the inspection rig and texture packing.

## Visual review

Inspected all six panels of the [3840 × 2160 contact sheet](02_powertrain_tr400_contact_sheet.png) at native resolution. The studio views show the silencer supported at the seat rail and both screws exposed on the lower shield. The macro shows a legible badge with a clean perimeter, a raised clutch emblem, distinct machined fin edges, and a blue-violet to straw transition at the port. The wireframe and channel panels isolate the seven powertrain meshes.

The 35% right-side overlay uses the approved wheel-centre registration. The case and silencer follow the plate. The forward header bend extends slightly beyond the reference silhouette to clear the chassis crossbar. The radiator shroud and hanger are approximations. The production viewer also displayed both compiled assemblies in a headless Chromium smoke test with the remaining modules on proxies.
