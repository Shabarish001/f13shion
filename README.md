# f13shion

Voice-driven fashion studio for the F13 Big Berlin Hack: describe a shirt, F13 draws it as an editable sketch,
code turns it into an exact sewing pattern, the pattern drapes in 3D, and a factory pack comes out in the
factory's language.

## Models

Two AI services, both called only from the server (`server/`): no key ever reaches the browser.

**F13 Espresso** (`espresso`, client in `server/f13.ts`) draws everything that is a drawing, as editable SVG vectors:
the garment sketch (front and back, with named parts), the redraw after an edit, the motifs and prints that go onto
the pattern, the factory pack's labelled drawings and charts (size chart, sewing flowchart, cost donut, production
Gantt, factory map, fit report), and a photo that lines up with the sketch.

**Google Gemini** is how the designer talks to the app, and it reads images and writes the words (shared client in
`server/ai.ts`, one route per task in `server/routes/`). It sits on the main path: the brief and the spoken or typed
changes go through it before F13 draws (a few plain commands, such as undo, are handled in the browser).

| What it does in the product | Model | Override |
| --- | --- | --- |
| Talk, hands free: Gemini Live converses and calls the app's tools | `gemini-3.8-live`, then `gemini-3.1-flash-live-preview` | `AI_MODEL_LIVE`, `AI_MODEL_LIVE_FALLBACK` |
| Command router: one sentence becomes a plan of tool calls | `gemini-3.5-flash-lite` (low thinking) | `AI_MODEL_COMMAND` (`model@effort`) |
| Speech to text: dictation | `gemini-3.5-flash-lite` | `AI_MODEL_TRANSCRIBE` |
| Speech to text: short spoken commands, and the fallback | `gemini-3.1-flash-lite` | `AI_MODEL_TRANSCRIBE_COMMAND`, `AI_MODEL_TRANSCRIBE_FALLBACK` |
| Text to speech: the app's spoken answers | `gemini-3.8-flash-tts`, voice `Kore` | `AI_MODEL_SAY`, `SAY_VOICE` |
| Brief in any language to a drawing request for F13 | `gemini-3.1-flash-lite` | `AI_MODEL_SKETCH_REQUEST` |
| Brief to the garment spec (structured JSON) that drives the pattern | `gemini-3.1-flash-lite` | `AI_MODEL_SPEC` |
| An edit rewrites only the phrases and spec fields asked for | `gemini-3.8-flash` | `AI_MODEL_REVISE` |
| Back view: what shows from behind | `gemini-3.8-flash` | `AI_MODEL_SKETCH_BACK` |
| Reads a photo, scan or hand drawing into a design | `gemini-4-neon`, then `gemini-3.8-flash` | `AI_MODEL_IMPORT`, `AI_MODEL_IMPORT_FALLBACK` |
| Factory pack: translation, sewing steps, construction and care notes | `gemini-4-argon`, then `gemini-3.1-pro-preview` | `AI_MODEL_PACK_TEXT`, `AI_MODEL_PACK`, `AI_MODEL_PACK_FALLBACK` |
| Factory pack cover image, labelled as AI | `gemini-3.1-flash-image` | `AI_MODEL_PACK_COVER` |
| "AI photo": repaints the 3D drape as a studio photo | `gemini-nano-banana-2.1` | `AI_MODEL_RENDER` |

The defaults without a model name of their own can also be changed by family (`server/ai.ts`): `AI_MODEL_FAST`
(`gemini-3.1-flash-lite`), `AI_MODEL_SMART` and `AI_MODEL_VISION` (`gemini-3.8-flash`), `AI_MODEL_AUDIO`
(`gemini-3.5-flash-lite`), `AI_MODEL_BEST` (`gemini-4-neon`). A task's own variable wins.

### Keys

```bash
cp .env.example .env
```

Put your own keys in `.env`: `ESPRESSO_API_KEY` (F13) and `GEMINI_API_KEY`. `.env` is ignored by git and must never be
committed. Without keys, `CACHE_ONLY=1` runs the demo from the answers saved in `cache/`. Then:

```bash
npm install
npm run dev
```

The app opens on <http://localhost:5173>. On Windows, start the two parts in two terminals instead of `npm run dev`:
`node --env-file-if-exists=.env --import tsx server/index.ts` and `npx vite`.

## The repo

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
