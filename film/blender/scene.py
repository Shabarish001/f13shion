import os
# Shared film scene: brand-lit studio, chrome mannequin, the tee with its materials. Used by every shot script.
import bpy, math, os, sys
from mathutils import Vector
sys.path.insert(0, os.path.dirname(__file__))
from body import build_body
from garment import build_tee, jersey, seam_lines, cloth_setup, flat_positions
from studio import mat

CREAM = (0.80, 0.70, 0.56)       # warm cream, a touch deeper than #EFE7DA so folds read under Filmic
COBALT = (0.024, 0.066, 0.27)    # #2A4A8F in linear
PLUM = (0.010, 0.007, 0.016)

MATTE = os.environ.get('LOOK', 'matte') == 'matte'

def srgb(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

def look_at(ob, target):
    ob.rotation_euler = (Vector(target) - ob.location).to_track_quat('-Z', 'Y').to_euler()

def studio(res=(1920, 1080), samples=96):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'; sc.render.resolution_x, sc.render.resolution_y = res; sc.render.fps = 30
    sc.view_settings.view_transform = 'Filmic'; sc.view_settings.look = 'Medium High Contrast'; sc.view_settings.exposure = -0.75
    ee = sc.eevee; ee.use_gtao = True; ee.gtao_distance = 0.35; ee.gtao_factor = 1.2; ee.use_ssr = True; ee.use_soft_shadows = True
    ee.taa_render_samples = samples; ee.shadow_cube_size = '2048'; ee.shadow_cascade_size = '4096'; ee.use_bloom = False
    ee.use_shadow_high_bitdepth = True
    # world: brand sky (dark floor reflection band for the chrome, light top)
    w = bpy.data.worlds.new('Sky'); sc.world = w; w.use_nodes = True; nt = w.node_tree
    bg = nt.nodes['Background']; tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); ramp = nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(tc.outputs['Generated'], sep.inputs[0]); nt.links.new(sep.outputs['Z'], ramp.inputs[0]); nt.links.new(ramp.outputs[0], bg.inputs[0])
    cr = ramp.color_ramp; cr.elements[0].position = 0.40; cr.elements[0].color = (*srgb('#1A1423'), 1)
    e = cr.elements.new(0.52); e.color = (*srgb('#5D84E2'), 1)
    e = cr.elements.new(0.62); e.color = (*srgb('#C3CFF4'), 1)
    cr.elements[-1].position = 0.80; cr.elements[-1].color = (*srgb('#EEF0FA'), 1)
    bg.inputs[1].default_value = 0.75
    if MATTE:   # reference look: neutral grey studio, white matte avatar
        cr.elements[0].position = 0.0; cr.elements[0].color = (*srgb('#C9CCD2'), 1)
        for e_ in list(cr.elements)[1:-1]: cr.elements.remove(e_)
        cr.elements[-1].position = 1.0; cr.elements[-1].color = (*srgb('#F4F5F7'), 1)
        sc.view_settings.exposure = -0.35
    # cyclorama in the brand's light lilac, fading to sky blue up the wall
    import bmesh
    me = bpy.data.meshes.new('Cyc'); bm = bmesh.new()
    pts = [(y, 0.0) for y in [-14, -6, -2, 1.6]] + [(1.6 + 1.6 * math.sin(a), 1.6 - 1.6 * math.cos(a)) for a in [math.pi / 2 * k / 16 for k in range(1, 17)]] + [(3.2, z) for z in [3, 6, 12]]
    rows = [[bm.verts.new((x, y, z)) for x in (-16, 16)] for (y, z) in pts]
    for a, b in zip(rows, rows[1:]): bm.faces.new((a[0], a[1], b[1], b[0]))
    bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    cyc = bpy.data.objects.new('Cyc', me); sc.collection.objects.link(cyc)
    cm = bpy.data.materials.new('CycMat'); cm.use_nodes = True; N = cm.node_tree.nodes; L = cm.node_tree.links
    b = N['Principled BSDF']; b.inputs['Roughness'].default_value = 0.9; b.inputs['Specular'].default_value = 0.2; b.inputs['Emission Strength'].default_value = 0.55
    tc = N.new('ShaderNodeTexCoord'); sp = N.new('ShaderNodeSeparateXYZ'); mr = N.new('ShaderNodeMapRange'); rp = N.new('ShaderNodeValToRGB')
    L.new(tc.outputs['Object'], sp.inputs[0]); L.new(sp.outputs['Z'], mr.inputs[0]); mr.inputs[1].default_value = 0.0; mr.inputs[2].default_value = 4.0
    L.new(mr.outputs[0], rp.inputs[0]); L.new(rp.outputs[0], b.inputs['Base Color']); L.new(rp.outputs[0], b.inputs['Emission'])
    rp.color_ramp.elements[0].color = (*srgb('#E6E7F3'), 1); rp.color_ramp.elements[1].position = 1.0; rp.color_ramp.elements[1].color = (*srgb('#B7C6F0'), 1)
    if MATTE:
        rp.color_ramp.elements[0].color = (*srgb('#F2F3F5'), 1); rp.color_ramp.elements[1].position = 0.75; rp.color_ramp.elements[1].color = (*srgb('#8F949C'), 1)
        b.inputs['Emission Strength'].default_value = 0.45
    cyc.data.materials.append(cm)
    def area(name, loc, size, energy, color=(1, 1, 1), target=(0, 0, 1.1), shape='RECTANGLE', sx=None):
        Ld = bpy.data.lights.new(name, 'AREA'); Ld.size = size; Ld.energy = energy; Ld.color = color
        if sx: Ld.shape = 'RECTANGLE'; Ld.size_y = sx
        o = bpy.data.objects.new(name, Ld); sc.collection.objects.link(o); o.location = loc; look_at(o, target); return o
    area('Key', (-2.6, -2.0, 3.3), 1.6, 1100, (1.0, 0.96, 0.91), sx=1.0)            # warm key, upper left
    area('Fill', (2.9, -2.2, 1.5), 3.0, 110, (0.86, 0.9, 1.0))                     # cool fill
    area('RimR', (1.7, 2.3, 2.6), 0.5, 650, (0.78, 0.85, 1.0), sx=2.4)             # cool strip rim
    area('RimL', (-1.8, 2.1, 2.4), 0.5, 480, (0.85, 0.88, 1.0), sx=2.4)
    area('Top', (0, -0.3, 4.2), 2.2, 260)
    return sc

def camera(lens=35):
    cd = bpy.data.cameras.new('Cam'); cd.lens = lens; cd.sensor_width = 36
    cam = bpy.data.objects.new('Cam', cd); bpy.context.scene.collection.objects.link(cam); bpy.context.scene.camera = cam
    return cam

def key_cam(cam, frame, loc, target, lens=None):
    cam.location = loc; look_at(cam, target)
    cam.keyframe_insert('location', frame=frame); cam.keyframe_insert('rotation_euler', frame=frame)
    if lens: cam.data.lens = lens; cam.data.keyframe_insert('lens', frame=frame)

def mannequin():
    body = build_body()
    if MATTE: body.data.materials.append(mat('Matte', (0.80, 0.80, 0.81), rough=0.55, metal=0.0))
    else: body.data.materials.append(mat('Chrome', (0.66, 0.67, 0.71), rough=0.2, metal=1.0))
    return body

def tee_with_materials(p=None, name='Tee', color=CREAM, mono=False, print_img='print_f13.png'):
    tee, seams, pp = build_tee(p, name=name)
    front = jersey(name + 'Front', color, print_img=print_img, mono=mono)
    rest = jersey(name + 'Rest', color, mono=mono)
    tee.data.materials.append(front); tee.data.materials.append(rest); tee.data.materials.append(rest)
    return tee, seams, pp

def seam_material():
    m = bpy.data.materials.new('Seam'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*srgb('#2A4A8F'), 1); b.inputs['Emission'].default_value = (*srgb('#3C64C8'), 1)
    b.inputs['Emission Strength'].default_value = 1.2; b.inputs['Roughness'].default_value = 0.4
    N = m.node_tree.nodes; L = m.node_tree.links; out = N['Material Output']
    tr = N.new('ShaderNodeBsdfTransparent'); mx = N.new('ShaderNodeMixShader'); mx.name = 'SeamShow'
    L.new(tr.outputs[0], mx.inputs[1]); L.new(b.outputs[0], mx.inputs[2]); L.new(mx.outputs[0], out.inputs[0])
    m.blend_method = 'HASHED'; m.shadow_method = 'NONE'
    return m

def key_seams(m, frames_values):
    inp = m.node_tree.nodes['SeamShow'].inputs[0]
    for f, v in frames_values: inp.default_value = v; inp.keyframe_insert('default_value', frame=f)

def finish(tee, thickness=0.0022):
    sub = tee.modifiers.new('Sub', 'SUBSURF'); sub.levels = 1; sub.render_levels = 2
    so = tee.modifiers.new('Thick', 'SOLIDIFY'); so.thickness = thickness; so.offset = 1.0
    return tee
