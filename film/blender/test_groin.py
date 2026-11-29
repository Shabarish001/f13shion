import bpy, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from body import build_body
from studio import setup_studio, chrome
bpy.ops.wm.read_factory_settings(use_empty=True)
ob = build_body(); ob.data.materials.append(chrome())
setup_studio(out=sys.argv[-1], res=(700, 700), cam_target=(0,0,0.85), cam_dist=1.6, cam_h=0.95)
bpy.ops.render.render(write_still=True)
