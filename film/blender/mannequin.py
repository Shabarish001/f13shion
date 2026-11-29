# Builds a faceless studio mannequin from scratch (skin modifier skeleton + subdivision). Units: metres, Z up, faces -Y.
import bpy, bmesh, math
from mathutils import Vector

def build_mannequin(name="Mannequin", arm_deg=48):
    me = bpy.data.meshes.new(name); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    bm = bmesh.new(); V = {}; R = {}
    G = 1.0
    K = {'pelvis':1.18,'waist':1.12,'rib':1.12,'chest':1.12,'upch':1.15,'neck0':1.45,'neck1':1.4,'jaw':1.5,'head':1.5,'crown':1.55,'clav':1.5,'sh':1.55,'arm1':1.6,'elb':1.55,'fa':1.6,'wr':1.55,'hand':1.4,'fing':1.3,'hip':1.45,'th':1.6,'kn':1.5,'calf':1.55,'an':1.45,'heel':1.4,'toe':1.4}
    def v(key, x, y, z, rx, ry=None):
        V[key] = bm.verts.new((x, y, z)); f = K.get(key.rstrip('LR') if key not in K else key, 1.0) * G; R[key] = (rx*f, (ry if ry is not None else rx)*f)
    def e(a, b): bm.edges.new((V[a], V[b]))
    # torso, front-back depth smaller than width
    v('pelvis', 0, 0.01, 0.96, 0.150, 0.105)
    v('waist', 0, 0.0, 1.10, 0.128, 0.092)
    v('rib', 0, -0.005, 1.24, 0.150, 0.100)
    v('chest', 0, -0.01, 1.34, 0.165, 0.108)
    v('upch', 0, 0.0, 1.43, 0.150, 0.090)
    v('neck0', 0, 0.01, 1.50, 0.058, 0.058)
    v('neck1', 0, 0.0, 1.57, 0.052, 0.054)
    v('jaw', 0, -0.012, 1.63, 0.068, 0.078)
    v('head', 0, 0.0, 1.70, 0.086, 0.100)
    v('crown', 0, 0.008, 1.77, 0.062, 0.070)
    for a, b in [('pelvis','waist'),('waist','rib'),('rib','chest'),('chest','upch'),('upch','neck0'),('neck0','neck1'),('neck1','jaw'),('jaw','head'),('head','crown')]: e(a, b)
    a = math.radians(arm_deg)
    for s in (-1, 1):
        k = 'L' if s > 0 else 'R'
        v('clav'+k, s*0.11, 0.0, 1.455, 0.06)
        sx, sz = s*0.195, 1.435
        v('sh'+k, sx, 0.0, sz, 0.058)
        d = Vector((s*math.sin(a), 0, -math.cos(a)))
        def p(t): return Vector((sx, 0, sz)) + d*t
        v('arm1'+k, *p(0.12), 0.050); v('elb'+k, *p(0.285), 0.038); v('fa'+k, *p(0.36), 0.040)
        v('wr'+k, *p(0.53), 0.027, 0.022); v('hand'+k, *p(0.60), 0.034, 0.016); v('fing'+k, *p(0.69), 0.026, 0.011)
        for x, y in [('upch','clav'+k),('clav'+k,'sh'+k),('sh'+k,'arm1'+k),('arm1'+k,'elb'+k),('elb'+k,'fa'+k),('fa'+k,'wr'+k),('wr'+k,'hand'+k),('hand'+k,'fing'+k)]: e(x, y)
        v('hip'+k, s*0.085, 0.01, 0.90, 0.085)
        v('th'+k, s*0.092, 0.0, 0.74, 0.070)
        v('kn'+k, s*0.098, -0.005, 0.52, 0.045)
        v('calf'+k, s*0.100, 0.012, 0.38, 0.046)
        v('an'+k, s*0.102, 0.01, 0.10, 0.026)
        v('heel'+k, s*0.102, 0.02, 0.045, 0.028)
        v('toe'+k, s*0.106, -0.12, 0.03, 0.030, 0.022)
        for x, y in [('pelvis','hip'+k),('hip'+k,'th'+k),('th'+k,'kn'+k),('kn'+k,'calf'+k),('calf'+k,'an'+k),('an'+k,'heel'+k),('heel'+k,'toe'+k)]: e(x, y)
    bm.to_mesh(me); bm.free()
    sk = ob.modifiers.new('Skin', 'SKIN'); sk.use_smooth_shade = True; sk.branch_smoothing = 0.6
    order = list(V.keys())
    for i, key in enumerate(order):
        ob.data.skin_vertices[0].data[i].radius = R[key]
    ob.data.skin_vertices[0].data[order.index('pelvis')].use_root = True
    sub = ob.modifiers.new('Sub', 'SUBSURF'); sub.levels = 3; sub.render_levels = 3
    sm = ob.modifiers.new('Smooth', 'CORRECTIVE_SMOOTH'); sm.iterations = 6; sm.smooth_type = 'LENGTH_WEIGHTED'; sm.use_only_smooth = True
    bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.ops.object.shade_smooth()
    return ob
