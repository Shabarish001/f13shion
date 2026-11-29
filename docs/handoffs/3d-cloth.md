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
