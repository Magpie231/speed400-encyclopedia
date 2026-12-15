# Bodywork and ergonomics QA

The [bodywork GLB](../public/assets/models/05_bodywork_ergonomics.glb) contains **321,232 triangles** in **38,581,424 bytes (36.79 MiB)**. Its SHA-256 is `d55ea5131b8713230419b38dcef3ae9ea799e889b3514f583b39fa0cc2978072`.

| Verified catalog root | Triangles | Pivot in metres (X, Y, Z) |
| --- | ---: | --- |
| `PART_BODY_FUEL_TANK_13L` | 96,572 | 0, 0.857597, 0.132776 |
| `PART_BODY_SEAT_RIBBED` | 112,456 | 0, 0.778776, −0.456321 |
| `PART_BODY_FENDER_FRONT` | 19,704 | 0, 0.545321, 0.648678 |
| `PART_BODY_SIDE_PANELS` | 37,336 | 0, 0.641870, −0.219975 |
| `PART_BODY_TAIL_TIDY_LED` | 55,164 | 0, 0.744765, −0.861805 |

The tail total includes the 8,496-triangle `TailGuide` and 3,136-triangle `TailLens`. Both children share the parent selection. The five GLBs contain 1,677,712 triangles across 33 unique catalog parts.

## Fitment

Blender loaded modules 01–04 as read-only references for modeling and again for the decoded Cycles pass. The earlier GLBs are unchanged. The assembled length measures 2,056.00 mm. At the rider station near Z = −0.335 m the seat crown measures 790.00 mm above ground.

- No static triangle intersections were found between the new meshes or against the reference assemblies. Both mating surfaces fell within 0.121 mm of each of the 14 test points across the tank tabs, saddle stops, side covers, grab rail and slider attachments.
- The fender and front axle share a 140 mm translation along the 24.6° rake. The clearance check bounds each fender triangle against the rotating tire envelope at its lateral position. The decoded geometry maintains **at least 10.66 mm of radial clearance** throughout that translation. The fork is straight ahead. The separate check against fixed reference geometry sampled 15 positions at 10 mm intervals.
- The tank uses the catalog's nominal 13 L designation. The external shell encloses about 15.06 L before accounting for wall thickness, fuel system hardware and air space. The model has no internal fuel cavity for measuring usable capacity.

## Appearance and runtime

The 4K atlas gives the sculpted tank 2,735 px/m and the two-tier saddle 2,861 px/m. The wordmark and triangle come from the decal sheet. The process extends the ink color beneath transparent edges and filters in premultiplied RGBA. Carnival Red (#8C161A) and Phantom Black share a silver pinstripe and a clearcoat with weight 1.0 and roughness 0.05. The shader separates metallic flakes from the clearcoat ripple. The saddle uses grain, stitched seam normals and local occlusion. The fender is matte silver and the grab rail is brushed aluminum.

Ignition Key-On ramps the rear guide to emissive strength 6.4 in 220 ms behind a red lens with IOR 1.52 and transmission 0.96. Key-off extinguishes it. Suspension Travel moves the fender with the wheel. The [pipeline guide](../pipeline/README.md#bodywork-and-ergonomics) describes the build and inspection controls.

## Verification

- The [Khronos report](05_bodywork_ergonomics_validation.json) records zero errors and eight warnings for KTX2 MIME types and image recognition. Separate checks decoded Draco geometry, matched all four embedded KTX2 files byte for byte, and transcoded all 13 mip levels. The normal map RMS error measured 1.53 on an 8-bit scale. All seven meshes passed the edge audit.
- The Three.js r180 and r187 loader tests exercised ignition, suspension, drivetrain and catalog integration. The catalog validator, asset audit and production build passed. In Chromium the viewer probed the optional combined GLB, received a 404, then loaded all five module GLBs and enabled Ignition Key-On.
- The [3840 × 2160 Cycles sheet](05_bodywork_ergonomics_contact_sheet.png) shows the assembled bike from both ends, the right elevation at 35% opacity over the reference, and the tank graphics at close range. The overlay uses the 663-pixel wheelbase and ground line of the reference. The wireframe and material views isolate the five body assemblies.

Visual review at native sheet resolution showed distinct gloss, brushed metal and vinyl finishes, with no visible dark matte around the tank lettering. The axles and contact patches register to the reference. The tank crown and plate hanger outlines differ slightly from the illustration. The model follows the frame mounts and contract dimensions at these points.
