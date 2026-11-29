# Settle a tee variant on the form with the welded drape (seams merged, collar lightly pinned, no sewing springs) and
# save the final positions in the UNWELDED tee's vertex order (seam pairs coincide), so every shot can use them as
# shape keys of build_tee(). blender -b --factory-startup --python sim_state.py -- <name> '<json params>'
import bpy, sys, os, json, time
sys.path.insert(0, os.path.dirname(__file__))
from scene import *
from garment import weld_copy, drape_setup
a = sys.argv[sys.argv.index('--') + 1:]; name, params = a[0], json.loads(a[1])
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
body = mannequin()
tee, seams, p = build_tee(params, name='Tee')
w, remap = weld_copy(tee, None)
END = int(os.environ.get('END', 120))
drape_setup(w, body, frames=(1, END))
t = time.time()
for f in range(1, END + 1): sc.frame_set(f)
ev = w.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
wco = [list(v.co) for v in ev.vertices]
co = [wco[remap[i]] for i in range(len(tee.data.vertices))]
out = os.path.join(os.path.dirname(__file__), '..', 'renders', 'state_%s.json' % name)
json.dump({'params': p, 'co': co, 'welded': wco}, open(out, 'w'))
print('STATE', name, len(co), len(wco), round(time.time() - t, 1))
