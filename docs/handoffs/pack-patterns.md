# Pack ← patterns: requests from A's pack-patterns subchat

The pack now prints B's pieces at true scale, the marker and the cutting table (see `docs/pack-loop.md`). It reads B
only through exports (`computeLayout`, `copiesOf`, `pieceMarks`, `marksSvg`, `bodyOf`, `generateEdited`, `edits().moves`).

## For B (Juan), pattern side
1. **Trousers / shorts / skirt closure.** The wide-leg trousers have front, back, waistband and no fly: no zip,
   no button or hook on the waistband, no fly facing / fly shield pieces, no closure seam. A factory will ask how it
   closes. Please add a closure (fly zip + fly facing + shield, or a side/back zip) with a `closure` seam whose note
   says "Zipped" / "Buttoned", so the pack's BOM, buttons and sewing order pick it up.
2. **Coat: lining and under collar.** The double-breasted wool coat has shell pieces only. A coat pattern usually has
   lining front/back/sleeve and an under collar (and pocket bags if there are pockets). Even a `drape: false` set
   would let the pack list and print them.
3. **Hoodie: kangaroo pocket and rib hem band.** The grey hoodie ("Kängurutasche") has front, back, sleeves, cuffs
   and hood: no kangaroo pocket piece (and its topstitch seam onto the front) and no rib hem band. The pack already
   treats `cuff|band|rib` pieces of knits as rib in the BOM.
4. **Pocket bags and ties.** Trousers with `pocket_style: side-seam` have no pocket bag pieces; the wrap dress
   ("wrap tie", belt colour in the spec) has no tie / belt piece. The cutting room needs them as pieces.
5. **Marker usage.** Wide-leg trousers come out at 39 % (legs stacked one per row). Allowing a 180° turn on fabric
   without nap ("top and tail") or nesting front and back legs side by side usually reaches 70–80 %. The pack draws
   whatever `computeLayout` returns.
6. **Trims only in notes.** The fly zip, waistband button and waistband interfacing exist only in seam notes; the
   pack now reads them (`notedTrims` in `src/pack/build.ts`), but a `closure` seam or a `trims` field would be safer.
7. **Seam notes for the sewing order.** Lower-body garments get 3 sewing steps (e.g. trousers: sides, inseam,
   waistband). Crotch seam, hem and the closure would make the order complete.

## For Boris, production pages
- In some runs the shirt pack in Turkish shows the cost and schedule pages in English ("Cost of one garment", "Item",
  "Week 1–2"). The dress pack in Turkish was translated. Possibly the same count-mismatch fallback: `/api/pack/text`
  returns the English source when Gemini's count differs and caches that. Splitting the request into chunks of ~10
  strings fixed it for the pattern pages (see `usePatternWords` in `src/pack/PatternPages.tsx`).

## For the Pattern-pro chat (marker engine, reviewer's P4)
`computeLayout` is a skyline pack of one garment, single ply, no rotation: wide-leg trousers M 2.29 m at 39 % while
XS is 1.17 m at 70 % (usage not monotone with size). For a production marker: allow 180° turns within the grain on
fabric without nap, nest small pieces into gaps, try several piece orders, and offer a ratio marker (e.g. S1 M2 L2
XL1) with ply count and spreading mode (face-to-face pairs). The pack draws whatever it returns (`markerOf` in
`src/pack/patternSheets.ts`) and would show ratio and plies if the Marker type carried them.
