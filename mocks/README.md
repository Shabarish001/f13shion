# Mock pack: stand-ins for every handoff

These files let all three of us build in parallel from hour one. Each one has the exact shape of the real
thing, so swapping in the real version later needs no code changes. Plan: "Work in parallel from hour one"
in the Overview tab of the build plan.

| File | Stand-in for | Used by | Replaced by |
| --- | --- | --- | --- |
| `../src/contract.ts` | Shared types (draft: A owns it, agree in the first 30 min) | All | Stays; it only grows |
| `spec.json` | Design spec from `/api/spec` | B, C | A's spec route |
| `spec_mandarin.json`, `spec_short.json` | Design variants (mandarin collar without pocket; short sleeves with stripes) | B | A's `change_design` |
| `sketch.svg` | F13 sketch, English part names, no labels | A, B | `/api/draw` |
| `sketch_es.svg` | F13 sketch with Spanish labels | A | `/api/draw` with `labels`, `language` |
| `sketch_parts.json` | Part index of both sketches (part name to component ids) | A | A's part indexer |
| `pieces_M.json`, `pieces_L.json` | Pattern engine output: 13 pieces + 21 seams | A, C | B's `generatePattern` |
| `seams_M.svg`, `seams_L.svg` | Visual check of those seams: same colour and number = sewn together | All | B's seam view |
| `grading.json` | Measurements per size XS to XL | A | B's engine |
| `layout.json` | Fabric length and usage per size (150 cm fabric) | A | B's cutting layout |
| `texture.ts` | `pieceTexture()`: flat colour + 5 cm grid | C | B's `src/pattern/texture.ts` |
| `commands.tsx` | Voice router: one button per command | B, C | A's router |
| `graphics/bee.svg`, `graphics/heart.svg` | F13 graphics for `place_graphic` | B | A's `place_graphic` |
| `render.png` | Astra render (F13 `photo: true` image) | A | C's `/api/render` |

## pieces_M.json in short

- Units cm. Outlines are the sewing line (cut line = outline + `seamAllowanceCm`), y points down.
- Every piece the 3D drape needs is listed once: `front_left`, `front_right`, `back`, `yoke`, `sleeve_left`,
  `sleeve_right`, `cuff_left`, `cuff_right`, `collar_stand`, `collar`. Fold pieces are already opened out.
  `pocket` and the two `sleeve_placket_*` have `drape: false`.
- A seam side walks the outline from `start` to `end`, stepping `dir` (+1 or -1), wrapping. `a.start` meets
  `b.start`. `order` is the sewing sequence: 1 pocket, 2 yoke to back, 3 shoulders, 4 collar to stand,
  5 stand to neckline, 6 armholes, 7 side and underarm seams, 8 cuffs, 9 closure (buttoned, not sewn).
- Intended length differences: yoke to back +6 cm (3 cm box pleat), cuff +3 cm (two pleats), sleeve cap about
  +3 cm over the armhole (ease). Everything else matches within 1.4 cm.

## Regenerate

```bash
python3 patterns/shirt_pattern.py
```

```bash
python3 patterns/export_mocks.py
```

The other files in this folder (`generate.py`, `prompts.json`, `results.json`, `svg/`) are the original
Espresso API tests.
