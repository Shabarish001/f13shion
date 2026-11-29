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
    """Frosted translucent panel: mostly clear in the middle so the chrome shows through, whiter at the grazing edges."""
    m = bpy.data.materials.new(name); m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links
    b = N['Principled BSDF']; b.inputs['Base Color'].default_value = (*srgb(hexc), 1); b.inputs['Roughness'].default_value = 0.35
    b.inputs['Emission Color'].default_value = (*srgb(hexc), 1); b.inputs['Emission Strength'].default_value = 0.25
    lw = N.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = 0.35
    edge = N.new('ShaderNodeMapRange'); edge.inputs[1].default_value = 0.0; edge.inputs[2].default_value = 1.0
    edge.inputs[3].default_value = 0.10; edge.inputs[4].default_value = 0.80; L.new(lw.outputs['Facing'], edge.inputs[0])
    sv = N.new('ShaderNodeValue'); sv.name = 'ShowV'; sv.outputs[0].default_value = 0.0
    mul = N.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; L.new(edge.outputs[0], mul.inputs[0]); L.new(sv.outputs[0], mul.inputs[1])
    tr = N.new('ShaderNodeBsdfTransparent'); mx = N.new('ShaderNodeMixShader'); mx.name = 'Show'
    L.new(mul.outputs[0], mx.inputs[0]); L.new(tr.outputs[0], mx.inputs[1]); L.new(b.outputs[0], mx.inputs[2]); L.new(mx.outputs[0], N['Material Output'].inputs[0])
    m.blend_method = 'BLEND'; m.shadow_method = 'NONE'; m.show_transparent_back = False; m.surface_render_method = 'BLENDED'
    return m

# strokes and fills hug the body: body panels cast toward the centre axis, sleeves snap to the nearest arm surface
from mathutils.bvhtree import BVHTree
from mathutils import Vector
_bvh = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
_bm = body.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
_AV = [v.co.copy() for v in _bm.vertices]
_AP = [list(pl.vertices) for pl in _bm.polygons if all(abs(_AV[i].x) > 0.25 and _AV[i].z > 0.95 for i in pl.vertices)]
_arm = BVHTree.FromPolygons(_AV, _AP)                 # arms only: sleeve strokes can never land on the torso
_TP = [list(pl.vertices) for pl in _bm.polygons if not all(abs(_AV[i].x) > 0.25 and _AV[i].z > 0.95 for i in pl.vertices)]
_torso = BVHTree.FromPolygons(_AV, _TP)               # torso only: body-panel strokes never land on the arms
ARM_D = Vector((0.62, -0.42, -0.70)).normalized()
def hug(q, sleeve, off):
    """Body panels: cast toward the body's centre axis (hem clamped to the hip line). Sleeves: cast toward the upper-arm
    axis of their side (so no point jumps from arm to torso)."""
    q = q.copy()
    if sleeve:
        loc, nor, _, _ = _arm.find_nearest(q)
        return loc + nor * off if loc is not None else q
    q.z = max(q.z, 0.93); tgt = Vector((0.0, -0.02, q.z))
    d = tgt - q
    if d.length > 1e-4:
        dn = d.normalized(); hit = _torso.ray_cast(q - dn * 0.3, dn, 1.5)
        if hit[0] is not None: return hit[0] + hit[1] * off
    loc, nor, _, _ = _torso.find_nearest(q)
    return loc + nor * off if loc is not None else q

LM = {k: hug(v, False, 0.006) for k, v in LM.items()}   # click points sit on the hugged strokes
line_mat = emissive('Line', '#0b0c0e', 1.0)   # ink lines (site accent is ink)
# piece order and timing: (key, draw start, draw end, fill start, fill colour)
PIECES = [('front', 30, 135, DROP, '#FFFFFF'), ('sleeveL', 135, 195, DROP + 2, '#FFFFFF'), ('sleeveR', 150, 210, DROP + 4, '#FFFFFF'), ('back', None, None, DROP + 6, '#FFFFFF')]
me = tee.data
for key, d0, d1, f0, col in PIECES:
    start, n = tee['lay_' + key]
    vs = set(range(start, start + n))
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    kill = [v for v in bm.verts if v.index not in vs]
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    # fill panel = the piece's faces
    for v in bm.verts: v.co = hug(v.co, key.startswith('sleeve'), 0.004)
    pm = bpy.data.meshes.new('Fill_' + key); bm.to_mesh(pm)
    po = bpy.data.objects.new('Fill_' + key, pm); sc.collection.objects.link(po)
    pmat = panel('Panel_' + key, col); pm.materials.clear(); pm.materials.append(pmat)
    for poly in pm.polygons: poly.material_index = 0; poly.use_smooth = True
    s = pmat.node_tree.nodes['ShowV'].outputs[0]
    s.default_value = 0.0; s.keyframe_insert('default_value', frame=f0)
    po.hide_render = True; po.keyframe_insert('hide_render', frame=f0)
    po.hide_render = False; po.keyframe_insert('hide_render', frame=f0 + 1)
    s.default_value = 1.0; s.keyframe_insert('default_value', frame=f0 + 5)
    # outline = the piece's boundary loop, walked in order and smoothed, as one cyclic spline that draws on
    if d0 is None: bm.free(); continue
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
    pts = [hug(q, key.startswith('sleeve'), 0.006) for q in pts]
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
# slow orbit (left -> right) with a push across the build; punch-in on the drop, head kept in frame
key_cam(cam, 1, (-1.15, -3.05, 1.40), (0.0, 0.0, 1.22), lens=48)
key_cam(cam, DROP - 1, (-0.35, -2.70, 1.36), (0.0, 0.0, 1.22), lens=50)
key_cam(cam, DROP + 4, (-0.28, -2.45, 1.40), (0.0, 0.0, 1.30), lens=46)
key_cam(cam, END, (0.20, -2.40, 1.40), (0.0, 0.0, 1.30), lens=46)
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
if os.environ.get('TRACK_ONLY'): print('TRACK', os.path.join(out, 'track.json')); sys.exit(0)
sc.render.image_settings.file_format = 'PNG'
if test and not os.environ.get('CLIP'):
    for f in ((1,) if os.environ.get('DBG') else tuple(int(x) for x in os.environ.get('FR', '30,75,120,180,228,241,246,270').split(','))):
        sc.frame_set(f); print('DBGX', f, [(o.name, o.hide_render) for o in sc.objects if o.name.startswith('Fill_')], [(o.name, round(o.data.bevel_factor_end, 2)) for o in sc.objects if o.name.startswith('Line_')], [round(m.node_tree.nodes['Show'].inputs[0].default_value, 2) for m in bpy.data.materials if m.name.startswith('Panel_')]); sc.render.filepath = os.path.join(out, 'test_%04d.png' % f); bpy.ops.render.render(write_still=True)
else:
    sc.frame_step = int(os.environ.get('STEP', 1))
    sc.render.filepath = os.path.join(out, 'f_'); bpy.ops.render.render(animation=True)
