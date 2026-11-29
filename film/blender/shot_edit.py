# Shot 6 "Edit 2D, 3D follows": the settled tee morphs as the 2D pattern is edited (hem up 8 cm, sleeves up 5 cm),
# then F13 regenerates the fabric top-down: cobalt, then the tonal F13 monogram. Right half of a split screen.
# blender -b --factory-startup --python shot_edit.py -- <out_dir> [test]
import bpy, sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from scene import *
from garment import TEX

out = sys.argv[sys.argv.index('--') + 1]; test = 'test' in sys.argv
os.makedirs(out, exist_ok=True)
R = os.path.join(os.path.dirname(__file__), '..', 'renders')
A = json.load(open(os.path.join(R, 'state_A.json')))['co']
H = json.load(open(os.path.join(R, 'state_H.json')))['co']
Bc = json.load(open(os.path.join(R, 'state_B.json')))['co']

# timing (local frames, 30 fps) — the HTML left half uses the same numbers (see compositions/edit.html)
HEM0, HEM1, SLV0, SLV1, COL0, COL1, MONO0, MONO1, END = 24, 60, 72, 106, 120, 150, 166, 198, 270

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = studio(res=(480, 540) if test else (960, 1080), samples=32 if test else 96)
body = mannequin()
tee, seams, p = build_tee(name='Tee')
me = tee.data
for i, c in enumerate(A): me.vertices[i].co = c
tee.shape_key_add(name='Basis')
kh = tee.shape_key_add(name='Hem'); kb = tee.shape_key_add(name='Both')
for i in range(len(A)): kh.data[i].co = H[i]; kb.data[i].co = Bc[i]
def key(k, f, v): k.value = v; k.keyframe_insert('value', frame=f)
key(kh, HEM0, 0); key(kh, HEM1, 1); key(kh, SLV0, 1); key(kh, SLV1, 0)
key(kb, SLV0, 0); key(kb, SLV1, 1)

def edit_jersey(name, with_print):
    m = bpy.data.materials.new(name); m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links
    b = N['Principled BSDF']; b.inputs['Roughness'].default_value = 0.92; b.inputs['Sheen'].default_value = 0.6
    b.inputs['Sheen Tint'].default_value = 0.6; b.inputs['Specular'].default_value = 0.25
    uvn = N.new('ShaderNodeUVMap'); uvn.uv_map = 'UVMap'
    cream = N.new('ShaderNodeRGB'); cream.outputs[0].default_value = (*CREAM, 1)
    cob = N.new('ShaderNodeRGB'); cob.outputs[0].default_value = (*srgb('#2747A0'), 1)
    mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (4.5, 4.5, 1); L.new(uvn.outputs[0], mp.inputs[0])
    mono = N.new('ShaderNodeTexImage'); mono.image = bpy.data.images.load(os.path.join(TEX, 'mono.png')); mono.interpolation = 'Cubic'
    L.new(mp.outputs[0], mono.inputs[0])
    tc = N.new('ShaderNodeTexCoord'); sp = N.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Object'], sp.inputs[0])
    def wipe(nm):
        v = N.new('ShaderNodeValue'); v.name = nm; v.outputs[0].default_value = 2.0
        lo = N.new('ShaderNodeMath'); lo.operation = 'SUBTRACT'; lo.inputs[1].default_value = 0.025; L.new(v.outputs[0], lo.inputs[0])
        hi = N.new('ShaderNodeMath'); hi.operation = 'ADD'; hi.inputs[1].default_value = 0.025; L.new(v.outputs[0], hi.inputs[0])
        mr = N.new('ShaderNodeMapRange'); mr.interpolation_type = 'SMOOTHSTEP'
        L.new(sp.outputs['Z'], mr.inputs[0]); L.new(lo.outputs[0], mr.inputs[1]); L.new(hi.outputs[0], mr.inputs[2])
        return mr.outputs[0]
    f1 = wipe('Wipe1'); f2 = wipe('Wipe2')
    c1 = N.new('ShaderNodeMixRGB'); L.new(f1, c1.inputs[0]); L.new(cream.outputs[0], c1.inputs[1]); L.new(cob.outputs[0], c1.inputs[2])
    mono_lin = N.new('ShaderNodeMixRGB'); mono_lin.blend_type = 'MULTIPLY'; mono_lin.inputs[0].default_value = 1.0
    L.new(mono.outputs[0], mono_lin.inputs[1]); mono_lin.inputs[2].default_value = (1.1, 1.1, 1.18, 1)
    c2 = N.new('ShaderNodeMixRGB'); L.new(f2, c2.inputs[0]); L.new(c1.outputs[0], c2.inputs[1]); L.new(mono_lin.outputs[0], c2.inputs[2])
    base = c2.outputs[0]
    if with_print:
        pm = N.new('ShaderNodeMapping'); pm.vector_type = 'TEXTURE'; size = 0.09
        pm.inputs['Location'].default_value = (0.6 - size / 2, 0.575 - size / 2, 0); pm.inputs['Scale'].default_value = (size, size, 1)
        L.new(uvn.outputs[0], pm.inputs[0])
        pt = N.new('ShaderNodeTexImage'); pt.image = bpy.data.images.load(os.path.join(TEX, 'print_f13.png')); pt.extension = 'CLIP'
        L.new(pm.outputs[0], pt.inputs[0])
        inv = N.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1.0; L.new(f1, inv.inputs[1])
        amt = N.new('ShaderNodeMath'); amt.operation = 'MULTIPLY'; L.new(pt.outputs['Alpha'], amt.inputs[0]); L.new(inv.outputs[0], amt.inputs[1])
        pmx = N.new('ShaderNodeMixRGB'); L.new(amt.outputs[0], pmx.inputs[0]); L.new(base, pmx.inputs[1]); L.new(pt.outputs[0], pmx.inputs[2]); base = pmx.outputs[0]
    L.new(base, b.inputs['Base Color'])
    w = N.new('ShaderNodeTexWave'); w.wave_type = 'BANDS'; w.bands_direction = 'X'; w.inputs['Scale'].default_value = 420; w.inputs['Distortion'].default_value = 2
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 900; nz.inputs['Detail'].default_value = 4
    L.new(uvn.outputs[0], w.inputs[0]); L.new(uvn.outputs[0], nz.inputs[0])
    add = N.new('ShaderNodeMath'); add.operation = 'ADD'; L.new(w.outputs[1], add.inputs[0]); L.new(nz.outputs[0], add.inputs[1])
    bump = N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.12; bump.inputs['Distance'].default_value = 0.0006
    L.new(add.outputs[0], bump.inputs['Height']); L.new(bump.outputs[0], b.inputs['Normal'])
    for nm, f0, f1_ in (('Wipe1', COL0, COL1), ('Wipe2', MONO0, MONO1)):
        s = N[nm].outputs[0]
        s.default_value = 1.72; s.keyframe_insert('default_value', frame=f0)
        s.default_value = 0.68; s.keyframe_insert('default_value', frame=f1_)
    return m

mf = edit_jersey('EditFront', True); mr = edit_jersey('EditRest', False)
me.materials.append(mf); me.materials.append(mr); me.materials.append(mr)
finish(tee)

cam = camera(lens=42)
key_cam(cam, 1, (-0.50, -1.62, 1.36), (0.0, 0.0, 1.17))
key_cam(cam, END, (0.62, -1.58, 1.38), (0.0, 0.0, 1.17))
for fc in cam.animation_data.action.fcurves:
    for k in fc.keyframe_points: k.interpolation = 'LINEAR'
sc.frame_start, sc.frame_end = 1, END
sc.render.image_settings.file_format = 'PNG'
if test:
    for f in (1, 60, 106, 135, 150, 182, 270):
        sc.frame_set(f); sc.render.filepath = os.path.join(out, 'test_%04d.png' % f); bpy.ops.render.render(write_still=True)
else:
    sc.render.filepath = os.path.join(out, 'f_'); bpy.ops.render.render(animation=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'shot_edit.blend'))
