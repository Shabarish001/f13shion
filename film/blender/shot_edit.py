# Shot 7 "Change anything" (film 35.48-45.48 s, 300 f): the pattern floats flat beside the form; the cursor drags its hem
# up 8 cm and its sleeves up 5 cm and the tee on the body follows on the same frames (shape keys A -> H -> B from settled
# states); on 39.48 both snap cream -> cobalt; on 40.48 the tonal F13 monogram wipes down.
# blender -b --factory-startup --python shot_edit.py -- <out_dir> [test]    env: CLIP=1 STEP=n SAMPLES=n FR=a,b
import bpy, sys, os, json, math
sys.path.insert(0, os.path.dirname(__file__))
from scene import *
from garment import TEX, P, flat_positions

out = sys.argv[sys.argv.index('--') + 1]; test = 'test' in sys.argv
os.makedirs(out, exist_ok=True)
R = os.path.join(os.path.dirname(__file__), '..', 'renders')
A = json.load(open(os.path.join(R, 'state_A.json')))['co']
H = json.load(open(os.path.join(R, 'state_H.json')))['co']
Bc = json.load(open(os.path.join(R, 'state_B.json')))['co']

HEM0, HEM1, SLV0, SLV1, SNAP, MONO0, MONO1, END = 30, 64, 60, 88, 120, 150, 176, 300

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = studio(res=(960, 540) if test else (1920, 1080), samples=int(os.environ.get('SAMPLES', 8 if test else 64)))
body = mannequin()

def key(k, f, v): k.value = v; k.keyframe_insert('value', frame=f)
def morph(ob, cA, cH, cB):
    me = ob.data
    for i, c in enumerate(cA): me.vertices[i].co = c
    ob.shape_key_add(name='Basis'); kh = ob.shape_key_add(name='Hem'); kb = ob.shape_key_add(name='Both')
    for i in range(len(cA)): kh.data[i].co = cH[i]; kb.data[i].co = cB[i]
    key(kh, HEM0, 0); key(kh, HEM1, 1); key(kh, SLV0, 1); key(kh, SLV1, 0); key(kb, SLV0, 0); key(kb, SLV1, 1)
    for fc in me.shape_keys.animation_data.action.fcurves:
        for kp in fc.keyframe_points: kp.interpolation = 'BEZIER'; kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'

# the tee on the body
tee, seams, p = build_tee(name='Tee')
morph(tee, A, H, Bc)
# the floating pattern: same topology, flat layouts of the three variants (each built from its own pattern numbers)
OR, SCL, YAW = (1.02, -0.02, 0.98), 0.62, math.radians(-24)
W = 2 * P['HALF_W'] / 100.0; C = 2 * P['ARM'] / 100.0
grid = {'back': (-W / 2 - 0.05, 0.0), 'front': (W / 2 + 0.05, 0.0), 'sleeveR': (-C / 2 - 0.12, -0.42), 'sleeveL': (C / 2 + 0.12, -0.42)}
flats = []
for prm in ({}, {'LEN': P['LEN'] - 8}, {'LEN': P['LEN'] - 8, 'SLV_LEN': P['SLV_LEN'] - 5}):
    t_, _, p_ = build_tee(prm, name='Tmp')
    flats.append([tuple(v) for v in flat_positions(t_, p_, origin=OR, scale=SCL, place=grid, yaw=YAW)])
    bpy.data.objects.remove(t_, do_unlink=True)
pat, _, _ = build_tee(name='Pattern')
morph(pat, *flats)

def edit_jersey(name, with_print):
    m = bpy.data.materials.new(name); m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links
    b = N['Principled BSDF']; b.inputs['Roughness'].default_value = 0.9; b.inputs['Sheen Weight'].default_value = 0.4
    b.inputs['Specular IOR Level'].default_value = 0.25
    uvn = N.new('ShaderNodeUVMap'); uvn.uv_map = 'UVMap'
    cream = N.new('ShaderNodeRGB'); cream.outputs[0].default_value = (*CREAM, 1)
    cob = N.new('ShaderNodeRGB'); cob.outputs[0].default_value = (*srgb('#1B2F6E'), 1)   # reads as #2A4A8F under the key
    mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (4.5, 4.5, 1); L.new(uvn.outputs[0], mp.inputs[0])
    mono = N.new('ShaderNodeTexImage'); mono.image = bpy.data.images.load(os.path.join(TEX, 'mono.png'), check_existing=True); mono.interpolation = 'Cubic'
    L.new(mp.outputs[0], mono.inputs[0])
    snap = N.new('ShaderNodeValue'); snap.name = 'Snap'
    c1 = N.new('ShaderNodeMixRGB'); L.new(snap.outputs[0], c1.inputs[0]); L.new(cream.outputs[0], c1.inputs[1]); L.new(cob.outputs[0], c1.inputs[2])
    # monogram wipe top-down along pattern height (UV v)
    sep = N.new('ShaderNodeSeparateXYZ'); L.new(uvn.outputs[0], sep.inputs[0])
    wv = N.new('ShaderNodeValue'); wv.name = 'Wipe'
    mr = N.new('ShaderNodeMapRange'); mr.interpolation_type = 'SMOOTHSTEP'
    L.new(sep.outputs['Y'], mr.inputs[0]); lo = N.new('ShaderNodeMath'); lo.operation = 'SUBTRACT'; lo.inputs[1].default_value = 0.02
    L.new(wv.outputs[0], lo.inputs[0]); L.new(lo.outputs[0], mr.inputs[1]); L.new(wv.outputs[0], mr.inputs[2])
    mono_lin = N.new('ShaderNodeMixRGB'); mono_lin.blend_type = 'MULTIPLY'; mono_lin.inputs[0].default_value = 1.0
    L.new(mono.outputs[0], mono_lin.inputs[1]); mono_lin.inputs[2].default_value = (1.1, 1.1, 1.18, 1)
    c2 = N.new('ShaderNodeMixRGB'); L.new(mr.outputs[0], c2.inputs[0]); L.new(c1.outputs[0], c2.inputs[1]); L.new(mono_lin.outputs[0], c2.inputs[2])
    base = c2.outputs[0]
    if with_print:
        pm = N.new('ShaderNodeMapping'); pm.vector_type = 'TEXTURE'; size = 0.09
        pm.inputs['Location'].default_value = (0.6 - size / 2, 0.46 - size / 2, 0); pm.inputs['Scale'].default_value = (size, size, 1)
        L.new(uvn.outputs[0], pm.inputs[0])
        pt = N.new('ShaderNodeTexImage'); pt.image = bpy.data.images.load(os.path.join(TEX, 'print_f13.png'), check_existing=True); pt.extension = 'CLIP'
        L.new(pm.outputs[0], pt.inputs[0])
        inv = N.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1.0; L.new(snap.outputs[0], inv.inputs[1])
        amt = N.new('ShaderNodeMath'); amt.operation = 'MULTIPLY'; L.new(pt.outputs['Alpha'], amt.inputs[0]); L.new(inv.outputs[0], amt.inputs[1])
        pmx = N.new('ShaderNodeMixRGB'); L.new(amt.outputs[0], pmx.inputs[0]); L.new(base, pmx.inputs[1]); L.new(pt.outputs[0], pmx.inputs[2]); base = pmx.outputs[0]
    L.new(base, b.inputs['Base Color'])
    w = N.new('ShaderNodeTexWave'); w.wave_type = 'BANDS'; w.bands_direction = 'X'; w.inputs['Scale'].default_value = 420; w.inputs['Distortion'].default_value = 2
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 900; nz.inputs['Detail'].default_value = 4
    L.new(uvn.outputs[0], w.inputs[0]); L.new(uvn.outputs[0], nz.inputs[0])
    add = N.new('ShaderNodeMath'); add.operation = 'ADD'; L.new(w.outputs[1], add.inputs[0]); L.new(nz.outputs[0], add.inputs[1])
    bump = N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.12; bump.inputs['Distance'].default_value = 0.0006
    L.new(add.outputs[0], bump.inputs['Height']); L.new(bump.outputs[0], b.inputs['Normal'])
    s = snap.outputs[0]
    for f, v in ((1, 0.0), (SNAP - 1, 0.0), (SNAP + 2, 1.0)): s.default_value = v; s.keyframe_insert('default_value', frame=f)
    s = wv.outputs[0]
    for f, v in ((1, 1.3), (MONO0, 1.3), (MONO1, -0.05)): s.default_value = v; s.keyframe_insert('default_value', frame=f)
    return m

mf = edit_jersey('EditFront', True); mr_ = edit_jersey('EditRest', False)
for ob in (tee, pat):
    ob.data.materials.append(mf); ob.data.materials.append(mr_); ob.data.materials.append(mr_)
finish(tee); finish(pat, thickness=0.0016)
light_sweep(SNAP, SNAP + 16, z=1.25, energy=4500)

cam = camera(lens=42)
key_cam(cam, 1, (0.62, -3.15, 1.24), (0.50, 0.0, 1.10), lens=42)
key_cam(cam, SNAP, (0.55, -2.95, 1.24), (0.48, 0.0, 1.10), lens=43)
key_cam(cam, END, (0.80, -2.75, 1.26), (0.46, 0.0, 1.10), lens=44)
for fc in cam.animation_data.action.fcurves:
    for kp in fc.keyframe_points: kp.interpolation = 'BEZIER'; kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
cinematic(cam, focus=(0.45, -0.1, 1.1), fstop=3.2)
sc.frame_start, sc.frame_end = 1, END

# screen-space handles for the HTML cursor: the floating front piece's hem centre and the sleeve cuff
from bpy_extras.object_utils import world_to_camera_view
from garment import NX
fs = pat['lay_front'][0]; ss, sn = pat['lay_sleeveL']
def pt_eval(ob, idx):
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()); return ev.matrix_world @ ev.data.vertices[idx].co
track = {}
for f in range(1, END + 1):
    sc.frame_set(f)
    # before modifiers: read shape-key mix directly from the basis + keys
    kb = pat.data.shape_keys.key_blocks
    def mix(i):
        b = kb['Basis'].data[i].co
        return b + (kb['Hem'].data[i].co - b) * kb['Hem'].value + (kb['Both'].data[i].co - b) * kb['Both'].value
    hem = mix(fs + NX // 2); cuff = mix(ss + sn - 1 - 16)
    track[f] = {k: [round(c, 4) for c in world_to_camera_view(sc, cam, v)[:2]] for k, v in (('HEM', hem), ('CUFF', cuff))}
json.dump({'end': END, 'marks': dict(HEM=[HEM0, HEM1], SLEEVE=[SLV0, SLV1], SNAP=SNAP, MONO=[MONO0, MONO1]), 'track': track},
          open(os.path.join(out, 'track.json'), 'w'))
if os.environ.get('TRACK_ONLY'): print('TRACK', os.path.join(out, 'track.json')); sys.exit(0)

sc.render.image_settings.file_format = 'PNG'
if test and not os.environ.get('CLIP'):
    for f in tuple(int(x) for x in os.environ.get('FR', '1,64,88,121,176,300').split(',')):
        sc.frame_set(f); sc.render.filepath = os.path.join(out, 'test_%04d.png' % f); bpy.ops.render.render(write_still=True)
else:
    sc.frame_step = int(os.environ.get('STEP', 1))
    sc.render.filepath = os.path.join(out, 'f_'); bpy.ops.render.render(animation=True)
