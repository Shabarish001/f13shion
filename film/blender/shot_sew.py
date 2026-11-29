# Shot 5 "Sewn in 3D": flat pattern sheet -> pieces fly onto the mannequin -> sewing lines pull shut -> drape.
# blender -b --factory-startup --python shot_sew.py -- <out_dir> [test]
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(__file__))
from scene import *

out = sys.argv[sys.argv.index('--') + 1]; test = 'test' in sys.argv
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = studio(res=(960, 540) if test else (1920, 1080), samples=32 if test else 96)
body = mannequin()
tee, seams, p = tee_with_materials()

FLY0, FLY1, SIM0, END = 24, 84, 86, 360
# shape key: the flat pattern sheet in front of the body, facing the camera
tee.shape_key_add(name='Basis')
flat = tee.shape_key_add(name='Flat'); pos = flat_positions(tee, p, origin=(0.0, -0.62, 0.62), scale=0.92)
for i, v in enumerate(pos): flat.data[i].co = v
flat.value = 1.0; flat.keyframe_insert('value', frame=FLY0)
flat.value = 0.0; flat.keyframe_insert('value', frame=FLY1)
for fc in tee.data.shape_keys.animation_data.action.fcurves:
    for k in fc.keyframe_points: k.interpolation = 'BEZIER'; k.easing = 'AUTO'; k.handle_left_type = k.handle_right_type = 'AUTO_CLAMPED'
cloth_setup(tee, body, frames=(SIM0, END), gravity_on=SIM0 + 62, sew_force=5.0)
sm = seam_material(); seam_lines(tee, sm)
key_seams(sm, [(FLY0 - 2, 0.0), (FLY0 + 10, 1.0), (SIM0 + 70, 1.0), (SIM0 + 95, 0.0)])
finish(tee)

cam = camera(lens=32)
key_cam(cam, 1, (0.0, -3.55, 1.02), (0.0, -0.4, 1.0))
key_cam(cam, FLY0 + 6, (0.0, -3.5, 1.04), (0.0, -0.4, 1.02))
key_cam(cam, FLY1 + 30, (1.15, -2.65, 1.32), (0.02, 0.0, 1.12), lens=36)
key_cam(cam, END, (1.95, -1.95, 1.38), (0.0, 0.0, 1.13), lens=38)
sc.frame_start, sc.frame_end = 1, END

t = time.time()
for f in range(1, END + 1): sc.frame_set(f)
print('SIM', round(time.time() - t, 1))
sc.render.image_settings.file_format = 'PNG'
if test:
    for f in (30, 60, 90, 105, 120, 150, 200, 360):
        sc.frame_set(f); sc.render.filepath = os.path.join(out, 'test_%04d.png' % f); bpy.ops.render.render(write_still=True)
else:
    sc.frame_start = int(os.environ.get('START', '1'))
    sc.render.filepath = os.path.join(out, 'f_'); bpy.ops.render.render(animation=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'shot_sew.blend'))
