"""Stage 1. All design coordinates are (forward, height, lateral) in mm."""
from math import sin, cos, pi, radians, tan
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
D = ROOT/'pipeline/dist'
D.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1
front, rear = 688.5, -688.5
fy, ry = 215.9+110*.70, 215.9+150*.60
seat, length, height = 790, 2056, 1080
assert front-rear == 1377 and max(front+fy, -rear+ry) <= length/2
assert 1075 <= height <= 1084
rake = radians(24.6)
# Axis intersects ground 102 mm ahead of front wheel contact.
def head(h):
    return (front+102-h*tan(rake), h, 0)

main, tail, arm = 'PART_FRAME_PERIMETER_MAIN','PART_FRAME_SUBFRAME_REAR','PART_CHASSIS_SWINGARM_ALU'
groups = {k: [] for k in (main, tail, arm)}
finishes = {}
for key, color, metallic, rough in [('Satin enamel','1D1F22',.15,.433),
                                    ('Graphite casting','242629',.15,.51),
                                    ('Turned alloy','D4D7DC',.95,.235),
                                    ('Oxide steel','3C4148',.84,.31)]:
    m = bpy.data.materials.new(key)
    m.diffuse_color = [((int(color[i:i+2],16)/255+.055)/1.055)**2.4 for i in (0,2,4)]+[1]
    m.metallic, m.roughness = metallic, rough
    finishes[len(finishes)] = m

def xyz(p):
    f,h,x = p
    return Vector((x,-f,h))*.001

cache = {}
def geometry(label, verts, faces, mat, bevel, cachekey=None, translate=(0,0,0)):
    # Linked duplicates until final assembly to keep mounting hardware identical.
    if cachekey and cachekey in cache:
        mesh = cache[cachekey]
    else:
        mesh = bpy.data.meshes.new(label)
        mesh.from_pydata(verts, [], faces)
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(finishes[mat])
    ob = bpy.data.objects.new(label, mesh)
    scene.collection.objects.link(ob)
    ob.location = translate
    groups[part].append(ob)
    if cachekey and cachekey in cache:
        return
    for p in mesh.polygons:
        p.use_smooth = True
    if label == 'Arched casting':
        crease = mesh.attributes.new('crease_edge','FLOAT','EDGE')
        for e in mesh.edges:
            i,j = [v//28 for v in e.vertices]
            if i == j and i in (0,7):
                crease.data[e.index].value = .78
        sub = ob.modifiers.new('Cast section refinement','SUBSURF')
        sub.subdivision_type = 'CATMULL_CLARK'
        sub.levels = 2
    if bevel:
        mod = ob.modifiers.new('Rolled edges','BEVEL')
        mod.width = bevel*.001
        mod.segments = 4
        mod.limit_method = 'ANGLE'
        mod.angle_limit = radians(32)
        mod.harden_normals = True
        mod.use_clamp_overlap = True
    wn = ob.modifiers.new('Face weighted highlights','WEIGHTED_NORMAL')
    wn.keep_sharp = True
    wn.weight = 30
    bpy.context.view_layer.update()
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    ob.data = bpy.data.meshes.new_from_object(ev)
    ob.modifiers.clear()
    if cachekey:
        cache[cachekey] = ob.data

def shell(label, rings, mat, bevel, loop=False, key=None, loc=(0,0,0)):
    n, k = len(rings[0]), len(rings)
    faces = []
    for i in range(k if loop else k-1):
        a,b = i*n, ((i+1)%k)*n
        for j in range(n):
            t = (j+1)%n
            faces.append((a+j,a+t,b+t,b+j))
    if not loop:
        faces += [tuple(reversed(range(n))),tuple(range(n*(k-1),n*k))]
    geometry(label, sum(rings,[]), faces, mat, bevel,key,loc)

def basis(axis):
    u = axis.cross(Vector((0,0,1)) if abs(axis.z)<.9 else Vector((1,0,0))).normalized()
    return u, axis.cross(u)

def lathe(label,center,axis,profile,mat=0,bev=.65,hole=True,n=48):
    # Each radial section may optionally be the wall of an internal hex drive.
    w = xyz(axis).normalized()
    u,v = basis(w)
    rings = []
    for z,r,*hexagon in profile:
        ring = []
        for j in range(n):
            a = j*2*pi/n
            radius = r/cos((a%(pi/3))-pi/6) if hexagon else r
            ring.append((w*z+(u*cos(a)+v*sin(a))*radius)*.001)
        rings.append(ring)
    shell(label,rings,mat,bev,hole,(tuple(axis),tuple(profile),mat,bev,hole,n),xyz(center))

def boss(center,r,bore,width,mat=0,bev=1.25,axis=(0,0,1)):
    a = width/2
    lathe('Bushed eye',center,axis,[(-a,bore),(-a,r),(a,r),(a,bore)],mat,bev)

def bolt(f,h,x,s,size=1):
    def prof(name,p,m,b,hole=False):
        lathe(name,(f,h,s*x),(0,0,s),[(a*size,b0*size,*c) for a,b0,*c in p],m,b*size,hole,36)
    prof('Hardened seat',[(-.8,6),(-.8,12),(1.7,12),(1.7,6)],3,.42,True)
    prof('Socket head',[(1.5,9),(7.25,9),(8,8.3),(8,4,1),(3.2,4,1)],2,.32)

def path(label,points,r,mat=0,steps=6,n=32):
    pts = list(map(xyz,points))
    smooth = [pts[0]]
    for a,b,c in zip(pts,pts[1:],pts[2:]):
        p,q = b.lerp(a,.31), b.lerp(c,.31)
        for j in range(steps+1):
            t = j/steps
            smooth.append(p*(1-t)**2+b*(2*t*(1-t))+q*t*t)
    smooth.append(pts[-1])
    rings = []
    for i,p in enumerate(smooth):
        w = (smooth[min(i+1,len(smooth)-1)]-smooth[max(i-1,0)]).normalized()
        if i == 0:
            u,v = basis(w)
        else:
            u = prev.rotation_difference(w) @ u
            v = w.cross(u)
        prev = w
        rings.append([p+(u*cos(j*2*pi/n)+v*sin(j*2*pi/n))*(r*.001) for j in range(n)])
    shell(label,rings,mat,min(1.35,r*.17))

def plate(label,outline,x,thick,mat=0,bev=2):
    shell(label,[[xyz((f,h,x+d)) for f,h in outline] for d in (-thick/2,thick/2)],mat,bev)

def weld(center,direction,r):
    # Scalloped filler laid around a circumferential fillet.
    w = xyz(direction).normalized()
    u,v = basis(w)
    rings = []
    for j in range(120):
        a = j*2*pi/120
        radial = u*cos(a)+v*sin(a)
        bead = 1.8+.28*cos(30*a)
        rings.append([xyz(center)+.001*(radial*(r+bead*cos(i*pi/6))+
                      w*(bead*sin(i*pi/6)+.28*sin(30*a))) for i in range(12)])
    shell('Weld bead',rings,0,0,True)

part = main
axis = (-sin(rake),cos(rake),0)
lathe('Steering head',head(808),axis,[(-76,22),(-76,35),(-63,35),(-58,32),
    (59,32),(63,35),(76,35),(76,22)],0,1.35,True,64)
for d in (-1,1):
    lathe('Bearing race',head(808),axis,[(75*d,21),(75*d,30),(79*d,30),(79*d,21)],2,.7)
    lathe('Weld collar',head(808),axis,[(53*d,30),(53*d,33),(56*d,34),(59*d,33),(59*d,30)],0,.7)
path('Central backbone',[head(842),(259,806,0),(124,768,0),(-60,725,0),(-134,691,0)],23)
pivot = (-202,387)
for s in (-1,1):
    def rail(name,pts,r,mat=0):
        path(name,[(f,h,x*s) for f,h,x in pts],r,mat)
    rail('Perimeter spar',[(head(805)[0],805,14),(313,758,69),(182,727,103),
        (32,701,106),(-50,660,110),(-174,521,111),(-203,443,111)],18)
    rail('Headstock stay',[(head(767)[0],767,15),(349,710,56),(298,575,84),(258,433,92)],15)
    rail('Triangulation',[(208,731,99),(276,646,88),(305,594,80)],12)
    rail('Rear bridge support',[(-26,686,105),(-126,691,98),(-162,684,93)],14)
    plate('Pressed pivot cheek',[(-300,496),(-279,512),(-227,507),(-179,537),
        (-148,518),(-165,447),(-149,370),(-177,310),(-216,306),(-242,352),(-238,416)],s*111,28,0,5)
    plate('Web stiffener',[(-285,493),(-226,469),(-204,411),(-220,411),(-243,453)],127*s,9,0,2)
    plate('Engine lug',[(293,480),(266,413),(223,397),(206,416),(239,470)],s*92,21,0,3)
    for f,h,x,r,w in [(*pivot,115,38,42),(-281,490,109,21,24),(-142,687,94,20,20),
                      (227,422,94,18,28),(-194,332,115,18,32),(-188,514,111,17,34)]:
        boss((f,h,x*s),r,8,w)
        # The removable subframe owns the two outboard mounting screws.
        if (f,h) not in [(-281,490),(-142,687)]:
            bolt(f,h,x+w/2,s,1.36 if r>30 else 1)
    boss((*pivot,137*s),25,11,4,3,.75)
    bolt(77,711,120,s,.72)
    plate('Tank tab',[(48,708),(79,691),(100,722),(65,735)],105*s,30,0,2)
for f,h,x,r in [(-140,688,95,16),(-201,449,110,14),(-193,332,110,12),(250,445,92,12)]:
    path('Cross tube',[(f,h,-x),(f,h,x)],r)
for s in (-1,1):
    plate('Upper damper clevis',[(-149,701),(-133,671),(-191,628),(-213,651),(-196,682)],s*25,10)
    boss((-193,650,25*s),17,7,17)
    bolt(-193,650,33,s,.85)

    weld((-140,688,s*75),(0,0,1),16.4)
    weld((-201,449,s*94),(0,0,1),14.4)
    weld((250,445,s*80),(0,0,1),12.3)
weld(head(808+57*cos(rake)),axis,33.5)
weld(head(808-57*cos(rake)),axis,33.5)

part = tail
for s in (-1,1):
    rail('Seat rail',[(-142,687,96),(-281,683,116),(-423,681,132),(-521,713,130),
        (-622,763,114),(-751,792,86),(-780,792,59)],14)
    rail('Diagonal stay',[(-281,490,115),(-403,632,132),(-474,688,131),(-534,722,127)],15.5)
    plate('Seat gusset',[(-491,700),(-385,671),(-420,642),(-456,665)],s*130,12,0,3)
    for f,h,x in [(-281,490,128),(-142,687,112),(-617,757,115),(-730,786,91),(-419,673,135)]:
        thickness = 14 if f==-281 else 16 if f==-142 else 22
        boss((f,h,x*s),17,7,thickness,1)
        bolt(f,h,x+thickness/2,s,.94 if f in (-281,-142) else .88)
    rail('Latch support',[(-670,774,104),(-688,755,62),(-688,755,0)],8)
path('Tail return',[(-764,792,-78),(-789,792,-54),(-789,792,54),(-764,792,78)],14)
for f,h,x in [(-419,680,132),(-600,752,115)]:
    path('Seat bridge',[(f,h,-x),(f,h,x)],10)
plate('Latch saddle',[(-711,766),(-670,766),(-670,752),(-711,752)],0,96,0,3)

part = arm
boss((*pivot,0),31,13,192,1,2)
for s in (-1,1):
    # Variable depth, splayed hollow casting with a rounded rectangular section.
    rings = []
    for f,h,x,a,b in [(-202,387,74,18,25),(-250,388,85,23,39),(-310,381,109,24,44),
                       (-369,370,134,23,43),(-480,342,147,21,38),(-595,317,150,19,32),
                       (-650,307,150,18,28),(-709,305.9,150,18,26)]:
        ring = []
        for i,(dx,dy) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
            for j in range(7):
                t = (i+j/6)*pi/2
                ring.append(xyz((f,h+dy*(b-10)+10*sin(t),s*(x+dx*(a-10)+10*cos(t)))))
        rings.append(ring)
    shell('Arched casting',rings,1,3)
    rail('Cast lower rib',[(-282,350,111),(-368,334,148),(-475,311,158),(-629,287,159)],5,1)
    rail('Cast upper rib',[(-317,417,118),(-381,403,151),(-486,370,159),(-631,331,159)],4,1)
    plate('Axle guide',[(-724,285),(-716,279),(-639,279),(-616,302),(-638,331),(-716,331),(-724,324)],s*150,38,1,3)
    plate('Adjuster channel',[(-717,294),(-709,288),(-642,288),(-633,305),(-642,322),(-709,322),(-717,316)],s*170,4,3,1.5)
    plate('Sliding shoe',[(-713,294),(-708,290),(-662,290),(-656,306),(-662,321),(-708,321),(-713,317)],s*173,5,2,1.25)
    boss((rear,ry,s*177),15,8,5,3,.75)
    lathe('Axle flange nut',(rear,ry,179*s),(0,0,s),
          [(-.5,7),(-.5,13),(2,13),(2,10,1),(10,10,1),(10,7)],2,.58,True,36)
    lathe('Axle stub',(rear,ry,179*s),(0,0,s),[(0,6.8),(11,6.8),(11,4)],3,.35,False,36)
    for j in range(6):
        f = -655+j*3
        plate('Index mark',[(f,323),(f+1,323),(f+1,327),(f,327)],169*s,1,2,.2)
    for f,h,x in [(-485,383,148),(-567,364,149)]:
        plate('Hose saddle',[(f-11,h-19),(f+11,h-21),(f+9,h+6),(f-10,h+8)],s*x,14,1,2)
        bolt(f,h,x+7,s,.6)
    plate('Lower damper clevis',[(-308,396),(-267,395),(-268,438),(-296,455),(-311,448)],s*25,11,1)
    boss((-292,439,s*25),17,6,18,1)
    bolt(-292,439,34,s,.86)
plate('Cast yoke',[(-341,359),(-317,350),(-240,362),(-224,398),(-287,422),(-325,417)],0,222,1,7)

for name,objects in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.make_single_user(type='SELECTED_OBJECTS',object=True,obdata=True)
    bpy.ops.object.join()
    ob = bpy.context.object
    ob.name = ob.data.name = name
    bpy.ops.object.origin_set(type='ORIGIN_CENTER_OF_VOLUME')
    com = ob.location.copy()
    ob['massCenter'] = [com.x, com.z, -com.y]
    if name == arm:
        scene.cursor.location = xyz((*pivot,0))
        bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    assert tuple(ob.scale)==(1,1,1)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    assert all(e.is_manifold for e in bm.edges)
    bad = [e for e in bm.edges if abs(e.calc_face_angle()-pi/2)<radians(.5)]
    print(name,'pivot',ob.location,'right angles',len(bad),flush=True)
    assert not bad
    bm.free()
bpy.ops.wm.save_as_mainfile(filepath=str(D/'block.blend'))
