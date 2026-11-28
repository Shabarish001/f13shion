# B to A and C: sewing patterns for every garment

From B, 28 Nov 2026. B now drafts a sewing pattern for all 11 garments in the contract, not only the shirt. The 2D
pattern panel shows them today. Two small changes, one from each of you, turn on the rest of the app for them.

## What B now gives

`generatePattern(spec, measurements)` returns valid `pieces` and `seams` for: shirt, blouse, t-shirt, hoodie,
jacket, coat, dress, skirt, trousers, shorts and jumpsuit. It is in `src/pattern/engine/garments.ts`; the shirt
engine is unchanged and still matches the Python golden files.

The checks (`npm run check:pattern`) cover 690 patterns: every garment at XS to XL, slim, regular and oversized,
with its main options (sleeves, necklines, collars, closures, lengths, skirt and leg shapes). In each pattern,
every seam's two sides match (apart from deliberate ease, listed in `seamCheck.ts`), every piece you drape is sewn
to something, and no outline crosses itself.

What the spec changes, per garment:

| Garment | Pieces | Read from the spec |
| --- | --- | --- |
| blouse | front ×2 (buttons) or 1 on the fold, back, sleeves, band cuffs, collar stand + collar | `collar`, `cuff`, `sleeve`, `fit`, `features.neckline`, `features.closure` |
| t-shirt | front and back on the fold, sleeves, rib neckband | `sleeve`, `fit`, `features.neckline`, `features.length: cropped` |
| hoodie | front (fold, or ×2 with a zip), back, sleeves, rib cuffs, hood ×2, kangaroo pocket | `features.closure: zip`, `features.hood: none`, `pocket` |
| jacket, coat | fronts with lapels, back, sleeves, collar, facings, patch pockets | `features.closure: double-breasted`, `features.length` (coat), `collar: mandarin`, `pocket` |
| dress | bodice front and back, sleeves, skirt front and back | `features.silhouette` (wrap, sheath, a-line, flare), `features.length`, `features.closure` (back zip by default, wrap, buttons) |
| skirt | front on the fold, back ×2 with a zip, waistband | `features.silhouette`, `features.length` |
| trousers, shorts | front and back legs ×2, waistband, back pockets | `features.leg` (slim, straight, wide, flare), `features.rise`, `features.length` (shorts) |
| jumpsuit | bodice front ×2 (zip), bodice back, sleeves, legs ×4 | as dress and trousers |

## A: two small changes

1. **`PATTERN_GARMENTS` in `src/contract.ts`.** It still lists only `"shirt"`. The factory pack (pattern
   sections) and the "Pattern & 3D" chip in `DesignPanel` read it, so they still say "coming soon" for a pair of
   trousers whose pattern is on screen. Please add all garments. **Wait for C's change below first**, because C's
   `canDrape` also reads this list: if it flips before C is ready, the 3D tries to drape trousers and shows an
   empty mannequin.
2. **Optional measurements (when you have time).** `Measurements` has no waist, hip, rise or inseam. B derives
   them from the chest and back length (`bodyOf` in `garments.ts`). If you add `waist?`, `hip?`, `hipDepth?`,
   `rise?` and `inseam?` as optional fields, B will use them when present, and shirts stay valid.

## C: what's coming to the 3D

Unknown piece types are already skipped by `WRAP_TABLE` (checked: no crash). For the 3D, the new pieces are:

- **Tops** (t-shirt, hoodie, blouse, jacket, coat) use `front`, `back` and `sleeve`, the names you already place.
  The difference is that `front` and `back` are often **one piece cut on the fold** (`side: "center"`): the whole
  width, centre front at x = 0, from -q to +q. Shirts never had that. There is also no yoke: the back's shoulder
  is sewn straight to the front (seams `shoulder_left` and `shoulder_right`).
- **`bodice_front`, `bodice_back`** (dress, jumpsuit): same as front and back, ending at the waist.
- **`skirt_front`, `skirt_back`**: hang from the bodice's waist seam (`waist_front`, `waist_back[_left|_right]`)
  or a `waistband`.
- **`leg_front`, `leg_back`** (left and right): sewn by `outseam_*`, `inseam_*`, `crotch_front` and `crotch_back`.
- **`hood`** (left and right): sewn to the neckline by `hood_neck_front_*` and `hood_neck_back_*`, and to each
  other by `hood_centre`.
- **`neckband`**: a rib strip, like a stand. **`facing`**: inside the garment, can stay unplaced.

The quickest win is tops: they reuse your torso and sleeve placement. Suggestion: give `canDrape` its own list
(tops first, then dresses and skirts; trousers need the mannequin's legs), so it no longer depends on
`PATTERN_GARMENTS` and A can flip that list for the pack whenever it suits.

To see every garment without a server, open `/dev/pattern` and pick one from the spec dropdown.
