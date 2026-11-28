# Glass UI: what is not built yet

The Glass design (docs/design/flow/Ac*.dc.html) is now the app at `/`, `/sketch`, `/pattern` and `/studio`; the old test layout is at `/classic`.
Every control is wired to the real app. Controls the design shows but the app cannot do yet are **dashed** in the UI and listed under **Missing** in the header.
Source of truth: `src/glass/gaps.ts` (delete an entry when the feature lands). Owners: A = orchestrator, B = pattern, C = 3D.

## Everywhere

| Missing | Owner | Today |
|---|---|---|
| Projects: save, name and reopen designs | A | Everything lives in memory; a reload starts over. Needs a small save/load (local file or browser storage first). |
| Account avatar / sign-in | A | No users yet; the demo is single-user. |

## Start page (/)

| Missing | Owner | Today |
|---|---|---|
| Language picker on the brief | Brief | Language is detected automatically from what you type or say; there is no manual picker. |
| Draw front + back in one go | Sketch | The back view is drawn only when you open it (Back button on the sketch). |

## 01 Sketch (/sketch)

| Missing | Owner | Today |
|---|---|---|
| Version strip V1 / V2 / V3 and compare | Edit loop | Undo steps exist, but there is no list of versions to jump between or compare side by side. |
| Pinned comments on the drawing | Sketch | You can click a part to recolour it, but you cannot drop a numbered comment on it and have F13 act on it. |
| Select / Comment / Recolour tool modes | Sketch | Clicking a part always opens the colour menu; there are no separate modes. |
| Answer buttons under the assistant's questions | Voice assistant | The assistant can ask ("Should the back get a box pleat?") but its answers are plain text, not buttons. |

## 02 Design & pattern (/pattern)

| Missing | Owner | Today |
|---|---|---|
| Per-piece dimensions (sleeve length, cap height, cuff width) | B | The inspector edits body measurements (chest, sleeve, …), not the selected piece's own dimensions. |
| Ease per seam (armhole +3.1 cm, pleats) | B | Seams list their lengths; the ease between the two sides is not reported. |
| Photoreal look updates on every change | C | The photoreal image is made only when you press Render. |

## 03 3D studio (/studio)

| Missing | Owner | Today |
|---|---|---|
| Wireframe shading | C | Fabric and strain (fit map) exist; wireframe view does not. |
| Simulation readout (frame 86/120, particle size, FPS) | C | Physics shows running/settled only. |
| Trims and Stitch tabs | C + B | Only fabric properties exist; buttons, zips and stitch types are not editable. |
| Linked 2D↔3D segment readout (cap 28.9 ↔ armhole 26.2) | B + C | Selecting a piece is shared, but there is no seam-length comparison shown. |
| Axis gizmo | C | Drag to turn; no axis widget. |

## Wired and working in the Glass UI

- Start: type or hold SPACE/mic to start a design, Import sketch (button, card or drag and drop), example cards, more designs.
- Sketch: conversation log (you / did / said), reply box, edit chips, conflicts note, F13 sketch with part click-to-recolour/print, front/back, SVG download, parts row.
- Design & pattern: photoreal Render, front/back sketch thumbnails, fabric picker (edits the recipe), colour list, B's pattern editor (pieces/on fabric, point edits, undo/redo), size XS–XL, piece inspector (area, grain, seam allowance, seams it sews to), body measurements (edit and the pattern rebuilds), pattern stats (pieces, seams, fabric metres, usage).
- 3D studio: C's 3D (physics simulate/stop, strain = fit map with the ease suggestion, fabric look), 2D pattern linked by selection, fabric picker, fabric physics properties, avatar choice, size, Render.
- Everywhere: flow tabs (state kept between screens), Undo, voice on/off, factory pack in 12 languages, the wireframe orb (idle / listening / thinking / speaking) with push-to-talk, hands-free Talk and the last thing the assistant said.
