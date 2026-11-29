# Quick look at dumped cloth states: blender ... viz_state.py -- out.png co_a.json [co_b.json ...]  (front + 3/4, workbench)
import bpy, sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from scene import *
a = sys.argv[sys.argv.index('--') + 1:]; out, files = a[0], a[1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.engine = 'BLENDER_WORKBENCH'; sc.render.resolution_x = sc.render.resolution_y = 400
sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'OBJECT'
body = mannequin(); tee, _, _ = build_tee(json.loads(os.environ.get('PARAMS', '{}')), name='Tee')
if os.environ.get('WELD'):
    from garment import weld_copy
    w, _ = weld_copy(tee, None); bpy.data.objects.remove(tee, do_unlink=True); tee = w
tee.color = (0.85, 0.75, 0.6, 1)
cam = camera(40); tiles = []
for k, fn in enumerate(files):
    co = json.load(open(fn))
    for v, c in zip(tee.data.vertices, co): v.co = c
    tee.data.update()
    for nm, loc in (('f', (0, -3.0, 1.2)), ('q', (2.1, -2.1, 1.25))):
        cam.location = loc; look_at(cam, (0, 0, 1.15)); p = '/tmp/claude-0/_viz_%d_%s.png' % (k, nm)
        sc.render.filepath = p; bpy.ops.render.render(write_still=True); tiles.append(p)
os.system('ffmpeg -loglevel error -y %s -filter_complex hstack=%d %s' % (' '.join('-i ' + t for t in tiles), len(tiles), out))
