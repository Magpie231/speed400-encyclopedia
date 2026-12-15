"""Stage 6. Reconstruct the audited Draco buffers and render with decoded KTX2 maps."""
from pathlib import Path
import sys
import os
import bpy
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'pipeline'))
from assembly import FRONT,front_fitment,CHASSIS, ENGINE, DIST, fitment, read_glb
module = os.getenv('ACTIVE_MODULE',CHASSIS)
import running_gear as rg
import bodywork as bw
assert module in (CHASSIS,ENGINE,FRONT,rg.MODULE,bw.MODULE)
wheels=module==rg.MODULE
body=module==bw.MODULE
assembled=wheels or body
front=module==FRONT
powertrain = module == ENGINE
D = DIST/module if module!=CHASSIS else DIST
asset = ROOT/'public/assets'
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
if assembled:
    # Keep the EXR available to reflections while hiding its luminous strips
    # from the low camera. Match the distant end of the cyclorama.
    rays=world.nodes.new('ShaderNodeLightPath')
    mix=world.nodes.new('ShaderNodeMixRGB')
    world.links.new(rays.outputs['Is Camera Ray'],mix.inputs[0])
    world.links.new(env.outputs[0],mix.inputs[1])
    mix.inputs[2].default_value=(.0144,.0176,.0264,1)
    world.links.new(mix.outputs[0],world.nodes['Background'].inputs[0])
camera = bpy.data.objects.new('Inspection camera',bpy.data.cameras.new('Optics'))
scene.collection.objects.link(camera)
scene.camera = camera
camera.data.clip_start = .005

def material(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    graph = mat.node_tree
    return mat,graph.nodes.new,graph.links.new,graph.nodes['Principled BSDF']

def decoded(label,work):
    pbr,new,link,bs = material('Decoded '+label)
    textures = {}
    for name in ('albedo','normal','orm','finish'):
        tex = new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(str(work/(name+'-decoded.png')))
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
    link(coat.outputs[1],bs.inputs['Coat Roughness'])
    link(coat.outputs[2],next(s for s in bs.inputs if s.name.startswith('Anisotropic')))
    if label==bw.MODULE:
        link(coat.outputs[0],bs.inputs['Coat Weight'])
        bs.inputs['Coat IOR'].default_value=1.5
        tangent=new('ShaderNodeTangent')
        tangent.direction_type='UV_MAP'
        link(tangent.outputs[0],bs.inputs['Tangent'])
    elif work!=DIST:
        tangent=new('ShaderNodeTangent')
        tangent.direction_type='UV_MAP'
        link(tangent.outputs[0],bs.inputs['Tangent'])
        for output,factor in [('Coat Weight',.12),('Thin Film Thickness',870)]:
            mul=new('ShaderNodeMath')
            mul.operation='MULTIPLY'
            link(coat.outputs[0],mul.inputs[0])
            mul.inputs[1].default_value=factor
            link(mul.outputs[0],bs.inputs[output])
        bs.inputs['Thin Film IOR'].default_value=1.4
    else:
        link(coat.outputs[0],bs.inputs['Coat Weight'])
    return pbr,textures


pbr,textures=decoded(module,D)
parts=read_glb(module,pbr)
frame=[]
def reference(label,work,images=None):
    for name in ('albedo','normal','orm','finish'):
        data=Image.frombytes('RGBA',(4096,4096),(work/(name+'.rgba')).read_bytes())
        data.convert('RGB').save(work/(name+'-decoded.png'),compress_level=1)
    mat,maps=decoded(label,work)
    if images is not None: images.update(maps)
    refs=read_glb(label,mat)
    for ob in refs: ob.hide_select=True
    return refs

if front or powertrain or assembled:
    frame=reference(CHASSIS,DIST)
if powertrain:
    fitment(frame,parts)
if front or assembled:
    frame+=reference(ENGINE,DIST/ENGINE)
    if assembled:
        import wheel_fit
        optics={}
        frame+=reference(FRONT,DIST/FRONT,optics)
        if body:
            import body_fit
            frame+=reference(bw.WHEELS,DIST/bw.WHEELS)
            assert sum(o.name.startswith('PART_') for o in frame+parts)==33
            body_fit.verify(frame,parts)
        else:
            wheel_fit.verify(frame,parts)
            wheel_fit.sweep(D)
            wheel_fit.brake_clearance()
    else:
        front_fitment(frame,parts)
        optics=textures
    scene.cycles.max_bounces=7
    scene.cycles.transmission_bounces=5
    for ob in (frame if assembled else parts):
        if ob.name not in ('Lens','GaugeGlass','DRL','LCD'): continue
        m,new,link,bs=material(ob.name)
        ob.data.materials[0]=m
        if ob.name in ('Lens','GaugeGlass'):
            lamp=ob.name=='Lens'
            bs.inputs['Base Color'].default_value=(1,1,1,1)
            bs.inputs['Transmission Weight'].default_value=.99
            bs.inputs['Roughness'].default_value=.045 if lamp else .083
            bs.inputs['IOR'].default_value=1.52 if lamp else 1.38
            ob.visible_shadow=False
        else:
            tex=new('ShaderNodeTexImage')
            tex.image=optics['albedo'].image
            link(tex.outputs[0],bs.inputs['Base Color'])
            bs.inputs['Roughness'].default_value=.36
            if ob.name=='DRL':
                bs.inputs['Emission Color'].default_value=(.76,.91,1,1)
                bs.inputs['Emission Strength'].default_value=4.8
            else:
                link(tex.outputs[0],bs.inputs['Emission Color'])
                bs.inputs['Emission Strength'].default_value=.85
if body:
    for name in bw.CHILDREN:
        ob=bpy.data.objects[name]
        m,new,link,bs=material(name)
        ob.data.materials[0]=m
        if name=='TailLens':
            bs.inputs['Transmission Weight'].default_value=.96
            bs.inputs['Base Color'].default_value=(.78,.028,.041,1)
            bs.inputs['IOR'].default_value=1.52
            bs.inputs['Roughness'].default_value=.075
            ob.visible_shadow=False
        else:
            bs.inputs['Base Color'].default_value=(.52,.019,.025,1)
            bs.inputs['Emission Color'].default_value=(1,.016,.009,1)
            bs.inputs['Emission Strength'].default_value=6.4
            bs.inputs['Roughness'].default_value=.24
beauty={ob:ob.data.materials[0] for ob in frame+parts}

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
ground.location.z = -.0003 if assembled else .155 if powertrain or front else .255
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
if body:
    # Two overhead flags with a narrow longitudinal opening shape the
    # reflected softboxes without changing illumination on the paint.
    m,new,link,bs=material('Overhead negative fill')
    emission=new('ShaderNodeEmission')
    emission.inputs[0].default_value=(.14,.148,.167,1)
    link(emission.outputs[0],m.node_tree.nodes['Material Output'].inputs[0])
    for sign in (-1,1):
        bpy.ops.mesh.primitive_plane_add(size=1,location=(.39*sign,-.18,1.65))
        card=bpy.context.object
        card.scale=(.70,1.56,1)
        card.visible_camera=card.visible_diffuse=card.visible_shadow=card.visible_transmission=False
        card.data.materials.append(m)
if front:
    # A dark photographer's flag opposite the instrument camera controls the
    # reflected softbox while leaving the key light and lens transmission intact.
    bpy.ops.mesh.primitive_plane_add(size=.72)
    flag=bpy.context.object
    flag.name='Instrument reflection flag'
    flag.visible_camera=flag.visible_shadow=flag.visible_diffuse=flag.visible_transmission=False
    card,new,link,bs=material('Black velvet')
    bs.inputs['Base Color'].default_value=(.006,.007,.009,1)
    bs.inputs['Roughness'].default_value=.97
    flag.data.materials.append(card)
preview = bool(os.getenv('PREVIEW'))
# Supersample each 1248 x 936 tile at twice its linear resolution for 03 through 05.
W,H=(800,600) if preview else ((2496,1872) if front or assembled else (3840,2880))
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
    if assembled:
        if i==4: wire.inputs[0].default_value=.72
        if not preview and i in (0,1,3): scene.cycles.samples=48 if i==3 else 32
    if front:
        scene.cycles.sample_clamp_direct=0
        scene.cycles.sample_clamp_indirect=0
        if not preview and i in (0,1): scene.cycles.samples=32
        if i==4: wire.inputs[0].default_value=.93
        flag.hide_render=i!=3
        if i==3:
            direction=(Vector(focus)-Vector(eye)).normalized().reflect(Vector((0,.62,(1-.62**2)**.5)))
            flag.location=Vector(focus)+direction*.42
            flag.rotation_euler=direction.to_track_quat('Z','Y').to_euler()
            scene.view_settings.exposure=-.38
            scene.cycles.sample_clamp_direct=3
            scene.cycles.sample_clamp_indirect=2
            if not preview: scene.cycles.samples=48
    for o in parts:
        o.data.materials[0]=beauty[o] if mat==pbr else mat
    for o in frame:
        o.hide_render=i in (4,5)
        o.data.materials[0]=overlay if i==2 else beauty[o]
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
ppm=663/1.377
if body:
    render(0,(-3.29,-2.02,1.42),(0,.015,.57))
    render(1,(2.85,2.56,1.63),(0,.08,.57))
    side=(0,(756.5-715)/ppm,(765-493)/ppm)
    render(2,(-3,*side[1:]),side,overlay,ortho=1264/ppm)
    render(3,(-1.13,-.131,1.183),(-.126,-.094,.835),lens=65)
    render(4,(2.47,-2.35,2.19),(0,.085,.74),clay)
    render(5,(-3.52,1.09,1.73),(0,.105,.70),diagnostic)
elif wheels:
    render(0,(2.93,-2.42,1.36),(0,0,.565))
    render(1,(-2.89,2.38,1.51),(0,0,.55))
    # Centre the entire right panel, including its dimension lines.
    side=(0,(756.5-715)/ppm,(765-493)/ppm)
    render(2,(-3,*side[1:]),side,overlay,ortho=1264/ppm)
    render(3,(.534,-.536,.398),(.084,-.593,.35),lens=69)
    render(4,(3.37,-1.40,1.29),(0,0,.40),clay)
    render(5,(-3.48,1.31,1.23),(0,0,.40),diagnostic)
elif front:
    render(0,(-1.99,-2.48,1.44),(0,.025,.675))
    render(1,(1.67,2.75,1.63),(0,.028,.655))
    render(2,(-3,.035,.684),(0,.035,.684),overlay,ortho=780/ppm)
    render(3,(-.008,-.195,1.238),(-.018,-.482,.994),lens=70)
    render(4,(1.46,-2.68,1.39),(0,-.413,.728),clay)
    render(5,(-2.03,-1.96,1.24),(0,-.438,.722),diagnostic)
elif powertrain:
    render(0,(-1.94,-1.32,1.28),(-.024,.174,.518))
    render(1,(1.80,1.86,1.20),(0,.171,.51))
    render(2,(-3,.085,.54),(0,.085,.54),overlay,ortho=720/ppm)
    render(3,(-.965,-.22,.753),(-.081,-.104,.47),lens=55)
    render(4,(2.17,-.90,1.24),(0,.108,.443),clay)
    render(5,(-2.52,-.56,.95),(-.09,.201,.431),diagnostic)
else:
    render(0,(1.82,-1.49,1.40),(0,.168,.58))
    render(1,(-1.78,1.94,1.36),(0,.185,.575))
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
draw.text((423,41),'05    /    BODYWORK  +  ERGONOMICS' if body else '04    /    WHEELS  +  BRAKES  +  REAR SUSPENSION' if assembled else '03    /    FRONT END  +  STEERING' if front else '02    /    TR400  +  EXHAUST' if powertrain else '01    /    CHASSIS  +  FRAME',font=font(33),fill='#aec0cc')
draw.text((3790,46),'13 L   TANK     /     790 mm   SEAT     /     33   ASSEMBLIES' if body else '17 IN   ALLOY     /     300 + 230 mm   DISCS     /     130 mm   TRAVEL' if assembled else '43 mm   USD     /     140 mm   STROKE     /     24.6°   RAKE' if front else '398.15 cc     /     DOHC SINGLE     /     7   ASSEMBLIES' if powertrain else '1 377 mm   WHEELBASE      /      24.6°   RAKE      /      3   ASSEMBLIES',
          fill='#9cc2d0',font=font(23,True),anchor='ra')
titles=['Front three-quarter','Rear three-quarter','Orthographic registration',
        'Carnival Red and heritage graphics' if body else 'ByBre radial caliper and rotor' if assembled else 'Key-on instrument cluster' if front else 'TR Series badge and machined fins' if powertrain else 'Pivot and mounting hardware','Clay and wireframe','Roughness and metallic']
for i,n in enumerate(names):
    x=32+(i%3)*1264
    y=120+(i//3)*1012
    im=Image.open(D/(n+'.png')).convert('RGBA')
    if i==5:
        im=Image.alpha_composite(Image.new('RGBA',im.size,'#232b34'),im)
    if i==2:
        # Right profile, wheel centres 425/1088 and ground line y=765.
        cy=493 if assembled else 765-(.684 if front else .54)*ppm
        cx=715 if assembled else 756.5-(.035 if front else .085)*ppm
        r=632 if assembled else 390 if front else 360
        bg=Image.open(ROOT/'refs/speed400_ortho_4view.png').convert('RGBA')
        bg=bg.transform(im.size,Image.Transform.EXTENT,(cx-r,cy-r*.75,cx+r,cy+r*.75),Image.Resampling.BICUBIC)
        im.putalpha(im.getchannel('A').point(lambda a:round(.35*a)))
        im=Image.alpha_composite(bg,im)
        if assembled:
            panel=Image.new('RGBA',im.size,'#212b35')
            margin=round(im.height*(1-694/948)/2)
            panel.paste(im.crop((0,margin,im.width,im.height-margin)),(0,margin))
            legend=ImageDraw.Draw(panel)
            for row,labels in enumerate([('05   /   FULL ASSEMBLY' if body else '04   /   AXLE REGISTRATION','01 + 02 + 03 + 04 + 05' if body else '01 + 02 + 03 + 04'),('REAR     Z −0.6885 m','FRONT     Z +0.6885 m')]):
                baseline=margin//2 if row==0 else im.height-margin//2
                for j,txt in enumerate(labels):
                    legend.text((int(im.width*(.967 if j else .033)),baseline),txt,
                        font=font(round(im.width*.022),True),fill='#9dd9eb',anchor='rm' if j else 'lm')
            im=panel
    sheet.paste(im.convert('RGB').resize((1248,936),Image.Resampling.LANCZOS),(x,y))
    draw.text((x+10,y+950),f'0{i+1}',font=font(28,True),fill='#7fcef0')
    draw.text((x+82,y+948),titles[i],font=font(30,True),fill='#ecf1f5')
    if i in (2,5):
        draw.text((x+1230,y+952),'35%   /   RIGHT' if i==2 else 'CYAN   R    /    WARM   M',
                  font=font(24),fill='#a6b8c7',anchor='ra')
sheet.save(D/'preview.png' if preview else ROOT/'qa'/(module+'_contact_sheet.png'))
sheet.resize((1600,900),Image.Resampling.LANCZOS).save(D/'overview.png')
