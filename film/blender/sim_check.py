# Sim-only check of the sew shot's cloth (no render): prints neck/hem height and sleeve-end height every 20 frames.
# CL_T/CL_S/CL_B/CL_M/CL_F/SEW env vars tune the cloth. blender -b --factory-startup --python sim_check.py
import bpy, sys, os, time
sys.path.insert(0, os.path.dirname(__file__))
from scene import *
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = studio(res=(64, 64), samples=1)
body = mannequin(); tee, seams, p = tee_with_materials()
FLY0, FLY1, SIM0, END = 24, 84, 86, 360
tee.shape_key_add(name='Basis')
flat = tee.shape_key_add(name='Flat'); pos = flat_positions(tee, p, origin=(0.0, -0.62, 0.62), scale=0.92)
for i, v in enumerate(pos): flat.data[i].co = v
flat.value = 1.0; flat.keyframe_insert('value', frame=FLY0); flat.value = 0.0; flat.keyframe_insert('value', frame=FLY1)
cloth_setup(tee, body, frames=(SIM0, END), gravity_on=SIM0 + 62, sew_force=float(os.environ.get('SEW', 5.0)))
fs, fn = tee['lay_front']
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
        print('CHK f%03d neck %.3f hem %.3f top %.3f span %.3f t %.0f' % (f, neck, hem, max(zs), mx, time.time() - t), flush=True)
