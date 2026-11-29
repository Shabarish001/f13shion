# Sketch quality loop

How good are F13's sketches for every garment, front and back, and for edits? Each round draws the test set
live, renders one contact sheet per brief, and a person critiques every sheet like a technical designer. Fixes go
in at the source (request wording, the back-view request, part names, suppression, colours), then the next round
redraws and compares.

Run it: `node --env-file=.env --import tsx src/sketch/loop.ts --out <dir>` (`--only id,id`, `--no-edits`,
`--no-motifs`, `--parallel N`). Each sheet shows, left to right: the front as F13 drew it, the front tinted by
`indexParts` (one colour per part), F13's photo (`photo: true`), the drawing's outline in red over the photo
(alignment), the back as the app shows it, and the back tinted. The header lists the front and back requests,
the parts found, anything left unindexed, and front/back colour drift.

Test set (`CASES`, `EDITS`, `MOTIFS` in `src/sketch/loop.ts`): the 7 start-page designs, 17 harder briefs
covering all 11 garments in English, German and Spanish (hidden placket, pussy bow, Peter Pan collar, a chest
print, a two-tone ringer, a back vent, tiers, cargo pockets, pleats and turn-ups, a button fly, a button-front
skirt, notch and peak lapels, a trench, a zip hoodie with "no kangaroo pocket", dungarees, a belted jumpsuit and a
bomber with a sleeve pocket), 8 edits (motifs, prints, a length change and recolours, through the edit loop's
revise step) and 6 standalone motifs drawn as `place_graphic` asks for them.

## Scorecard

Each brief gets 5 points: **F** front true to the brief (every asked detail, nothing unasked), **B** back
correct (same garment, only what shows from behind), **P** parts (every structural part found, nothing
unindexed), **A** photo aligned with the drawing, **C** colours right on both views.

| brief | r0 | r1 | r2 | r3 | r4 | r5 |
|---|---|---|---|---|---|---|
| d1-oxford | 4 (B: chest pocket on the back) | 5 |  |  |  |  |
| d2-wrap | 3 (F: "midi" drawn above the knee; P: neck insert, inner wrap panel) | 5 |  |  |  |  |
| d3-wideleg | 5 | 5 |  |  |  |  |
| d4-coat | 4 (P: "coat skirt" read as a skirt) | 5 |  |  |  |  |
| d5-hoodie | 3 (B: kangaroo pocket on the back; P: "hoodie body" read as the hood) | 5 |  |  |  |  |
| d6-falda | 4 (F: knee-length drawn as a mini) | 4 (F: still short) |  |  |  |  |
| d7-wedding | 5 | 5 |  |  |  |  |
| h01-hidden | 5 | 5 |  |  |  |  |
| h02-bow | 3 (B: the back is a second front, bow and ruffles; P: ruffles read as a skirt) | 5 |  |  |  |  |
| h03-peterpan | 4 (P: an unnamed group) | 5 |  |  |  |  |
| h04-star | 3 (B: the star print on the back; P: "star print" unindexed) | 5 |  |  |  |  |
| h05-ringer | 5 | 5 |  |  |  |  |
| h06-etui | 5 | 5 |  |  |  |  |
| h07-tiered | 3 (F: midi drawn at the knee; B: two dresses side by side) | 5 |  |  |  |  |
| h08-cargo | 4 (P: ankle drawstrings read as a hood) | 5 |  |  |  |  |
| h09-chino | 4 (P: "inseam" unindexed) | 5 |  |  |  |  |
| h10-shorts | 5 | 5 |  |  |  |  |
| h11-aline | 3 (F: a jeans fly instead of a button front, scoop pockets instead of patch pockets) | 5 |  |  |  |  |
| h12-blazer | 5 | 5 |  |  |  |  |
| h13-trench | 3 (B: double-breasted buttons on the back; P: "inner flap", "skirt") | 5 |  |  |  |  |
| h14-zip | 4 (P: body read as the hood; every pocket hidden for "no kangaroo pocket") | 5 |  |  |  |  |
| h15-bib | 3 (B: a second front; P: "bib" unindexed) | 5 |  |  |  |  |
| h16-mono | 2 (F: a short romper with a shirt collar; B: a second front) | 2 (F: romper, shirt collar; B: full length, so front ≠ back) |  |  |  |  |
| h17-bomber | 5 | 5 |  |  |  |  |
| **total /120** | **94** | **116** |  |  |  |  |

## Round 0: baseline (main at 1aae1d9)

Findings, by cause:

1. **Back views repeat the front.** The back request was the front request with "back view": F13 draws every
   detail it is given, whatever the view. A chest pocket, a kangaroo pocket and a chest star came back on the
   back; a bow blouse, a peak-lapel coat, dungarees and a V-neck jumpsuit came back as a second front view; a tiered
   dress came back as two dresses side by side; a trench had its double-breasted buttons on the back.
2. **Lengths are drawn short.** "midi" came back above or at the knee, "knee-length" (hasta la rodilla) as a mini.
3. **Placement words matter.** "a front button placket and two patch pockets" on a denim skirt gave a jeans fly
   with one button and scoop pockets. A jumpsuit with no leg length became a short romper.
4. **Part names.** "hoodie body" was read as the hood (the longest alias won), "coat skirt" as a skirt, blouse
   ruffles as a skirt, ankle drawstrings on cargo trousers as a hood; bib, crotch, inseam, neckline, print,
   inner flap, neck insert and wrap panel were unknown.
5. **Suppression.** "two side pockets, no kangaroo pocket" ruled out every pocket.

Experiments (`docs/proof/sketch-loop/exp-*.jpg`): the back drawn from only what shows from behind fixed every
case tried (clean shirt back, one tiered dress, a proper trench back with storm flap and vent, a clean blouse back,
dungarees with crossed straps and back pockets). "Mid-calf midi length" and "knee-length with the hem at the knee"
drew the right lengths. "buttons all the way down the centre front ... two large square patch pockets stitched onto
the front panels" drew exactly that. "Collarless" does not stop F13 from putting a shirt collar on a jumpsuit.

Edits (5 points each, same criteria; through the edit loop's revise step):

| edit | r1 | r2 | r3 | r4 | r5 |
|---|---|---|---|---|---|
| e1-bee (oxford + bee on the pocket) | 5 | | | | |
| e2-bolt (star tee → red lightning bolt) | 4 (P: F13 drew body and sleeves as one group) | | | | |
| e3-backprint (hoodie + smiley on the back) | 4 (B: a kangaroo pocket next to the back print) | | | | |
| e4-maxi (wrap dress → maxi) | 5 | | | | |
| e5-stripes (camel trousers + navy pinstripes) | 4 (C: stripes drawn white) | | | | |
| e6-kurz (oxford + kurze Ärmel, Kragen dunkelblau) | 4 (F: navy sleeve bands nobody asked for, front only) | | | | |
| e7-flores (tiered dress + estampado de flores) | 5 | | | | |
| e8-logo (blazer + gold crest on the welt pocket) | 5 | | | | |
| **total /40** | **36** | | | | |

## Round 1

Changes (commits 102c917, 46e1f54, 47b3a43 on main):

1. **Back view from its own request** (`backRequest` in `server/routes/draw.ts`): Gemini (`MODELS.smart`, 2-6 s,
   cached in `cache/back/`) rewrites the front request for the back: garment, colours, fabric, length, sleeves,
   collar or hood, straps, belt and every back detail; no front pockets, plackets, lapels, double-breasted fronts,
   front necklines, chest prints, bows or bibs. Runner-up `MODELS.fast` dropped back details more often.
2. **Front view without back-only details** (`frontRequest`): "a smiley print on the back" was drawn on the front.
   A request naming something at the back is drawn for the front without it (cached in `cache/front/`); the full
   request stays the design's identity, so the back and edits still see it.
3. **Concrete wording** in the describe prompt (v5): lengths as body landmarks ("mid-calf midi length",
   "hem just below the knee"), "long trouser legs reaching the ankles" when a jumpsuit or trousers give no length,
   placement words ("stitched onto the front", "buttons all the way down the centre front").
4. **Front and back in the same colours** (`src/sketch/colours.ts`, applied in `drawBackView`): each part of the back
   is shifted onto the front's main colour when they differ by more than 40 (RGB distance), keeping its shading;
   prints keep their colours. Seen drifting: shorts and skirt waistbands, an oxford cuff.
5. **Graphics on the sketch** (`src/sketch/graphics.ts`, SketchPanel): graphics placed on the pattern
   (`place_graphic`) are drawn on the sketch, on the part and spot of their piece; the view switches to the side a new
   graphic is on; Download SVG keeps them. Proof: `r1-graphics-overlay.jpg`.
6. Part names: hoodie body, coat skirt, ruffles, bib, crotch, panels, prints, embroidery, crests, drawstrings on
   bottoms. "two side pockets, no kangaroo pocket" keeps the pockets. F13 `generation_failed` retried 6 more times.
7. Demo safety: in `CACHE_ONLY` the old wording is replayed first until the demo is re-warmed.

Result: 116/120 briefs (from 94), edits 36/40, motifs 6/6 clean (`r1-motifs.jpg`; "the word PARIS" loses its
capitals in `motifRequest`, Edit's file). F13 was down for about an hour (502 `generation_failed` on everything) and
half-failing after; the loop now runs 3 cases at a time.

Still wrong, and what F13 does with it (`exp4.jpg`):
- Jumpsuits get a shirt collar and lapels whatever the neckline wording ("collarless", "V-neck like a wrap top").
  "long trouser legs reaching the ankles" fixes the romper.
- Skirts are drawn short; "a long skirt, longer than it is wide" helps a little.
- A big print asked for on the back makes F13 draw a front (with a kangaroo pocket). Back graphics are reliable
  through `place_graphic` + the sketch overlay.
- "navy pinstripes" on camel comes out white, or the whole garment turns navy.
