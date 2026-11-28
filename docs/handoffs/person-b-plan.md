# Person B plan: 2D pattern and sewing (TypeScript)

Owner: Person B. Stages 4 Pattern, 5 2D edit, 6 Sewing.
Branch: `person-b`, made from `origin/claude/pensive-brahmagupta-v319ct` (the newest branch: mock pack + A's Phase 0).

## Where we start

Already in the repo, and not ours to rebuild:

- `patterns/shirt_pattern.py` and `patterns/export_mocks.py`: the Python reference engine. It drafts 9 pattern pieces,
  grades XS to XL, opens fold pieces, makes left and right copies, finds 21 seams and packs a cutting layout.
- `mocks/pieces_M.json`, `mocks/pieces_L.json`, `mocks/grading.json`, `mocks/layout.json`: our hour-1 stand-ins, done.
  C builds against these today.
- `src/contract.ts`: the types we must output (`Piece`, `Seam`, `SeamSide`, `Graphic`, `Layout`, `Commands`).
- `src/store.ts`: loads `pieces_M.json`. Our actions (`set_size`, `set_measurement`, `add_piece`, `remove_piece`)
  are stubs.
- `src/app/PatternPanel.tsx`: placeholder for our 2D view.
- `mocks/commands.tsx`: test buttons that call the store actions.

Conventions (fixed, from `mocks/README.md`): units cm, y points down, outlines are the sewing line with a 1 cm seam
allowance, positive shoelace area, a seam side walks `start` to `end` stepping `dir` and wrapping, `a.start` meets
`b.start`.

## What I will build, in order

Every step keeps the app and `/dev/pattern` working, so nothing blocks A or C.

### Step 1. Pattern engine in TypeScript (`src/pattern/engine/`)

Port the Python engine to TypeScript, then extend it.

| File | Contents |
| --- | --- |
| `geometry.ts` | `quad`, `cubic`, `length`, `area`, `signedArea`, `bbox`, `dedupe`, `unfold`, `mirror`, `walk` |
| `draft.ts` | `draft(measurements, spec)`: the half pieces (yoke, back, front, sleeve, collar stand, collar, cuff, pocket, sleeve placket) with their key points |
| `build.ts` | Opens fold pieces, makes left and right pieces, finds the seams with sewing order and notes |
| `index.ts` | `generatePattern(spec, measurements): { pieces, seams }` |

**Golden test:** for spec `mocks/spec.json` at sizes M and L, the output must match `pieces_M.json` and
`pieces_L.json`. Points must agree within 0.01 cm, with the same seam indices. Once it matches, C gets the same data
whether it comes from the mock or from the engine.

**Spec variants (new, not in the Python):**

| Spec value | Effect on pieces and seams |
| --- | --- |
| `collar: mandarin` | No `collar` piece and no `collar_to_stand` seam. The stand is a little taller |
| `collar: spread / cutaway` | The collar point changes angle and length |
| `collar: button-down` | As now, plus 2 button marks on the collar points |
| `pocket: none` | No `pocket` piece and no pocket topstitch |
| `pocket: two-flap` | Two pockets plus two flaps, one on each front |
| `sleeve: short` | Sleeve about 25 cm long with a turned hem, no cuff and no sleeve placket |
| `cuff: none` | No cuff pieces; the sleeve gets a hem allowance |
| `cuff: french` | Cuff twice as deep (folded back) |
| `fit: slim / regular / oversized` | Ease of 8 / 12 / 20 cm over the chest |

### Step 2. Store actions (`src/pattern/actions.ts`, wired into `src/store.ts`)

- `set_size(size)`: take the measurements from the grading table, then regenerate.
- `set_measurement(name, cm)`: change one measurement, then regenerate.
- `add_piece(type)` and `remove_piece(id)`: change `spec` (pocket and so on), then regenerate.
- `addGraphic(pieceId, svg)`: drop the graphic at the piece centre, 8 cm wide.
- Regenerate whenever `spec` or `measurements` change, so A's `change_design` and `recolor` reach the pattern
  without calling us.
- On each change: `version` +1, and `changedPieceIds` lists the pieces whose outline changed, so C re-drapes only
  those.
- Graphics the user placed stay on their piece through regenerations, matched by piece id.

### Step 3. Grading and cutting layout (`src/pattern/engine/layout.ts`)

- `grading`: the size table from XS to XL, written to the store.
- `layout`: port the skyline packing (pieces are never rotated, so the grain stays right) onto 150 cm fabric. It
  gives `lengthCm`, `usage` and the position of every piece, for the marker view.

### Step 4. Piece textures (`src/pattern/texture.ts`)

- `pieceTexture(pieceId, pxPerCm): HTMLCanvasElement`. It covers exactly the piece `bbox`: u = (x - x0) / (x1 - x0),
  v = (y - y0) / (y1 - y0).
- Fill with `spec.colors[part]`, then `spec.prints[part]` (stripes, check or dots, in real cm), then the piece's
  graphics.
- `partToPieces(part)`: body maps to front, back and yoke; sleeve to the sleeves; cuff to the cuffs; collar to the
  collar and stand; pocket to the pocket; placket to the sleeve plackets.
- Textures are cached by piece, colour, print and graphics, so C can call it every frame for free.

### Step 5. 2D editor (`src/pattern/editor/`, replaces `PatternPanel`)

- An SVG view in real cm. Pan and zoom.
- Two modes:
  - **Pieces:** every piece drawn with its colour and print, name and size label, grain arrow, notches and seam
    numbers.
  - **Fabric:** the cutting layout on 150 cm fabric, with the metres and usage shown. Switching mode animates the
    pieces into place: the "fly apart onto fabric" moment in the demo.
- Click a piece to set `selectedPieceId`; a selection made in 3D highlights the piece here too.
- Hover a seam to light up both of its sides, with their lengths and sewing order.
- Drag and rotate graphics on a piece. Resize them with a handle.
- Later, if there is time: drag outline points. A dragged point needs an `overrides` field in the store so it
  survives regeneration. This is a contract change, so I agree it with A first.

### Step 6. Dev page and export

- `/dev/pattern`: the 2D editor, a spec dropdown (`spec.json`, `spec_mandarin.json`, `spec_short.json`), a size
  picker, and `MockCommandBar` wired to our actions. It works with no server.
- `exportPieceSvg(pieceId, size)`: a true-scale SVG with the cut line, sewing line, grain, notches and labels, for
  A's factory pack.

## Contract changes to agree with A first

1. Add `addGraphic(pieceId: string, svg: string): void` to the store, since the plan names it but the code lacks
   it.
2. Export `partToPieces` and `pieceTexture` from `src/pattern/texture.ts` (C imports them).
3. ~~Later, only if we do point dragging: `overrides`~~ Not needed: hand edits stay inside `src/pattern/`.

## Done when

- [ ] `generatePattern(mockSpec, M)` and `(mockSpec, L)` match the mock JSON (golden test passes).
- [ ] `spec_mandarin.json` and `spec_short.json` give valid pieces and seams: every seam index sits inside its
      piece, and the seam lengths match within 1.5 cm except the known pleats and ease.
- [ ] Size M to L and "neck 41 cm" update the 2D view in under 100 ms, with `version` and `changedPieceIds` set.
- [ ] "Add pocket" and "Remove pocket" work from the mock command bar.
- [ ] The bee graphic lands on `front_left` and shows in `pieceTexture`.
- [ ] The fabric mode shows the metres for the current size.
- [ ] `npm run typecheck` passes, and `/dev/pattern` works on its own.

## Not in scope

The 3D, the cloth mesh and the render (C). F13, OpenAI and voice (A). Exact CLO-level fit.

## Status, 28 Nov 2026

Steps 1 to 6 are built on `person-b`. Checks: `npm run typecheck` and `npm run check:pattern` both pass.

- **Engine:** `generatePattern` output is byte for byte the same as `mocks/pieces_M.json` and `pieces_L.json`, so
  the app loads with `version` 0 and C sees no change. 1,800 spec and size combinations pass the validity check.
  A pattern takes about 0.2 ms.
- **One change from the Python:** the sleeve cap is now split at the point closest to the yoke's armhole length,
  not the first point past it. The result is identical at M and L, and it fixes a 1.9 cm mismatch at XL oversized.
- **Cutting layout:** fold pieces are laid out opened, as a single-layer cut needs them. Size M uses 196 cm of
  150 cm fabric (54%). The Python's 150 cm assumed folded halves.
- **Hand edits** (stages 5 and 6) are built without a contract change. They live in `src/pattern/edits.ts`, are
  applied on top of every engine run, and reach A and C only as the resulting `pieces`, `seams` and `layout`:
  - **Reshape:** select a piece and drag its points. Nearby points follow smoothly; Shift moves one point. Moves
    are mirrored to the other side (left to right front, or about centre back) unless that box is unticked. They
    are stored as offsets, so they survive size and measurement changes.
  - **Seams:** click a seam to change its sewing step, flip its direction or unpick it. "Join two edges" sews any
    two edges with four clicks. "Restore original seams" undoes all seam edits.
  - **Seam check:** seams whose two sides differ by more than they can ease in (pleats and cap ease allowed) are
    shown in orange, with a "seams don't match" button in the toolbar.
  - **Cutting layout:** drag pieces on the fabric. Overlaps and pieces off the fabric turn orange; "Re-pack"
    returns to the automatic layout. The metres follow the lowest piece.
  - **Undo hand edits** clears all of the above.
- **Make pattern** rebuilds the pattern and flies the pieces onto the fabric (the demo moment, step 3).
- **Marks:** buttonholes on the left front, buttons on the right, buttonholes on a button-down collar, and dashed
  placement outlines for pockets, flaps, patches and the loop. Shown in the editor and in the 1:1 exports.
- **Speed:** a size or neck change reaches the screen in 30 to 50 ms in the browser (the target was 100 ms).

## How A and C use B's code

| Who | Call | What it does |
| --- | --- | --- |
| A, router | `store().set_size("L")`, `set_measurement("neck", 41)`, `add_piece("pocket" \| "flap" \| "loop" \| "patch")`, `remove_piece(id)` | Regenerate the pattern; bad input sets `store.error` |
| A, `change_design` / `recolor` | Just `setSpec(...)` | B regenerates on any `spec` or `measurements` change; colour-only changes don't bump `version` |
| A, `place_graphic` | `store().addGraphic(pieceId, svg)` | Drops the graphic at the piece centre, 8 cm wide; returns its id |
| A, factory pack | `exportPieceSvg(id, size)`, `exportMarkerSvg(size)`, `cuttingTable(size)` from `src/pattern/export.ts`; `store.layout`, `store.grading` | True-scale SVGs (width in cm) and the cutting table |
| C, drape | `store.pieces`, `seams`, `version`, `changedPieceIds` | `changedPieceIds` lists pieces whose outline or graphics changed, plus added and removed ids |
| C, textures | `pieceTexture(id, pxPerCm)`, `onTextureChange(cb)`, `partToPieces(part)` from `src/pattern/texture.ts` | Cached canvas over the piece `bbox`; `cb(ids)` fires when an F13 graphic finishes loading, so re-texture those |
| C, selection | `store().selectPiece(id \| null)` | Same `selectedPieceId` the 2D view highlights |
| A, demo | `store().makePattern()` | Rebuilds the pattern now; the editor's "Make pattern" button also animates it onto the fabric |

`remove_piece` rules: `pocket*` sets `spec.pocket` to `none`; `pocket_flap_*` goes back to one chest pocket;
`collar` turns the collar into a mandarin; `cuff_*` and `sleeve_placket_*` set `cuff: "none"`; `loop` and `patch_*`
remove the extras. The body pieces can't be removed.

Files outside `src/pattern/` that B touched, all small: `src/store.ts` (B's action stubs replaced, sync installed),
`src/app/PatternPanel.tsx`, `src/main.tsx` and `src/app/App.tsx` (the `/dev/pattern` route and link), and
`package.json` (the `check:pattern` script).

## Round 2: on `main`, contract v2 (28 Nov 2026)

B's work now sits on A's merged `main` (branch `b/pattern`). Done from `docs/handoffs/b-and-c-v2.md`, section 2:

- **Garments without a pattern:** if `spec.garment` is not in `PATTERN_GARMENTS`, B clears `pieces` and `seams`,
  sets `layout` to `null`, bumps `version` (with every old piece id in `changedPieceIds`), and the 2D panel says
  "Sewing pattern coming soon for the dress". A shirt is never shown for a dress. `addGraphic` then throws with a
  clear `store.error`.
- **`sleeve: "none"`:** no sleeve, cuff or sleeve placket pieces; armhole, underarm and cuff seams dropped; the
  shoulder is cut in 1.5 cm; two armhole bias bindings cut to the armhole's length.
- **`sleeve: "three-quarter"`:** ends at 72% of the full sleeve, tapering in proportion; hemmed with `cuff: "none"`,
  otherwise a straight band cuff with no placket.
- **`collar: "none"`:** no collar or stand, a neck bias binding cut to the neckline's length. The neckline comes from
  `features.neckline` in any wording: round (default, also "crew"), V-neck, scoop, boat and square. Yoke and front
  change together, so the shoulder seams still match.
- **Colours for v2 parts:** a yoke takes `spec.colors.yoke` when set, else the body colour; cuffs fall back to the
  sleeve colour, then the body. Bindings use the body fabric.
- **`addGraphic(pieceId, svg, place?)`:** A's signature, B's placement: on a front, the chest, clear of the placket
  and above a pocket; high on the back; the upper arm on a sleeve; `place` overrides any of it.
- **`undo`:** nothing to do. B rebuilds whenever `spec` changes, from any source.

Checks: `npm run check:pattern` (golden M and L still byte-identical, 7,200 variants including every v2 option and
neckline, all action, edit and v2 checks); `npx tsc -p tsconfig.json` and `npm run build` pass. Tested in the main
app with A's UI: shirt, dress (coming-soon state), sleeveless V-neck, three-quarter scoop neck; no console errors.

**For A (store):** the store type now also carries B's `updateGraphic`, `removeGraphic`, `selectPiece` (shared with
C) and `makePattern`, spread in from `src/pattern/actions.ts`. A's default `addGraphic` body was replaced by B's,
as the handoff asked. No change to `src/contract.ts`.

**Next (section 3):** blouse and t-shirt first. They reuse this bodice and sleeve; a blouse needs `waist` and a bust
point, so the first contract request to A will be optional `waist` and `hip` in `Measurements`.

## Smart reshape in the 2D editor (28 Nov 2026)

Dragging raw outline points was fiddly: the back had 70 handles and the collar 60, because every sampled curve point
got one. Now a selected piece shows only what a pattern maker works with (`src/pattern/smart.ts`):

- **Corners** (squares): real corners and seam ends only. The back, fronts, sleeves and yoke have 6 each; 409 raw
  points become 138 handles across the whole shirt. Moving a corner stretches its two edges; other corners stay put,
  straight edges stay straight, and curves keep their tangents.
- **Curve handles** (round): one in the middle of each curved edge. Pulling it bends the edge; its ends stay put.
- **Edges**: drag an edge to push it in or out, square to itself (Shift: any direction). Click an edge to edit its seam.
- **Snapping**: moves snap to 0.5 cm (Alt: 1 mm). Corners: Shift locks to across or down. Arrow keys nudge the chosen
  corner. The live length of the edge is shown beside it.
- **Hard to break**: a move that would make the outline cross itself or fold over stops at the last good shape.
- **Keep seams matched** (on by default): when an edge sewn to another piece changes length, that piece's seam end
  slides along the seam by the same amount (lengthening the front hem lengthens the back's side seams too). Ease and
  pleats keep their original difference. Split points in the middle of a curve (the sleeve cap) don't follow; the
  readout names any seam left off and by how much.
- **Undo / redo** for every hand edit (buttons, Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y). Notches move with the outline.
- "Show every point" brings back the old dense handles. Joining two edges now offers corners only.

Checks: `src/pattern/smart.check.ts`, added to `npm run check:pattern`. No contract change.

## Every garment has a pattern (28 Nov 2026)

B drafts all 11 contract garments in `src/pattern/engine/garments.ts`, from three blocks: bodice + set-in sleeve,
skirt, and trouser leg. The 2D panel shows them; `hasPattern` now uses B's own list (`DRAFTED`). Checks: 690
garment patterns (all sizes, fits and main options) with matching seams and no self-crossing outlines; the shirt
golden files are unchanged. Still to do on A's and C's side: see `docs/handoffs/b-all-garments.md`
(`PATTERN_GARMENTS` for the pack, `canDrape` and placement for the 3D, optional waist and hip measurements).
