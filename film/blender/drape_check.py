# Welded-drape check: tee start pose -> seams closed -> welded copy -> pinned drape. Prints hem/top/span; dumps states.
# blender ... drape_check.py   env CL_* , END, DUMP
import bpy, sys, os, json, time
sys.path.insert(0, os.path.dirname(__file__))
from scene import *
from garment import weld_copy, drape_setup
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
body = mannequin(); tee, seams, p = tee_with_materials(json.loads(os.environ.get('PARAMS', '{}')))
w, remap = weld_copy(tee, None); bpy.data.objects.remove(tee, do_unlink=True)
END = int(os.environ.get('END', 160))
drape_setup(w, body, frames=(1, END))
t = time.time(); D = os.environ.get('DUMP')
for f in range(1, END + 1):
    sc.frame_set(f)
    if f % 20 == 0 or f == END:
        ev = w.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        zs = sorted(v.co.z for v in ev.vertices); mx = max(abs(v.co.x) for v in ev.vertices)
        print('CHK f%03d hem %.3f top %.3f span %.3f t %.0f' % (f, sum(zs[:200]) / 200, zs[-1], mx, time.time() - t), flush=True)
        if D:
            os.makedirs(D, exist_ok=True); json.dump([list(v.co) for v in ev.vertices], open(os.path.join(D, 'w_%03d.json' % f), 'w'))
print('VERTS', len(w.data.vertices))
