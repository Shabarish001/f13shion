# 3D people

`man.glb` and `woman.glb` are MakeHuman bodies made with **MPFB 2.0.18** (the MakeHuman plugin for Blender) from the
**MakeHuman system assets**, all shared under **CC0** (https://static.makehumancommunity.org/about/license.html:
"All core assets are shared under Creative Commons, CC0"; every asset file used carries its CC0 note). The tools
themselves (MPFB, GPL; Blender, GPL) are not in the repo; only their CC0 output is.

Assets: base mesh with macro phenotype (man / woman, age 25, idealized proportions, tall, fit: see `shape` in
`make_people.py`), `game_engine` skeleton,
skins `young_caucasian_male` / `young_caucasian_female`, hair `short02` / `ponytail01` (meshes), eyebrows `eyebrow001` /
`eyebrow010`, `eyelashes01`, eyes `high-poly`. Exported as GLB with WebP textures (skin 2048 px), about 1.8 MB each.

Rebuild them with `make_people.py` (Blender 4.5 with MPFB installed and the system assets unpacked in its user data):
`blender --background --factory-startup --python make_people.py -- <out dir>`.

Measured in Blender at the view's scale (shoulder joint at 141 cm), girths in cm: man 174 tall, about 7.5 heads,
chest 100, upper arm 29, thigh 54, calf 36; woman 175 tall, bust 92, upper arm 28, thigh 59, calf 30 (size M).

`src/three/people.ts` poses them with their own skeleton (one uniform scale, never stretched), fits the collision
shapes to the body (the body is not deformed), paints the underwear and the base clothes on the skin and gives the
skin a soft sheen.
