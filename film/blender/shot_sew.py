# Shot 6 "F13 drafts the pattern -> sewn in 3D" (film 23.48-35.48 s, 360 f at 30 fps, local frames below).
#   f1-120   the four pieces hang flat in space beside the form, drafting in bottom-up with a cobalt scan edge,
#            F13 stamp on each piece; seam pair lines appear; camera drifts across.
#   f120     (27.48 s) pieces fly on: flat sheet -> arranged around the body -> wrapped on the body (motion blur)
#   f144-    cloth: sewing lines pull shut, the tee drapes (SIMULATE at 29.48 s = f180)
#   f240     (31.48 s) drape done: light sweep across the chrome; slow orbit to 3/4.
# blender -b --factory-startup --python shot_sew.py -- <out_dir> [test]   env: CLIP=1 STEP=n SAMPLES=n START=n
import bpy, sys, os, time, math
sys.path.insert(0, os.path.dirname(__file__))
from scene import *
from garment import P, closed_positions, weld_copy, drape_setup

out = sys.argv[sys.argv.index('--') + 1]; test = 'test' in sys.argv
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = studio(res=(960, 540) if test else (1920, 1080), samples=int(os.environ.get('SAMPLES', 8 if test else 64)))
body = mannequin()
tee, seams, p = tee_with_materials()

DRAFT0, DRAFT1, FLY0, MID, FLY1, SHUT, SIM0, SWEEP, END = 6, 70, 120, 132, 144, 176, 180, 240, 360
# FLY1..SHUT: seam lines pull the pieces shut (shape key 'Closed'); SIM0: hand-off to the welded cloth, which drapes

# --- shape keys: Flat (pattern hanging beside the form, 2x2 grid, facing camera) and Mid (pieces around the body)
W = 2 * p['HALF_W'] / 100.0; C = 2 * p['ARM'] / 100.0
grid = {'back': (-W / 2 - 0.05, 0.0), 'front': (W / 2 + 0.05, 0.0),
        'sleeveR': (-C / 2 - 0.12, -0.42), 'sleeveL': (C / 2 + 0.12, -0.42)}
tee.shape_key_add(name='Basis')
flat = tee.shape_key_add(name='Flat')
for i, v in enumerate(flat_positions(tee, p, origin=(0.98, -0.05, 1.02), scale=0.62, place=grid, yaw=math.radians(-24), mirror=('back',))): flat.data[i].co = v
mid = tee.shape_key_add(name='Mid')
basis = [v.co.copy() for v in tee.data.vertices]
clo = tee.shape_key_add(name='Closed')
for i, c in enumerate(closed_positions(tee, basis)): clo.data[i].co = c
for key, off in (('front', (0, -0.42, 0.02)), ('back', (0, 0.42, 0.02)), ('sleeveL', (0.32, -0.05, 0.10)), ('sleeveR', (-0.32, -0.05, 0.10))):
    s0, n = tee['lay_' + key]
    for vi in range(s0, s0 + n): mid.data[vi].co = basis[vi] + Vector(off)
def k(sk, f, v): sk.value = v; sk.keyframe_insert('value', frame=f)
k(flat, 1, 1); k(flat, FLY0, 1); k(flat, MID, 0)
k(mid, 1, 0); k(mid, FLY0, 0); k(mid, MID, 1); k(mid, FLY1, 0)
k(clo, 1, 0); k(clo, FLY1 + 4, 0); k(clo, SHUT, 1)
for fc in tee.data.shape_keys.animation_data.action.fcurves:
    for kp in fc.keyframe_points: kp.interpolation = 'BEZIER'; kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
# gentle bob while floating
tee.location = (0, 0, 0)
for f, z in ((1, 0.0), (60, 0.012), (FLY0, 0.0)):
    tee.location.z = z; tee.keyframe_insert('location', frame=f)

sm = seam_material(); seam_lines(tee, sm)
key_seams(sm, [(1, 0.0), (DRAFT1 + 10, 0.0), (DRAFT1 + 24, 1.0), (SHUT - 4, 1.0), (SHUT, 0.0)])
# the welded garment takes over on SIM0 at exactly the closed pose and drapes
w, remap = weld_copy(tee, closed_positions(tee, basis), name='TeeW')
w.shape_key_clear() if w.data.shape_keys else None
drape_setup(w, body, frames=(SIM0, END))
for ob, vis in ((tee, [(1, False), (SIM0, True)]), (w, [(1, True), (SIM0, False)])):
    for f, h in vis: ob.hide_render = h; ob.hide_viewport = h; ob.keyframe_insert('hide_render', frame=f); ob.keyframe_insert('hide_viewport', frame=f)
# drafting wipe + stamps on every tee material
for m in {s.material for s in tee.material_slots}:
    N = m.node_tree.nodes
    d = N['Draft'].outputs[0]
    for f, v in ((1, -0.05), (DRAFT0, -0.05), (DRAFT1, 0.80), (DRAFT1 + 1, 2.0)): d.default_value = v; d.keyframe_insert('default_value', frame=f)
    st = N['StampAmt'].inputs[1]
    for f, v in ((1, 0.0), (DRAFT1 - 6, 0.0), (DRAFT1 + 2, 1.0), (FLY0 - 2, 1.0), (MID, 0.0)): st.default_value = v; st.keyframe_insert('default_value', frame=f)
finish(tee); finish(w)
light_sweep(SWEEP, SWEEP + 24, z=1.3, energy=800)

cam = camera(lens=40)
key_cam(cam, 1, (0.55, -3.45, 1.30), (0.48, 0.0, 1.15), lens=40)          # wide: form left, pattern right
key_cam(cam, FLY0 - 4, (0.40, -3.05, 1.28), (0.42, 0.0, 1.15), lens=42)   # slow push while drafting
key_cam(cam, FLY1 + 10, (0.10, -2.85, 1.26), (0.02, 0.0, 1.15), lens=42)  # whip to the form as pieces land
key_cam(cam, SWEEP, (0.95, -2.60, 1.36), (0.0, 0.0, 1.22), lens=44)
key_cam(cam, END, (1.75, -2.30, 1.42), (0.0, 0.0, 1.24), lens=44)         # orbit to 3/4, full head in frame
for fc in cam.animation_data.action.fcurves:
    for kp in fc.keyframe_points: kp.interpolation = 'BEZIER'; kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
foc = cinematic(cam, focus=(0.6, -0.05, 1.15), fstop=2.4)
for f, loc in ((1, (0.75, -0.1, 1.15)), (FLY0, (0.75, -0.1, 1.15)), (FLY1, (0.0, -0.15, 1.2))):
    foc.location = loc; foc.keyframe_insert('location', frame=f)
sc.frame_start, sc.frame_end = 1, END

t = time.time()
for f in range(1, END + 1):
    sc.frame_set(f)
    if f % 40 == 0: print('SIM', f, round(time.time() - t, 1), flush=True)
sc.render.image_settings.file_format = 'PNG'
if test and not os.environ.get('CLIP'):
    for f in tuple(int(x) for x in os.environ.get('FR', '20,60,90,118,126,138,170,240,252,360').split(',')):
        sc.frame_set(f); sc.render.filepath = os.path.join(out, 'test_%04d.png' % f); bpy.ops.render.render(write_still=True)
else:
    sc.frame_start = int(os.environ.get('START', '1')); sc.frame_step = int(os.environ.get('STEP', 1))
    sc.render.filepath = os.path.join(out, 'f_'); bpy.ops.render.render(animation=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'shot_sew.blend'))
