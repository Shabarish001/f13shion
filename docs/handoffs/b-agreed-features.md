# B (Juan) → Boris and the pack: the six agreed features, pattern side

29 Nov 2026. What changed in `src/pattern/` for tasks B1–B5, and what each of you can now use. Checks:
`npm run check:pattern` and `npm run build` pass; `npx tsx src/three/check.ts --quick` passes on this state.

## For the pack (cost chart): real numbers

- **Fabric metres:** `store.layout.lengthCm / 100`, at `store.layout.fabricWidthCm`. The layout now packs pieces by
  their real shape, not their box, so tapered pieces sit side by side: a shirt in M went from 2.02 m to 1.57 m (63 %
  of the fabric used). It never comes out longer than before.
- **Buttons:** `buttonCount(pieceMarks(pieces, seams, spec.collar, spec.features?.closure, spec.cuff))` from
  `src/pattern/marks.ts`. Every button is a mark now: front closure (both columns when double-breasted), collar stand,
  cuffs (barrel-1: 1, barrel-2: 2, french: 0), sleeve plackets, the two button-down collar points, and the waistband
  button of skirts and trousers. Jackets 3 rows, coats 5. A default shirt in M: 7 + 1 + 4 + 2 + 2 = 16 (spares are
  yours). Pass `spec.cuff` or the cuffs count as one button each.
- **Known limit:** without turning pieces 180° on the fabric, trousers from M up need a second row (2.16 m on 150 cm
  at M): the four legs are 150 cm wide before seam allowance. The number is a marker you could really cut. Turning
  pieces is a follow-up in the 2D editor. An XL oversized wrap skirt's waistband is longer than 150 cm and shows in
  red on the 2D layout.

## For Boris (3D)

- **"Add 2 cm ease?":** `set_measurement('chest', chest + 2)` re-drafts every garment cleanly at XS, M and XL
  (checked: no errors, same pieces, every seam matches, layout follows). Bottoms have no hip measurement in the
  contract: the engine takes waist and hip from the chest, so it widens round the hip too. Only offer it on tops.
- **Sleeve length (task 4a): fixed.** The shirt sleeve didn't subtract the 13 cm cap from the shoulder-to-wrist
  measurement. Now cap top to cuff edge = sleeve + 2 cm blousing: 59.5 + 6.5 = 66 cm at M (was 77). Same fix in
  `patterns/shirt_pattern.py`; `mocks/pieces_M/L.json` regenerated (only the sleeves and underarm seams changed).
  Other garments already took the cap off.
- **Stripes (task 4b): fixed.** `pieceLook()` now gives every piece the look of its most specific part that has a
  colour or print, so a striped body stripes the sleeves, pocket, cuffs and collar. A contrast part (a white collar)
  stays plain in its own colour.
- **Neckband (task 1): needs your placement.** The band is cut right (M: 42.8 cm for a 46 cm crew neckline, 7 %
  shorter to stretch on). With `drape: true` your `neckRing(..., "stand")` hides it as distorted: it maps onto the
  neck (≈ 40 cm round), but a crew neckline sits lower and is wider. Map `neckband` along its sewn neckline seams
  (`neckband_1..n`, b side on the front and back necklines) instead, then flip `drape: false` to `true` in
  `src/pattern/engine/garments.ts` (the `band(B, "neckband", ...)` call), or tell me and I flip it.
- **Lapels (task 1): data ready.** `lapelRolls(pieces, seams)` in `src/pattern/marks.ts` gives, per jacket or coat
  front: `gorge` and `breakPt` (the roll line), `tip`, and `lapel` (outline indices from the gorge round the tip to
  the break). Fold those points outward over the line; the facing (`facing_left/right`, drape false) is the side
  that shows, part `lapel`.
- **Stand button:** a buttoned shirt or blouse now has a buttonhole on the collar stand, so `buttons.ts` draws its
  button. New cuff, placket and collar-point marks are `button` only, so they don't double up with your cuff rule.

## Hand edits never break seams (task 5)

- A single-point drag now follows seams like the smart drag (when "Keep seams matched" is on).
- The follow goes down the chain: the back follows the front's side seam, then the sleeve follows the back armhole.
  A sleeve keeps its own underarm matched. Across every key point of all 11 garments (1,133 test drags), unmatched
  seams went from 127 drags to 16.
- When a seam still ends up unmatched after hand edits, the editor shows one warning naming the seams, with
  "Undo last edit" and "Undo hand edits".
