# Placement and zone prints (29 Nov)

Luc's test on the emerald silk wrap dress:
1. "I want two flowers in the bottom left corner of the dress" put two tiny flowers mid-skirt, top right. "Move them right… make it bigger" barely changed them.
2. Dragging a flower down made it smaller.
3. "Make the bottom half of the skirt flower-printed" printed the whole garment.

## Root causes
- No placement words: the model picked a pieceId and the graphic went to B's default spot (chest, middle of the piece) at the default width.
- `fit` searched only 3 cm around the drop point, then shrank the graphic by 10 % per try. A drag past the hem, or "bigger" near the edge, always shrank it.
- "bigger" was ×1.25 and "move right" 2 cm: too small to see on a 68 cm skirt.
- A print could only cover a whole part (no zone in the contract).

## What it does now
- **Where.** `src/region/spot.ts` reads the place words: corner, side, hem, waist, top or bottom of the skirt, centre front, left hip, along the hem, scattered across. It resolves them on the drawing as seen, then maps them to piece cm (`graphicFrame`).
  **Left and right:** words about the picture ("bottom left", "the left side") mean the **viewer's** left on the sketch (the front unless "back" is said). Body words ("left hip", "left chest", "left sleeve") mean the **wearer's** left, as in a tech pack. The reply says which one it used: "(as you look at the front)".
- **How many.** "two" → a cluster of 2. "a few" → 3. "scatter" → 8 spread out. "a row along the hem" → 7.
- **How big.** The default size depends on the area: about 17 % of its width, between 5 and 20 cm, so a flower on a dress is about 10–12 cm. Size words scale it: tiny ×0.45, small ×0.7, big ×1.55, huge ×2.2. A size in cm overrides everything. "Bigger" is ×1.5 ("much" ×2, "a bit" ×1.2). A move with no distance said is one step, 12 % of the piece width.
- **Groups.** Motifs placed together are one group. "Make them bigger" and "move them right" act on the whole group, and it grows around its own centre. A motif you click acts alone.
- **Never shrinks.** `fit` keeps the graphic's size and moves it to the nearest spot where it fits, 1.5 cm off the seams. It shrinks only if it fits nowhere on the piece, and the reply says so. A drag past the hem stops at the hem. A drag across a seam onto another piece on that view (skirt → bodice) moves it onto that piece at the same size.
- **Zone prints (contract v2.5 `Print.zone`, additive).** `{ y0, y1, side?, fade? }` per part. It covers: the bottom half or top third, a border along the hem, one side only (the wearer's side; the viewer's left on the front becomes the wearer's right), and fading up or down. F13 draws a bolder, larger tile on the part's own colour, plus a border tile for hems. `zoneRect` and `zoneFade` (`src/pattern/look.ts`) are the one rule for the sketch fill, the 2D pattern, the 3D texture and the pack. The pack's pattern sheets hatch the zone on each piece and label it, and the spec table says "bottom 50 % only".
- **Engineered artwork (contract v2.5 `Graphic.clip`, additive).** "Flowers blooming up from the bottom left" or "a placement print of roses on the front" become one large F13 artwork (`artworkRequest`). It is anchored on the corner or edge named and cut by the piece outline in the sketch, pattern, 3D and pack.
- **Honest replies.** For example: "Two flowers, 10–12 cm, at the bottom left of the skirt (as you look at the front)." "Flower print on the skirt, bottom 50 %." "Seven stars… (7 fit, not 8)" when they don't all fit.
- The same local plan (`src/region/plan.ts`) runs in the browser and in the server's `routeCommand`, so typing, Talk and Gemini Live behave the same. For other wordings the model gets `where`, `count`, `size`, `artwork` and `zone` arguments.

## Live results (F13 + Gemini, Playwright, 1440×900)
| # | sentence | result |
|---|---|---|
| a1 | I want two flowers in the bottom left corner of the dress | Two flowers, 10–12 cm, bottom left of the skirt |
| a2 | move them right | both right 6 cm |
| a3 | make them bigger | 9.8–12.2 → 14.7–18.3 cm |
| b | Make the bottom half of the skirt flower-printed | skirt only, bottom 50 % |
| c | a floral border along the hem | skirt, bottom 20 %, border tile |
| d | flowers blooming up from the bottom left | one 49 cm artwork, cut by the skirt front |
| e | print only the left side with flowers | skirt, bodice and sleeve, the wearer's right (viewer's left) |
| f | a gradient of flowers fading up from the hem | skirt, fading up |
| g | scatter small stars across the skirt · put a bee on the left hip · add a row of hearts along the hem | 8 stars · bee 12.5 cm high on the wearer's left · 7 hearts at the hem |
| h | (oxford) two flowers in the bottom left corner of the shirt · make them bigger | wearer's right front, near the hem · ×1.5 |
| i | (oxford) put a bee on the chest | 8 cm, left chest |
| j | (oxford) make the bottom half of the shirt flower-printed | body, bottom 51 % |

Drag test (mouse, sketch): a 13.6 cm flower dragged 160 px past the hem stays 13.6 cm at the hem. Dragged up across the waist, it moves onto the bodice front at 13.6 cm.

Screenshots: `<group>-<n>-…-sketch|pattern|studio.png`.
Checks: `npm run check:region` (placement on the saved dress and shirt in `mocks/`, drag without shrinking, zones). `npm run check:demo` step 7d.
