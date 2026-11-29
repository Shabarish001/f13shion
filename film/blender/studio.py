# Studio: soft gradient cyclorama, three-point softboxes, brand-tinted world. Eevee by default.
import bpy, math
from mathutils import Vector

def mat(name, base, rough=0.5, metal=0.0, sheen=0.0, emit=None, strength=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*base, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    b.inputs['Sheen Weight'].default_value = sheen
    if emit: b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = strength
    return m

def chrome():
    return mat('Chrome', (0.62, 0.63, 0.67), rough=0.22, metal=1.0)

def setup_studio(out, res=(1920, 1080), cam_target=(0, 0, 1.0), cam_dist=4.0, cam_h=1.25, lens=50, engine='BLENDER_EEVEE', bg_top=(0.93,0.94,0.98), bg_bot=(0.62,0.70,0.90)):
    sc = bpy.context.scene
    sc.render.engine = engine; sc.render.resolution_x, sc.render.resolution_y = res; sc.render.filepath = out
    sc.view_settings.view_transform = 'Filmic'; sc.view_settings.look = 'Medium High Contrast'; sc.view_settings.exposure = -0.6
    if engine == 'BLENDER_EEVEE':
        ee = sc.eevee; ee.use_gtao = True; ee.gtao_distance = 0.4; ee.use_ssr = True; ee.use_soft_shadows = True
        ee.taa_render_samples = 64; ee.shadow_cube_size = '2048'; ee.shadow_cascade_size = '2048'; ee.use_bloom = False
    else:
        sc.cycles.samples = 128; sc.cycles.use_denoising = True
        try:
            prefs = bpy.context.preferences.addons['cycles'].preferences; prefs.compute_device_type = 'METAL'; prefs.get_devices()
            for d in prefs.devices: d.use = True
            sc.cycles.device = 'GPU'
        except Exception as ex: print('gpu', ex)
    # world: gradient by view height
    w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True; nt = w.node_tree
    bg = nt.nodes['Background']; tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); ramp = nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(tc.outputs['Generated'], sep.inputs[0]); nt.links.new(sep.outputs['Z'], ramp.inputs[0]); nt.links.new(ramp.outputs[0], bg.inputs[0])
    ramp.color_ramp.elements[0].position = 0.42; ramp.color_ramp.elements[0].color = (0.010, 0.007, 0.016, 1)
    mid = ramp.color_ramp.elements.new(0.56); mid.color = (*bg_bot, 1)
    ramp.color_ramp.elements[1].position = 0.75; ramp.color_ramp.elements[1].color = (*bg_top, 1)
    bg.inputs[1].default_value = 0.9
    # cyclorama: floor curving into a back wall
    bpy.ops.mesh.primitive_plane_add(size=1)
    cyc = bpy.context.object; cyc.name = 'Cyc'
    import bmesh
    me = cyc.data; bm = bmesh.new()
    prof = []
    for i in range(40):
        t = i / 39
        ang = t * math.pi / 2
        if t < 1: pass
    pts = [(y, 0.0) for y in [-8, -4, 0, 2.0]] + [(2.0 + 1.2*math.sin(a), 1.2 - 1.2*math.cos(a)) for a in [math.pi/2*k/12 for k in range(1, 13)]] + [(3.2, z) for z in [3, 6, 10]]
    rows = []
    for (y, z) in pts:
        rows.append([bm.verts.new((x, y, z)) for x in (-12, 12)])
    for a, b in zip(rows, rows[1:]): bm.faces.new((a[0], a[1], b[1], b[0]))
    bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    cyc.data.materials.append(mat('Cyc', (0.86, 0.88, 0.93), rough=0.85))
    # lights
    def area(name, loc, size, energy, color=(1,1,1)):
        L = bpy.data.lights.new(name, 'AREA'); L.size = size; L.energy = energy; L.color = color
        o = bpy.data.objects.new(name, L); bpy.context.collection.objects.link(o); o.location = loc
        d = Vector(cam_target) - Vector(loc); o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); return o
    area('Key', (-2.4, -2.6, 3.0), 2.5, 900)
    area('Fill', (2.8, -2.0, 1.6), 3.0, 280, (0.85, 0.9, 1.0))
    area('Rim', (1.6, 2.4, 2.8), 1.5, 700, (0.8, 0.86, 1.0))
    area('RimL', (-1.8, 2.2, 2.2), 1.2, 400)
    area('Top', (0, -0.4, 4.0), 2.0, 300)
    # camera
    cd = bpy.data.cameras.new('Cam'); cd.lens = lens; cam = bpy.data.objects.new('Cam', cd); bpy.context.collection.objects.link(cam)
    cam.location = (0, -cam_dist, cam_h); d = Vector(cam_target) - cam.location; cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam
    return cam
