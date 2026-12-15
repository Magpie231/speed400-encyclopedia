# Wheels, brakes and rear suspension QA

The [running gear GLB](../public/assets/models/04_wheels_brakes_rear.glb) has **530,560 triangles** in **44,252,968 bytes (42.20 MiB)**. The 11 selectable roots include four moving child meshes in the totals below. SHA-256 is `49aff1163f2f7c878bfd1699549d1dd6a9c6b192dafff4bbb13474be771e4b88`.

| Verified catalog root | Triangles | Pivot in metres (X, Y, Z) |
| --- | ---: | --- |
| `PART_WHEEL_FRONT_17_ALLOY` | 56,356 | 0, 0.2929, 0.6885 |
| `PART_TIRE_FRONT_METZELER` | 34,816 | 0, 0.2929, 0.6885 |
| `PART_BRAKE_FRONT_DISC_300MM` | 45,336 | 0, 0.2929, 0.6885 |
| `PART_BRAKE_FRONT_CALIPER_BYBRE` | 17,064 | 0.069238, 0.349282, 0.559864 |
| `PART_BRAKE_ABS_TONE_RING_F` | 27,480 | 0, 0.2929, 0.6885 |
| `PART_WHEEL_REAR_17_ALLOY` | 53,200 | 0, 0.3059, −0.6885 |
| `PART_TIRE_REAR_METZELER` | 34,816 | 0, 0.3059, −0.6885 |
| `PART_BRAKE_REAR_DISC_230MM` | 34,136 | 0, 0.3059, −0.6885 |
| `PART_BRAKE_REAR_CALIPER_BYBRE` | 14,864 | −0.095011, 0.387975, −0.643757 |
| `PART_SUSP_REAR_MONOSHOCK` | 39,900 | 0, 0.650, −0.193 |
| `PART_DRIVE_CHAIN_SPROCKET` | 172,592 | 0, 0.3059, −0.6885 |

## Fitment

Blender loaded the audited meshes of 01, 02 and 03 as read-only references for the build and the Cycles check. All three GLBs remain unchanged.

- Both decoded contact patches reach Y = 0 at rest. The hubs are 1.377 m apart. The decoded rotors measure 300 and 230 mm in diameter.
- Both front radial seats lie within 0.066 mm of the left fork lugs. The front caliper clears the fork, wheel, disc and ABS ring. Both calipers passed triangle checks against the rotating assemblies at 24 positions in 5° increments.
- The shock eyes lie within 0.151 mm of the frame and linkage seats. The loader checked the moving lower eye and fixed output throughout the 130 mm rear stroke. Blender tested the animated chain against the swingarm and frame at nine positions from rest to full compression. No contact was found in those samples.
- **Gearbox limitation.** Module 02 has no explicit output shaft or chain tunnel. The 15-tooth drive sprocket uses the upper rear stator-cover boss as its inferred axis at (0.085, 0.404838, −0.104284) m. The front wrap and sprocket intersect the closed stator cover and engine block at the housing. The static check allows only these two meshes against those two surfaces forward of Z = −0.145 m. The 104 links are distributed along the guided path, so pitch varies slightly with suspension travel. This is a visual rig with sampled clearance checks.

## Materials and integration

The tire shader uses #161719 rubber, roughness 0.62–0.78, recessed directional grooves and raised lettering. The drilled lands carry circumferential brushing. NumPy and Pillow extract and extend the BYBRE ink from the decal plate and resample the premultiplied RGBA. The exterior tire UV densities are 2,225 and 2,235 px/m. Small hardware, the hidden rim bed and inner tire return use less space.

The [Khronos report](04_wheels_brakes_rear_validation.json) records zero errors and eight warnings about KTX2 MIME types and image recognition. Separate Draco and Basis checks cover all mesh streams, unit scales, pivots, link IDs, embedded texture bytes and 13 mip levels. The normal map RMS error is 1.39 on an 8-bit scale. The edge audit found no open edges, degenerate triangles or sharp right angles.

Three.js r180 and r187 loaded the four modules together. The production viewer enabled Drivetrain Spin in Chromium. The 43-tooth rear sprocket follows rear wheel rotation while the 15-tooth countershaft turns at 43/15 of that rate. The front and rear wheels use their individual rolling radii. Suspension Travel moves the fork attachments, swingarm, axle, chain guide, damper rod and coil. Standalone controls are documented in the [pipeline guide](../pipeline/README.md#wheels-brakes-and-rear-suspension).

The [3840 × 2160 contact sheet](04_wheels_brakes_rear_contact_sheet.png) uses the studio EXR, decoded geometry and transcoded maps. The right profile registers at 35% opacity to the 663-pixel wheelbase on the reference. The two diagnostic views isolate module 04.
