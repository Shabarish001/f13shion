import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
from mannequin import build_mannequin
from studio import setup_studio, chrome
bpy.ops.wm.read_factory_settings(use_empty=True)
ob = build_mannequin(); ob.data.materials.append(chrome())
setup_studio(out=sys.argv[-1], res=(960, 1080), cam_target=(0,0,1.0), cam_dist=4.2)
bpy.ops.render.render(write_still=True)
