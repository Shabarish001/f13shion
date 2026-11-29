# Edit fidelity (29 Nov)

Luc's bug: "make it ankle length" on a school skirt came out short, and asking again only made it a little longer.
"Add a slit" changed the whole design, both the sketch and the pattern.

## Root causes (reproduced live, `before-pleated-skirt.png`)

1. **The revise step rewrote everything.** `/api/command/revise` asked Gemini for the whole new F13 request and
   brief. "make it ankle length" turned `a navy pleated skirt, a long skirt longer than it is wide` into
   `a navy wool pleated skirt, ankle length, knife pleats, no pockets, regular fit`. That dropped the phrase that kept
   it long and added words F13 ignores or misreads. Every edit paraphrased the design again, so the drift added up.
2. **Weak length words.** F13 scales every drawing to fill its canvas, so a length only shows as the drawing's
   height/width. On the skirt, every wording up to midi came back about 0.8 (`f13-length-wording.png`).
   "ankle length" drew it shorter than before. Only `ankle-length maxi skirt, tall and narrow, its length twice its
   width, the hem at the ankles` drew it long (about 1.5), and only with the length in the noun phrase itself.
   `a grey school skirt, ankle-length maxi skirt, …` stayed at 0.83; `a grey … maxi skirt, …` reached 1.6.
3. **The spec was re-read on every edit.** `requestSpec(newBrief)` ran again and `mergeSpec` copied in the "changed"
   fields. Anything the model listed, plus `assumed`, came from a fresh guess. A slit had no spec field at all,
   and pockets on a skirt were forced to `none`.
4. **The pattern had no slit.** Skirts ignored pockets added afterwards. A notch change didn't count as a changed
   piece, and `changedPieceIds: []` makes the 3D rebuild everything.
5. **"add two patch pockets"** went to `add_piece` (pattern only), so the sketch never showed the pockets.

## Fixes

- `src/voice/surgical.ts`: the model returns only `edits` (find/replace on the request), `briefEdits`, `set` (spec
  fields from the vocabulary) and `colors`. The code applies them and keeps every other word verbatim. For a length
  change, every length phrase is removed and the measured wording goes in: an adjective before the garment noun plus
  a proportion clause. A stronger wording is kept for one retry.
- `src/sketch/fidelity.ts` `checkEdit`: the drawing's hem proportion for a length, a slit component, pocket parts.
  `change_design` redraws once with the stronger wording when the check fails and keeps the closer drawing.
- The spec is patched (`applyPatch`) on exactly the asked fields. It is never re-read, except for a change of
  garment. Assumed fields stay as they were, and a field the user set stops being "assumed".
- `features.slit` (left/right/front/back) in the vocabulary for skirts and dresses. The pattern notches the asked
  seam and adds a "leave N cm open" note (`markSlit`). Notches now count as a piece change, so the 3D re-wraps only
  those pieces.
- `planFixups`: adding a pocket or flap becomes `change_design` (drawn, spec and pattern) unless the user says
  "pattern" or "piece".

## Result (`after-*.png`, `npm run check:fidelity`)

| edit | spec changed | pieces changed | hem h/w |
|---|---|---|---|
| pleated skirt → ankle length | features.length | skirt_front, skirt_back_left/right | 1.43 |
| → slit on the left side | features.slit | skirt_front, skirt_back_left | |
| → knee length | features.length | skirt_front, skirt_back_left/right | 0.90 |
| → two patch pockets | pocket, features.pocket_style, colors.pocket | pocket_left, pocket_right | |
| grey school skirt → ankle length | features.length | skirt pieces | 1.60 (after the retry) |
| oxford → collar black (recolour) | colors.collar | none | |
| oxford → short sleeves | sleeve, cuff | sleeves, cuffs, sleeve plackets | |

## Round 2: the same garment all the way (identity)

Luc: every redraw changed the whole skirt (the pleats went). F13 takes no usable reference (`f13-reference.md`).
So edits that can be drawn are now made on the current drawing itself (`src/sketch/vectorEdit.ts`, chosen in
`src/voice/redraw.ts`):
- length: stretch or shorten the skirt or legs below the waistband;
- slit: an opening up from the hem on the asked side;
- patch pockets: overlaid on the front.

F13 redraws only what can't be done locally (box pleats, short sleeves…). Each redraw is gated (same structural
parts and main colour, or one retry), then reconciled (the slit, pockets and length the design has are put back).

Also: the revise step may not undo a detail the change doesn't name (`keepUnnamed`: "box pleats" once removed the
slit). Trouser legs are drafted shorter for cropped, midi and knee. An edit aimed at a part the garment doesn't have
gets an immediate honest answer, with no F13 call (`src/voice/partGuard.ts`): "This T-shirt has no cuffs. Put them
on the sleeve hems instead?".

Scorecard (`npm run check:fidelity`, 16 edits: school skirt, pleated skirt, dress, trousers, oxford shirt). Each
edit must change exactly the asked spec paths and pattern pieces, the drawing must show the ask, and the request
must keep its other phrases.

| round | result | note |
|---|---|---|
| 1 | 15/16 | box pleats removed the slit → keepUnnamed + reconcile |
| 2 | 16/16 | |
| 3 (model asked afresh) | 15/16 | "patch pockets" routed to add_piece{patch} → planFixups |
| 4, 5 | 16/16, 16/16 | |
| 6 (model asked afresh) | 16/16 | |

The trouser "cropped" edit drew longer legs at first (a fixed proportion on legs F13 drew short). It was found on the
sheet and fixed: legs scale from their current length. `school-skirt-loop.png`: v1–v5 and v7 are the same skirt.
v6 (box pleats) is the one F13 redraw, with the slit put back on it.

Still weak: a change that needs F13 (box pleats, a new collar) still gets a new drawing. It is the same garment by
the gate, but not the same lines. The back view is still drawn by F13 from the request. Midi and knee can't be told
apart in an F13 skirt drawing; the local stretch gives them distinct proportions.
