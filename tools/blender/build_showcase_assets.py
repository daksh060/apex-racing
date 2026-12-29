"""Small, reproducible GLB kit for Apex Racing. Run with Blender 5.x -b -P."""
import bpy, bmesh, math, json, os, shutil
from pathlib import Path
from mathutils import Vector

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'public/assets/models'; SRC=ROOT/'assets/source'
OUT.mkdir(parents=True,exist_ok=True);SRC.mkdir(parents=True,exist_ok=True)
STAGING=Path(os.environ.get('LOCALAPPDATA',Path.home()/'AppData/Local'))/'Temp'/'opencode'/'apex-racing-model-build'
STAGING.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene;scene.unit_settings.system='METRIC';scene.unit_settings.scale_length=1
kit=bpy.data.collections.new('COL_Highway');scene.collection.children.link(kit)

def material(name,color,metal=0,rough=.5,emission=None,coat=0):
    m=bpy.data.materials.new('MAT_'+name);m.diffuse_color=(*color,1);m.use_nodes=True
    p=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED').inputs
    p['Base Color'].default_value=(*color,1);p['Metallic'].default_value=metal;p['Roughness'].default_value=rough
    if 'Coat Weight' in p:p['Coat Weight'].default_value=coat;p['Coat Roughness'].default_value=.12
    if emission:
        p['Emission Color'].default_value=(*emission[0],1);p['Emission Strength'].default_value=emission[1]
    return m

asphalt=material('Asphalt_Aggregate',(.045,.055,.066),.03,.78)
paint=material('Road_Marking',(.74,.79,.79),.02,.42,((.35,.39,.4),.08))
curb=material('Safety_Coral',(.62,.045,.017),.16,.34)
concrete=material('Concrete',(.30,.33,.34),0,.86)
steel=material('Truss_Steel',(.055,.075,.09),.82,.32)
alloy=material('Guardrail_Aluminium',(.41,.47,.51),.88,.25)
warm=material('LED_Amber',(.78,.17,.018),.22,.22,((1,.26,.035),4.2))
cyan=material('LED_Cyan',(.012,.32,.44),.28,.18,((.025,.65,1),3.6))
glass=material('Screen_Glass',(.018,.058,.074),.25,.2,((.02,.18,.24),1.2),.45)

def mesh(name,verts,faces,mat,indices=None,bevel=0):
    data=bpy.data.meshes.new('SM_'+name);data.from_pydata(verts,[],faces);data.materials.append(mat)
    if indices:
        for poly,idx in zip(data.polygons,indices):poly.material_index=idx
    data.update();obj=bpy.data.objects.new('SM_'+name,data);kit.objects.link(obj)
    for p in data.polygons:p.use_smooth=True
    if bevel:
        mod=obj.modifiers.new('Manufactured edge radius','BEVEL');mod.width=bevel;mod.segments=3
        obj.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
    return obj

def cube(name,location,size,mat,bevel=.04,angle=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=location);o=bpy.context.object;o.name='SM_'+name;o.dimensions=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.rotation_euler.z=angle
    for c in list(o.users_collection):c.objects.unlink(o)
    kit.objects.link(o);o.data.materials.append(mat)
    if bevel:
        b=o.modifiers.new('Soft manufactured edges','BEVEL');b.width=bevel;b.segments=3
        o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
    return o

def beam(name,a,b,r,mat,vertices=10):
    mid=(Vector(a)+Vector(b))*.5;delta=Vector(b)-Vector(a)
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices,radius=r,depth=delta.length,location=mid)
    o=bpy.context.object;o.name='SM_'+name;o.rotation_euler=delta.to_track_quat('Z','Y').to_euler()
    for c in list(o.users_collection):c.objects.unlink(o)
    kit.objects.link(o);o.data.materials.append(mat)
    for p in o.data.polygons:p.use_smooth=len(p.vertices)==4
    return o

def smooth_path(points,steps=5):
    out=[]
    for i in range(len(points)-1):
        p0=Vector(points[max(0,i-1)]);p1=Vector(points[i]);p2=Vector(points[i+1]);p3=Vector(points[min(len(points)-1,i+2)])
        for j in range(steps):
            t=j/steps;t2=t*t;t3=t2*t
            out.append(.5*((2*p1)+(-p0+p2)*t+(2*p0-5*p1+4*p2-p3)*t2+(-p0+3*p1-3*p2+p3)*t3))
    out.append(Vector(points[-1]));return out

def ribbon(name,centres,half,base_z,top_mat,side_mat=None):
    rows=[]
    for i,p in enumerate(centres):
        tangent=(centres[min(i+1,len(centres)-1)]-centres[max(i-1,0)]).normalized()
        lateral=Vector((-tangent.y,tangent.x,0));rows.append((p,lateral,tangent))
    fractions=[-1,-.92,-.78,-.74,-.04,.04,.74,.78,.92,1]
    verts=[]
    for p,lateral,_ in rows:
        for f in fractions:verts.append((p.x+lateral.x*half*f,p.y+lateral.y*half*f,base_z))
    faces=[];inds=[]
    for r in range(len(rows)-1):
        for c in range(len(fractions)-1):faces.append((r*len(fractions)+c,(r+1)*len(fractions)+c,(r+1)*len(fractions)+c+1,r*len(fractions)+c+1));inds.append(1 if abs((fractions[c]+fractions[c+1])*.5)>.75 and side_mat else 0)
    obj=mesh(name,verts,faces,top_mat,[0]*len(faces))
    solid=obj.modifiers.new('Reinforced deck','SOLIDIFY');solid.thickness=.54;solid.offset=-1
    if side_mat:
        obj.data.materials.append(side_mat)
        for p,idx in zip(obj.data.polygons,inds):p.material_index=idx
    return rows

def boxes_on_rows(rows,offset,width,length,z,mat,name,period=1):
    for i in range(0,len(rows)-1,period):
        p,lateral,tangent=rows[i];center=p+lateral*offset
        ang=math.atan2(tangent.y,tangent.x)
        cube(name,(center.x,center.y,z),(length,width,.025),mat,.004,ang)

def build_highway():
    # A 90 m S-bend highway, authored as one swept deck with lane paint,
    # reflector rails, tapered posts and three pairs of bridge columns.
    path=smooth_path([(-34,-43,0),(-30,-29,0),(-16,-14,0),(3,-2,0),(14,15,0),(12,30,0),(4,43,0)],7)
    rows=ribbon('Curved_Highway_Deck',path,7,.52,asphalt,curb)
    boxes_on_rows(rows,0,.14,2.5,.55,paint,'Dashed_Centre_Marking',3)
    for side in (-1,1):
        for i in range(0,len(rows),2):
            p,lateral,tangent=rows[i];edge=p+lateral*side*7.25
            cube('Raised_Reflector',(edge.x,edge.y,.61),(.24,.34,.18),warm,.045,math.atan2(tangent.y,tangent.x))
        for i in range(0,len(rows),7):
            p,lateral,tangent=rows[i];base=p+lateral*side*7.35;top=base+Vector((0,0,1.15))
            beam('Guardrail_Post',(base.x,base.y,.49),(top.x,top.y,1.8),.105,steel,8)
        for level in (1.05,1.48):
            for i in range(len(rows)-1):
                p,lateral,tangent=rows[i];q=rows[i+1][0]+rows[i+1][1]*side*7.35
                a=p+lateral*side*7.35;a.z=level;b=Vector(q);b.z=level
                beam('Continuous_Guardrail',(a.x,a.y,a.z),(b.x,b.y,b.z),.075,alloy,8)
    for i in (9,22,35):
        p,lateral,tangent=rows[i]
        cube('Pier_Crosshead',(p.x,p.y,-.6),(2.6,14.4,1.3),concrete,.12,math.atan2(tangent.y,tangent.x))
        for side in (-1,1):
            base=p+lateral*side*4.9;x=base.x;y=base.y
            cube('Pile_Cap',(x,y,-15.5),(5.4,5.0,1.8),concrete,.22)
            bpy.ops.mesh.primitive_cone_add(vertices=12,radius1=2.25,radius2=1.15,depth=14,location=(x,y,-8))
            pier=bpy.context.object;pier.name='SM_Tapered_Pier'
            for c in list(pier.users_collection):c.objects.unlink(pier)
            kit.objects.link(pier);pier.data.materials.append(concrete)
            for face in pier.data.polygons:face.use_smooth=True
    export(OUT/'highway_props.glb')

def build_stage():
    # Motorsport stage: shallow deck, roof truss, transparent-free LED wall,
    # edge strips and monitor wedges; ready for a live browser LED shader later.
    cube('Stage_Deck',(0,0,.45),(28,14,.9),steel,.22)
    cube('Stage_Front_Lip',(0,-7.05,.75),(28,.28,.55),warm,.06)
    cube('LED_Wall_Frame',(0,5.55,7.35),(20,.8,9.2),steel,.24)
    cube('LED_Wall_Screen',(0,5.08,7.4),(18.9,.12,8.05),glass,.025)
    cube('LED_Amber_Left',(-9.62,5.05,7.35),(.12,.16,8.35),warm,.025)
    cube('LED_Cyan_Right',(9.62,5.05,7.35),(.12,.16,8.35),cyan,.025)
    for x in (-12.2,12.2):
        cube('Truss_Tower',(x,5.45,6.6),(.52,.65,11.6),steel,.12)
        for z in (3,5,7,9,11):
            beam('Truss_Diagonal',(x-.20,5.1,z),(x+.20,5.1,z+1.8),.055,alloy,6)
            beam('Truss_Diagonal',(x+.20,5.1,z),(x-.20,5.1,z+1.8),.055,alloy,6)
    cube('Cantilever_Roof',(0,5.3,12.35),(26,8.5,.45),steel,.15)
    for x in (-11,-7,-3,3,7,11):beam('Roof_Brace',(x,5.3,12.1),(x,9.2,10.45),.12,alloy,8)
    for x in (-10,-5,0,5,10):
        cube('Warm_Spot_Array',(x,8.85,10.3),(1.2,.42,.32),warm,.09)
    for x in (-9,9):
        cube('PA_Stack',(x,4.2,3.4),(1.4,1.4,5.6),steel,.14)
    for x in (-11,-8,-4,0,4,8,11):
        cube('Deck_Safety_Light',(x,-7.3,.98),(.65,.24,.18),cyan,.05)
    export(OUT/'festival_stage.glb')

def export(path):
    bpy.ops.object.select_all(action='DESELECT')
    tris=0; mats=set(); deps=bpy.context.evaluated_depsgraph_get()
    for obj in kit.objects:
        obj.select_set(True)
        assert all(abs(v-1)<1e-5 for v in obj.scale),obj.name
        data=obj.evaluated_get(deps).data
        bm=bmesh.new();bm.from_mesh(data)
        assert all(e.is_manifold for e in bm.edges) and all(v.link_faces for v in bm.verts),obj.name
        bm.free()
        tris+=len(data.loop_triangles)
        for mat in data.materials:
            assert mat.name.startswith('MAT_');mats.add(mat.name)
        assert obj.name.startswith('SM_')
    assert 0<tris<20000 and len(mats)<=7,(path.name,tris,mats)
    print(json.dumps({'validation':'PASS','asset':path.name,'materials':len(mats),'triangles':tris}))
    bpy.context.view_layer.objects.active=next(o for o in kit.objects if o.select_get())
    # Consolidate static pieces by material on a temporary export copy.
    bpy.ops.object.duplicate(); bpy.ops.object.convert(target='MESH'); bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    bpy.context.object.name='SM_'+path.stem
    staged=STAGING/path.name
    bpy.ops.export_scene.gltf(filepath=str(staged),export_format='GLB',use_selection=True,export_apply=True,export_yup=True,export_lights=False,export_cameras=False,export_texcoords=False)
    bpy.ops.object.delete()
    assert staged.read_bytes()[:4]==b'glTF'
    report=STAGING/'Optional_Highway_and_Festival_Kit.validation.json'
    existing=json.loads(report.read_text()) if report.exists() else {'blender':'5.3','units':'m','axis':'+Y up','assets':{}}
    existing['assets'][path.name]={'status':'PASS','bytes':path.stat().st_size,'triangles':tris,'materials':len(mats),'manifold':True,'appliedScale':True,'objects':'SM_ prefix'}
    report.write_text(json.dumps(existing,indent=2)+'\n')
    print(json.dumps({'file':str(path),'bytes':path.stat().st_size,'triangles':tris,'materials':len(mats)}))

build_highway()
# Keep the festival stage separate from the highway selection/export.
kit=bpy.data.collections.new('COL_Festival');scene.collection.children.link(kit)
build_stage()
for obj in kit.objects:obj.location.x+=48
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(STAGING/'Optional_Highway_and_Festival_Kit.blend'))
