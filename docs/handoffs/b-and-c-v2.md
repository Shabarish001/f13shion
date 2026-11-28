# B and C: contract v2, and going beyond a shirt

Hi B, hi C. A's stages now handle any garment: a user can ask for a dress or trousers and get a sketch, a spec,
edits and a factory pack. The pattern and the 3D are still shirt-only, and that is the next big step.
This note says what changed, what to do now, and a plan for the rest of the hackathon. From Person A.

## 1. What changed in contract v2

All additions. A v1 shirt spec is still a valid v2 spec, so your shirt code keeps working.

| New in `src/contract.ts` | What it is | Who it matters to |
| --- | --- | --- |
| `Garment` | shirt, blouse, t-shirt, dress, skirt, trousers, shorts, jacket, coat, hoodie, jumpsuit | B and C |
| `Spec.garment` | Which garment this spec is | B and C |
| `PATTERN_GARMENTS` | Garments you support today: `["shirt"]` | B and C |
| `PartName` additions | bodice, skirt, waistband, leg, hood, lapel, strap, belt, yoke, hem, lining | B (colours, prints per piece), C |
| `Spec.features` | Garment facts, lowercase: `neckline`, `length`, `silhouette`, `closure`, `waist`, `rise`, `leg`… `{}` for a plain shirt | B |
| `collar: "none"`, `sleeve: "none" \| "three-quarter"` | No collar (neckline lives in `features`), sleeveless, three-quarter sleeve | B and C |
| `Sketch.source`, `Sketch.request` | F13 or imported; the F13 request text | Nobody needs to act |
| `Commands.undo` | A's: restores the previous sketch and spec | B: rebuild pieces when the spec changes back |

In `src/store.ts`, `addGraphic(pieceId, svg, place?)` has a simple default (centre of the piece, upper third,
8 cm wide). It is B's: replace it with the real placement when you are ready.

## 2. Do this now (small)

- **Read `spec.garment`.** If `!PATTERN_GARMENTS.includes(spec.garment)`, show a clear
  "Pattern coming soon for dress" (B) and "3D coming soon for dress" (C) state. Never draw a shirt for a dress,
  and don't leave the last shirt's pieces on screen. C: `render()` resolves and leaves `renderImage` null, so the
  factory pack falls back to the sketch.
- **Shirts with the new options must not crash:**
  - `sleeve: "none"`: no sleeve, cuff or sleeve placket pieces; drop the armhole, underarm and cuff seams;
    finish the armhole with a facing or bias binding.
  - `sleeve: "three-quarter"`: a shorter sleeve ending between elbow and wrist; with `cuff: "none"`, a hemmed edge.
  - `collar: "none"`: no collar or collar stand; finish the neckline with a facing or binding, shape from
    `features.neckline` if set (round as the default).
  - C: drape all of these. A sleeveless shirt is just fewer pieces and seams.

## 3. The bigger ask: go beyond a shirt

Today's engine (`patterns/shirt_pattern.py` drafts each piece from measurements; `patterns/export_mocks.py`
opens folds, mirrors left/right, and builds seams between named key points with `Builder.side()` / `seam()`)
already gives you most of a bodice and a sleeve. So the order is "reuse the most first":

| # | Garment | Why this order |
| --- | --- | --- |
| 1 | **Blouse**, **t-shirt** | Bodice block + sleeve: front, back, sleeve and set-in armhole are the shirt's |
| 2 | **Dress** | Bodice block + skirt block, joined at the waist |
| 3 | **Skirt** | The dress's skirt block plus a waistband |
| 4 | **Trousers** (then shorts) | New block: legs and crotch. Hardest for both of you |

For each one, the pieces, measurements, sewing order and draping needs (standard patternmaking, no numbers here:
take ease and proportions from your own block):

**Blouse.** Pieces: front (2, button placket, or 1 on the fold with a back opening), back, sleeve (2), cuff or
hem, optional collar, neck facings. Bust darts in the front. Measurements: chest as bust, waist, back length,
shoulder, neck, sleeve, wrist, plus bust point (apex) for the darts.
Order: darts, shoulders, neck finish or collar, sleeves set flat, side and underarm in one, cuffs, hem, buttons.
C: same as the shirt; softer fabric, so lower bending stiffness.

**T-shirt.** Pieces: front (on the fold), back (on the fold), sleeve (2), neckband (rib). Knit: little or no ease,
no darts, no closure. Same measurements as the shirt minus wrist.
Order: shoulders, neckband, sleeves set flat, side and underarm in one, hems.
C: stretch fabric parameters; the neckband is shorter than the neckline on purpose (it is stretched in).

**Dress.** Pieces: bodice front, bodice back (2 with a centre-back zip, or per `features.closure`), sleeve (2)
unless `"none"`, skirt front, skirt back (2), neck and armhole facings, optional waist ties or belt. Wrap dress:
two overlapping fronts instead of one. Measurements: shirt set + waist, hip, waist to hip depth, and skirt
length from `features.length`. `features.silhouette` (a-line, fit-and-flare, sheath, wrap) picks the skirt shape.
Order: darts, bodice shoulders, neck finish, sleeves, bodice side seams, skirt side seams, bodice to skirt at
the waist, zip, hem.
C: the skirt hangs free below the hip, so gravity and fabric weight matter; the waist seam carries it.

**Skirt.** Pieces: front (on the fold), back (2, centre-back zip), waistband (with interfacing), darts.
Measurements: waist, hip, waist to hip depth, length. Order: darts, side seams, centre-back seam and zip,
waistband, hem. C: the waistband holds it on the body; treat it as stiff.

**Trousers.** Pieces: front leg (2), back leg (2), waistband, fly facing and fly shield, pocket bags and facings,
optional belt loops. Measurements: waist, hip, crotch depth (body rise), inseam, outseam, thigh, knee, hem width;
`features.rise` and `features.leg` change the draft. Order: darts or pleats, pockets, fly zip, side seams,
inseams, crotch seam front to back, waistband, loops, hems.
C: two tubes and a crotch; the avatar needs legs apart, and cloth collision between the legs is the hard part.

**Contract notes you'll hit (ask A, A changes it):**
- `Measurements` is still shirt-shaped (chest, neck, backLength, shoulder, sleeve, wrist). Send A the fields you
  need (waist, hip, hipDepth, inseam, rise…) and A adds them as optional, so shirts stay valid.
- Name `Piece.pattern` by role so C can place pieces without guessing: keep `front`, `back`, `sleeve` for tops;
  use `bodice_front`, `bodice_back`, `skirt_front`, `skirt_back`, `waistband`, `neckband`, `leg_front`,
  `leg_back`, `facing`. If C needs more than the name (a body zone per piece), ask A for a field.
- Colours: `spec.colors` is per `PartName`. Map pieces to parts the obvious way (shirt/blouse/t-shirt fronts and
  backs = `body`; dress bodice = `bodice`, skirt pieces = `skirt`; trousers legs = `leg`).

**When a garment lands:** B's pieces and seams pass your checks (seam lengths match, except deliberate ease,
pleats and gathers, each with a `note`) and C drapes it cleanly. Then send A one message:
"add `blouse` to `PATTERN_GARMENTS`". The file is A's, so A flips it; the factory pack then adds the pattern
sections for that garment on its own.

## 4. What you now get from A

`spec.garment`, `spec.features`, `spec.colors` and `spec.prints` per part (including the v2 parts), and
`addGraphic(pieceId, svg, place?)` for placed motifs (F13 SVG, centre and width in piece cm). Example dress spec:

```json
{
  "brief": "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves",
  "garment": "dress",
  "collar": "none",
  "pocket": "none",
  "cuff": "none",
  "sleeve": "three-quarter",
  "fit": "regular",
  "fabric": "silk crepe de chine",
  "colors": { "bodice": "#0F7B5F", "skirt": "#0F7B5F", "sleeve": "#0F7B5F", "belt": "#0F7B5F" },
  "prints": {},
  "features": { "neckline": "v-neck", "length": "midi", "silhouette": "wrap", "closure": "wrap tie", "waist": "natural" }
}
```

## 5. Mocks

When you start your next garment, add its mock first, in exactly the shape of `mocks/pieces_M.json`
(`size`, `units`, `conventions`, `measurements`, `pieces`, `seams`), e.g. `mocks/pieces_dress_M.json`, plus a
`seams_dress_M.svg` if you can. C can drape it and A's factory pack can show its sewing order before the
engine is finished. A rough hand-made version is fine; say so in `conventions`.

## 6. Asking for changes

Same as before: contract and store changes go through Person A (the orchestrator). Send A what you need and why;
A changes `src/contract.ts` and tells everyone. Don't edit it yourselves. Thanks, both of you.
