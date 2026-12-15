"""Stage 3. Run in Blender. Draco and KTX2 are attached after glTF export."""
from pathlib import Path
import bpy
import subprocess
import os
import numpy as np
from PIL import Image

D = Path(__file__).resolve().parent/'dist'
os.chdir(D.parents[1])
if os.getenv('ACTIVE_MODULE') == '02_powertrain_tr400':
    D /= '02_powertrain_tr400'
bpy.ops.wm.open_mainfile(filepath=str(D/'uv.blend'))
for ob in bpy.context.scene.objects:
    ob.data.materials.clear()
    tri = ob.modifiers.new("Export triangles","TRIANGULATE")
    tri.keep_custom_normals = True
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier=tri.name)
    ob.data.name = ob.name
    assert tuple(ob.scale)==(1,1,1)
bpy.ops.export_scene.gltf(filepath=str(D/'source.glb'),export_format='GLB',export_yup=True,
    export_extras=True,export_materials='NONE',export_animations=False,export_tangents=True)
for name in ('albedo','normal','orm','finish'):
    data = Image.frombytes('RGBA',(4096,4096),(D/(name+'.rgba')).read_bytes()).convert('RGB')
    data.save(D/(name+'-decoded.png'))
    if name=='normal':
        source = np.asarray(Image.open(D/'normal.png'),dtype='f')
        err = np.sqrt(np.mean((source-np.asarray(data))**2))
        print('Normal map RMS error (8-bit values)',err)
        assert err < 4
subprocess.run(['node','pipeline/draco.cjs'],check=True)
subprocess.run(['node','pipeline/audit.cjs'],check=True)
