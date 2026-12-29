"""Export the supplied DriftTrack3 scene without editing its geometry/materials."""
import bpy, json, os
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
SOURCE=ROOT/'assets/source'/'DriftTrack3.blend'
STAGING=Path(os.environ.get('LOCALAPPDATA',Path.home()/'AppData/Local'))/'Temp'/'opencode'/'apex-drift-track-build'
STAGING.mkdir(parents=True,exist_ok=True)
if not SOURCE.is_file():raise FileNotFoundError(SOURCE)
bpy.ops.wm.open_mainfile(filepath=str(SOURCE),load_ui=False)
objects=list(bpy.data.objects)
meshes=[o for o in objects if o.type=='MESH']
triangles=sum(sum(max(0,len(p.vertices)-2) for p in o.data.polygons) for o in meshes)
assert len(objects)==245 and len(meshes)==245,(len(objects),len(meshes))
assert triangles==296502,triangles
assert bpy.data.objects.get('Road') is not None
assert all(i.packed_file for i in bpy.data.images if i.size[0]>0 and i.size[1]>0),'Source has an unpacked texture'
for obj in objects:obj.select_set(True)
bpy.context.view_layer.objects.active=bpy.data.objects['Road']
out=STAGING/'drift-track-free.glb'
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',use_selection=True,
    export_yup=True,export_apply=False,export_lights=False,export_cameras=False,
    export_animations=False,export_image_format='AUTO')
assert out.read_bytes()[:4]==b'glTF'
report={'source':'assets/source/DriftTrack3.blend','objects':len(objects),'meshes':len(meshes),
    'triangles':triangles,'geometryEdited':False,'materialsEdited':False,'texturesPacked':True,
    'format':'glTF 2.0 binary','axisConversion':'Blender Z-up to glTF Y-up','status':'PASS',
    'bytes':out.stat().st_size}
(STAGING/'drift-track-free.validation.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report))
