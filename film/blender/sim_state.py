# Settle a tee variant on the mannequin and save the final vertex positions (cloth only, before subsurf).
# blender -b --factory-startup --python sim_state.py -- <name> '<json params>'
import bpy, sys, os, json, time
sys.path.insert(0, os.path.dirname(__file__))
from scene import *
a = sys.argv[sys.argv.index('--') + 1:]; name, params = a[0], json.loads(a[1]); G = params.pop('_g', 62)
bpy.ops.wm.read_factory_settings(use_empty=True)
studio(res=(64, 64), samples=1)
body = mannequin()
tee, seams, p = tee_with_materials(params, name='Tee')
END = 300
cloth_setup(tee, body, frames=(1, END), gravity_on=G, sew_force=5.0)
sc = bpy.context.scene; t = time.time()
for f in range(1, END + 1): sc.frame_set(f)
dg = bpy.context.evaluated_depsgraph_get(); ev = tee.evaluated_get(dg).data
co = [list(v.co) for v in ev.vertices]
out = os.path.join(os.path.dirname(__file__), '..', 'renders', 'state_%s.json' % name)
json.dump({'params': p, 'co': co}, open(out, 'w'))
print('STATE', name, len(co), round(time.time() - t, 1))
