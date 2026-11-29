import bpy, sys, os
sys.path.insert(0, os.path.dirname(__file__))
import body
from studio import setup_studio, chrome
from mathutils import Vector
mode = sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
if mode == 'none': ob = body.build_body(muscle=0, height=0)
elif mode == 'flip':
    src = open(body.__file__).read().replace("co.y += -dz * w", "co.y += dz * w"); exec(compile(src, 'b2', 'exec'), body.__dict__); ob = body.build_body()
else: ob = body.build_body()
ob.data.materials.append(chrome())
setup_studio(out=sys.argv[-2], res=(640, 720), cam_target=(0,0,0.95), cam_dist=4.6)
c = bpy.context.scene.camera; c.location = (4.6, 0, 1.2); c.rotation_euler = (Vector((0,0,0.95))-c.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.render.render(write_still=True)
