# Mock pack: stand-ins for every handoff

Every step of f13shion needs something from the step before it. These files are stand-ins for those
things, in the exact shape of the real ones, so all three of us can build at the same time from hour one.
When the real version lands, it replaces the stand-in and nobody's code changes.

The plan behind this is the build plan doc: Overview tab, section "Work in parallel from hour one".

## Start here: find your row

| You are | Load these to build without waiting | You own replacing these |
| --- | --- | --- |
| **A** · AI, design and app | `pieces_M.json` (seams, for the sewing-order chart), `grading.json`, `layout.json`, `render.png` (factory pack cover) | `spec.json` and variants, `sketch.svg`, `sketch_es.svg`, `sketch_parts.json`, `graphics/`, `commands.tsx`, and finalising `../src/contract.ts` |
| **B** · 2D pattern and sewing | `spec.json` and variants (put them in a dropdown), `commands.tsx`, `graphics/bee.svg` | `pieces_M.json`, `pieces_L.json`, `seams_*.svg`, `grading.json`, `layout.json`, `texture.ts` |
| **C** · 3D and render | `pieces_M.json` and `pieces_L.json` (drape these), `texture.ts`, `spec.json` (colours), `commands.tsx` | `render.png` |

Everyone imports the types from `../src/contract.ts`. It's a draft: A owns it, and all three agree it in the
first 30 minutes. A contract change is agreed in the team chat and written in the plan first.

## Every file

| File | What it is | Stands in for | Made by (real one) |
| --- | --- | --- | --- |
| `spec.json` | Design spec: button-down collar, chest pocket, barrel cuffs, light blue | `/api/spec` output | A |
| `spec_mandarin.json` | Variant: mandarin collar, no pocket | `change_design` output | A |
| `spec_short.json` | Variant: short sleeves, striped body | `change_design` output | A |
| `sketch.svg` | F13 sketch, part names in English, no labels | `/api/draw` output | A |
| `sketch_es.svg` | F13 sketch with Spanish labels | `/api/draw` with `labels` and `language` | A |
| `sketch_parts.json` | Which SVG groups are collar, sleeve, cuff... in both sketches | A's part indexer | A |
| `graphics/bee.svg`, `graphics/heart.svg` | F13 graphics to place on a piece | `place_graphic` output | A |
| `commands.tsx` | One button per command, calling store actions | A's voice and text router | A |
| `pieces_M.json`, `pieces_L.json` | 13 pieces and 21 seams with sewing order, in cm | `generatePattern()` output | B |
| `seams_M.svg`, `seams_L.svg` | Picture of those seams: same colour and number = sewn together | B's seam view | B |
| `grading.json` | Measurements per size, XS to XL | Engine's grading table | B |
| `layout.json` | Fabric length and usage per size, 150 cm fabric | Engine's cutting layout | B |
| `texture.ts` | `pieceTexture()` stand-in: flat colour + 5 cm grid | `src/pattern/texture.ts` | B |
| `render.png` | Photo-real image (an F13 `photo: true` result) | `/api/render` (Astra) | C |

## How to read pieces_M.json

- Units are cm. Outlines are the sewing line; the cut line is the outline plus `seamAllowanceCm`. y points down.
- Every piece the 3D drape needs is listed once: `front_left`, `front_right`, `back`, `yoke`, `sleeve_left`,
  `sleeve_right`, `cuff_left`, `cuff_right`, `collar_stand`, `collar`. Fold pieces are already opened out.
  `pocket` and both `sleeve_placket_*` have `drape: false`: pattern only.
- A seam side walks the outline from `start` to `end`, stepping `dir` (+1 or -1) and wrapping.
  `a.start` meets `b.start`.
- `order` is the sewing sequence: 1 pocket, 2 yoke to back, 3 shoulders, 4 collar to stand, 5 stand to
  neckline, 6 armholes, 7 side and underarm seams, 8 cuffs, 9 closure (buttoned, not sewn).
- Seam lengths match within 1.4 cm, except three on purpose: yoke to back +6 cm (box pleat), cuffs +3 cm
  (two pleats), sleeve cap about +3 cm over the armhole (ease).
- Open `seams_M.svg` in a browser to see all of this at once.

## Regenerate

```bash
python3 patterns/shirt_pattern.py
```

```bash
python3 patterns/export_mocks.py
```
