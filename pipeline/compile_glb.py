"""Stage 3. Run in Blender. Draco and KTX2 are attached after glTF export."""

from pathlib import Path
import bpy
import subprocess
import os
import numpy as np
from PIL import Image

D = Path(__file__).resolve().parent / 'dist'
os.chdir(D.parents[1])
if os.getenv('ACTIVE_MODULE') in ('02_powertrain_tr400', '03_front_end_steering', '04_wheels_brakes_rear', '05_bodywork_ergonomics'):
    D /= os.environ['ACTIVE_MODULE']
bpy.ops.wm.open_mainfile(filepath=str(D / 'uv.blend'))
for ob in bpy.context.scene.objects:
    if ob.name == 'Needle':
        # Place the two pointer faces on the padded red area of the 4K atlas.
        # Small side returns retain the parameterization from the hardware bake.
        mesh = ob.data
        uv = mesh.uv_layers.active.data
        for poly in mesh.polygons:
            if mesh.materials[poly.material_index].name != 'Scarlet':
                continue
            facing = poly.normal.y * 0.62 + poly.normal.z * (1 - 0.62**2) ** 0.5
            for i in poly.loop_indices:
                x, y, z = mesh.vertices[mesh.loops[i].vertex_index].co
                v = -y * (1 - 0.62**2) ** 0.5 + z * 0.62
                if abs(facing) > 0.3:
                    u0 = 3320 if facing > 0 else 3480
                    uv[i].uv = ((u0 - 8400 * x) / 4096, (1190 + 8400 * v) / 4096)
                else:
                    u, v = uv[i].uv
                    uv[i].uv = ((3530 + 150 * u) / 4096, (925 + 350 * v) / 4096)
    ob.data.materials.clear()
    tri = ob.modifiers.new('Export triangles', 'TRIANGULATE')
    if ob.name == 'PART_BRAKE_ABS_TONE_RING_F':
        # Keep the slot corner returns on their flatter diagonal.
        tri.quad_method = 'BEAUTY'
    tri.keep_custom_normals = True
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier=tri.name)
    ob.data.name = ob.name
    assert tuple(ob.scale) == (1, 1, 1)
bpy.ops.export_scene.gltf(
    filepath=str(D / 'source.glb'),
    export_format='GLB',
    export_yup=True,
    export_extras=True,
    export_attributes=os.getenv('ACTIVE_MODULE')=='04_wheels_brakes_rear',
    export_materials='NONE',
    export_animations=False,
    export_tangents=True,
)
for name in ('albedo', 'normal', 'orm', 'finish'):
    data = Image.frombytes('RGBA', (4096, 4096), (D / (name + '.rgba')).read_bytes()).convert('RGB')
    data.save(D / (name + '-decoded.png'))
    if name == 'normal':
        source = np.asarray(Image.open(D / 'normal.png'), dtype='f')
        err = np.sqrt(np.mean((source - np.asarray(data)) ** 2))
        print('Normal map RMS error (8-bit values)', err)
        assert err < 4
subprocess.run(['node', 'pipeline/draco.cjs'], check=True)
subprocess.run(['node', 'pipeline/audit.cjs'], check=True)
