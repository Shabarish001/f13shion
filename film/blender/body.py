# Chrome mannequin from the CC0 MakeHuman base mesh (film/assets/makehuman, downloaded 2026-11-29 from github.com/makehumancommunity/makehuman).
import bpy, os
A = os.path.join(os.path.dirname(__file__), '..', 'assets', 'makehuman')

def load_target(name):
    d = {}
    for line in open(os.path.join(A, name)):
        if line[0] in '#\n': continue
        p = line.split(); d[int(p[0])] = (float(p[1]), float(p[2]), float(p[3]))
    return d

def build_body(muscle=0.45, height=0.12, male=1.0, name='Body'):
    import tempfile
    offs = {}
    for tname, w in [('universal-male-young-maxmuscle-averageweight.target', muscle), ('height-max.target', height), ('african-male-young.target', male/3), ('asian-male-young.target', male/3), ('caucasian-male-young.target', male/3)]:
        for i, d in load_target(tname).items():
            o = offs.setdefault(i, [0.0, 0.0, 0.0]); o[0] += d[0]*w; o[1] += d[1]*w; o[2] += d[2]*w
    out = []; vi = 0
    for line in open(os.path.join(A, 'base.obj')):
        if line.startswith('v '):
            x, y, z = map(float, line.split()[1:4]); o = offs.get(vi)
            if o: x += o[0]; y += o[1]; z += o[2]
            line = 'v %.6f %.6f %.6f\n' % (x, y, z); vi += 1
        out.append(line)
    tmp = os.path.join(tempfile.gettempdir(), 'f13_body.obj'); open(tmp, 'w').writelines(out)
    bpy.ops.wm.obj_import(filepath=tmp, import_vertex_groups=True, forward_axis='NEGATIVE_Z', up_axis='Y')
    ob = bpy.context.selected_objects[0]; ob.name = name
    me = ob.data
    body = ob.vertex_groups.get('body')
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me); dl = bm.verts.layers.deform.active
    kill = [v for v in bm.verts if body.index not in v[dl] or len(v[dl]) > 1 and any(g != body.index for g in v[dl].keys()) and body.index not in v[dl]]
    kill = [v for v in bm.verts if body.index not in v[dl]]
    bmesh.ops.delete(bm, geom=kill, context='VERTS'); bm.to_mesh(me); bm.free()
    # mannequin modesty: smooth the groin into a plain display-form surface
    bm = bmesh.new(); bm.from_mesh(me)
    z0 = min(v.co.z for v in bm.verts)
    sel = [v for v in bm.verts if z0 + 7.7 < v.co.z < z0 + 9.3 and abs(v.co.x) < 0.75 and v.co.y < -0.2]
    for _ in range(40): bmesh.ops.smooth_vert(bm, verts=sel, factor=0.9, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(me); bm.free()
    ob.scale = (0.1, 0.1, 0.1)
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    zmin = min(v.co.z for v in me.vertices); ob.location.z = -zmin
    bpy.ops.object.transform_apply(location=True)
    bpy.ops.object.shade_smooth()
    sub = ob.modifiers.new('Sub', 'SUBSURF'); sub.levels = 1; sub.render_levels = 2
    zs = [v.co.z for v in me.vertices]; ys = [v.co.y for v in me.vertices]; xs = [v.co.x for v in me.vertices]
    print('BODY', len(me.vertices), 'h', round(max(zs), 3), 'w', round(min(xs), 3), round(max(xs), 3), 'y', round(min(ys), 3), round(max(ys), 3))
    return ob
