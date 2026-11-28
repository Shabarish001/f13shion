# f13shion

Voice-driven fashion studio for the F13 Big Berlin Hack: describe a shirt, F13 draws it as an editable sketch,
code turns it into an exact sewing pattern, the pattern drapes in 3D, and a factory pack comes out in the
factory's language.

| Folder | What's in it | Who uses it |
| --- | --- | --- |
| `mocks/` | **Start here.** Stand-ins for every handoff, so A, B and C can build in parallel. Its README says which files are yours. | Everyone |
| `src/contract.ts` | Shared types (draft, A owns it) | Everyone |
| `patterns/` | Pattern generator in Python: 9 pieces, grading XS to XL, cutting layout, and `export_mocks.py` | B (reference for the TypeScript engine) |
| `experiments/espresso/` | The first tests of the F13 Espresso API: 24 requests, results, timings | Background |
| `proceso-camisa.html` | Report: the shirt process from 0 to 100 and what F13 can do at each step (Spanish) | Background |

**Handoffs:** [B and C: contract v2 and going beyond a shirt](docs/handoffs/b-and-c-v2.md)

```bash
python3 patterns/shirt_pattern.py
```

```bash
python3 patterns/export_mocks.py
```

```bash
ESPRESSO_API_KEY=... python3 experiments/espresso/generate.py
```
