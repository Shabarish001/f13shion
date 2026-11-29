# Oversized drop-shoulder tee from four flat pattern pieces (cm), pre-curved around the body and pulled together by
# cloth sewing springs. Row/column counts are fixed so variants (cropped, shorter sleeves) share one topology and can
# be morphed into each other. Everything is generated here; no imported garment assets.
import bpy, bmesh, math, os
from mathutils import Vector

# oversized boxy tee (Luc's notes 2026-11-29: reads as a tee, not a poncho): 54 cm flat chest, hem at the hips, sleeve to
# the elbow; EA/EBF/EBB = body-tube section (m) under the chest so the side seams sit close under the arms
P = dict(HALF_W=27.0, LEN=66.0, ARM=21.0, NECK_W=10.0, NECK_DROP_F=9.0, NECK_DROP_B=2.0, RISE=3.0,
         SLV_LEN=22.0, CUFF=0.92, EA=0.24, EBF=0.175, EBB=0.15)
NX, N_LOW, N_ARM, N_SLV = 39, 30, 15, 16
HEM_Z = 0.80
TEX = os.path.join(os.path.dirname(__file__), '..', 'assets', 'tex')

def shoulder_z(ax):
    """Measured top of the MakeHuman form's shoulder line (z, m) at |x| (m); extrapolated down the arm past 0.24."""
    T = [(0.06, 1.585), (0.08, 1.563), (0.10, 1.547), (0.12, 1.539), (0.15, 1.527), (0.18, 1.517), (0.21, 1.504), (0.24, 1.484)]
    if ax <= T[0][0]: return T[0][1]
    for (x0, z0), (x1, z1) in zip(T, T[1:]):
        if ax <= x1: return z0 + (z1 - z0) * (ax - x0) / (x1 - x0)
    return T[-1][1] - (ax - T[-1][0]) * 0.85

def top_y(x, p, drop):
    ax = abs(x)
    if ax >= p['NECK_W']:
        return p['LEN'] + p['RISE'] * (p['HALF_W'] - ax) / (p['HALF_W'] - p['NECK_W'])
    t = ax / p['NECK_W']
    return p['LEN'] + p['RISE'] - drop * math.sqrt(max(0.0, 1 - t * t))

def body_pts(p, drop):
    ny = N_LOW + N_ARM; arm_y = p['LEN'] - p['ARM']
    pts = []
    for j in range(ny + 1):
        row = []
        ys = arm_y * j / N_LOW if j <= N_LOW else arm_y + p['ARM'] * (j - N_LOW) / N_ARM
        for i in range(NX + 1):
            x = -p['HALF_W'] + 2 * p['HALF_W'] * i / NX
            row.append((x, ys / p['LEN'] * top_y(x, p, drop)))
        pts.append(row)
    return pts

def sleeve_pts(p):
    ncol = 2 * (N_ARM + 1); circ = 2 * p['ARM']
    pts = []
    for r in range(N_SLV + 1):
        w = circ * (1 - (1 - p['CUFF']) * r / N_SLV)
        pts.append([((c + 0.5) / ncol * w - w / 2, p['SLV_LEN'] * (1 - r / N_SLV)) for c in range(ncol)])
    return pts, ncol

def ellipse_point(s, a, b, cy, front):
    n = 500; acc = 0.0; prev = (0.0, -b if front else b)
    for k in range(1, n + 1):
        t = (math.pi / 2) * k / n
        q = (a * math.sin(t), (-b if front else b) * math.cos(t))
        acc += math.dist(q, prev); prev = q
        if acc >= abs(s): return (math.copysign(q[0], s), q[1] + cy)
    return (math.copysign(prev[0], s), prev[1] + cy)

def grid_mesh(name, pts2d, place, mat_index):
    me = bpy.data.meshes.new(name); bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')
    ny = len(pts2d) - 1; nx = len(pts2d[0]) - 1; V = [[None] * (nx + 1) for _ in range(ny + 1)]
    for j in range(ny + 1):
        for i in range(nx + 1):
            V[j][i] = bm.verts.new(place(i, j, *pts2d[j][i]))
    for j in range(ny):
        for i in range(nx):
            f = bm.faces.new((V[j][i], V[j][i + 1], V[j + 1][i + 1], V[j + 1][i])); f.material_index = mat_index; f.smooth = True
            for l, (jj, ii) in zip(f.loops, [(j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i)]):
                l[uv].uv = (pts2d[jj][ii][0] / 100.0 + 0.5, pts2d[jj][ii][1] / 100.0)
    bm.verts.index_update(); idx = [[V[j][i].index for i in range(nx + 1)] for j in range(ny + 1)]
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    return ob, idx

def build_tee(p=None, cy=-0.02, name='Tee'):
    p = dict(P, **(p or {}))
    ny = N_LOW + N_ARM
    parts = {}
    for side, drop, mi in (('front', p['NECK_DROP_F'], 0), ('back', p['NECK_DROP_B'], 1)):
        front = side == 'front'
        def place(i, j, x, y, front=front, drop=drop):
            # lower body: vertical tube (ellipse section). Top: folded over the shoulder along a quarter arc whose radius
            # is the column's depth from the centre plane, so the shoulder seam starts closed and arc length is kept.
            v = y / p['LEN']
            # tube section (m): EA/EBF/EBB below the chest, blending back to the wide armhole section near the armpit
            va = (p['LEN'] - p['ARM']) / p['LEN']; tt = min(1.0, max(0.0, (v - (va - 0.18)) / 0.18)); tt = tt * tt * (3 - 2 * tt)
            a0 = p.get('EA', 0.30); bf0 = p.get('EBF', 0.215); bb0 = p.get('EBB', 0.185)
            a = a0 + (0.30 - a0) * tt - 0.03 * max(0, v - 0.75) / 0.25
            b = ((bf0 + (0.215 - bf0) * tt) if front else (bb0 + (0.185 - bb0) * tt)) - 0.07 * max(0, v - 0.80) / 0.20
            px, py = ellipse_point(x / 100.0, a, b, cy, front)
            d = abs(py - cy); sgn = -1 if front else 1
            ax_ = abs(px)
            zs = shoulder_z(ax_) + 0.015
            line = (p['LEN'] + p['RISE'] * (p['HALF_W'] - min(abs(x), p['HALF_W'])) / (p['HALF_W'] - p['NECK_W'])) if abs(x) >= p['NECK_W'] else p['LEN'] + p['RISE']
            s_ = (line - y) / 100.0                      # distance below the (extended) shoulder line, metres
            arc = math.pi / 2 * d
            if d < 1e-4: return Vector((px, py, zs - s_))
            if s_ <= arc:
                th = s_ / d
                q = Vector((px, cy + sgn * d * math.sin(th), zs - d * (1 - math.cos(th))))
            else:
                q = Vector((px, py, zs - d - (s_ - arc)))
            if ax_ < 0.11:                               # keep the neckline outside the neck (smooth ellipse collar)
                rn = 0.085 * math.sqrt(1 - (ax_ / 0.11) ** 2)
                if abs(q.y - cy) < rn: q.y = cy + sgn * rn
            return q
        parts[side] = grid_mesh(name + '_' + side, body_pts(p, drop), place, mi)
    fob, fidx = parts['front']; bob, bidx = parts['back']
    arm_rows = list(range(N_LOW, ny + 1))
    spts, ncol = sleeve_pts(p)
    sleeves = {}
    for s in (1, -1):
        d = Vector((s * 0.62, -0.42, -0.70)).normalized()      # measured upper-arm axis (the arm angles forward)
        up = Vector((s * 0.71, 0, 0.64)).normalized(); fw = Vector((0, -1, 0)); fw = (fw - d * d.dot(fw)).normalized()
        e = NX if s > 0 else 0
        loop3 = [fob.data.vertices[fidx[j][e]].co.copy() for j in arm_rows] + [bob.data.vertices[bidx[j][e]].co.copy() for j in reversed(arm_rows)]
        c0 = Vector((s * 0.30, -0.02, 1.335))
        def place(i, j, x, y, d=d, up=up, fw=fw, c0=c0, s=s, loop3=loop3):
            r_ = j / N_SLV; w = 2 * p['ARM'] * (1 - (1 - p['CUFF']) * r_)
            rad = w / 100.0 / (2 * math.pi) * 1.22
            phi = 2 * math.pi * (i + 0.5) / ncol
            ring = c0 + d * (p['SLV_LEN'] / 100.0 * r_ + 0.04) + (-up * math.cos(phi) + fw * math.sin(phi)) * rad
            cap = loop3[i] + Vector((s * 0.025, 0, 0))
            t = min(1.0, r_ / 0.35)
            return cap.lerp(ring, t)
        sleeves[s] = grid_mesh(name + '_sleeve_' + ('L' if s > 0 else 'R'), spts, place, 2)
    objs = [fob, bob, sleeves[1][0], sleeves[-1][0]]
    offs = {}; o = 0
    for ob in objs: offs[ob.name] = o; o += len(ob.data.vertices)
    F = lambda j, i: offs[fob.name] + fidx[j][i]
    B = lambda j, i: offs[bob.name] + bidx[j][i]
    seams = []
    for j in range(0, N_LOW + 1):
        seams += [('side', F(j, 0), B(j, 0)), ('side', F(j, NX), B(j, NX))]
    for i in range(NX + 1):
        if abs(-p['HALF_W'] + 2 * p['HALF_W'] * i / NX) >= p['NECK_W'] - 1e-6:
            seams.append(('shoulder', F(ny, i), B(ny, i)))
    for s, e in ((1, NX), (-1, 0)):
        sob, sidx = sleeves[s]; so = offs[sob.name]
        loop = [F(j, e) for j in arm_rows] + [B(j, e) for j in reversed(arm_rows)]
        for a, b in zip(loop, [so + sidx[0][c] for c in range(ncol)]): seams.append(('armhole', a, b))
        for r in range(N_SLV + 1): seams.append(('underarm', so + sidx[r][0], so + sidx[r][ncol - 1]))
    layout = dict(front=(offs[fob.name], len(fob.data.vertices)), back=(offs[bob.name], len(bob.data.vertices)),
                  sleeveL=(offs[sleeves[1][0].name], len(sleeves[1][0].data.vertices)),
                  sleeveR=(offs[sleeves[-1][0].name], len(sleeves[-1][0].data.vertices)))
    for o_ in bpy.context.view_layer.objects: o_.select_set(False)
    for ob in objs: ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join(); tee = bpy.context.object; tee.name = name
    me = tee.data; me.edges.add(len(seams)); start = len(me.edges) - len(seams)
    for n, (_, a, b) in enumerate(seams): me.edges[start + n].vertices = (a, b)
    me.update()
    for k, v in layout.items(): tee['lay_' + k] = list(v)
    tee['pat'] = {k: float(v) for k, v in p.items()}
    return tee, seams, p

def flat_positions(tee, p, origin, scale=1.0, lift=None, place=None, yaw=0.0, mirror=()):
    """Pattern-sheet layout: each piece laid flat from its own 2D cm coordinates, in the vertical plane y=origin[1]
    facing the camera (-Y). Back | front in the middle, sleeves to the sides. Returns a Vector per vertex."""
    me = tee.data; uv = me.uv_layers['UVMap'].data
    vuv = [None] * len(me.vertices)
    for poly in me.polygons:
        for li, vi in zip(poly.loop_indices, poly.vertices): vuv[vi] = uv[li].uv.copy()
    W = 2 * p['HALF_W'] / 100.0; C = 2 * p['ARM'] / 100.0; gap = 0.07
    place = place or {'back': (-W / 2 - gap / 2, 0.0), 'front': (W / 2 + gap / 2, 0.0),
             'sleeveL': (W + gap + C / 2 + 0.03, 0.38), 'sleeveR': (-W - gap - C / 2 - 0.03, 0.38)}
    cy_, sy_ = math.cos(yaw), math.sin(yaw)
    out = [None] * len(me.vertices)
    for key, (ox, oz) in place.items():
        start, n = tee['lay_' + key]
        for vi in range(start, start + n):
            u, v = vuv[vi]
            if key in mirror: u = 1.0 - u          # lay the piece face-down, as a cut pattern is
            lx = (ox + (u - 0.5)) * scale
            out[vi] = Vector((origin[0] + lx * cy_, origin[1] + lx * sy_, origin[2] + (oz + v) * scale))
    return out

# ---------------------------------------------------------------- materials
def jersey(name, color, print_img=None, mono=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    b = N['Principled BSDF']
    b.inputs['Roughness'].default_value = 0.92; b.inputs['Sheen Weight'].default_value = 0.6
    b.inputs['Specular IOR Level'].default_value = 0.25
    uvn = N.new('ShaderNodeUVMap'); uvn.uv_map = 'UVMap'
    col = N.new('ShaderNodeRGB'); col.outputs[0].default_value = (*color, 1); col.name = 'BaseRGB'
    base = col.outputs[0]
    if mono:   # tonal monogram repeat, 10 cm tile, blended by MonoMix so it can be animated
        mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (10, 10, 1)
        L.new(uvn.outputs[0], mp.inputs[0])
        t = N.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(TEX, 'mono.png')); t.interpolation = 'Cubic'
        L.new(mp.outputs[0], t.inputs[0])
        mix = N.new('ShaderNodeMixRGB'); mix.name = 'MonoMix'; mix.inputs[0].default_value = 0.0
        L.new(base, mix.inputs[1]); L.new(t.outputs[0], mix.inputs[2]); base = mix.outputs[0]
    if print_img:  # 9 cm chest print on the wearer's left chest (pattern x = +10 cm, y = 57.5 cm)
        mp = N.new('ShaderNodeMapping'); mp.vector_type = 'TEXTURE'
        cx, cy_, size = 0.5 + 0.10, 0.46, 0.09   # left chest, ~23 cm below the shoulder line
        mp.inputs['Location'].default_value = (cx - size / 2, cy_ - size / 2, 0); mp.inputs['Scale'].default_value = (size, size, 1)
        L.new(uvn.outputs[0], mp.inputs[0])
        t = N.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(TEX, print_img)); t.extension = 'CLIP'; t.interpolation = 'Cubic'
        L.new(mp.outputs[0], t.inputs[0])
        pm = N.new('ShaderNodeMath'); pm.operation = 'MULTIPLY'; pm.name = 'PrintAmt'; pm.inputs[1].default_value = 1.0
        L.new(t.outputs['Alpha'], pm.inputs[0])
        mix = N.new('ShaderNodeMixRGB'); L.new(pm.outputs[0], mix.inputs[0]); L.new(base, mix.inputs[1]); L.new(t.outputs[0], mix.inputs[2]); base = mix.outputs[0]
    # F13 stamp on each flat pattern piece (UV centre-low), animated by StampAmt; off by default
    sm_ = N.new('ShaderNodeMapping'); sm_.vector_type = 'TEXTURE'; ssz = 0.085
    sm_.inputs['Location'].default_value = (0.5 - ssz / 2, 0.125 - ssz / 2, 0); sm_.inputs['Scale'].default_value = (ssz, ssz, 1)
    L.new(uvn.outputs[0], sm_.inputs[0])
    st_ = N.new('ShaderNodeTexImage'); st_.image = bpy.data.images.load(os.path.join(TEX, 'print_f13.png'), check_existing=True); st_.extension = 'CLIP'
    L.new(sm_.outputs[0], st_.inputs[0])
    sa = N.new('ShaderNodeMath'); sa.operation = 'MULTIPLY'; sa.name = 'StampAmt'; sa.inputs[1].default_value = 0.0
    L.new(st_.outputs['Alpha'], sa.inputs[0])
    smx = N.new('ShaderNodeMixRGB'); L.new(sa.outputs[0], smx.inputs[0]); L.new(base, smx.inputs[1]); L.new(st_.outputs[0], smx.inputs[2]); base = smx.outputs[0]
    L.new(base, b.inputs['Base Color'])
    # drafting reveal: pieces appear bottom-up along pattern height (UV v); a cobalt scan edge leads. Draft=2 -> fully shown
    sep = N.new('ShaderNodeSeparateXYZ'); L.new(uvn.outputs[0], sep.inputs[0])
    dv = N.new('ShaderNodeValue'); dv.name = 'Draft'; dv.outputs[0].default_value = 2.0
    sub = N.new('ShaderNodeMath'); sub.operation = 'SUBTRACT'; L.new(dv.outputs[0], sub.inputs[0]); L.new(sep.outputs['Y'], sub.inputs[1])
    vis = N.new('ShaderNodeMath'); vis.operation = 'GREATER_THAN'; vis.inputs[1].default_value = 0.0; L.new(sub.outputs[0], vis.inputs[0])
    edge = N.new('ShaderNodeMapRange'); edge.inputs[1].default_value = 0.0; edge.inputs[2].default_value = 0.035; edge.inputs[3].default_value = 1.0; edge.inputs[4].default_value = 0.0
    L.new(sub.outputs[0], edge.inputs[0])
    em = N.new('ShaderNodeMath'); em.operation = 'MULTIPLY'; em.inputs[1].default_value = 6.0; L.new(edge.outputs[0], em.inputs[0])
    b.inputs['Emission Color'].default_value = (1, 1, 1, 1); L.new(em.outputs[0], b.inputs['Emission Strength'])
    tr_ = N.new('ShaderNodeBsdfTransparent'); mx_ = N.new('ShaderNodeMixShader')
    L.new(vis.outputs[0], mx_.inputs[0]); L.new(tr_.outputs[0], mx_.inputs[1]); L.new(b.outputs[0], mx_.inputs[2])
    L.new(mx_.outputs[0], N['Material Output'].inputs['Surface'])
    w = N.new('ShaderNodeTexWave'); w.wave_type = 'BANDS'; w.bands_direction = 'X'; w.inputs['Scale'].default_value = 420; w.inputs['Distortion'].default_value = 2
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 900; nz.inputs['Detail'].default_value = 4
    L.new(uvn.outputs[0], w.inputs[0]); L.new(uvn.outputs[0], nz.inputs[0])
    add = N.new('ShaderNodeMath'); add.operation = 'ADD'; L.new(w.outputs[1], add.inputs[0]); L.new(nz.outputs[0], add.inputs[1])
    bump = N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.12; bump.inputs['Distance'].default_value = 0.0006
    L.new(add.outputs[0], bump.inputs['Height']); L.new(bump.outputs[0], b.inputs['Normal'])
    return m

def seam_lines(ob, mat, radius=0.0022):
    """Geometry nodes after the cloth: loose sewing edges become thin tubes (the pull lines of a 3D pattern tool)."""
    gn = ob.modifiers.new('SeamLines', 'NODES'); g = bpy.data.node_groups.new('SeamLines', 'GeometryNodeTree'); gn.node_group = g
    N = g.nodes; L = g.links
    gi = N.new('NodeGroupInput'); go = N.new('NodeGroupOutput')
    g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    s_ = g.interface.new_socket('Show', in_out='INPUT', socket_type='NodeSocketFloat'); gn[s_.identifier] = 1.0
    en = N.new('GeometryNodeInputMeshEdgeNeighbors')
    cmp = N.new('FunctionNodeCompare'); cmp.data_type = 'INT'; cmp.operation = 'EQUAL'
    L.new(en.outputs['Face Count'], cmp.inputs[2]); cmp.inputs[3].default_value = 0
    ix = N.new('GeometryNodeInputIndex'); md = N.new('ShaderNodeMath'); md.operation = 'FLOORED_MODULO'; md.inputs[1].default_value = 5
    L.new(ix.outputs[0], md.inputs[0]); ev = N.new('ShaderNodeMath'); ev.operation = 'LESS_THAN'; ev.inputs[1].default_value = 0.5; L.new(md.outputs[0], ev.inputs[0])
    an0 = N.new('FunctionNodeBooleanMath'); an0.operation = 'AND'; L.new(cmp.outputs[0], an0.inputs[0]); L.new(ev.outputs[0], an0.inputs[1])
    # only short pull lines (< 22 cm): long ones (seams that wrap round the body) appear as the pieces close in
    evx = N.new('GeometryNodeInputMeshEdgeVertices'); dist = N.new('ShaderNodeVectorMath'); dist.operation = 'DISTANCE'
    L.new(evx.outputs['Position 1'], dist.inputs[0]); L.new(evx.outputs['Position 2'], dist.inputs[1])
    sh = N.new('FunctionNodeCompare'); sh.data_type = 'FLOAT'; sh.operation = 'LESS_THAN'; sh.inputs[1].default_value = 0.22
    L.new(dist.outputs['Value'], sh.inputs[0])
    an = N.new('FunctionNodeBooleanMath'); an.operation = 'AND'; L.new(an0.outputs[0], an.inputs[0]); L.new(sh.outputs[0], an.inputs[1])
    m2c = N.new('GeometryNodeMeshToCurve'); L.new(gi.outputs[0], m2c.inputs['Mesh']); L.new(an.outputs[0], m2c.inputs['Selection'])   # every 5th seam pair
    circ = N.new('GeometryNodeCurvePrimitiveCircle'); circ.inputs['Resolution'].default_value = 6
    mul = N.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = radius
    L.new(gi.outputs[1], mul.inputs[0]); L.new(mul.outputs[0], circ.inputs['Radius'])
    c2m = N.new('GeometryNodeCurveToMesh'); L.new(m2c.outputs[0], c2m.inputs['Curve']); L.new(circ.outputs[0], c2m.inputs['Profile Curve'])
    sm = N.new('GeometryNodeSetMaterial'); sm.inputs['Material'].default_value = mat; L.new(c2m.outputs[0], sm.inputs['Geometry'])
    j = N.new('GeometryNodeJoinGeometry'); L.new(gi.outputs[0], j.inputs[0]); L.new(sm.outputs[0], j.inputs[0])
    L.new(j.outputs[0], go.inputs[0])
    return gn

def cloth_setup(tee, body, frames=(1, 120), gravity_on=44, sew_force=0.0, tension=None, shear=None, bend=None, mass=None, friction=None):
    import os as _o
    E = lambda k, d: float(_o.environ.get(k, d))
    tension = tension or E('CL_T', 18); shear = shear or E('CL_S', 6); bend = bend or E('CL_B', 0.8); mass = mass or E('CL_M', 0.25); friction = friction or E('CL_F', 8)
    if 'Collision' not in body.modifiers:
        body.modifiers.new('Collision', 'COLLISION')
        body.collision.thickness_outer = 0.006; body.collision.cloth_friction = friction; body.collision.damping = 0.4
    me = tee.data
    if not me.shape_keys: tee.shape_key_add(name='Basis')
    if 'Rest' not in me.shape_keys.key_blocks:   # rest lengths from the flat pattern = true garment size, no memory of the start pose
        rk = tee.shape_key_add(name='Rest', from_mix=False); rk.value = 0.0
        pp = dict(P, **{k: v for k, v in tee['pat'].items()})
        for i, v in enumerate(flat_positions(tee, pp, origin=(0.0, 6.0, 0.0), scale=1.0)): rk.data[i].co = v
    cl = tee.modifiers.new('Cloth', 'CLOTH'); st = cl.settings
    st.rest_shape_key = me.shape_keys.key_blocks['Rest']
    st.quality = 12; st.mass = mass; st.air_damping = 2.0
    st.tension_stiffness = st.compression_stiffness = tension; st.shear_stiffness = shear; st.bending_stiffness = bend
    st.use_sewing_springs = True; st.sewing_force_max = sew_force
    cs = cl.collision_settings; cs.distance_min = 0.005; cs.collision_quality = 4; cs.use_self_collision = True; cs.self_distance_min = 0.004
    pc = cl.point_cache; pc.frame_start, pc.frame_end = frames
    st.effector_weights.gravity = 0.0; st.effector_weights.keyframe_insert('gravity', frame=gravity_on - 6)
    st.effector_weights.gravity = 1.0; st.effector_weights.keyframe_insert('gravity', frame=gravity_on + 10)
    return cl

# ---------------------------------------------------------------- welded drape (robust alternative to sewing springs)
def seam_groups(tee):
    """Union-find over the loose sewing edges: list of vertex-index groups that become one vertex when sewn."""
    me = tee.data; parent = list(range(len(me.vertices)))
    def f(a):
        while parent[a] != a: parent[a] = parent[parent[a]]; a = parent[a]
        return a
    ekeys = set(tuple(sorted(k)) for p in me.polygons for k in p.edge_keys)
    for e in me.edges:
        k = tuple(sorted(e.vertices))
        if k not in ekeys: parent[f(k[0])] = f(k[1])
    groups = {}
    for i in range(len(me.vertices)): groups.setdefault(f(i), []).append(i)
    return [g for g in groups.values() if len(g) > 1]

def closed_positions(tee, co=None):
    """Positions with every seam group pulled to its average (the 'seams shut' pose)."""
    co = [v.co.copy() for v in tee.data.vertices] if co is None else [Vector(c) for c in co]
    for g in seam_groups(tee):
        avg = sum((co[i] for i in g), Vector()) / len(g)
        for i in g: co[i] = avg.copy()
    return co

def weld_copy(tee, co, name='TeeW'):
    """A new object: the tee at positions `co` with seam groups merged and sewing edges removed. Returns (obj, remap)
    where remap[old_index] = new_index (stable for any tee built with the same topology)."""
    import bmesh
    me = tee.data.copy(); me.name = name
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    for k, v in tee.items():
        if k.startswith('lay_') or k == 'pat': ob[k] = v
    ob.shape_key_clear() if me.shape_keys else None
    cc = closed_positions(tee, co)
    for i, c in enumerate(cc): me.vertices[i].co = c
    bm = bmesh.new(); bm.from_mesh(me)
    ekeys = set(tuple(sorted(k)) for p in me.polygons for k in p.edge_keys)
    bm.edges.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if tuple(sorted(v.index for v in e.verts)) not in ekeys], context='EDGES')
    lay = bm.verts.layers.int.new('orig')          # before taking element refs: adding a layer reallocates them
    for v in bm.verts: v[lay] = v.index
    groups = seam_groups(tee); targetmap = {}
    bm.verts.ensure_lookup_table()
    for g in groups:
        keep = bm.verts[g[0]]
        for i in g[1:]: targetmap[bm.verts[i]] = keep
    bmesh.ops.weld_verts(bm, targetmap=targetmap)
    bm.verts.index_update()
    remap = {}
    for v in bm.verts: remap[v[lay]] = v.index
    for g in groups:
        for i in g[1:]: remap[i] = remap[g[0]]
    bm.to_mesh(me); bm.free()
    return ob, remap

def pin_group(ob, co_ref, neck_r=0.13, z_from=1.42):
    """Light pin on the collar/shoulder region so the drape cannot slide off the form."""
    vg = ob.vertex_groups.new(name='Pin')
    for v in ob.data.vertices:
        c = v.co; ax = (c.x ** 2 + (c.y + 0.02) ** 2) ** 0.5
        if c.z > z_from and abs(c.x) < 0.24:
            w = max(0.0, min(1.0, (c.z - z_from) / 0.10)) * (1.0 if abs(c.x) < neck_r else 0.6)
            if w > 0: vg.add([v.index], w, 'REPLACE'); continue
        vg.add([v.index], 0.0, 'REPLACE')             # explicit 0 = free (unassigned vertices otherwise ended up held)
    return vg

def drape_setup(ob, body, frames, tension=None, shear=None, bend=None, mass=None, friction=None, pin_stiff=None):
    import os as _o
    E = lambda k, d: float(_o.environ.get(k, d))
    tension = tension or E('CL_T', 30); shear = shear or E('CL_S', 25); bend = bend or E('CL_B', 0.5)
    mass = mass or E('CL_M', 0.4); friction = friction or E('CL_F', 5); pin_stiff = pin_stiff or E('CL_P', 1.0)
    if 'Collision' not in body.modifiers:
        body.modifiers.new('Collision', 'COLLISION')
        body.collision.thickness_outer = 0.006; body.collision.cloth_friction = friction; body.collision.damping = 0.4
    if 'Pin' not in ob.vertex_groups: pin_group(ob, None)
    cl = ob.modifiers.new('Cloth', 'CLOTH'); st = cl.settings
    st.quality = 10; st.mass = mass; st.air_damping = 2.0
    st.tension_stiffness = st.compression_stiffness = tension; st.shear_stiffness = shear; st.bending_stiffness = bend
    st.vertex_group_mass = 'Pin'; st.pin_stiffness = pin_stiff
    cs = cl.collision_settings; cs.distance_min = 0.005; cs.collision_quality = 4; cs.use_self_collision = bool(int(_o.environ.get('SELF', 0))); cs.self_distance_min = 0.004
    cl.point_cache.frame_start, cl.point_cache.frame_end = frames
    return cl
