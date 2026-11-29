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
| d1-oxford | 4 (B: chest pocket on the back) | | | | | |
| d2-wrap | 3 (F: "midi" drawn above the knee; P: neck insert, inner wrap panel) | | | | | |
| d3-wideleg | 5 | | | | | |
| d4-coat | 4 (P: "coat skirt" read as a skirt) | | | | | |
| d5-hoodie | 3 (B: kangaroo pocket on the back; P: "hoodie body" read as the hood) | | | | | |
| d6-falda | 4 (F: knee-length drawn as a mini) | | | | | |
| d7-wedding | 5 | | | | | |
| h01-hidden | 5 | | | | | |
| h02-bow | 3 (B: the back is a second front, bow and ruffles; P: ruffles read as a skirt) | | | | | |
| h03-peterpan | 4 (P: an unnamed group) | | | | | |
| h04-star | 3 (B: the star print on the back; P: "star print" unindexed) | | | | | |
| h05-ringer | 5 | | | | | |
| h06-etui | 5 | | | | | |
| h07-tiered | 3 (F: midi drawn at the knee; B: two dresses side by side) | | | | | |
| h08-cargo | 4 (P: ankle drawstrings read as a hood) | | | | | |
| h09-chino | 4 (P: "inseam" unindexed) | | | | | |
| h10-shorts | 5 | | | | | |
| h11-aline | 3 (F: a jeans fly instead of a button front, scoop pockets instead of patch pockets) | | | | | |
| h12-blazer | 5 | | | | | |
| h13-trench | 3 (B: double-breasted buttons on the back; P: "inner flap", "skirt") | | | | | |
| h14-zip | 4 (P: body read as the hood; every pocket hidden for "no kangaroo pocket") | | | | | |
| h15-bib | 3 (B: a second front; P: "bib" unindexed) | | | | | |
| h16-mono | 2 (F: a short romper with a shirt collar; B: a second front) | | | | | |
| h17-bomber | 5 | | | | | |
| **total /120** | **94** | | | | | |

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
