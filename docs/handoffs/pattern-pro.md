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
