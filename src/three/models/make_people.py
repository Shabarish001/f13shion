# Builds a realistic man and woman with MPFB2 (MakeHuman CC0 assets) and exports each as a light GLB.
# Run: blender --background --factory-startup --python make_people.py -- <out_dir>
import bpy, sys, os, math
from mathutils import Vector

out_dir = sys.argv[sys.argv.index("--") + 1]
import addon_utils
addon_utils.enable("bl_ext.user_default.mpfb", default_set=True)
from bl_ext.user_default.mpfb.services.humanservice import HumanService

DATA = os.path.join(os.environ["BLENDER_USER_RESOURCES"], "extensions", ".user", "user_default", "mpfb", "data")

PEOPLE = {
    "man": dict(gender=1.0, hair="short02/short02.mhclo", skin="young_caucasian_male/young_caucasian_male.mhmat",
                skin_png="skins/young_caucasian_male/young_lightskinned_male_diffuse.png", brows="eyebrow001/eyebrow001.mhclo",
                shape=dict(height=0.7, weight=0.5, muscle=0.7, cupsize=0.5)),
    "woman": dict(gender=0.0, hair="ponytail01/ponytail01.mhclo", skin="young_caucasian_female/young_caucasian_female.mhmat",
                  skin_png="skins/young_caucasian_female/young_lightskinned_female_diffuse.png", brows="eyebrow010/eyebrow010.mhclo",
                  shape=dict(height=0.8, weight=0.65, muscle=0.7, cupsize=0.65)),
}

def clear():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for c in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.armatures):
        for x in list(c):
            if x.users == 0:
                c.remove(x)

def image(path, max_px):
    img = bpy.data.images.load(path, check_existing=True)
    w, h = img.size
    if max(w, h) > max_px:
        k = max_px / max(w, h)
        img.scale(max(1, int(w * k)), max(1, int(h * k)))
    return img

def material(name, img=None, color=(1, 1, 1, 1), rough=0.6, alpha=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0.0
    if img:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha:
            nt.links.new(t.outputs["Alpha"], bsdf.inputs["Alpha"])
            m.blend_method = "CLIP" if hasattr(m, "blend_method") else m.blend_method
    return m

def textured_png(obj):
    """The diffuse png next to an MPFB proxy asset (hair, brows, lashes, eyes), from its material's image nodes."""
    for slot in obj.material_slots:
        if slot.material and slot.material.node_tree:
            for n in slot.material.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image and "normal" not in n.image.name.lower() and "rough" not in n.image.name.lower():
                    return n.image.filepath_raw
    return None

for who, p in PEOPLE.items():
    clear()
    info = HumanService._create_default_human_info_dict()
    # fashion-model proportions (idealized, tall: about 7.5 heads) and, once the view scales the body to the dress form's
    # shoulders, size-M girths with natural arms and legs (see the measurements in README.md)
    info["phenotype"].update(gender=p["gender"], age=0.5, proportions=1.0, firmness=0.5,
                             race={"asian": 0.15, "caucasian": 0.7, "african": 0.15}, **p["shape"])
    info.update(rig="game_engine", eyes="high-poly/high-poly.mhclo", eyebrows=p["brows"], eyelashes="eyelashes01/eyelashes01.mhclo",
                hair=p["hair"], skin_mhmat=p["skin"], skin_material_type="MAKESKIN", eyes_material_type="MAKESKIN", name=who)
    settings = HumanService.get_default_deserialization_settings()
    settings.update(subdiv_levels=0, load_clothes=False)
    body = HumanService.deserialize_from_dict(info, settings)
    rig = body.parent
    print("[mk] built", who, body.name, rig and rig.name, [o.name for o in bpy.data.objects])

    # shape keys baked, helpers removed (the mask modifier is applied by the exporter)
    for o in bpy.data.objects:
        if o.type == "MESH" and o.data.shape_keys:
            bpy.context.view_layer.objects.active = o
            o.select_set(True)
            bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
            o.select_set(False)

    # materials: plain Principled BSDF with the CC0 textures, ready for glTF
    skin = material(f"{who}_skin", image(os.path.join(DATA, p["skin_png"]), 2048), rough=0.55)
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        if o == body:
            o.data.materials.clear()
            o.data.materials.append(skin)
            continue
        png = textured_png(o)
        kind = o.name.lower()
        if "poly" in kind:   # eyes (high-poly / low-poly)
            m = material(f"{who}_eyes", image(bpy.path.abspath(png), 512) if png else None, rough=0.2)
        elif "hair" in kind or "bob" in kind or "short" in kind or "pony" in kind:
            m = material(f"{who}_hair", image(bpy.path.abspath(png), 1024) if png else None, (0.12, 0.08, 0.05, 1), rough=0.7, alpha=True)
        else:   # eyebrows, eyelashes
            m = material(f"{who}_{kind.split('.')[-1]}", image(bpy.path.abspath(png), 512) if png else None, (0.08, 0.06, 0.05, 1), rough=0.8, alpha=True)
        o.data.materials.clear()
        o.data.materials.append(m)

    # underwear is painted by the 3D view (people.ts), with smooth edges

    path = os.path.join(out_dir, f"{who}.glb")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_skins=True,
                              export_morph=False, export_animations=False, export_image_format="WEBP", export_image_quality=92, export_yup=True)
    print("[mk] wrote", path, os.path.getsize(path))
