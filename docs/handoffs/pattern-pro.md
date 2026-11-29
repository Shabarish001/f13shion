# Pattern pro: notes for Juan (B) from A's pattern-pro subchat

Working from `docs/critique/pattern.md`. Each round is a small commit on main; proof JPGs in `docs/proof/pattern-pro/`
(`node docs/proof/pattern-pro/shoot.mjs <scenario> <prefix>` against `CACHE_ONLY=1 npm run dev`).

## Round 1: edit safety
- `edits.ts`: `followSeams` is now **off by default** (`NO_EDITS`). Turning "Keep seams matched" on still works.
- `smart.ts`: `FOLLOW_MAX_CM = 2`. In `followChain` a partner only slides when the length change is ≤ 2 cm; a bigger
  change leaves the partner alone and the seam shows as mismatched (the alert offers Undo).
- `actions.check.ts`: the follow test now drags 1.5 cm (follows) and 3 cm (partner left alone, mismatch shown), and
  checks the default is off.
- Proof: `r1-before-after-drag.jpg` (old: dragging the sleeve underarm 11 cm stretched the back armhole 22 → 34 cm and
  flared the back) vs `r1-after-after-drag.jpg` (back untouched, "2 seams don't match" shown).

## Round 2: shirt sleeve cap
- `draft.ts` (and the Python reference `patterns/shirt_pattern.py`, so the golden test stays a real cross-check): each
  cap half is solved against its **real curve length** (`solve`). Back half = yoke + back armhole + 0.5 cm, front half
  = front armhole + 0.5 cm (`CAP_EASE = 1.0`). So the cap is asymmetric. The top is at `hb`, the hem is centred on the
  sleeve width (`hw = W/2`), and both underarm seams stay equal. An exact vertex is inserted where the yoke ends, so the
  yoke/back split matches to 0.00 (it was 6.53/6.81 then 21.9/22.04).
- `build.ts` / `export_mocks.py`: the right sleeve is mirrored about the sleeve centre (`front_under/2`), not the top.
  The elbow patch follows the same axis. The seam note now reads "about 1 cm … 0.5 back, 0.5 front".
- `mocks/pieces_M.json`, `pieces_L.json` and `seams_*.svg` were regenerated with `python3 patterns/export_mocks.py`.
  The sleeve outline changed (31 → 32 points), and so did the bicep: M is 47.9 cm, was 50.3.
- `check.ts`: new check that the cap ease is +0.5 back / +0.5 front / 0 at the yoke, for XS–XL × every fit.
- The jacket/coat `armhole_front` tolerance (3.5 cm) is unchanged: tailored caps keep ~3 cm ease on purpose.
- M before → after: yoke 6.53/6.81 → 6.53/6.53, back 21.9/22.04 → 21.9/22.4, front 26.19/28.85 → 26.19/26.69.
  Proof: `r2-before-sleeve_left.jpg`, `r2-after-sleeve_left.jpg`.

## Round 3: waist / hip inputs, women's size chart
- `garments.ts bodyOf`: uses `m.waist`, `m.hip`, `m.hipDepth`, `m.rise` and `m.inseam` when they're given, and only
  derives the missing ones. `OPTIONAL_MEASUREMENTS` lists them.
- `WOMEN_GRADING` (EU 34–42: bust 82–102, waist 64–84, hip 90–110, plus hipDepth/rise/inseam) and `chartOf(garment)`:
  dress, skirt and blouse use the women's chart, everything else the men's (mocks/grading.json).
- `actions.ts`: `installPatternSync` swaps `store.grading` and `measurements` when the garment changes chart (the size
  is kept). `set_measurement` accepts the optional names, and `0` clears one back to the chart's value or the derived
  one. The range check falls back to `bodyOf(grading.M)` for names the chart doesn't have.
- `Glass.tsx`: Chest reads "Bust" on the women's chart. Emptying Waist/Hip sets them back to auto.
- Checks: skirt on the women's chart, waist 72 → 80 widens the waistband seams by 8 cm, 0 resets, out-of-range is
  rejected, trousers are back on the men's chart, and a waist can be typed there too. The "chest + 2" check now
  accepts area growth: a women's blouse hem is hip-wide, so its bbox doesn't widen.
- Proof: `r3-before-waist.jpg` ("Unknown measurement "waist"", men's 104 chest on the dress) vs `r3-after-waist.jpg`.

## Round 4: measuring
- New `src/pattern/measure.ts` (pure): `seamPair`, `easeText` ("Sleeve (left) +0.5 cm ease" / "lengths match"),
  `easeFor(seam, pieceId)`, `capEase(pieceId, seams)` (armhole seams, split back / front), `capEaseText`,
  `alongOutline(outline, i, j)`. Checked in `smart.check.ts`.
- `PatternEditor.tsx`:
  - Hovering an edge of the selected piece always shows its length. The bend dot sat on the edge's midpoint and
    swallowed the hover; it now sets `hoverSpan` too. That was the "hover length unreliable" from the review.
  - Hovering or choosing a seam writes both sides' lengths on the board, at each side's middle, with "(+0.5)" on the
    longer side.
  - The seam info / editor rows always print the signed ease. The selected piece row shows the cap ease
    ("cap +1.0 cm ease (back +0.5, front +0.5)").
  - **Ruler** button in the bar: click two points (snaps to outline points within 8 px). It shows the straight
    distance, across/down, and the length along the outline when both points are on one piece. Esc or Done stops.
- `Glass.tsx` inspector: SEWS TO names the seam ("Front (left) · sleeve cap to front, left", so no more sleeve "sewing to
  itself"), shows this piece's ± ease per seam, and a CAP EASE line. The "Ease per seam" NotBuilt stub and its
  `gaps.ts` entry are gone.
- `glass.css`: `.gl .pe-len` is dark ink with a mat halo. It was white on the light Glass mat, so lengths were invisible.
- Proof: `r4-after-hover-seam.jpg` (edge length), `r4-after-seam-labels.jpg` (26.2 vs 26.7 (+0.5)),
  `r4-after-ruler.jpg` (47.9 cm straight, 55.6 cm along the cap = armhole 54.6 + 1.0).

## Round 5: grainline, slit notches, real seam allowance (per edge)
- **Contract v2.4** (additive): `Piece.edgeSaCm?: number[]` holds the allowance per outline segment (segment i =
  outline[i] → outline[i+1]). When it's absent, `seamAllowanceCm` applies everywhere, so nothing changes for C.
- New `src/pattern/allowance.ts`: `edgeSa`, `maxSa`, `saLabel` ("1 cm, 3 cm on the hem"), `cutLine` (the outline
  offset edge by edge, mitred, bevelled past 3× the SA, with a step where the SA changes), `notchSlit` (0.6 cm slit
  in from the cut line, square to the edge), `grainArrow`, `seamSegments`, and `withHems` (engine default).
- Engine (`engine/index.ts`): non-shirt garments get default hems on free, downward-facing edges of body pieces. Skirt
  and trouser legs get 3 cm, jacket/coat 4, blouse 1.5, other tops 2. The **shirt keeps its 1 cm narrow hem** (and
  uncuffed shirt sleeves already include their hem in the length), so the shirt golden is unchanged.
- Edits (`edits.ts`): `sa: Record<pieceId, {n, d: {segment: cm}}>` and `setSa(cm, targets)`, with undo and in
  `editsKey` / `hasEdits` / `snapshotEdits`. `applyEdits` writes `edgeSaCm`. `actions.ts regenerate` now treats a
  changed `edgeSaCm` as a piece change. Before this, an SA-only edit never reached the store.
- Editor: the cut line is a real path (the paper band is the cut polygon, with a thin solid cut stroke). It draws the
  grain arrow and slit notches. **Click any edge** to get a "Seam allowance 0.7 / 1 / 1.5 / 2 / 3 / 4 / [__] cm"
  control: in the seam editor for sewn edges, or "Edge of the back, not sewn to anything (a hem)" for free edges. It
  applies to the edge, its mirror piece, and the other side of the seam.
- Board, marker and layout padding use `maxSa`. The export (`export.ts`) and the pack (`patternSheets.ts`,
  `pieceSvg.ts`) draw the real cut path. The inspector shows `saLabel`.
- `capEase` only applies to sleeves now (the back was showing "cap −1.0").
- Proof: `r5-before-zoom.jpg` (uniform band, dots for notches, no grain) vs `r5-after-zoom.jpg` / `r5-after-sa.jpg`
  (grain arrows, slits, 3 cm hem set on the back: marker 1.57 → 1.65 m, inspector "1 CM, 3 CM ON THE HEM").

## Round 6: curve editing, add / delete point
- `edits.ts`: new `topo: Record<pieceId, {n, ops: ({ins: seg, t} | {del: i})[]}>`, applied **before** point moves
  (`applyTopo`). The engine's seams on that piece are renumbered (a topology that would cut a seam end away is
  ignored), and `edgeSaCm` is carried over (a split segment keeps its SA). Actions: `insertPoints(pieces, at[])`
  and `deletePoints(pieces, at[])`. Both renumber the existing point moves, SA edits and joins on the piece
  (`renumber`) in one undo step. Also `squashLast()`. Included in snapshot/undo, `editsKey`, `hasEdits` and
  `snapshotEdits`.
- `smart.ts`: `Span.smoothA/B` (a span end that isn't a corner). `bendSpan` eases in as sin² at a smooth end, so the
  outline keeps its tangent where a span ends mid-curve. New `densify(o, span, 1.2 cm)` gives the insert targets,
  and `smoothSpan` relaxes the inner points of an edge (ends stay).
- Editor:
  - **Every edge ≥ 3 cm has a bend dot** (straight edges included). Grabbing it first adds points along the edge
    (and its mirror), so the bend is a smooth curve. Densify + bend undo as one step (`squashLast`), and a click
    without moving takes the points back.
  - **Double-click an edge** adds a point there (mirrored). **Double-click a point** in "Show every point" mode
    deletes it, and so does **Delete** on a chosen corner. Seam ends are refused with a reason.
  - "Smooth edge" sits next to the SA control for curved edges.
  - Smart drags are measured in screen px ÷ the current scale. The board shifted under the pointer when the info
    bar changed height mid-drag, so a bend could flip to "in".
- Known, not changed: on a centre piece (the back), a bend that crosses CB is mirrored onto itself and so doubles (a
  5 cm drag moves the CB point ~10 cm). That's in `mirrorDeltas`.
- Checks (`smart.check.ts`): add a point on the back hem (all seam lengths unchanged, seams renumbered), drag it,
  delete it, undo. A 66 cm straight edge bent 3 cm after densify has its sharpest turn at 0.5°. "Smooth edge" irons a
  zig-zag out.
- Proof: `r6-before-side-bend.jpg` (straight side seam: no bend dot, the nearest one bends the armhole) vs
  `r6-after-side-bend.jpg` (the side seam bent 3 cm into a smooth curve). Also `r6-before/after-bend.jpg` (back hem).
