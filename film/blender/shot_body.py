# Shot "Say it -> F13 draws it on the body": the chrome form turns; the tee's outline (its settled shape)
# draws onto the body as glowing cobalt lines, piece by piece, then each piece fills in as a translucent panel.
# blender -b --factory-startup --python shot_body.py -- <out_dir> [test]
import bpy, bmesh, sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from scene import *

out = sys.argv[sys.argv.index('--') + 1]; test = 'test' in sys.argv
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = studio(res=(960, 540) if test else (1920, 1080), samples=int(os.environ.get('SAMPLES', 8 if test else 64)))
# film 7.48-16.48 s: clicks on beats (15 f), outlines ride the build, fill floods on the drop (15.48 s = local f240)
END = 270; DROP = 240
sc.frame_start, sc.frame_end = 1, END
body = mannequin()
tee, seams, p = tee_with_materials()
R = os.path.join(os.path.dirname(__file__), '..', 'renders')
co = json.load(open(os.path.join(R, 'state_A.json')))['co']
for v, c in zip(tee.data.vertices, co): v.co = c
from garment import NX, N_LOW, N_ARM
from mathutils import Vector as V3
_fs = tee['lay_front'][0]; _F = lambda j, i: V3(tee.data.vertices[_fs + j * (NX + 1) + i].co)
LM = dict(NECK=_F(N_LOW + N_ARM, NX // 2), SHOULDER=_F(N_LOW + N_ARM, NX), SIDE=_F(N_LOW, NX), HEM=_F(0, NX))

def emissive(name, hexc, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links
    for n in list(N): N.remove(n)
    e = N.new('ShaderNodeEmission'); e.inputs[0].default_value = (*srgb(hexc), 1); e.inputs[1].default_value = strength
    o = N.new('ShaderNodeOutputMaterial'); L.new(e.outputs[0], o.inputs[0]); m.shadow_method = 'NONE'
    return m

def panel(name, hexc):
    m = bpy.data.materials.new(name); m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links
    b = N['Principled BSDF']; b.inputs['Base Color'].default_value = (*srgb(hexc), 1); b.inputs['Roughness'].default_value = 0.5
    b.inputs['Emission Color'].default_value = (*srgb(hexc), 1); b.inputs['Emission Strength'].default_value = 0.35
    tr = N.new('ShaderNodeBsdfTransparent'); mx = N.new('ShaderNodeMixShader'); mx.name = 'Show'
    L.new(tr.outputs[0], mx.inputs[1]); L.new(b.outputs[0], mx.inputs[2]); L.new(mx.outputs[0], N['Material Output'].inputs[0])
    mx.inputs[0].default_value = 0.0
    m.blend_method = 'BLEND'; m.shadow_method = 'NONE'; m.show_transparent_back = False; m.surface_render_method = 'BLENDED'
    return m

line_mat = emissive('Line', '#0b0c0e', 1.0)   # ink lines (site accent is ink)
# piece order and timing: (key, draw start, draw end, fill start, fill colour)
PIECES = [('front', 30, 135, DROP, '#FFFFFF'), ('sleeveL', 135, 195, DROP + 2, '#FFFFFF'), ('sleeveR', 150, 210, DROP + 4, '#FFFFFF'), ('back', 165, 228, DROP + 6, '#FFFFFF')]
me = tee.data
for key, d0, d1, f0, col in PIECES:
    start, n = tee['lay_' + key]
    vs = set(range(start, start + n))
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    kill = [v for v in bm.verts if v.index not in vs]
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    # fill panel = the piece's faces
    pm = bpy.data.meshes.new('Fill_' + key); bm.to_mesh(pm)
    po = bpy.data.objects.new('Fill_' + key, pm); sc.collection.objects.link(po)
    pmat = panel('Panel_' + key, col); pm.materials.clear(); pm.materials.append(pmat)
    for poly in pm.polygons: poly.material_index = 0; poly.use_smooth = True
    s = pmat.node_tree.nodes['Show'].inputs[0]
    s.default_value = 0.0; s.keyframe_insert('default_value', frame=f0)
    po.hide_render = True; po.keyframe_insert('hide_render', frame=f0)
    po.hide_render = False; po.keyframe_insert('hide_render', frame=f0 + 1)
    s.default_value = 0.5; s.keyframe_insert('default_value', frame=f0 + 5)
    # outline = the piece's boundary loop, walked in order and smoothed, as one cyclic spline that draws on
    edges = [e for e in bm.edges if e.is_boundary]
    adj = {}
    for e in edges:
        a_, b_ = e.verts
        adj.setdefault(a_.index, []).append(b_.index); adj.setdefault(b_.index, []).append(a_.index)
    pos = {v.index: v.co.copy() for v in bm.verts}
    # start at the lowest point on the hem/cuff nearest the centre so the pen begins at the bottom
    s0 = min(adj, key=lambda i: (pos[i].z * 4 + abs(pos[i].x)))
    loop = [s0]; prev = None; cur = s0
    while True:
        nxt = [k for k in adj[cur] if k != prev]
        if not nxt or nxt[0] == s0: break
        prev, cur = cur, nxt[0]; loop.append(cur)
        if len(loop) > len(adj) + 2: break
    bm.free()
    pts = [pos[i].copy() for i in loop]
    for _ in range(8):
        pts = [pts[i] * 0.5 + (pts[i - 1] + pts[(i + 1) % len(pts)]) * 0.25 for i in range(len(pts))]
    pts = pts + [pts[0].copy()]          # closed by a repeated point: 4.2 ignores bevel factors on cyclic splines
    cu = bpy.data.curves.new('Line_' + key, 'CURVE'); cu.dimensions = '3D'
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for k, q in enumerate(pts): sp.points[k].co = (q.x, q.y, q.z, 1)
    eo = bpy.data.objects.new('Line_' + key, cu); sc.collection.objects.link(eo)
    cu.bevel_depth = 0.0048; cu.bevel_resolution = 3; cu.use_fill_caps = True
    cu.bevel_factor_mapping_end = 'SPLINE'; cu.materials.append(line_mat)
    cu.bevel_factor_end = 0.004; cu.keyframe_insert('bevel_factor_end', frame=d0)
    eo.hide_render = True; eo.keyframe_insert('hide_render', frame=d0 - 1)
    eo.hide_render = False; eo.keyframe_insert('hide_render', frame=d0)
    cu.bevel_factor_end = 1.0; cu.keyframe_insert('bevel_factor_end', frame=d1)
bpy.data.objects.remove(tee, do_unlink=True)

cam = camera(lens=50)
# slow push-in across the build, then a punch-in on the drop
key_cam(cam, 1, (-0.70, -3.10, 1.42), (0.0, 0.0, 1.22), lens=50)
key_cam(cam, DROP - 1, (-0.28, -2.55, 1.36), (0.0, 0.0, 1.20), lens=52)
key_cam(cam, DROP + 5, (-0.20, -2.05, 1.33), (0.0, 0.0, 1.18), lens=56)
key_cam(cam, END, (0.05, -1.95, 1.32), (0.0, 0.0, 1.18), lens=56)
for fc in cam.animation_data.action.fcurves:
    for k in fc.keyframe_points: k.interpolation = 'BEZIER'; k.handle_left_type = k.handle_right_type = 'AUTO_CLAMPED'
cinematic(cam, focus=(0.0, -0.15, 1.25), fstop=2.2)
# screen-space landmarks for the HTML cursor / click points / labels
from bpy_extras.object_utils import world_to_camera_view
track = {}
for f in range(1, END + 1):
    sc.frame_set(f); track[f] = {k: [round(c, 4) for c in world_to_camera_view(sc, cam, v)[:2]] for k, v in LM.items()}
json.dump({'end': END, 'drop': DROP, 'clicks': {'NECK': 30, 'SHOULDER': 45, 'SIDE': 75, 'HEM': 105}, 'track': track},
          open(os.path.join(out, 'track.json'), 'w'))
sc.render.image_settings.file_format = 'PNG'
if test and not os.environ.get('CLIP'):
    for f in ((1,) if os.environ.get('DBG') else tuple(int(x) for x in os.environ.get('FR', '30,75,120,180,228,241,246,270').split(','))):
        sc.frame_set(f); print('DBGX', f, [(o.name, o.hide_render) for o in sc.objects if o.name.startswith('Fill_')], [(o.name, round(o.data.bevel_factor_end, 2)) for o in sc.objects if o.name.startswith('Line_')], [round(m.node_tree.nodes['Show'].inputs[0].default_value, 2) for m in bpy.data.materials if m.name.startswith('Panel_')]); sc.render.filepath = os.path.join(out, 'test_%04d.png' % f); bpy.ops.render.render(write_still=True)
else:
    sc.frame_step = int(os.environ.get('STEP', 1))
    sc.render.filepath = os.path.join(out, 'f_'); bpy.ops.render.render(animation=True)
