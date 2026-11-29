import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(__file__))
from body import build_body
from garment import build_tee, cloth_setup
from studio import setup_studio, chrome, mat
out = sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
body = build_body(); body.data.materials.append(chrome())
tee, seams = build_tee(); tee.data.materials.append(mat('Cotton', (0.92, 0.89, 0.84), rough=0.9, sheen=0.5))
print('TEE verts', len(tee.data.vertices), 'seams', len(seams))
cloth_setup(tee, body, frames=(1, 110))
setup_studio(out=out, res=(800, 900), cam_target=(0,0,1.15), cam_dist=3.2, cam_h=1.35)
if "q" in sys.argv[-2]:
    from mathutils import Vector; c=bpy.context.scene.camera; c.location=(1.9,-2.2,1.6); c.rotation_euler=(Vector((0.1,0,1.2))-c.location).to_track_quat("-Z","Y").to_euler()
sc = bpy.context.scene; t = time.time()
for f in range(1, 111):
    sc.frame_set(f)
    if f in (1, 20, 45, 110):
        sc.render.filepath = out + '_%03d.png' % f; bpy.ops.render.render(write_still=True)
print('SIMTIME', round(time.time() - t, 1))
bpy.ops.wm.save_as_mainfile(filepath=out + '.blend')
