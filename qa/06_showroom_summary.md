# Showroom verification

The [six-panel contact sheet](06_showroom_final_contact_sheet.png) uses the live React Three Fiber scene, its studio EXR, production models and post-processing. Each camera rendered at 3840 × 2160. The key-on panel combines two low-key views of the same assembly so the front DRL and rear guide are both visible. Only cropping, scaling and panel labels were applied to the captures.

| Check | Result |
| --- | --- |
| Compiled geometry | 33 unique catalog parts across five unchanged GLBs, 1,677,712 triangles |
| WebGL 2 | Chromium on AMD Radeon RX 7900 XT via ANGLE Vulkan, 4× MSAA, zero shader or WebGL errors |
| Key-On | DRL strength 4.8, tail guide strength 6.4 |
| Exploded view | 269 signed fastener ranges across all five rigs, 29 mm release at full separation |
| Handlebar isolate | 32 translucent roots, four moving paths, one protected selection |
| Interaction regression | All 107 directed catalog links checked on Three.js r180 and r187 |
| Coast-down | Front wheel angle matched the viewer's integrated distance divided by the 0.2929 m rolling radius |
| Build | Catalog validation, asset audit, TypeScript and Vite passed |

The five glTF Validator runs reported zero errors. Each reported eight KTX2 recognition warnings. The separate audits decoded the Draco meshes and matched each embedded KTX2 payload to its published file. The loader tests also checked the mip chains and restored the original material settings after inspection.

## Visual checks

The fins, fork edges, drilled discs and spoke rims remained distinct in the front view. The floor contact shading followed the tires in the exploded view. The rear view showed separate highlights on the grab rail and stitched saddle. The night panel retained the segmented tail guide and the gap in the DRL. The tank macro showed the pinstripe, heritage lettering, filler hardware and brushed fin edges after leaving Isolate.

The handlebar stayed opaque against the translucent bike. Cyan shows the brake connection and amber shows mechanical links. The paths are schematic curves attached to moving parts. Their shapes do not represent physical hose routing. The viewer hides paths during photo mode and restores them when the selection is still active.

A separate 1600 × 900 preview forced the browser's reported HDR sample support to zero to exercise the SMAA fallback. The visual checks apply to the tested views and device. See the [pipeline instructions](../pipeline/README.md#final-showroom-and-interaction-qa) for reproduction and the drivetrain API.
