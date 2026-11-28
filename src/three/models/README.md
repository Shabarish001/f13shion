# 3D people

`man.glb` and `woman.glb` are MakeHuman bodies made with **MPFB 2.0.18** (the MakeHuman plugin for Blender) from the
**MakeHuman system assets**, all shared under **CC0** (https://static.makehumancommunity.org/about/license.html:
"All core assets are shared under Creative Commons, CC0"; every asset file used carries its CC0 note). The tools
themselves (MPFB, GPL; Blender, GPL) are not in the repo; only their CC0 output is.

Assets: base mesh with macro phenotype (man / woman, age 25, average muscle and weight), `game_engine` skeleton,
skins `young_caucasian_male` / `young_caucasian_female`, hair `short02` / `bob02` (meshes), eyebrows `eyebrow001` /
`eyebrow010`, `eyelashes01`, eyes `high-poly`. Exported as GLB with WebP textures (skin 2048 px), about 1.8 MB each.

Rebuild them with `make_people.py` (Blender 4.5 with MPFB installed and the system assets unpacked in its user data):
`blender --background --factory-startup --python make_people.py -- <out dir>`.

`src/three/people.ts` poses them with their own skeleton, fits them inside the collision shapes, paints the
underwear on the skin and gives the skin a soft sheen.
