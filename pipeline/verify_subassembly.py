"""Stage 6. Reconstruct the audited Draco buffers and render with decoded KTX2 maps."""
from pathlib import Path
import json
import os
import struct
import bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
D = ROOT/'pipeline/dist'
asset = ROOT/'public/assets'
glb = (asset/'models/01_chassis_frame.glb').read_bytes()
g = json.loads(glb[20:20+struct.unpack_from('<I',glb,12)[0]])
assert not json.loads((D/'validation.json').read_text())['issues']['numErrors']
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.max_bounces = 4
scene.cycles.diffuse_bounces = 2
scene.cycles.glossy_bounces = 3
scene.cycles.use_denoising = True
scene.render.image_settings.file_format = 'PNG'
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.view_settings.exposure = .65
scene.world = bpy.data.worlds.new('Studio')
scene.world.use_nodes = True
world = scene.world.node_tree
env = world.nodes.new('ShaderNodeTexEnvironment')
env.image = bpy.data.images.load(str(asset/'hdri/studio_showroom_4k.exr'))
world.links.new(env.outputs[0],world.nodes['Background'].inputs[0])
world.nodes['Background'].inputs[1].default_value = 1.25
camera = bpy.data.objects.new('Inspection camera',bpy.data.cameras.new('Optics'))
scene.collection.objects.link(camera)
scene.camera = camera
camera.data.clip_start = .005

def material(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    graph = mat.node_tree
    return mat,graph.nodes.new,graph.links.new,graph.nodes['Principled BSDF']

pbr,new,link,bs = material('Decoded chassis')
textures = {}
for name in ('albedo','normal','orm','finish'):
    tex = new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(str(D/(name+'-decoded.png')))
    if name!='albedo':
        tex.image.colorspace_settings.name='Non-Color'
    textures[name] = tex
orm = new('ShaderNodeSeparateColor')
link(textures['orm'].outputs[0],orm.inputs[0])
mix = new('ShaderNodeMixRGB')
mix.blend_type='MULTIPLY'
mix.inputs[0].default_value=.7
link(textures['albedo'].outputs[0],mix.inputs[1])
link(orm.outputs[0],mix.inputs[2])
link(mix.outputs[0],bs.inputs['Base Color'])
link(orm.outputs[1],bs.inputs['Roughness'])
link(orm.outputs[2],bs.inputs['Metallic'])
nm = new('ShaderNodeNormalMap')
link(textures['normal'].outputs[0],nm.inputs['Color'])
link(nm.outputs[0],bs.inputs['Normal'])
coat = new('ShaderNodeSeparateColor')
link(textures['finish'].outputs[0],coat.inputs[0])
for i,k in enumerate(['Coat Weight','Coat Roughness',next(s.name for s in bs.inputs if s.name.startswith('Anisotropic'))]):
    link(coat.outputs[i],bs.inputs[k])

parts=[]
for node in g['nodes']:
    name=node['name']
    def load(key,n,dtype='<f4'):
        return np.fromfile(D/(name+'.'+key),dtype).reshape(-1,n)
    def blender(a):
        return (a[:,[0,2,1]]*[1,-1,1]).astype('f')
    pos = blender(load('POSITION',3))
    faces = load('indices',3,'<u4')
    me = bpy.data.meshes.new(name)
    me.from_pydata(pos.tolist(),[],faces.tolist())
    me.update()
    me.polygons.foreach_set('use_smooth',np.ones(len(faces),bool))
    me.normals_split_custom_set_from_vertices(blender(load('NORMAL',3)).tolist())
    uv = load('TEXCOORD_0',2)
    uv[:,1]=1-uv[:,1]
    me.uv_layers.new().data.foreach_set('uv',uv[faces.ravel()].ravel())
    ob = bpy.data.objects.new(name,me)
    scene.collection.objects.link(ob)
    ob.location=blender(np.array([node['translation']]))[0]
    me.materials.append(pbr)
    parts.append(ob)

floor,new,link,bs = material('Graphite sweep')
bs.inputs['Base Color'].default_value=(.036,.042,.052,1)
bs.inputs['Roughness'].default_value=.58
bs.inputs['Metallic'].default_value=.11
# Feather the floor into negative fill outside the softbox pool.
coords=new('ShaderNodeTexCoord')
length=new('ShaderNodeVectorMath')
length.operation='LENGTH'
link(coords.outputs['Object'],length.inputs[0])
fade=new('ShaderNodeMapRange')
fade.inputs[1].default_value=.28
fade.inputs[2].default_value=3.1
fade.inputs[3].default_value=.78
fade.inputs[4].default_value=1.
link(length.outputs['Value'],fade.inputs[0])
mix=new('ShaderNodeMixShader')
link(fade.outputs[0],mix.inputs[0])
link(bs.outputs[0],mix.inputs[1])
dim=new('ShaderNodeEmission')
ramp = new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color=(.09,.105,.132,1)
ramp.color_ramp.elements[0].position=.78
ramp.color_ramp.elements[1].color=(.018,.022,.033,1)
link(fade.outputs[0],ramp.inputs[0])
contact=new('ShaderNodeAmbientOcclusion')
contact.inputs['Distance'].default_value=.56
contact.samples=4
link(ramp.outputs[0],contact.inputs['Color'])
link(contact.outputs['Color'],dim.inputs[0])
link(dim.outputs[0],mix.inputs[2])
link(mix.outputs[0],floor.node_tree.nodes['Material Output'].inputs[0])
bpy.ops.mesh.primitive_plane_add(size=80)
ground=bpy.context.object
ground.name=ground.data.name='Studio cyclorama'
ground.data.materials.append(floor)
# Temporary studio plinth beneath the isolated frame.
ground.location.z = .255
clay,new,link,bs = material('Wire on porcelain')
wire = new('ShaderNodeWireframe')
wire.use_pixel_size = True
wire.inputs[0].default_value=1.28
mix = new('ShaderNodeMixRGB')
mix.inputs[1].default_value=(.47,.54,.61,1)
mix.inputs[2].default_value=(.016,.023,.032,1)
link(wire.outputs[0],mix.inputs[0])
link(mix.outputs[0],bs.inputs[0])
diagnostic,new,link,bs = material('Roughness and metallic')
tex = new('ShaderNodeTexImage')
tex.image = textures['orm'].image
split = new('ShaderNodeSeparateColor')
link(tex.outputs[0],split.inputs[0])
# Complementary swatches. Roughness drives cyan and metallic drives amber.
combine = new('ShaderNodeCombineColor')
for i,j in enumerate([2,1,1]):
    link(split.outputs[j],combine.inputs[i])
emit=new('ShaderNodeEmission')
link(combine.outputs[0],emit.inputs[0])
link(emit.outputs[0],diagnostic.node_tree.nodes['Material Output'].inputs['Surface'])
overlay,new,link,bs=material('Alignment')
emit=new('ShaderNodeEmission')
emit.inputs['Color'].default_value=(.01,.59,.94,1)
link(emit.outputs[0],overlay.node_tree.nodes['Material Output'].inputs[0])
preview = bool(os.getenv('PREVIEW'))
W,H=(800,600) if preview else (3840,2880)
names=['front','rear','overlay','macro','wire','channels']
def render(i,eye,focus,mat=pbr,lens=64,ortho=None):
    scene.render.resolution_x=W
    scene.render.resolution_y=H
    scene.render.film_transparent=i==2
    scene.cycles.samples=(12 if preview else 24) if i not in (2,5) else 4
    scene.cycles.use_denoising=i not in (2,4,5)
    scene.view_settings.view_transform='Standard' if i in (2,5) else 'AgX'
    scene.view_settings.look='None' if i in (2,5) else 'AgX - Medium High Contrast'
    scene.view_settings.exposure=0 if i in (2,5) else .42
    for o in parts:
        o.data.materials[0]=mat
    ground.hide_render=i in (2,5)
    if i==5: scene.render.film_transparent=True
    camera.location=eye
    camera.rotation_euler=(Vector(focus)-Vector(eye)).to_track_quat('-Z','Y').to_euler()
    camera.data.type='ORTHO' if ortho else 'PERSP'
    camera.data.lens=lens
    if ortho:
        camera.data.ortho_scale=ortho
    scene.render.filepath=str(D/(names[i]+'.png'))
    if not preview or names[i] in os.getenv('PASSES',','.join(names)).split(','):
        bpy.ops.render.render(write_still=True)

# Blender -Y is the motorcycle's forward direction.
render(0,(1.82,-1.49,1.40),(0,.168,.58))
render(1,(-1.78,1.94,1.36),(0,.185,.575))
ppm=663/1.377
render(2,(-3,.085,.54),(0,.085,.54),overlay,ortho=720/ppm)
render(3,(.55,.38,.57),(.106,.218,.449),lens=65)
render(4,(-2.24,-.93,1.27),(0,.175,.58),clay)
render(5,(2.3,.965,1.18),(0,.177,.565),diagnostic)
if not all((D/(n+'.png')).exists() for n in names):
    raise SystemExit
sheet=Image.new('RGB',(3840,2160),'#10151a')
draw=ImageDraw.Draw(sheet)
def font(size,bold=False):
    return ImageFont.truetype('DejaVuSans'+('-Bold' if bold else '')+'.ttf',size)
draw.text((48,30),'SPEED 400',font=font(50,True),fill='#f0f4f8')
draw.text((423,41),'01    /    CHASSIS  +  FRAME',font=font(33),fill='#aec0cc')
draw.text((3790,46),'1 377 mm   WHEELBASE      /      24.6°   RAKE      /      3   ASSEMBLIES',
          fill='#9cc2d0',font=font(23,True),anchor='ra')
titles=['Front three-quarter','Rear three-quarter','Orthographic registration',
        'Pivot and mounting hardware','Clay and wireframe','Roughness and metallic']
for i,n in enumerate(names):
    x=32+(i%3)*1264
    y=120+(i//3)*1012
    im=Image.open(D/(n+'.png')).convert('RGBA')
    if i==5:
        im=Image.alpha_composite(Image.new('RGBA',im.size,'#232b34'),im)
    if i==2:
        # Right profile, wheel centres 425/1088 and ground line y=765.
        cy=765-.54*ppm
        bg=Image.open(ROOT/'refs/speed400_ortho_4view.png').convert('RGBA')
        bg=bg.transform(im.size,Image.Transform.EXTENT,(396.5-.085*ppm,cy-270,1116.5-.085*ppm,cy+270),Image.Resampling.BICUBIC)
        im.putalpha(im.getchannel('A').point(lambda a:round(.35*a)))
        im=Image.alpha_composite(bg,im)
    sheet.paste(im.convert('RGB').resize((1248,936),Image.Resampling.LANCZOS),(x,y))
    draw.text((x+10,y+950),f'0{i+1}',font=font(28,True),fill='#7fcef0')
    draw.text((x+82,y+948),titles[i],font=font(30,True),fill='#ecf1f5')
    if i in (2,5):
        draw.text((x+1230,y+952),'35%   /   RIGHT' if i==2 else 'CYAN   R    /    WARM   M',
                  font=font(24),fill='#a6b8c7',anchor='ra')
sheet.save(D/'preview.png' if preview else ROOT/'qa/01_chassis_frame_contact_sheet.png')
sheet.resize((1600,900),Image.Resampling.LANCZOS).save(D/'overview.png')
