# Factory pack loop (A, pack-patterns subchat)

Goal: a factory can cut and sew from /pack with no questions, on B's exact patterns, in its own language.
Each round: open the pack for shirt, dress, trousers, coat and hoodie (en / tr / pt / zh), screenshot and print to
PDF, critique as a production manager, fix, re-check. Proofs in `docs/proof/pack-loop/`.
Requests to B (pattern side) and Boris (production pages) are in `docs/handoffs/pack-patterns.md`.

## Round 1

Found (before):
- No pattern piece could be cut from the PDF: pieces were 48 px thumbnails plus links to SVG files (links are dead on
  paper). No marker drawing, only a metre figure in the BOM.
- Wrong cut counts: the table printed `cutInFabric` (it counts the whole pattern), so Front (left) and Front (right)
  each said ×2 and each cuff ×4. B's `copiesOf` gives ×1 and ×2.
- Size chart had the shirt's six measurements for every garment: a dress or trousers had no waist, hip, rise, inseam.

Fixed (new `src/pack/PatternPages.tsx`, `patternSheets.ts`, `patternPages.css`; small hooks in PackPage):
- **Cutting table** per base size: number, piece (factory language), cut per garment (B's `copiesOf`), grain, seam
  allowance, width × height, notch count, total pieces; per-piece plotter SVG on screen.
- **Marker page**: B's `computeLayout` with the user's own dragged moves (now in the snapshot), drawn as on the
  cutting table (length left to right, selvedges, 10 cm ticks), pieces numbered as in the table; fabric width,
  marker length, usage; fabric per size XS–XL from B's pattern at each size.
- **True-scale pattern**: print note, 10 × 10 cm test square, legend (cut line, sewing line, notch, grain,
  placement, button, buttonhole), page map, then every piece at 1:1 on 17 × 23 cm tiles (fit A4 and Letter), named
  A1, B1…, neighbours at each edge, corner marks. Each piece: cut line with seam allowance, dashed sewing line, notches
  cut into the allowance square to the edge, labelled grain line, B's marks, name / cut count / size / allowance in
  the factory's language; a piece whose label lands on another page gets its name stamped on every page it touches.
  Identical left/right pieces are printed once as a pair ("cut in pairs, fabric folded face to face"); pieces with
  one-sided marks (buttons vs holes, a chest pocket) stay separate. Full-size plotter SVG of the whole set on screen.
- **Size chart per garment**: dress chest/waist/hip/back length/shoulder/sleeve, skirt waist/hip/hip depth,
  trousers and shorts waist/hip/rise/inseam, jumpsuit both; values from the grading, else B's `bodyOf`. Tops keep
  their six rows, so their saved F13 size charts still hit.
- The pattern pages' words go in their own translation requests (10 strings each: one 45-string request came back
  with a different count and the server fell back to English), so the pack's saved translations still hit.

After: shirt tr 59 pages (37 tiles), dress tr 71, trousers zh 42, coat zh 78, hoodie tr 50; every page translated.
`npm run check:demo` offline 19/19 (factory pack tr 11.2 s) after the online re-warm.
Proofs: `r1-before-pieces-table.jpg`, `r1-shirt-tr-cutting-marker-tiles.jpg`, `r1-dress-tr.jpg`, `r1-trousers-zh.jpg`.

Still open (for next rounds or others): trousers have no fly / waistband closure in the pattern and BOM; coat has
no lining or under collar; shirt-tr cost and schedule labels sometimes stay English (Boris's text request);
F13 sketch fails now and then in zh live (502, retry works).

## Round 2

Checked shirt and hoodie in en and pt (shirt, dress, trousers, coat, hoodie in tr/zh in round 1).

Found:
- Hoodie BOM listed fusible interfacing for the rib cuffs and no rib, no drawcord, no eyelets, though the brief says
  "Kordelzug".
- The pattern-words chunk for pt came back short and the server cached English ("Check the printer scale").
- The page map spilled onto a page of its own; the left/right pair note was too long for narrow pieces (cuffs).
- No tolerance in the size chart; Letter printing was forced to A4.

Fixed:
- BOM for knits (hoodie, t-shirt, jersey/fleece fabrics): no interfacing on cuffs/bands; rib knit row from the rib
  pieces' area (+15%); drawcord (2 × hood height + 30 cm) and 2 metal eyelets when the brief or features ask for one
  and the pattern has a hood.
- A chunk that still comes back short is asked again string by string (the bad cache file removed).
- Page map 88 mm, kept with the intro; pair note shortened ("pair: left + right") on its own line.
- Size chart tolerance column (± 1 cm girths and lengths, ± 0.5 cm neck, shoulder, wrist, rise, hip depth).
- Paper picker A4 / Letter in the toolbar (tiles fit both; the cover shortens on Letter).

After: hoodie pt 51 pages, fully Portuguese, BOM complete for the trims the brief names. check:demo 19/19 offline
after the online re-warm (factory pack tr 15.9 s).
Proofs: `r2-before-hoodie-pt.jpg`, `r2-after-hoodie-pt.jpg`.

Still open: hoodie has no kangaroo pocket piece and no rib waistband (B request added).

## Round 3

Checked trousers and coat in pt and en, dress in pt.

Found:
- Trousers BOM had main fabric and thread only, though B's seam notes say "Sew the fly zip into the top 18 cm",
  "interface it", "close with a button". A buyer would order no zip and no button.
- Sewing order stopped at the last seam: no hems, labels, final press and measurement check.
- Pattern tiles named the piece but not its cutting-table number, so marker, table and paper didn't link.
- Trousers marker 39 % usage, no pocket bags (side-seam pockets), wrap dress without its tie piece: B's side,
  requested in `docs/handoffs/pack-patterns.md` (items 4–6).
- F13 fails on the front labelled sketch now and then (502 generation_failed, 3 tries), mostly the second pack of a
  run; Retry works. Not pack code.

Fixed:
- `notedTrims(seams)` reads B's notes: zip length (fly zip, or an invisible centre-back zip = the open seam plus the
  "top N cm"), buttons ("a button", "two buttons"), and the band/facing to interface. Trousers and shorts now list
  waistband interfacing, an 18 cm fly zip and 1 + 1 spare button; skirts a 20 cm invisible zip and a button.
- "Finishing" after the sewing order, numbered on from the seams: hems the seams don't cover (body, legs, skirt,
  sleeves without cuffs), label positions, trim / press / measure against the size chart within tolerance / bag.
- Each piece label on the paper starts with its cutting-table number ("3/4. Front" for a printed pair).

After: trousers pt BOM fabric, interfacing, zip 18 cm, 2 buttons, thread, labels. check:demo 19/19 offline
(factory pack tr 20.7 s).
Proofs: `r3-before-trousers-bom-pt.jpg`, `r3-after-trousers-dress-bom-pt.jpg`, `r3-trousers-pt-cutting-marker-finishing.jpg`.

## Round 4

Checked hoodie and shirt in zh; measured the PDF.

Found:
- True scale verified: rendered at 254 dpi (100 px per cm), the test square measures 1000 px between its stroke
  centres, i.e. 10.0 cm. Tiles print 1:1 on A4.
- The hoodie's rib cuffs sat in the main-fabric marker (and its metres) though the BOM buys rib for them; the
  cutting table did not say which fabric each piece is cut from, nor which pieces get fusible.

Fixed:
- Cutting table column "Cut from": main fabric / rib knit, "+ fusible" for interfaced pieces (collars, stands,
  woven cuffs, what B's notes say to interface; one rule, `interfacedIds`, shared with the BOM).
- Knit rib pieces stay out of the main marker, its per-size table and the BOM's main-fabric metres
  (`mainLayout`: B's `computeLayout` without them, with the user's moves).

Proof: `r4-hoodie-shirt-zh-fabric-column-marker.jpg` (hoodie: cuffs 1×1 rib, marker 1–4 and 7–8 only; shirt:
collar, stand, cuffs "main + fusible").

## Round 5

Checked dress and coat in en, printed on Letter.

Found:
- Letter prints correctly (612 × 792 pt, tiles and cover fit) once picked; the picker shared the language picker's
  class, so a script selecting `.pack-lang select` could hit the paper picker. Renamed to `.pack-paper`.
- Coat BOM: 0.01 m interfacing ("collar, collar stand and cuffs") while the construction notes fuse the fronts,
  facings and upper collar.
- F13 refused the labelled front sketch several times this session (502 generation_failed): the sketch page
  then had an empty red box, a blocker on paper.

Fixed:
- Tailored jackets and coats (woven) interface fronts, facings and collar: coat M now 1.31 m × 90 cm.
- When the labelled front sketch fails, the page shows the designer's own sketch with a line saying so (Retry
  stays on screen).

Proofs: `r5-coat-en-letter.jpg` (Letter run, front sketch failed before the fallback), `r5-coat-en-bom-after.jpg`.

## Where it stands

A cutting room gets, in its language: labelled sketches, spec and BOM with every trim the pattern implies, size
chart per garment with tolerances, cutting table (cut count, grain, fabric, fusible, notches), marker with length
and usage per size, sewing order plus finishing, construction, care, QC, and every piece at true scale on A4 or
Letter (test square checked at 10.0 cm). The remaining gaps are pattern content (B): trouser pocket bags, wrap
dress tie, hoodie kangaroo pocket and rib hem, coat lining and under collar, trouser marker usage. See
`docs/handoffs/pack-patterns.md`.

## Round 6 (reviewer's audit, docs/critique/agent-pack.md part 2)

- **P1 contradictions:** `/api/pack/text` now only *translates* sewing steps (prompt + cache key v2 for step requests;
  label-only requests keep v1). The trousers' fly zip, button and interfacing are real (B's seam notes) and in the BOM
  since round 3. Anything the spec names but the pattern lacks gets a BOM row "In the design but not in the pattern
  yet: to confirm before cutting" (pocket bags for side-seam / kangaroo pockets, a closure on lower garments).
- **P2 finished-garment measurements:** new sheet measured on B's pieces and seams at every size (`src/pack/pom.ts`):
  ½ chest 2.5 cm below the armhole, body length HPS, ½ hem, sleeve length, ½ bicep, ½ sleeve opening, collar; ½ waist,
  ½ hip, ½ thigh, ½ leg opening, inseam, outseam, front/back rise, skirt length, ½ sweep. Tolerance, grade steps and
  how to measure per row. Shirt M ½ chest 61 cm on a 104 cm body (18 cm ease); trousers M ½ waist 44.5 cm.
- **P11 ready:** the pack tab announces `{ type: "pack-ready", lang, ms, savedAt }` on BroadcastChannel
  `f13shion-pack`, to `window.opener` and in localStorage `f13shion.packReady`, when every section is done
  (`announceReady` in `PatternPages.tsx`). The agent / voice side can wait for it instead of saying "ready" on open.
- **P9 flats:** front falls back to the designer's sketch (round 5). The back now uses the Sketch loop's
  `backRequest` (only what shows from behind), falling back to the old view swap if F13 can't draw it.
- **P10:** cost and schedule labels use the same chunked translation (`translateChunked`).
- **P3 per-edge allowance** landed from the Pattern-pro chat; the pack follows it: notches are B's `notchSlit`,
  tiles and markers use `maxSa` / `cutLine`, cutting table and labels say "1 cm · hem 3 cm".
- **P5 fusing:** "Fusible interfacing: cut list" under the cutting table (one layer of each self-lined collar,
  stand, cuff, waistband; all fronts and facings of a tailored coat), block-fuse note; each paper piece says
  "fusible × n".
- **P6–P8:** "Construction spec" sheet: stitch classes and SPI per operation (woven, shirt flat-felled, tailored,
  knit), thread tickets; trims with size and placement (button ligne, zip type, labels, eyelets, drawcord), packing;
  fabric card (composition, weight, cuttable width, shrinkage, colour standard with the spec's colours, fastness).
  Standard values, labelled "to confirm with the factory".

check:demo online 19/19; offline 18/19: the factory pack (tr) passes in 15.1 s, step 14 (router chip on the dress)
fails as before, outside the pack.
Proofs: `r6-shirt-trousers-tr-pom-cutting-fusing.jpg`, `r6-hoodie-trousers-tr-construction-spec.jpg`.

Also fixed in round 6: the phrase dictionaries (`cache/pack/dict/*.json`, the offline fallback for translations) were
being corrupted by parallel `/pack/text` requests (interleaved read-modify-write left trailing JSON). `learn()` now
writes one at a time per language through a temp file + rename; tr/pt/zh/en/es rebuilt from the cached translations.
After rebasing on main: check:demo 19/19 offline, factory pack (tr) 12.1 s.
