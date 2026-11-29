# 3D scenes, runway walk, avatar params, swatch tray (subchat "3d-scenes", for Boris)

> **29 Nov: the walk was removed** (Boris and Luc). `anim/walk.ts`, `setWalk` and `walkSource` / `setWalkPerson` /
> `setLiveAvatar` are gone; "Runway" is again fixed poses in turn while the view turns (`scenes/studio.ts`), and the
> recorder records that. What follows about the walk is history.

What changed in `src/three/` that you own, and why. Everything new lives in new files; edits to your files are small.

## New files
- `src/three/scenes/presets.ts`: scene presets (Studio = your default, White cyc, Runway, Blue studio, Outdoor sky).
  A preset restyles or hides the default rig and adds its own `preset` group; "studio" restores your look exactly.
- `src/three/scenes/studio.ts`: `useStudio` (scene, framing, turntable, walk, recording) and `attachStudio(view)`;
  `recordClip()` (WebM via MediaRecorder), `studioStill()` (2.5x render, 4k shadow maps, no AI). `window.__studio`
  exposes `{ view, walker, useStudio, runFrames }` for headless checks.
- `src/three/scenes/swatches.ts`: fabric/colour swatches, drop onto the canvas (`view.pick` -> part colour via
  `recolorPart`, fabric via `setSpec`, no AI), physics sliders (`physicsTuning`, applied on `view.redrape()`).
- `src/three/anim/walk.ts`: procedural walk cycle on the dress-form shapes (`walkPose`), 16 keys + 1 standing key
  baked with `personGroup` (~45 ms each), blended per vertex every frame; colliders blended the same way and handed
  to the cloth each frame through `view.setLiveAvatar` -> `onAvatar` -> `Cloth.setAvatar` (no re-wrap). Eases in
  and out over ~1 s so the cloth is never hit by a whole stride at once. Path: toward the camera, U-turn, back.
- `src/three/anim/record.ts`: canvas recorder.
- UI: `src/glass/StudioStage.tsx` + `studioStage.css` (mounted in Glass `StudioScreen`/`StudioProps`).

## Edits to existing files
- `scene.ts`: default lights/floor named `rig:*`; `tickers` (per-frame callbacks before the physics);
  `framing` ("auto" frames head to shoes when the garment reaches below 75 cm: dresses/trousers no longer cut off);
  `walkSource()`, `setWalkPerson()`, `setLiveAvatar()`; `setProportions(height, inseam)` (goes into the Outfit).
- `people.ts`: `Pose.feet` (per-foot pitch for the walk; shoes built flat and turned with the foot); per-side ankle
  heights (a lifted foot keeps its shoe and trouser hem); `measure.inseam`; `Outfit.proportions` + `reshape()` /
  `reshapeAvatar()` (smooth piecewise y-scaling of the baked person and its fitted shapes: legs by inseam, the rest by
  height). Standing bakes without these options are unchanged.
- `body.ts`: Auto reads the brief's gender first (women's trousers -> woman), then the garment; `height`/`inseam`.
- `Shirt3D.tsx`: `attachStudio`; the old "Runway" pose-swap interval now starts the real walk.
- `fabric.ts`: `physicsTuning` overrides (studio sliders); `presetPhysicsOf`.

## Not touched
cloth.ts, physics.ts, wrap.ts, layout.ts, seams.ts, stitch.ts, sync.ts, fitmap.ts, avatar.ts (colliders).
