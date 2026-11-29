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

Still weak: F13 redraws the whole garment, so other details can still drift in the drawing even with an unchanged
request. On the pleated skirt, the slit and knee redraws lost the knife pleats (A-line, then panel pleats). The spec
and pattern don't follow that drift. "Only this part" in Versions (a comment) puts just the commented part into
the previous drawing. Midi and knee can't be told apart in an F13 skirt drawing (both about 0.8).
