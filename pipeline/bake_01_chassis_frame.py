"""Stage 2. A shared 4096² atlas. No decals or instrumentation on this assembly."""
from pathlib import Path
import bpy
import numpy as np
import bmesh
from PIL import Image

D = Path(__file__).resolve().parent/'dist'
bpy.ops.wm.open_mainfile(filepath=str(D/'block.blend'))
scene = bpy.context.scene
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.28, island_margin=0, area_weight=.5)
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode='OBJECT')

# Reserve the most resolution for large continuous surfaces.
from bpy_extras.mesh_utils import mesh_linked_uv_islands
for ob in scene.objects:
    me = ob.data
    flat = np.empty(len(me.loops)*2,'f')
    me.uv_layers.active.data.foreach_get('uv',flat)
    uv = flat.reshape(-1,2)
    for faces in mesh_linked_uv_islands(me):
        area = sum(me.polygons[f].area for f in faces)
        if area < .00085:
            ids = [i for f in faces for i in me.polygons[f].loop_indices]
            uv[ids] = uv[ids]*.76 + uv[ids].mean(axis=0)*.24
    me.uv_layers.active.data.foreach_set('uv',flat)
    me.update()
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.select_all(action='SELECT')
# Blender adds this distance to each of the two opposing island boundaries.
bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=4.05/4096, shape_method='CONVEX')
bpy.ops.object.mode_set(mode='OBJECT')
for ob in scene.objects:
    me = ob.data
    uv = np.empty(len(me.loops)*2,'f')
    me.uv_layers.active.data.foreach_get('uv',uv)
    tri = np.empty(len(me.loop_triangles)*3,np.int32)
    me.loop_triangles.foreach_get('loops',tri)
    a,b,c = uv.reshape(-1,2)[tri.reshape(-1,3)].transpose(1,0,2)
    d,e = b-a,c-a
    area = .5*abs(d[:,0]*e[:,1]-d[:,1]*e[:,0]).sum()
    density = 4096*np.sqrt(area/sum(p.area for p in me.polygons))
    print(ob.name,'px/m',density,'UV fill',area,flush=True)
    triangle_area = .5*abs(d[:,0]*e[:,1]-d[:,1]*e[:,0])
    poly_area = np.bincount([t.polygon_index for t in me.loop_triangles],weights=triangle_area)
    densities = []
    for faces in mesh_linked_uv_islands(me):
        area = sum(me.polygons[f].area for f in faces)
        if area >= .00085:
            densities.append(4096*np.sqrt(poly_area[faces].sum()/area))
    print('Hero islands',len(densities),'minimum px/m',min(densities),flush=True)
    assert min(densities) >= 2048
    bm = bmesh.new()
    bm.from_mesh(me)
    curve = me.attributes.new('Bend','FLOAT','POINT')
    # Inward ray distance through the local section, capped at 60 mm.
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromBMesh(bm)
    thickness = me.attributes.new('Section','FLOAT','POINT')
    curve = me.attributes['Bend']
    for v in bm.verts:
        dist = bvh.ray_cast(v.co-v.normal*.00002,-v.normal,.06)[3]
        thickness.data[v.index].value = (dist if dist is not None else .06)/.06
        curve.data[v.index].value = .5+max(-.5,min(.5,sum(e.calc_face_angle_signed(0) for e in v.link_edges)*.55))
    bm.free()
bpy.ops.wm.save_as_mainfile(filepath=str(D/'uv.blend'))
target = bpy.data.images.new('Contact and edge bake',4096,4096,float_buffer=True)
target.colorspace_settings.name = 'Non-Color'
mats = sorted({m for o in scene.objects for m in o.data.materials},key=lambda m:m.name)
for i,m in enumerate(mats):
    m.use_nodes = True
    nodes,link = m.node_tree.nodes,m.node_tree.links.new
    nodes.clear()
    ao = nodes.new('ShaderNodeAmbientOcclusion')
    ao.samples = 12
    ao.inputs['Distance'].default_value = .047
    bend = nodes.new('ShaderNodeAttribute')
    bend.attribute_name = 'Bend'
    combine = nodes.new('ShaderNodeCombineXYZ')
    link(ao.outputs['AO'],combine.inputs[0])
    link(bend.outputs['Fac'],combine.inputs[1])
    depth = nodes.new('ShaderNodeAttribute')
    depth.attribute_name = 'Section'
    pack = nodes.new('ShaderNodeMath')
    pack.operation = 'MULTIPLY_ADD'
    link(depth.outputs['Fac'],pack.inputs[0])
    pack.inputs[1].default_value = .08
    pack.inputs[2].default_value = (i+1)/5
    link(pack.outputs[0],combine.inputs[2])
    em = nodes.new('ShaderNodeEmission')
    link(combine.outputs[0],em.inputs[0])
    link(em.outputs[0],nodes.new('ShaderNodeOutputMaterial').inputs[0])
    dest = nodes.new('ShaderNodeTexImage')
    dest.image = target
    nodes.active = dest
scene.render.engine = 'CYCLES'
scene.cycles.samples = 2
scene.cycles.device = 'CPU'
bpy.ops.object.bake(type='EMIT',margin=4,margin_type='EXTEND',use_clear=True)
pixels = np.empty(4096*4096*4,'f')
target.pixels.foreach_get(pixels)
ao,curve,ids,_ = pixels.reshape(4096,4096,4)[::-1].transpose(2,0,1)
assert ao.max()>.85 and np.min(ao[ids>.1])<.7
np.savez(D/'surface.npz',ao=ao,curve=curve,ids=ids)
# Separate material zones with nearest ID, including the extended padding.
index = np.rint(ids*5).astype(int)
assert set(np.unique(index)) == set(range(5))
palette = np.array([[.016,.018,.02,.47,.15]]+
                   [[*m.diffuse_color[:3],m.roughness,m.metallic] for m in mats],dtype='f')
def save(name,data):
    Image.fromarray(np.clip(data*255+.5,0,255).astype('uint8')).save(D/(name+'.png'))
save('curvature',curve)
save('thickness',(ids-index*.2)/.08)
metal = palette[index,4]>.7
# R = clearcoat, G = coat roughness, B = anisotropy strength.
save('finish',np.stack((np.where(metal,0,.12),np.where(metal,.5,.32),np.where(metal,.42,0)),axis=2))
albedo = 1.055*palette[index,:3]**(1/2.4)-.055
save('albedo',albedo)
rng = np.random.default_rng(400)
grain = rng.standard_normal(ao.shape,dtype='f')
brush = sum(np.roll(grain,i,1) for i in range(11))/3.317
height = np.where(metal,brush*.024,grain*.041)
dv,du = np.gradient(height)
norm = np.stack((-du,dv,np.ones_like(du)),axis=2)
norm /= np.linalg.norm(norm,axis=2,keepdims=True)
save('normal',norm*.5+.5)
rough = palette[index,3]+height*.26-(curve-.5)*.012+.009*(1-ao)
rough = np.where(metal,rough,np.clip(rough,.42,.55))
save('orm',np.stack((np.where(index,.32+.68*ao,1),rough,palette[index,4]),axis=2))
