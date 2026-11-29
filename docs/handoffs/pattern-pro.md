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
