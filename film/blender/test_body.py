import bpy, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from body import build_body
from studio import setup_studio, chrome
bpy.ops.wm.read_factory_settings(use_empty=True)
ob = build_body(); ob.data.materials.append(chrome())
setup_studio(out=sys.argv[-2], res=(960, 1080), cam_target=(0,0,0.95), cam_dist=4.6)
if sys.argv[-1] == 'side':
    c = bpy.context.scene.camera; c.location = (4.2, -1.8, 1.3); from mathutils import Vector; c.rotation_euler = (Vector((0,0,0.95))-c.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.render.render(write_still=True)
