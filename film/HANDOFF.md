# F13SHION promo film — handoff (2026-11-29)

Everything for the 60 s promo lives in `film/`. This note carries every decision and every piece of Luc's feedback so far,
in order. Read it fully before touching anything.

## The brief (Luc, verbatim where quoted)

- A promo video for **f13shion** (F13 = the AI engine), "exactly like" `reference/hero-workflow-pattern.webm`, up to 1 minute.
- **16:9 only.** 1920×1080, 30 fps.
- Mocks of the shirts, the renders of people and the rendered clothes must be "perfect".
- Show the F13 logo on the patterns. Emphasise the patterns and how fashion and F13 merge. Show 3D to animation. Tell a story that impresses.
- Show the software's features: create clothes with AI (describe), create from a sketch, edit (F13 regenerates the garment), add to the product page (PDP).
- **Constraint:** "I don't want to use any asset of the existing website. Anything, only our logo and maybe our colors." Every 3D model, colour and image is made new for this film (done: CC0 MakeHuman body, Blender from code, Codex images).
- Extra references: `reference/tiktok-clo3d-1.mp4`, `reference/tiktok-clo3d-2.mp4` (9:16 CLO3D TikToks: denim and jacket, pieces flying onto the body, pattern editing, sample, tech pack).

## Feedback, in order (newest last; newer wins)

1. Body: **fresh CC0 body** (chosen). Format: **16:9 only**.
2. "Put side by side: on editing the 2D one, the 3D one gets edited" (CLO3D TikTok idea).
3. **Not a slideshow.** "Make use of your videos… tell the story with the animations… start adding line animations, drawings on top, just like the reference video. I do not want something like a slideshow with a title presentation."
4. **Main reference = `reference/hero-workflow-pattern.webm`.** "Take this as the main reference." **No n8n at all** (an earlier idea; drop every n8n mention, node, rail or label).
5. Show a **storyboard first; Luc approves; only then render** the next batch.
6. On storyboard v2 (`storyboard/storyboard.png`):
   - Luc likes **shots 2, 3, 4 and the first image of shot 5** (the reference's pattern window: pieces over a faint avatar silhouette, tool palette).
   - **Dislikes the flat 2D pattern shots** (the lilac cutting mat, the white 2D split panel). "You could really animate this and make it look much prettier."
   - **Shot 6 (sew):** put the pattern pieces **in 3D space next to the avatar** and say "F13 is doing that pattern" (e.g. "F13 is drafting the pattern"), then they sew on.
   - **Shot 7 (edit):** the edit happens on the floating pattern and is **reflected the same on the actual clothes** on the body (3D, not a flat 2D panel).
   - **Shot 8 (PDP):** an animation as if it were on the product page (animated page, not a static mock).
7. On the partial sew render (`prerenders/sew_partial_chrome.mp4`): "The shirt looks really nice, the body looks really nice, except that the shirt is bugging out / clipping." Diagnosis below.

## Look (from the main reference)

Blue gradient frame → an app window; **white matte avatar** on a light-grey studio gradient (not chrome); dark rounded vertical
tool palette; black cursor; blue click points; thin dark lines drawn on the body; blue fill of the drawn piece; 2D pattern window
with pieces over a faint silhouette; red sewing lines with notch ticks; small 3D picture-in-picture insets; "simulate" click;
drape. Brand colours: plum `#1A1423`, cream `#FFF8F1`, cobalt `#2A4A8F`, sky `#EEF0FA → #C3CFF4 → #5D84E2 → #2A4A8F`.
Wordmark: Michroma "F13SHION".

## Storyboard v3 (to show Luc for approval before rendering)

1. 0–3 s Open: blue frame, wordmark sews on, app window rises.
2. 3–7 s Describe: push into the window; white matte avatar; a prompt bar types "Oversized boxy tee, heavyweight cream jersey, F13 circle print". ✅ liked
3. 7–15 s Draw on the body: tool palette (F13 pen), cursor clicks blue points (neck, shoulder, side, hem), lines join on the body, the tee fills blue. ✅ liked
4. 15–19 s Or sketch it: a pencil sketch dropped into the window snaps to the same outline. ✅ liked
5. 19–24 s Pattern window like the reference's first pattern frame (pieces over faint silhouette, F13 stamp on each piece), animated, not a flat mat. ✅ liked (first image only)
6. 24–36 s Sew in 3D: pieces float flat **beside** the avatar with "F13 is drafting the pattern", coloured seam lines link them, they fly on, simulate, drape. **Needs new render.**
7. 36–46 s Edit: the floating pattern changes (hem up 8 cm, sleeves up 5 cm, cobalt + F13 monogram) and the tee on the body changes on the same frames. **Needs new render.**
8. 46–54 s PDP: animated product page building around the garment (photos, 3D view, size, add to bag, publish).
9. 54–60 s Close: back out to the blue frame, wordmark, "Describe. Pattern. Sew. Sell."

## Files

- `blender/` — all 3D, from code (Blender 3.6, Eevee). Run: `blender -b --factory-startup --python <script> -- <out_dir> [test]`.
  - `body.py` MakeHuman CC0 body (assets/makehuman). `garment.py` fixed-topology tee pattern → 3D, `flat_positions()` (flat pattern sheet layout), `cloth_setup()` (now tunable by env CL_T tension, CL_S shear, CL_B bending, CL_M mass, CL_F friction). `scene.py` studio; **`LOOK=matte` (default) = white matte avatar + grey studio**, `LOOK=chrome` = old look.
  - `shot_sew.py` (sew, 360 f; `START=n` env resumes the frame render), `shot_edit.py` (edit morph A→H→B + cobalt wipe + monogram, 270 f), `shot_body.py` (lines draw on body + piece fills, 210 f), `sim_state.py` (settle a variant → `renders/state_*.json`), `sim_check.py` (sim only, prints neck/hem heights every 20 frames — use this to tune the cloth before rendering), `pattern_json.py` (2D outlines for HTML).
- `renders/state_A.json` (= A3, the centred settle; `state_A_slid.json` slid off a shoulder, don't use), `state_H.json` (LEN 62), `state_B.json` (LEN 62, SLV 20). Same vertex order → shape keys.
- `assets/` images (Codex, all checked), textures (`tex/print_f13.png`, `tex/mono.png`), fonts, makehuman CC0.
- `video/` HyperFrames project (index.html + compositions/). Current scenes are the **old, rejected slideshow version** (mark, describe, body, sketch, pattern, sew, edit, pdp, end, rail): rebuild to storyboard v3. `describe.html` and `rail.html` contain n8n: delete. Keep reusable bits: `mark.html` stitch-sewn wordmark, `body.html` voice prompt, `sketch.html` scan + vector draw, SFX in `video/assets/audio/` (whoosh, click, pop, sew; CC0 / generated).
- `prerenders/` old chrome-look partial renders (for reference only), `prerenders/tests/` contact sheets incl. the bug frames.
- `storyboard/` v2 (reviewed; feedback above).
- `SPEC.md` original spec (superseded where this note differs).

## Known problems to fix

- **Sew cloth "bugging out"** (`prerenders/tests/_sew_bug*.png`): (a) at sim start (frame ~86) the stiff box of pieces snaps into a crumple in a few frames, one side seam briefly open; (b) after settling, the cloth keeps stretching: neckline drops off the neck, hem creeps past the hips, sleeves bunch at the elbows. Cause: jersey too stretchy (tension 18, shear 6) and seams closing at full force. Plan: tension ~45, shear ~15, bending ~1.5, mass 0.3, friction 12, gentler sewing (`sewing_force_max` ~2) with gravity after seams close; verify with `sim_check.py` that neck/hem heights are stable from ~frame 200 to 360 before any render.
- Edit state A3 has a slightly rolled left cuff; re-settle with the stiffer cloth.
- HeyGen sign-in is missing locally, so no music bed yet (only SFX). Ask Luc, or use a CC0 track.


## Update 2026-11-29 (cloud session) — newest wins

- **Direction (Luc via the coordinating session):** cinematic + **shiny chrome look** (`LOOK=chrome`) — glossy form, strong
  key/rim, slow push-ins/orbits, shallow DOF, light sweeps/flares, beat-synced punch-ins and flashes, cream→cobalt snap on a
  beat. Keep the reference's workflow grammar (app window, cursor, points/lines on the body, fills, sewing lines, PiP).
  Supers: Michroma, 0.3 s on, held, hard cut. Still no n8n anywhere. Low-res test clips + 60 s animatic first; full renders
  only after Luc approves the animatic.
- **Music (final):** "Fashion Diva House" — Kulakovka (Pixabay Content License), `video/assets/audio/music-diva-house.mp3`.
  120 BPM (librosa fit 120.03 BPM over 124 beats, max residual 29 ms; source: this session). Downbeats 1.48 + 2n s; drop
  (kick in) 15.48; lift 31.48. Shot map: open 0–3.48 · describe –7.48 · draw on body –16.48 (fill floods on 15.48) ·
  sketch –19.48 · pattern –23.48 · floating pattern/sew –35.48 (fly 27.48, SIMULATE 29.48, sweep 31.48) · edit –45.48
  (cobalt snap 39.48) · PDP –53.48 (PUBLISHED 51.48) · close (words 55.48/55.98/56.48/56.98, wordmark 57.48, fade 59–60).
- **Tools here:** download.blender.org and cdn.pixabay.com are blocked from the cloud container. Blender = **4.2 LTS as the
  `bpy` PyPI module** in `/opt/bpyenv` (shim `/usr/local/bin/blender` maps `blender -b --python x.py -- args`). Scripts are
  ported (Principled input names, geometry-node interface, Eevee Next). Eevee runs on software GL (needs libegl1 +
  libgl1-mesa-dri): ~9 s/frame at 960×540, 8 samples. Don't run sims and renders at the same time (both crawl).
- **Cloth:** start pose now folds the front/back over the measured shoulder line (arc-length preserving), and the cloth's
  rest shape is the flat pattern (`Rest` shape key → `rest_shape_key`), so no snap at sim start. Still being tuned: with
  T45/S15 the tee shears and twists round the body after gravity comes on.
- **Animatic:** `video/index.html` is now one continuous composition (old slideshow compositions deleted). 3D clips go in
  `video/assets/video/{body,sew,edit}.mp4`; `assets/data/track_body.js` = per-frame screen positions of the click points
  exported from `shot_body.py`.

## Update 2 (2026-11-29, later) — look change from Luc, newest wins

- **No blue anywhere.** "That blue behind is hella ugly. We're fashion, we're modern, we're aluminium." Ground = the site's
  Glass theme (`src/glass/glass.css` `.gl`): `#e9ecf0` + radial white top-left, radial `#d9dee6` bottom-right, linear
  `#f7f8fa → #e3e7ec`; radials scaled to 1920×1080 and drifting slowly (brushed-metal light). UI = frosted white panels
  `rgba(255,255,255,.82)` + `blur(22px) saturate(170%)`, site shadow, hairlines `rgba(11,12,14,.30)`, **radius 0**, ink
  `#0b0c0e`, muted `#3b414c`, JetBrains Mono uppercase labels, inverted chips black/white, Michroma wordmark. Accent = ink:
  points, lines, cursor, supers are ink or white. Cobalt `#2A4A8F` only for the garment colour change.
- **Window only briefly.** "It can be the first 2 seconds of the shot, but then zoom into the space." Each shot may open
  in the app window for ≤ 2 s, then the camera pushes through (window chrome scales past the frame) on a downbeat into
  full-bleed 3D; UI floats over it as glass panels. PDP may stay a page (aluminium ground) with a push into the photo.
  Opening and close: aluminium, ink wordmark (light sweep on the open, lands 3.48).
- **3D studio** (`scene.py`, `LOOK=chrome`): world and cyc are aluminium greys (dark grey band low for chrome contrast),
  stronger key/rims. Body-shot lines are ink, fills frosted white; sew seam lines are ink (every 5th pair).
- **Cloth (resolved for the film):** sewing springs made the cloth climb/twist (collision pushed sleeve vertices that
  started inside the forward-angled arm; fixed by aiming the sleeve tube along the measured arm axis), so the drape now
  uses a **welded** garment: pieces fly in as shape keys, a `Closed` key pulls the seams shut (the visible "sew"), then a
  welded copy (seam vertices merged, collar lightly pinned, no sewing springs, T40/S30/B1) takes over and drapes.
  Stable: hem/top/span identical from frame 40 to 160 (`drape_check.py`). States A/H/B re-settled this way.

## Rules

- Storyboard → Luc approves → render. Never render a full batch unapproved.
- Cite sources for any number. `brain save projects/minor-projects "<one line>" --src claude` after decisions.
