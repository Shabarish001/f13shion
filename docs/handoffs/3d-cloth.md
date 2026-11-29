# 3D cloth: notes for Boris

Cloth-side work from the CLO3D review (`docs/critique/3d.md`). I only touch the cloth files (cloth.ts, physics.ts,
wrap.ts, layout.ts, seams.ts, stitch.ts, sync.ts, fitmap.ts, avatar.ts colliders) plus tiny hooks elsewhere, each
listed below. Proof screenshots: `docs/proof/3d-cloth/`.

## 1. Dress drape (wrap dress no longer a crop top)

- `wrap.ts`: a skirt panel hangs from the bodice's waist line (`partnerY`: the mean height of the placed side it is
  sewn to), not from `av.waistY`. The waist seams started 15 cm apart and were never snapped; now they start < 2 cm.
- `cloth.ts tieWraps()`: a wrap front (left and right fronts overlapping across CF with no closure seam) is held
  on the under front at the same flat point over the waist band of the overlap (bottom 14 cm of a bodice front,
  top 18 cm of a skirt front). It is the tie. Without it the fronts swung open and the bodice slid 17 cm off the
  woman's shoulders ("piece bodice_front_right fell 25 cm").
- `cloth.ts check()`: "fell" is now relative to the pieces a piece is sewn to (25 cm), plus 45 cm absolute. A whole
  garment settling a little lower is not a failed drape.
- Neck binding: B marks it `drape: false` with no seams, so the 3D still leaves it out. No tie piece from B yet.
- Proof: `1-dress-before.png` (old main: crop top, bare midriff, cloth failed) / `1-dress-after.png`.

## 2. Trousers settle and close

- `avatar.ts makeCollider`: returns 0/1/2 (free / touching / pinched between two capsules) instead of a boolean.
  The bottom 6 cm of the torso loft (the crotch) narrows smoothly (`CROTCH_FLOOR`): the cut-off ellipse there made
  the trouser crotch flip 2-3 cm every substep (the 1,600 cm/s in the review).
- `cloth.ts step()`: a last collision pass after the strain limit (the body has the last word; this killed the
  neckline/shoulder buzz); in that pass a point pinched between two capsules keeps its place, and once sewn a
  point on the body moves at most 20 cm/s (`CONTACT_STEP`).
- Settling: mean speed < 0.6 cm/s AND at most 3% of particles over 10 cm/s (`SETTLE_TAIL`). The old test checked
  the mean only although the comment said max. Stopping at the 6 s cap sets `cloth.capped`; the panel now says
  "time-capped (still moving a little)" instead of "settled", and the failure text says "garment", not "shirt".
- Headless (A pose): trousers settle in ~1 s, max 12-18 cm/s (was capped at 1,600 cm/s); waistband and crotch
  seams within 2 cm. Proof: `2-trousers-before.png` / `2-trousers-after.png`.
- Tried and dropped: closing seams before gravity (the crotch starts 20-25 cm open in `legMap`, and closing it
  with no weight tore the inseam); a waistband that never moves under seam pulls (overstretched the crotch).
- Open, for you to know: with the default **arms-down** pose the arm capsules overlap the torso, and the coat (and
  sometimes the dress) fail headlessly ("sleeve_left fell", or an overstretch at the side seam under the arm).
  Same on main before my change. In the browser the dress and trousers show "time-capped" for the same reason.
  The real fix is in the arm colliders for that pose (or wrapping in the A pose and animating down).

## 3. Sewing lines ("Sewing" toggle, CLO's signature)

- New `src/three/sewingView.ts` (no three.js): `useSewing` store (`show`, thread style), `sewnSeams()` (seams of
  type "seam"; buttoned closures are not sewing) and one colour per seam (`seamCss`/`seamHsl`), shared by 2D and 3D.
- 3D (`stitch.ts`): each seam's two sides as coloured ribbons on the cloth plus connectors between matched points
  every ~4 cm (long while pieces are apart, invisible once sewn). `Stitches.lines` is now a `THREE.Group` (scene.ts
  adds/disposes it as before, no change needed there).
- 2D: `src/three/Sewing2D.tsx` draws both sides in the seam colour with a numbered badge each and a dashed
  connector. Hook in `PatternEditor.tsx`: one import + one line under the seam lines (`mode === "pieces"` only).
- Toggle: "Sewing" button in `ThreeDPanel.tsx` tools (component `SewingToggle`). Glass studio may want it too.
- Proof: `3-shirt-sewing.png` (3D), `3-sewing-2d.png` (2D).

## 4. Real topstitch thread, only where topstitched

- `stitch.ts` rewritten: no more 1-px dashed line inside every edge. Thread goes on free edges (hems, neckline,
  front edges, collar and cuff edges), the top front's placket edge (closure side a; the under front's is hidden),
  the yoke / cuff / collar stand / neckband / waistband seams on that piece's side, and pockets. Side seams,
  armholes, underarms get none.
- Each stitch is an instanced box (`InstancedMesh`), thread colour tone-on-tone (fabric colour from the texture,
  darker) or `useSewing.thread.color`, width `widthMm` (0.9), length `stitchMm` (3), optional second row (`double`).
- `src/ar/exportGlb.ts drawStitches` used `stitches.lines.geometry`: switched to `stitches.dashSegments()`.
- Proof: `4-thread-hem.png`.

## 5. Arrange-then-sew intro

- `physics.ts`: the first drape of each garment starts with every piece laid flat ~25 cm out from where it sits
  (facing out, as cut), sewing lines on, holds 0.6 s, flies in and sews over 1.5 s, then the physics starts (and
  "Sewing" goes back to what it was). `arrangeIntro.on` turns it off; `runFrames()` (scripted demos) skips it;
  `window.__arrange()` replays it. Status text: "arranging and sewing…". Covers "hide the cloth for 0.5 s".
- Proof: `5-intro-0.png` (pieces arranged, connectors), `5-intro-1.png` (sewn).

## 7. Fit / strain map split

- `fitmap.ts`: `useFitMode` ("fit" | "strain"). Fit = distance to the body (red pressed AND stretched, yellow
  touching, green room, blue 9 cm+). Strain = stretch over the flat length, 0-20 % scale. Grey while the cloth
  is still running. Per-vertex readings kept in `geometry.userData.fit` for `fitReadout()` (hover).
- `src/three/FitLegend.tsx` replaces the legend in `ThreeDPanel.tsx`: Fit/Strain buttons, scale with numbers,
  readout under the pointer; repaints when the cloth settles or the mode changes.
- Proof: `7-shirt-fit.png`, `7-shirt-strain.png`.

## Checks in this container

- `npx tsx src/three/check.ts --quick`: 140/140. `npm run check:3d` (browser): most shirts "did not settle" in
  60 s wall: the same on old main here (SwiftShader runs the cloth at ~0.1x real time), so not a regression.
- `npm run check:chain`: designs time out in 30 s here (CACHE_ONLY, no F13 key), not 3D related.

## 8. Edits keep the drape

- `physics.ts`: `onRebuildStart` keeps the cloth that was on screen; when a rebuild changed only some pieces
  (`onRebuilt(changed)`), the new cloth starts the unchanged ones from where they hung (`Cloth.seed`). Console:
  "[3d] cloth: N unchanged piece(s) keep their drape".
- Fabric: `sync.ts` calls `applyFabric()`: the cloth on screen takes the new physics as it hangs
  (`Cloth.setPhysics`) instead of `view.redrape()` (only without a live cloth). Verified: same cloth continues
  (t 1.83 → 1.87 s) after oxford → denim.
- For Glass (not mine): the fabric chips should set `spec.fabric` directly (review fix 1); the 3D then follows.

## 9. Performance (small part)

- `scene.ts` (your file, 4 lines): no `preserveDrawingBuffer` (every capture renders right before reading),
  pixel ratio ≤ 1.5, VSM shadow map 1024 with radius 7 / 8 blur samples (was 2048 / 14 / 20). Revert freely.
- Not done: the solver in a Web Worker (Cloth reads PieceObject meshes and the avatar; it needs a plain-data
  split first). Next on my list.

## Offline demo (`npm run check:demo`)

- 18/19: the studio step passes. Step 14 ("make it maxi length") fails in the command router (not cached
  offline), not 3D. Note: check:demo cannot start while `npm run dev` holds Vite's lock.

## Left for Boris

- Darts (Pattern pro, main 88f216e): darts are opt-in because `layout.ts` hides a darted piece (its dart legs
  push it over the distortion limit). Fix: treat each dart's two legs as a sewn seam (or close them before the
  `distorted()` check, and add them as seam links in `cloth.ts`), then darts can default on. Not done.
- Arms-down pose: the coat (and the dress at 20°) still time-capped or fail headlessly; arm colliders overlap the torso.
- Item 6 (shirt realism: flat-rest bending, denser sleeves, simulated collar, hem penetration) not started;
  flat-rest bending was tried headlessly (settles the same) but not judged visually.
- Item 9: solver in a Web Worker not done.
- Neck binding / wrap tie: B has no tie piece; the neck binding is `drape: false` with no seams.
