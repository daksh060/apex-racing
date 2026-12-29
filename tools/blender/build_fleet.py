"""Run in an isolated Blender 5 background process. -Y nose, Z up, metres."""
import bpy, bmesh, os, sys, json, math
from pathlib import Path
from math import sin, cos, pi, sqrt
from mathutils import Vector, Matrix

assert bpy.app.background, 'Run with blender -b --factory-startup -P tools/blender/build_fleet.py'
root = Path(__file__).resolve().parents[2]
destination = Path(os.environ.get('APEX_STAGE',root))
out = destination / 'public/assets/vehicles'
src = destination / 'assets/source'
for d in (out,src): d.mkdir(parents=True,exist_ok=True)
reference = Path(sys.argv[sys.argv.index('--')+1]) if '--' in sys.argv else Path(os.environ['TEMP'])/'opencode/aventador-reference/scene.gltf'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.scale_length = 1
report = {}

def mat(name,color,metal=.35,rough=.28,light=0):
    m=bpy.data.materials.new('MAT_'+name)
    m.use_nodes=True
    m.diffuse_color=(*color,1)
    p=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED').inputs
    p['Base Color'].default_value=(*color,1)
    p['Metallic'].default_value=metal
    p['Roughness'].default_value=rough
    p['Coat Weight'].default_value=.55 if rough<.3 else 0
    if light:
        p['Emission Color'].default_value=(*color,1)
        p['Emission Strength'].default_value=light
    return m

black=mat('Carbon',(.012,.017,.021),.4,.34)
glass=mat('Smoke',(.012,.034,.053),.48,.13)
rubber=mat('Rubber',(.016,.018,.02),0,.79)
metal=mat('Alloy',(.38,.39,.41),.86,.26)
stop=mat('Brake',(.94,.003,.008),.1,.18,2.4)
led=mat('LED',(.68,.86,1),.12,.16,3)
red=mat('Corsa',(.62,.014,.017))
blue=mat('Pacific',(.012,.15,.55))
gold=mat('Champagne',(.72,.53,.31),.6,.24)
orange=mat('Canyon',(.92,.15,.013))
white=mat('Porcelain',(.83,.88,.9))

def begin(name):
    global col, key
    key=name
    col=bpy.data.collections.new('COL_'+name)
    scene.collection.children.link(col)

def mesh(name,verts,faces,m,smooth=False,bevel=0):
    data=bpy.data.meshes.new(name)
    data.from_pydata(verts,[],faces)
    data.materials.append(m)
    bm=bmesh.new(); bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    assert all(e.is_manifold for e in bm.edges), name
    bm.to_mesh(data); bm.free(); data.update()
    obj=bpy.data.objects.new('SM_'+name,data); col.objects.link(obj)
    if smooth:
        for p in data.polygons: p.use_smooth=True
    if bevel:
        mod=obj.modifiers.new('Edge radius','BEVEL'); mod.width=bevel; mod.segments=3
        obj.modifiers.new('Face normals','WEIGHTED_NORMAL')
    return obj

def loft(name,rows,m,smooth=True,bevel=0):
    n=len(rows[0]); last=(len(rows)-1)*n
    faces=[tuple(range(n)),tuple(range(last,last+n))]
    for i in range(0,last,n):
        for j in range(n):
            a,b=i+j,i+(j+1)%n
            faces.append((a,b,b+n,a+n))
    return mesh(name,[v for row in rows for v in row],faces,m,smooth,bevel)

def box(name,centre,size,m,r=.012,angle=0):
    rot=Matrix.Rotation(angle,3,'X')
    return loft(name,[[Vector(centre)+rot@Vector((x*size[0]/2,y*size[1]/2,z*size[2]/2))
        for x,y in [(-1,-1),(1,-1),(1,1),(-1,1)]] for z in [-1,1]],m,False,r)

def tube(name,a,b,r,m,n=10):
    rot=(Vector(b)-Vector(a)).to_track_quat('Z','Y')
    return loft(name,[[Vector(c)+rot@Vector((r*cos(i*2*pi/n),r*sin(i*2*pi/n),0)) for i in range(n)] for c in (a,b)],m,False)

def batch(objects,name,origin=(0,0,0)):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects: o.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]
    bpy.ops.object.convert(target='MESH')
    if len(objects)>1: bpy.ops.object.join()
    o=bpy.context.object; o.name='SM_'+name+'_'+key
    o.data.transform(Matrix.Translation(-Vector(origin))); o.location=origin
    return o

def export(offset):
    bpy.ops.object.select_all(action='DESELECT')
    tris=0
    for o in col.objects:
        assert o.name.startswith('SM_') and o.data.materials and all(abs(s-1)<1e-4 for s in o.scale)
        assert all(math.isfinite(v) for vert in o.data.vertices for v in vert.co)
        tris+=len(o.data.loop_triangles); o.select_set(True)
    assert 0<tris<65000, (key,tris)
    if key not in ('helmet','v8'): assert sum(o.name.startswith('SM_Wheel_') for o in col.objects)==4
    path=out/(key+'.glb')
    bpy.ops.export_scene.gltf(filepath=str(path),use_selection=True,export_yup=True,export_animations=False,export_apply=True)
    assert path.read_bytes()[:4]==b'glTF'
    report[key]=dict(triangles=tris,bytes=path.stat().st_size,objects=len(col.objects))
    for o in col.objects: o.location+=Vector(offset)

begin('apex-v12')
bpy.ops.import_scene.gltf(filepath=str(reference))
imported=list(bpy.context.selected_objects)
parts=[o for o in imported if o.type=='MESH']
for o in parts:
    o.data.transform(Matrix.Scale(4.82/489.441,4)@o.matrix_world)
    o.parent=None; o.matrix_world=Matrix.Identity(4)
    for c in list(o.users_collection): c.objects.unlink(o)
    col.objects.link(o)
    name=o.name.split('_Lamb')[0]
    if name.startswith('Wheel'):
        # Blender's object bounds can still describe the pre-transform mesh.
        mid=Vector((min(v.co[i] for v in o.data.vertices)+max(v.co[i] for v in o.data.vertices))/2 for i in range(3))
        assert .7<abs(mid.x)<1.1 and .28<mid.z<.42
        o.data.transform(Matrix.Translation(-mid)); o.location=mid
    elif name=='Glass': o.data.materials[0]=glass
    o.name='SM_'+name
for o in imported:
    if o.type=='EMPTY': bpy.data.objects.remove(o,do_unlink=True)
export((-4.8,0,0))

def wheel(side,y,r,track,truck):
    before=set(col.objects); x=side*track/2; width=.175 if truck else .145
    rim=.57 if truck else .74
    profile=[(-1,rim),(-1,.91),(-.85,.988),(-.7,1),(.7,1),(.85,.988),(1,.91),(1,rim)]
    loft('Tire',[[(x+u*width,y+r*v*cos(i*pi/24),r+r*v*sin(i*pi/24)) for i in range(48)] for u,v in profile],rubber)
    face=x+side*width
    def disc(z,a,b,m): tube('Disc',(face+side*a,y,r),(face+side*b,y,r),z,m,40)
    disc(r*rim,.001,.014,metal); disc(r*rim-.014,.014,.016,black); disc(r*.14,.02,.046,metal)
    for i in range(10):
        a=i*pi/5
        tube('Spoke',(face+side*.028,y+.032*cos(a),r+.032*sin(a)),(face+side*.02,y+r*rim*cos(a+.19),r+r*rim*sin(a+.19)),.018,metal,6)
    if truck:
        for i in range(32):
            a=i*pi/16
            box('Lug',(x,y+(r-.005)*cos(a),r+(r-.005)*sin(a)),(.36,.04,.074),rubber,0,a)
    name=('F' if y<0 else 'R')+('L' if side>0 else 'R')
    batch([o for o in col.objects if o not in before],'Wheel_'+name,(x,y,r))

def vehicle(name,paint,l,w,h,base,track,r,truck=False):
    begin(name); supra=paint==gold; half=l/2; width=w/2; floor=.43 if truck else .135
    belt=1.29 if truck else (.84 if supra else .92)
    rows=[]
    # Flared shoulders and recessed wheel wells follow the actual axle centres.
    for i in range(121):
        t=i/120; y=(t-.5)*l; dy=abs(abs(y)-base/2)
        flare=math.exp(-(dy/(r*1.28))**2)
        b=width*(.935+.065*flare-.085*abs(2*t-1)**9)
        z=belt-(.16 if truck else .32)*(1-t)**5-.065*t**6+.028*flare
        low=r+sqrt(max(0,(r*1.09)**2-dy**2)) if dy<r*1.09 else floor
        top=max(z,low+.045)
        line=[(.47*width,floor),(.58*width,low),(.98*b,low+.009),(b,low+(top-low)*.67),(.99*b,top-.026),(.92*b,top+.008),(.76*b,z+.012),(.52*b,z+.02)]
        rows.append([(x,y,a) for x,a in line]+[(-x,y,a) for x,a in reversed(line)])
    loft('Panels',rows,paint,True,.008)
    stations=[(-1.34,.79,.04),(-.78,.71,.94),(-.63,.7,1),(.27,.7,1),(.44,.72,.95),(.52,.8,.04)] if truck else [(-.9 if not supra else -.72,.78,.025),(-.24,.655,.82),(-.06,.62,.965),(.22,.62,1),(.64,.625,.96),(.85,.65,.86),(1.56,.76,.03)]
    cab=[]
    for y,b,u in stations:
        roof=belt+(h-belt)*u
        cab.append([(-.83,y,belt-.08),(.83,y,belt-.08),(b,y,roof-.06),(b*.87,y,roof-.014),(0,y,roof),(-b*.87,y,roof-.014),(-b,y,roof-.06)])
    loft('Glass',cab,glass,True,.016)
    box('Roof',(0,.27 if not truck else -.16,h-.019),(1.23 if not truck else 1.39,.82 if not truck else 1.07,.055),paint,.026)
    box('Chassis',(0,0,floor),(1.36,l-.14,.075),black)
    box('Splitter',(0,-half+.12,floor),(w*.92,.36,.061),black)
    box('Radiator',(0,-half-.008,floor+.18),(.86 if supra else 1.16,.047,.3),black,.02)
    for i in range(5): box('Grille',(0,-half-.035,floor+.07+i*.051),(.73 if supra else 1,.011,.012),metal,0)
    box('Diffuser',(0,half-.07,floor+.086),(w*.84,.23,.22),black,.03)
    box('Rear fascia',(0,half,floor+.48),(w*.81,.052,.19),black,.018)
    box('Plate',(0,half+.04,floor+.34),(.38,.016,.117),white)
    for i in range(-3,4): box('Fin',(i*.125,half-.08,floor+.02),(.026,.32,.17),black,.004)
    for s in (-1,1):
        for idx in (0,len(stations)-2):
            y1,b1,u1=stations[idx]; y2,b2,u2=stations[idx+1]
            tube('Pillar',(s*b1,y1,belt+(h-belt)*u1-.025),(s*b2,y2,belt+(h-belt)*u2-.025),.047,paint)
        tube('Mirror stalk',(.78*s,-.38,belt),(.95*s,-.35,belt+.106),.023,black)
        box('Mirror',(.97*s,-.35,belt+.12),(.225,.145,.111),paint,.045)
        box('Handle',(.94*width*s,.5,belt-.123),(.029,.173,.034),black)
        box('Sill',(.926*width*s,0,floor),(.16,base-r*2.19,.09),black)
        box('Intake',(.71*s,-half,floor+.15),(.255,.062,.22),black)
        box('Headlight',(.644*s,-half-.008,floor+(.59 if truck else .389)),(.38,.067,.103),black,.022)
        for j in range(3):
            box('DRL',((.536+j*.106)*s,-half-.049,floor+(.59 if truck else .374)+j*.009),(.081,.025,.037),led)
        if not truck and not supra:
            for x in [.46,.69]:
                tube('Stop',(x*s,half+.025,floor+.49),(x*s,half+.051,floor+.49),.088,stop,28)
                tube('Lens',(x*s,half+.05,floor+.49),(x*s,half+.055,floor+.49),.057,black,24)
        else:
            tube('Tail',(.37*s,half+.035,floor+.45),(.765*s,half+.035,floor+.52),.028,stop)
        for x in [.54,.68]:
            tube('Tip',(x*s,half-.04,floor+.13),(x*s,half+.073,floor+.13),.065,metal,20)
            tube('Bore',(x*s,half+.07,floor+.13),(x*s,half+.075,floor+.13),.053,black,20)
        if truck:
            tube('Cage',(.56*s,.36,h-.09),(.84*s,2.56,belt),.058,black)
            tube('Crossbrace',(.56*s,.36,h-.09),(-.73*s,2.15,belt),.044,metal)
        else:
            tube('Wing post',(.55*s,half-.38,belt-.09),(.54*s,half-.215,1.147),.036,black)
            box('Wing end',(.932*s,half-.22,1.145),(.035,.32,.13),black,.013,.09)
            tube('Hood crease',(.44*s,-1.94,belt-.145),(.29*s,-.82,belt+.004),.024,paint)
    if truck:
        box('Bed',(0,1.49,belt+.031),(1.67,1.88,.065),black)
        box('Light bar',(0,-.648,h+.042),(1.3,.115,.084),black)
        for i in range(-6,7): box('Spot',(i*.097,-.71,h+.043),(.084,.016,.049),led)
    else: box('Wing',(0,half-.22,1.15),(1.87,.26,.056),paint if supra else black,.022,.09)
    batch(list(col.objects),'Body')
    for side in [-1,1]:
        for y in [-base/2,base/2]: wheel(side,y,r,track,truck)

vehicle('supra-a90',gold,4.47,2.02,1.29,2.47,1.71,.344); export((-1.6,0,0))
vehicle('kaze-gtr',blue,4.58,1.92,1.34,2.72,1.64,.35); export((1.6,0,0))
vehicle('dune-rally-x',orange,5.42,2.19,1.98,3.28,1.88,.56,True); export((4.8,0,0))

begin('helmet')
for m,profile in [(white,[(.09,.014),(.123,.047),(.138,.168),(.131,.215),(.106,.253),(.067,.277),(.016,.289)]),(black,[(.097,0),(.123,.015),(.124,.031)]),(glass,[(.139,.104),(.144,.14),(.14,.19)] )]:
    loft('Shell',[[(r*cos(i*pi/24),r*1.176*sin(i*pi/24)-(.011 if m==glass else 0),z) for i in range(48)] for r,z in profile],m)
for s in (-1,1):
    tube('Hinge',(.132*s,-.02,.148),(.15*s,-.02,.148),.019,metal,24)
    for j in range(3): box('Vent',(.025*s,-.151,.055+j*.01),(.039,.021,.005),black,.002)
batch(list(col.objects),'Helmet'); export((0,-2.5,0))
begin('v8')
box('Block',(0,0,.187),(.39,.67,.37),black,.046)
box('Intake',(0,0,.476),(.206,.57,.14),metal,.023)
for s in (-1,1):
    box('Valve cover',(.235*s,0,.393),(.21,.7,.143),red,.038)
    for j in range(4):
        y=(j-1.5)*.156
        tube('Runner',(s*.054,y,.503),(s*.225,y,.395),.052,metal,16)
        tube('Header',(s*.281,y,.35),(s*.414,y+.083,.147),.039,metal,12)
        tube('Bolt',(s*.272,y,.45),(s*.272,y,.477),.015,black,6)
    tube('Collector',(.414*s,-.18,.147),(.414*s,.393,.147),.062,metal,16)
for x,z,r in [(0,.134,.11),(-.135,.35,.077),(.135,.35,.077)]:
    tube('Pulley',(x,-.33,z),(x,-.392,z),r,metal,24)
    tube('Hub',(x,-.39,z),(x,-.4,z),r*.61,black,24)
batch(list(col.objects),'V8'); export((0,1.2,0))
bpy.ops.file.pack_all()
bpy.data.texts.new('Credits').write((root/'public/credits.txt').read_text(encoding='utf8'))
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(src/'ApexFleet.blend'))
(src/'fleet.json').write_text(json.dumps(report,indent=2))
print(report)
