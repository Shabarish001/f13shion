<div align="center">

# f13shion

### A voice-driven fashion studio built on **F13 Espresso**

**Say what you want to make. F13 Espresso draws it as a vector with named parts.<br>
From that one drawing we build the exact sewing pattern, the garment on a 3D person and a factory pack in the factory's language.**

Big Berlin Hack · F13 challenge · 28–29 November 2026

**[Open the app](https://f13shion.vercel.app)** · **[Client review on a phone](https://shabarish001.github.io/f13shion/ar/)** · **[Run it locally](#run-it)**

<img src="docs/readme/hero.gif" width="880" alt="f13shion: a typed brief becomes an F13 Espresso sketch, a one-sentence edit makes the collar black, the pattern appears in centimetres and the shirt drapes on a 3D person">

<sub>Recorded from the app in demo mode (`CACHE_ONLY=1`): every drawing here is a real F13 Espresso answer, replayed from `cache/`.</sub>

</div>

---

## Built on F13 Espresso

F13 Espresso is the core of f13shion. An image model gives a picture; F13 Espresso gives a **drawing whose parts have
names**, scales without blur and can be relabelled in any language. That is what lets one drawing drive a sewing
pattern, a 3D garment and a factory document, and it is what made f13shion possible in two days.

<p align="center"><img src="docs/readme/numbers.svg" width="100%" alt="634 unique F13 Espresso drawings in 16 hours, 11,077 vector paths, 8,404 named component groups, 166 production charts, 11 garment types, 5 label languages"></p>

| Reliability and speed | Value |
| --- | --- |
| Controlled API tests passed | **24 / 24** |
| Charts (costs, schedules, sewing orders, size charts), isolated test | **1.5–3 s** |
| Drawings, isolated test (median · max) | 11.1 s · 32.5 s |
| Median of all drawings, end to end | 18.7 s |
| Drawings with labels · with an aligned photo | 91 · 96 |

<sub>**How we measured.** Every unique F13 Espresso answer our app received was saved with its request and timing
(28 Nov 14:53 → 29 Nov 06:39 UTC), one file per unique request; repeated requests were served from that store, so real
API traffic was higher than these counts. Paths and component groups are counted in the returned SVGs. End-to-end
times include our own queue (2 requests per second), retries and a night of heavy shared load; isolated times come
from 24 scripted requests made on 28 Nov.</sub>

## From a sentence to a factory

<p align="center"><img src="docs/readme/pipeline.svg" width="100%" alt="Voice brief → F13 Espresso sketch → exact pattern → 3D on a person → factory pack. F13 Espresso draws at the sketch, the prints on the pattern and the factory pack; edits loop back to F13, which redraws only the part asked for."></p>

1. **Voice brief.** The designer talks or types, in any language («Grauer Hoodie mit Kängurutasche» works).
2. **F13 Espresso sketch.** F13 draws the garment as an editable vector, front and back, with every part named.
3. **Exact pattern.** Our engine turns the named parts and the garment spec into pattern pieces in centimetres,
   graded XS–XL, with seam allowances, notches and a cutting layout. F13 Espresso draws the motifs and prints that go
   onto single pieces.
4. **3D on a person.** Each pattern piece is sewn onto an avatar with cloth physics (three.js), and stays linked to
   its named part.
5. **Factory pack.** F13 Espresso draws the labelled sketches and every production chart in the factory's language.

Any edit, spoken, written as a comment or marked on the 3D garment, goes back to F13 Espresso, which redraws only what
was asked; the pattern and the 3D follow.

## How we expand F13 Espresso

Fourteen features in the app run on F13 Espresso. These are the ones that go furthest beyond a single drawing.

### Named parts become pattern pieces and 3D meshes

<p align="center"><img src="docs/readme/named-parts.svg" width="100%" alt="A real, unedited F13 Espresso oxford shirt. Its named component groups (collar point, sleeve, chest pocket, cuff, shoulder yoke, button placket) light up in turn next to the pattern piece each one drives."></p>

Every F13 Espresso drawing arrives as named component groups (`<!--collar point-->`, `<!--sleeve-->`, …). We map each
group to a pattern piece and a 3D mesh, so the three views are one garment: click a part anywhere and it lights up
everywhere.

<table>
<tr>
<td width="50%"><img src="docs/readme/sketchlink.gif" alt="Clicking the collar, pocket, cuff and sleeve on the F13 sketch selects each named part"></td>
<td width="50%"><img src="docs/readme/partlink.gif" alt="Clicking pattern pieces in the 3D studio lights the same piece on the 3D garment"></td>
</tr>
<tr>
<td><b>Click a part on the F13 drawing.</b> Collar, pocket, cuff, sleeve: each is a named group, selected as one piece.</td>
<td><b>…and it is the same piece in the pattern and in 3D.</b> Pick a piece in the pattern and the cloth on the avatar lights up with it.</td>
</tr>
</table>

### Change only this part

<table>
<tr>
<td width="50%"><img src="docs/readme/versions.gif" alt="A comment on the collar, 'Points a little longer', produces V2 next to V1 with only the collar redrawn"></td>
<td width="50%"><img src="docs/readme/mark.gif" alt="A box marked on the 3D sleeve shows its zone on the pattern; 'longer' lengthens the sleeve 2 cm and the cloth settles again"></td>
</tr>
<tr>
<td><b>Versions by comment.</b> Pin a comment on the collar: F13 Espresso redraws the collar, we transplant that named group into the drawing and keep the rest identical. V1 and V2 side by side.</td>
<td><b>Mark and edit, 3D ↔ pattern.</b> Right-drag a box on the 3D sleeve: the same zone appears on the pattern piece. Say «longer»: the sleeve gets 2 cm longer, the pattern is rebuilt and the cloth settles again.</td>
</tr>
</table>

### Graphics, prints and photos from F13 Espresso

<table>
<tr>
<td width="50%"><img src="docs/readme/region.gif" alt="A box drawn over the left chest, 'put the logo here', then '8 cm wide': the logo lands on the front-left pattern piece at 8 cm"></td>
<td width="50%"><img src="docs/readme/photo.gif" alt="The drawing-to-photo slider wipes from the F13 vector to the F13 photo of the same shirt, aligned"></td>
</tr>
<tr>
<td><b>Point at an area and say what goes there.</b> The box lands on a real pattern piece; sizes are real centimetres («8 cm wide»). Motifs («put a bee on the chest») and seamless prints on one piece («only the collar») are F13 Espresso vectors, sharp at any zoom.</td>
<td><b>Drawing ↔ real photo.</b> The same request with <code>photo: true</code> returns a photo that lines up with the vector, so we wipe from idea to realistic garment with no shift.</td>
</tr>
</table>

### A factory pack in the factory's language

<table>
<tr>
<td width="56%"><img src="docs/readme/pack.gif" alt="The factory pack in Turkish, scrolled: cover, labelled sketches, spec, size chart, cutting layout and sewing-order flowchart"></td>
<td width="44%">

One click opens a print-ready tech pack. Pick the factory's language and every word is translated, while F13 Espresso
draws the **labelled front and back sketches**, the **size chart**, the **sewing-order flowchart** (from the pattern's
seams), the **cost donut** and the **production Gantt**, each in 1.5–3 s.

Five label languages: English, Portuguese, Turkish, Chinese and Spanish.

</td>
</tr>
</table>

<table>
<tr>
<td><img src="docs/readme/pack-tr-5.jpg" alt="Size chart in Turkish, XS to XL, with an F13 Espresso bar chart"></td>
<td><img src="docs/readme/pack-tr-10.jpg" alt="Sewing-order flowchart in Turkish, drawn by F13 Espresso from the pattern's seams"></td>
</tr>
<tr>
<td align="center"><sub>Ölçü tablosu · size chart</sub></td>
<td align="center"><sub>Dikim sırası · sewing order</sub></td>
</tr>
</table>

### Client review from any phone

<table>
<tr>
<td width="30%"><img src="docs/readme/phone.gif" alt="The client review page on a phone: the 3D garment, then the F13 sketches and the spec"></td>
<td>

The designer turns on **Live** and shows a QR code. Clients open the garment in 3D on their phone (AR where the phone
supports it), ask for changes and vote between variants. Nothing reaches the garment until the designer approves; an
approved change is redrawn by F13 Espresso and reaches every phone.

The page is static (`docs/ar/`, served on [GitHub Pages](https://shabarish001.github.io/f13shion/ar/)); the relay
(`server/live.ts`) holds no key and calls no service.

</td>
</tr>
</table>

## Gallery: drawn by F13 Espresso

Real outputs from our app, exactly as F13 Espresso returned them. Nothing retouched.

<table>
<tr>
<td width="33%" align="center"><img src="docs/readme/f13/hoodie.svg" alt="Zip-up hoodie, garment sketch with named parts"><br><sub>Zip-up hoodie · named parts</sub></td>
<td width="33%" align="center"><img src="docs/readme/f13/dress.svg" alt="Emerald wrap dress, garment sketch"><br><sub>Emerald wrap dress</sub></td>
<td width="33%" align="center"><img src="docs/readme/f13/jumpsuit.svg" alt="Jumpsuit, garment sketch"><br><sub>Jumpsuit</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/readme/f13/oxford_labels.svg" alt="Labelled oxford shirt in Turkish, for a factory in Turkey"><br><sub>Labelled drawing in Turkish</sub></td>
<td align="center"><img src="docs/readme/f13/trousers_labels.svg" alt="Labelled wide-leg trousers, every part named"><br><sub>Labelled wide-leg trousers</sub></td>
<td align="center"><img src="docs/readme/f13/size_tr.svg" alt="Size chart in Turkish"><br><sub>Size chart in Turkish</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/readme/f13/gantt_zh.svg" alt="Production schedule in Chinese for 500 shirts"><br><sub>Production schedule in Chinese · 500 shirts</sub></td>
<td align="center"><img src="docs/readme/f13/cost.svg" alt="Cost of one garment from real fabric and trims"><br><sub>Cost of one garment</sub></td>
<td align="center"><img src="docs/readme/f13/oxford_photo.jpg" alt="Photo of the oxford shirt, aligned to the F13 vector"><br><sub><code>photo: true</code> · aligned to the vector</sub></td>
</tr>
</table>

## Architecture

```text
 browser (React + Vite)                                    server (Express, server/)            services
 ┌──────────────────────────────────────────────┐          ┌───────────────────────────┐        ┌───────────────┐
 │ src/brief, src/voice, src/agent  talk & edit │ ───────► │ routes/command, talk, say │ ─────► │ Gemini        │
 │ src/sketch, src/versions   the F13 drawing   │ ───────► │ routes/draw  (f13.ts)     │ ─────► │ F13 Espresso  │
 │ src/pattern/engine         pattern in cm     │          │ routes/spec, import       │        └───────────────┘
 │ src/three                  3D cloth physics  │          │ routes/pack               │
 │ src/region, src/mark       point, mark, edit │          │ cache/  one file per      │
 │ src/pack                   factory pack      │ ───────► │         unique answer     │
 │ src/ar                     live client review│ ◄──────► │ live.ts  review relay     │
 └──────────────────────────────────────────────┘          └───────────────────────────┘
```

- **Keys stay on the server.** The browser never sees a key; every model call goes through `server/`.
- **Every answer is cached.** Each unique request to F13 Espresso or Gemini is stored in `cache/` with its timing. That
  store gave us the numbers above and lets the whole demo run offline (`CACHE_ONLY=1`).
- **The pattern is code, not a picture.** `src/pattern/engine` drafts the pieces from the spec and the named parts;
  `src/three` sews those same pieces onto the avatar, so the 3D garment is the pattern you would cut.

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

Optional: with `GRADIUM_API_KEY` set, speech to text and text to speech go through Gradium (`server/gradium.ts`), with
Gemini as the fallback.

## Run it

```bash
npm install
cp .env.example .env      # then put your own keys in .env: ESPRESSO_API_KEY (F13) and GEMINI_API_KEY
npm run dev               # the app on http://localhost:5173, the API next to it
```

`.env` is ignored by git and must never be committed.

**No keys? Demo mode.** `CACHE_ONLY=1` serves every drawing, AI answer and pack section from the answers saved in
`cache/`, with no network. The script in [`docs/demo-script.md`](docs/demo-script.md) works in this mode, and
`npm run check:demo` runs it end to end with the internet off.

```bash
CACHE_ONLY=1 npm run dev
```

**One port, built.** The built app and the API together (default port 8787):

```bash
npm run build
npm start
```

On Windows, either run npm scripts through bash (`npm_config_script_shell=bash`), or start the two parts in two
terminals instead of `npm run dev`: `node --env-file-if-exists=.env --import tsx server/index.ts` and `npx vite`.

**Checks.** `npm run check:pattern` (pattern engine), `npm run check:3d` (drape), `npm run check:demo` (the demo,
offline), `npm run check:all` (everything).

## Honest limits

- **Demo mode replays, it does not invent.** With `CACHE_ONLY=1` only requests that were made before can be answered;
  a new design or a new order of edits needs the network and the keys.
- **Speed.** A drawing takes about 11 s in isolation and 18.7 s median end to end under hackathon load; we hide it with
  progress and by drawing charts in parallel, but it is not instant.
- **What the pattern engine drafts.** 11 garment types. Some details are not drafted yet (halter, one-shoulder and
  strapless bodices, straps with sleeves or a collar); the app says so in the pattern editor instead of guessing.
- **3D.** Cloth physics runs in the browser; on a weak GPU it falls back to a static drape.
- **Not production-validated.** Patterns, size charts and costs are generated and checked by our tests, not yet by a
  pattern maker or a factory.

## What we'd love next from F13 Espresso

Ideas from two days of building on it, offered with thanks:

- **Edit one part of an existing drawing** («redraw component-4 with longer collar points») and keep the rest
  identical. We built this ourselves by transplanting the named group; a native endpoint would make it faster and
  cleaner.
- **Firmer negative requests.** «No buttons» or «no pocket» are sometimes still drawn.
- **A fixed part vocabulary per garment**, so names stay consistent («sleeve» never used for an armhole trim).
- **A style lock or seed**, so the variants of one garment share the same hand.
- **A clear «busy» status at peak load**: late at night we saw short bursts of 502 errors while `GET /models` still
  answered.
- **Measurements in the brief** for technical flats: a 23.5 × 6.5 cm cuff drawn in that proportion.
- **An image as input**, so a designer can start from a photo or an old sketch.

## The repo

| Folder | What's in it |
| --- | --- |
| `server/` | The API: F13 Espresso client (`f13.ts`), Gemini client (`ai.ts`), one route per task, the live review relay |
| `src/` | The app: brief and voice, sketch and versions, pattern engine, 3D, region and mark tools, factory pack, client review |
| `cache/` | One file per unique F13 Espresso or Gemini answer: the demo's offline memory and the source of our numbers |
| `docs/` | Demo script, deploy notes, proofs (`docs/proof/`), the phone review page (`docs/ar/`), README media (`docs/readme/`) |
| `patterns/` | The first pattern generator, in Python (reference for the TypeScript engine) |
| `experiments/espresso/` | The first tests of the F13 Espresso API: 24 requests, results, timings |
| `mocks/`, `src/contract.ts` | The stand-ins and shared types that let three people build in parallel from hour one |
| `scripts/qa/` | Playwright checks, the control audit and the demo video |

## Team and thanks

Built in two days at the **Big Berlin Hack** by **Luc** (app and design), **Juan** (pattern) and **Boris** (3D).

**Thank you, F13.** In two days F13 Espresso became the backbone of a product that goes from a spoken idea to a
factory-ready garment. We would love to keep building on it.
