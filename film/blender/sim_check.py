# Sim-only check of the sew shot's cloth (no render): prints neck/hem height and sleeve-end height every 20 frames.
# CL_T/CL_S/CL_B/CL_M/CL_F/SEW env vars tune the cloth. blender -b --factory-startup --python sim_check.py
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(__file__))
from scene import *
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = studio(res=(64, 64), samples=1)
body = mannequin(); tee, seams, p = tee_with_materials()
FLY0, FLY1, SIM0, END = 24, 84, 86, int(os.environ.get('END', 360))
tee.shape_key_add(name='Basis')
flat = tee.shape_key_add(name='Flat'); pos = flat_positions(tee, p, origin=(0.0, -0.62, 0.62), scale=0.92)
for i, v in enumerate(pos): flat.data[i].co = v
if not os.environ.get('NOFLAT'): flat.value = 1.0; flat.keyframe_insert('value', frame=FLY0); flat.value = 0.0; flat.keyframe_insert('value', frame=FLY1)
else: flat.value = 0.0
cloth_setup(tee, body, frames=(SIM0, END), gravity_on=int(os.environ.get('G', SIM0 + 62)), sew_force=float(os.environ.get('SEW', 5.0)))
fs, fn = tee['lay_front']
VIS = os.environ.get('VIS'); VIS_F = {86, 126, 166, 206, 246, 286, 360}
cam = camera(40)
if VIS:
    os.makedirs(VIS, exist_ok=True); sc.render.engine = 'BLENDER_WORKBENCH'; sc.render.resolution_x, sc.render.resolution_y = 360, 360
    sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'MATERIAL'
t = time.time()
for f in range(1, END + 1):
    sc.frame_set(f)
    if f >= SIM0 and (f - SIM0) % 20 == 0 or f == END:
        ev = tee.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        zs = [v.co.z for v in ev.vertices]
        fr = [ev.vertices[i].co for i in range(fs, fs + fn)]
        neck = min(c.z for c in fr if abs(c.x) < 0.04 and c.z > 1.2) if any(abs(c.x) < 0.04 and c.z > 1.2 for c in fr) else -1
        hem = sum(sorted(zs)[:200]) / 200
        mx = max(abs(v.co.x) for v in ev.vertices)
        if VIS and f in VIS_F:
            for nm, loc in (('f', (0, -3.2, 1.15)), ('s', (3.0, -1.2, 1.15))):
                cam.location = loc; look_at(cam, (0, 0, 1.15)); sc.render.filepath = os.path.join(VIS, '%s_%03d.png' % (nm, f))
                bpy.ops.render.render(write_still=True)
        if os.environ.get('DUMP'):
            import json as _j; os.makedirs(os.environ['DUMP'], exist_ok=True)
            _j.dump([list(v.co) for v in ev.vertices], open(os.path.join(os.environ['DUMP'], 'co_%03d.json' % f), 'w'))
        print('CHK f%03d neck %.3f hem %.3f top %.3f span %.3f t %.0f' % (f, neck, hem, max(zs), mx, time.time() - t), flush=True)
