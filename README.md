<div align="center">

# f13shion

**Say a garment. Get the sketch, the sewing pattern, the 3D fitting and the factory pack.**

A voice-driven fashion studio, built on F13 Espresso in two days at the Big Berlin Hack.

<a href="https://f13shion.onrender.com"><img alt="Open the app on Render" src="https://img.shields.io/badge/open%20the%20app-f13shion.onrender.com-14141f?style=flat-square"></a>
<a href="https://f13shion.vercel.app"><img alt="Mirror on Vercel" src="https://img.shields.io/badge/mirror-f13shion.vercel.app-14141f?style=flat-square"></a>
<a href="docs/API.md"><img alt="API, frameworks and tools" src="https://img.shields.io/badge/docs-API%20·%20frameworks%20·%20tools-3d5bd9?style=flat-square"></a>
<a href="docs/f13shion-F13-Espresso-report.pdf"><img alt="Full report for the F13 team" src="https://img.shields.io/badge/report-for%20the%20F13%20team-ffb020?style=flat-square"></a>
<img alt="Built on F13 Espresso" src="https://img.shields.io/badge/built%20on-F13%20Espresso-3d5bd9?style=flat-square">
<img alt="Big Berlin Hack, F13 challenge" src="https://img.shields.io/badge/Big%20Berlin%20Hack-F13%20challenge%20·%2028–29%20Nov%202026-5f7fe0?style=flat-square">
<a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-informational?style=flat-square"></a>
<img alt="TypeScript, React, three.js" src="https://img.shields.io/badge/TypeScript%20·%20React%20·%20three.js-informational?style=flat-square">

**Live:** [f13shion.onrender.com](https://f13shion.onrender.com) · [f13shion.vercel.app](https://f13shion.vercel.app)

[How it works](#from-a-sentence-to-a-factory) · [What we built on F13](#what-a-named-part-makes-possible) · [Numbers](#by-the-numbers) · [Gallery](#drawn-by-f13-espresso) · [Run it](#run-it) · [API and tech stack](docs/API.md) · [Full report](docs/f13shion-F13-Espresso-report.pdf)

<img src="docs/readme/hero.gif" width="880" alt="A typed brief becomes an F13 Espresso sketch, a one-sentence edit makes the collar black, the pattern appears in centimetres and the shirt drapes on a 3D person">

<sub>Recorded from the app in demo mode: every drawing is a real F13 Espresso answer, replayed from <code>cache/</code>.</sub>

</div>

## Why F13

Fashion already speaks in vectors. A technical flat is a line drawing in which every part has a name, a collar, a
cuff, a yoke, and the whole industry, from pattern maker to factory, works from it. When we saw that F13 Espresso
draws exactly that, a vector whose parts come back named, we picked the F13 challenge and asked a question outside
its home ground: what if the drawing is the start of a real garment?

So every screen in f13shion begins with an F13 Espresso drawing, and F13 Espresso comes back at each step to draw
what the next person in the chain needs to see.

## From a sentence to a factory

<p align="center"><img src="docs/readme/pipeline.svg" width="100%" alt="Voice brief → F13 Espresso sketch → exact pattern → 3D on a person → factory pack. F13 Espresso draws at the sketch, the prints on the pattern and the factory pack; edits loop back to F13, which redraws only the part asked for."></p>

| | Step | What happens | Who draws |
| :-: | --- | --- | --- |
| 1 | **Brief** | The designer talks or types, in any language («Grauer Hoodie mit Kängurutasche» works) | Gemini turns it into a drawing request and a garment spec |
| 2 | **Sketch** | Front and back, as an editable vector, every part named | **F13 Espresso** |
| 3 | **Pattern** | Pieces in centimetres, graded XS–XL, seam allowances, notches, cutting layout | Our engine, with **F13 Espresso** motifs and prints on single pieces |
| 4 | **3D** | Each piece sewn onto an avatar with cloth physics, still linked to its named part | three.js |
| 5 | **Factory pack** | Labelled sketches, size chart, sewing order, costs, schedule, in the factory's language | **F13 Espresso** |

Edits, spoken, pinned as comments or marked on the 3D garment, go back to F13 Espresso, which redraws only the part
asked for. The pattern and the 3D follow.

## What a named part makes possible

<p align="center"><img src="docs/readme/named-parts.svg" width="100%" alt="A real, unedited F13 Espresso oxford shirt. Its named component groups (collar point, sleeve, chest pocket, cuff, shoulder yoke, button placket) light up in turn next to the pattern piece each one drives."></p>

Every F13 Espresso drawing arrives as named groups (`<!--collar point-->`, `<!--sleeve-->`, …). We map each one to a
pattern piece and a 3D mesh. From there, the sketch, the pattern and the garment on the avatar are the same object.

<table>
<tr>
<td width="50%"><img src="docs/readme/sketchlink.gif" alt="Clicking the collar, pocket, cuff and sleeve on the F13 sketch selects each named part"></td>
<td width="50%"><img src="docs/readme/partlink.gif" alt="Clicking pattern pieces in the 3D studio lights the same piece on the 3D garment"></td>
</tr>
<tr>
<td><b>Click a part on the sketch</b><br>Each named group is selectable as one piece.</td>
<td><b>The same piece, in the pattern and on the body</b><br>Pick it in the pattern; the cloth on the avatar lights up.</td>
</tr>
<tr>
<td><img src="docs/readme/versions.gif" alt="A comment on the collar, 'Points a little longer', produces V2 next to V1 with only the collar redrawn"></td>
<td><img src="docs/readme/mark.gif" alt="A box marked on the 3D sleeve shows its zone on the pattern; 'longer' lengthens the sleeve 2 cm and the cloth settles again"></td>
</tr>
<tr>
<td><b>Change only this part</b><br>A comment on the collar: F13 redraws the collar, we transplant that group, the rest stays identical. V1 and V2 side by side.</td>
<td><b>Mark the 3D, edit the pattern</b><br>A box on the sleeve shows up on its pattern piece. «Longer»: +2 cm, the pattern is rebuilt, the cloth settles.</td>
</tr>
<tr>
<td><img src="docs/readme/region.gif" alt="A box drawn over the left chest, 'put the logo here', then '8 cm wide': the logo lands on the front-left pattern piece at 8 cm"></td>
<td><img src="docs/readme/photo.gif" alt="The drawing-to-photo slider wipes from the F13 vector to the F13 photo of the same shirt, aligned"></td>
</tr>
<tr>
<td><b>Point and say what goes there</b><br>The box lands on a real pattern piece, in real centimetres. Motifs («put a bee on the chest») and prints on one piece are F13 vectors, sharp at any zoom.</td>
<td><b>Drawing ↔ photo</b><br>The same request with <code>photo: true</code> returns a photo that lines up with the vector: idea to garment, no shift.</td>
</tr>
</table>

### For the factory, and for the client

<table>
<tr>
<td width="52%"><img src="docs/readme/pack.gif" alt="The factory pack is built section by section, switched to Turkish and scrolled: cover, labelled sketches, spec, size chart, cutting layout and sewing-order flowchart"></td>
<td width="22%"><img src="docs/readme/phone.gif" alt="The client review page on a phone: the 3D garment, then the F13 sketches and the spec"></td>
<td>

**Factory pack.** One click, the factory's language, and F13 Espresso draws the labelled sketches and every chart:
size chart, sewing order from the pattern's seams, cost, production schedule. Charts take 1.5–3 s each, so the pack
fills in while you watch. **Real suppliers:** a live Tavily web search lists fabric shops with the € per metre their
page states and garment factories in the factory's country, each with its link; the one you pick goes into the cost
and onto the cover, with its source.

**Client review.** A QR code opens the garment in 3D on any phone. Clients ask for changes and vote; nothing changes
until the designer approves, and an approved change is redrawn and reaches every phone.

</td>
</tr>
</table>

<table>
<tr>
<td><img src="docs/readme/pack-tr-5.jpg" alt="Size chart in Turkish, XS to XL, with a bar chart drawn by F13 Espresso"></td>
<td><img src="docs/readme/pack-tr-10.jpg" alt="Sewing-order flowchart in Turkish, drawn by F13 Espresso from the pattern's seams"></td>
</tr>
<tr>
<td align="center"><sub>Ölçü tablosu · the size chart, for a factory in Turkey</sub></td>
<td align="center"><sub>Dikim sırası · the sewing order, from the pattern's seams</sub></td>
</tr>
</table>

## By the numbers

<p align="center"><img src="docs/readme/numbers.svg" width="100%" alt="634 unique F13 Espresso drawings in 16 hours, 11,077 vector paths, 8,404 named component groups, 166 production charts, 11 garment types, 5 label languages"></p>

Every unique F13 Espresso answer our app received was saved with its request and timing, from 28 Nov 14:53 to
29 Nov 06:39 UTC. That store is the source of every number here.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'pie1': '#3d5bd9', 'pie2': '#ffb020', 'pie3': '#7f96e8', 'pie4': '#ffd27a', 'pie5': '#14141f', 'pie6': '#b9c6f2', 'pie7': '#e07a1f', 'pieStrokeColor': '#ffffff', 'pieOuterStrokeColor': '#ffffff', 'pieTitleTextColor': '#888888', 'pieLegendTextColor': '#888888', 'pieSectionTextColor': '#ffffff'}}}%%
pie showData
    title 634 F13 Espresso drawings, by what they became
    "Garment drawings" : 457
    "Cost charts" : 66
    "Sewing-order flowcharts" : 39
    "Size and other charts" : 32
    "Production Gantts" : 29
    "Graphics and print tiles" : 9
    "Factory maps" : 2
```

```mermaid
%%{init: {'themeVariables': {'xyChart': {'plotColorPalette': '#3d5bd9'}}}}%%
xychart-beta
    title "How long F13 Espresso takes (seconds)"
    x-axis ["Chart (upper bound)", "Drawing, median", "Drawing, end to end median", "Drawing, max"]
    y-axis "seconds" 0 --> 35
    bar [3, 11.1, 18.7, 32.5]
```

| What F13 Espresso produced | Count | | Reliability and speed | Value |
| --- | ---: | --- | --- | ---: |
| Unique drawings | 634 | | Controlled API tests passed | 24 / 24 |
| Vector paths | 11,077 | | Charts, isolated test | 1.5–3 s |
| Named component groups | 8,404 | | Drawings, isolated (median · max) | 11.1 s · 32.5 s |
| Drawings with labels | 91 | | Median, all drawings, end to end | 18.7 s |
| Drawings with an aligned photo | 96 | | Garment types covered | 11 |
| SVG produced | 7.6 MB | | Label languages | 5 |

<details>
<summary><b>How we measured</b></summary>

Counts come from our store of F13 Espresso answers (one file per unique request, in `cache/`). Repeated requests were
served from that store, so real API traffic was higher than these counts. Paths and component groups are counted in
the returned SVGs. End-to-end times include our own queue (2 requests per second), retries and a night of heavy shared
load during the hackathon; isolated times come from 24 scripted requests made on 28 Nov
(`experiments/espresso/`).

</details>

## Drawn by F13 Espresso

Real outputs from the app, exactly as F13 Espresso returned them.

<table>
<tr>
<td width="33%" align="center"><img src="docs/readme/f13/hoodie.svg" alt="Zip-up hoodie, garment sketch with named parts"><br><sub>Zip-up hoodie</sub></td>
<td width="33%" align="center"><img src="docs/readme/f13/dress.svg" alt="Emerald wrap dress, garment sketch"><br><sub>Emerald wrap dress</sub></td>
<td width="33%" align="center"><img src="docs/readme/f13/jumpsuit.svg" alt="Jumpsuit, garment sketch"><br><sub>Jumpsuit</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/readme/f13/oxford_labels.svg" alt="Labelled oxford shirt in Turkish, for a factory in Turkey"><br><sub>Labelled in Turkish</sub></td>
<td align="center"><img src="docs/readme/f13/trousers_labels.svg" alt="Labelled wide-leg trousers, every part named"><br><sub>Wide-leg trousers, every part named</sub></td>
<td align="center"><img src="docs/readme/f13/size_tr.svg" alt="Size chart in Turkish"><br><sub>Size chart in Turkish</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/readme/f13/gantt_zh.svg" alt="Production schedule in Chinese for 500 shirts"><br><sub>Production schedule in Chinese · 500 shirts</sub></td>
<td align="center"><img src="docs/readme/f13/cost.svg" alt="Cost of one garment from real fabric and trims"><br><sub>Cost of one garment</sub></td>
<td align="center"><img src="docs/readme/f13/oxford_photo.jpg" alt="Photo of the oxford shirt, aligned to the F13 vector"><br><sub><code>photo: true</code>, aligned to the vector</sub></td>
</tr>
</table>

## What we'd love next

Two days of building on F13 Espresso left us with a wish list, offered with thanks:

1. **Edit one part of an existing drawing** («redraw component-4 with longer collar points») and keep the rest
   identical. We do it today by transplanting the named group; a native endpoint would be faster and cleaner.
2. **Firmer negative requests.** «No buttons» or «no pocket» are sometimes still drawn.
3. **A fixed part vocabulary per garment**, so names stay consistent («sleeve» never used for an armhole trim).
4. **A style lock or seed**, so the variants of one garment share the same hand.
5. **A clear «busy» status at peak load**: late at night we saw short bursts of 502 errors while `GET /models` still
   answered.
6. **Measurements in the brief** for technical flats: a 23.5 × 6.5 cm cuff drawn in that proportion.
7. **An image as input**, so a designer can start from a photo or an old sketch.

The full story, with the gallery and the method, is in the
**[report for the F13 team (PDF)](docs/f13shion-F13-Espresso-report.pdf)**.

## Built with the Big Berlin Hack partners

| Partner | What it does in f13shion | Code |
| --- | --- | --- |
| **F13 Espresso** | Draws every drawing as editable SVG: the sketch, redraws after edits, motifs and prints, the factory pack's charts | `server/f13.ts`, `server/routes/draw.ts`, `server/routes/pack.ts` |
| **Google DeepMind · Gemini** | The conversation: Gemini Live, the command router, brief to spec, edits, image import, pack text, the AI photo | `server/ai.ts`, `server/routes/live.ts`, `server/routes/` |
| **Gradium** | Voice: speech to text for dictation and spoken commands, and the app's spoken answers (Gemini takes over if Gradium fails) | `server/gradium.ts`, `server/routes/transcribe.ts`, `server/routes/say.ts` |
| **Tavily** | Live web search in the factory pack: real fabric suppliers with their € per metre, and real garment factories in a country | `server/tavily.ts`, `server/routes/research.ts`, `src/pack/Sourcing.tsx` |

## Try it online

| Address | What it is |
| --- | --- |
| **[f13shion.onrender.com](https://f13shion.onrender.com)** | The full app and its API on Render (`render.yaml`). On the free plan the first visit after 15 idle minutes takes about a minute to wake. |
| [f13shion.vercel.app](https://f13shion.vercel.app) | The same app on Vercel's CDN; `vercel.json` forwards `/api` to the Render server, so both use one backend. |
| [Phone review page](https://shabarish001.github.io/f13shion/ar/) | The static client review page (`docs/ar/`, GitHub Pages). |
| [/api/health](https://f13shion.onrender.com/api/health) | Live status: which keys are set and whether F13 and Gemini answer right now. |

## Tech stack

| Layer | Built with |
| --- | --- |
| Front end | TypeScript, React 19, Vite 8, three.js (3D and cloth physics), Zustand (store), DOMPurify (SVG sanitising), cdt2d (pattern pieces to cloth meshes) |
| Server | Node.js 22 with tsx, Express 5, Helmet, Multer, Zod 4, the `openai` SDK as the client for Gemini's OpenAI-compatible endpoint (no OpenAI model is used), its own WebSocket for Gemini Live |
| AI and data services | F13 Espresso, Google Gemini (text, vision, audio, Live, TTS, image), Gradium (voice), Tavily (web search) |
| Pattern engine | TypeScript in `src/pattern/engine`; the first generator in Python (`patterns/`) |
| Checks and tooling | `tsc`, own check scripts (`npm run check:all`), Playwright for browser checks and the demo video, Aikido security scan |
| Hosting | Render (app and API), Vercel (CDN), GitHub Pages (phone review page) |

Every endpoint of the app's own API (`/api/draw`, `/api/spec`, `/api/command`, `/api/pack/*`, `/api/research`, voice and more), every external API it calls, each library and why it is there, and every environment variable: **[docs/API.md](docs/API.md)**.

## Run it

```bash
npm install
cp .env.example .env      # your own keys: ESPRESSO_API_KEY (F13) and GEMINI_API_KEY; optional GRADIUM_API_KEY, TAVILY_API_KEY
npm run dev               # http://localhost:5173
```

<details>
<summary><b>No keys? Demo mode, offline</b></summary>

`CACHE_ONLY=1` serves every drawing, AI answer and pack section from the answers saved in `cache/`, with no network.
The script in [`docs/demo-script.md`](docs/demo-script.md) works in this mode, and `npm run check:demo` runs it end to
end with the internet off. Only requests made before can be answered: a new design needs the keys.

```bash
CACHE_ONLY=1 npm run dev
```

</details>

<details>
<summary><b>One port, built · Windows · checks</b></summary>

The built app and the API together (default port 8787):

```bash
npm run build
npm start
```

On Windows, run npm scripts through bash (`npm_config_script_shell=bash`), or start the two parts in two terminals:
`node --env-file-if-exists=.env --import tsx server/index.ts` and `npx vite`.

Checks: `npm run check:pattern` (pattern engine), `npm run check:3d` (drape), `npm run check:demo` (the demo, offline),
`npm run check:all` (everything).

`.env` is ignored by git and must never be committed. Without `GRADIUM_API_KEY` voice runs on Gemini; without
`TAVILY_API_KEY` the factory pack's web search buttons are hidden and prices are typed as before.

</details>

<details>
<summary><b>Architecture</b></summary>

```text
 browser (React + Vite)                                    server (Express, server/)            services
 ┌──────────────────────────────────────────────┐          ┌───────────────────────────┐        ┌───────────────┐
 │ src/brief, src/voice, src/agent  talk & edit │ ───────► │ routes/command, talk, say │ ─────► │ Gemini        │
 │ src/sketch, src/versions   the F13 drawing   │ ───────► │ routes/draw  (f13.ts)     │ ─────► │ F13 Espresso  │
 │ src/pattern/engine         pattern in cm     │          │ gradium.ts  voice in, out │ ─────► │ Gradium       │
 │ src/three                  3D cloth physics  │          │ routes/research           │ ─────► │ Tavily        │
 │ src/region, src/mark       point, mark, edit │          │ routes/spec, import, pack │        └───────────────┘
 │ src/pack                   factory pack      │ ───────► │ cache/  one file per      │
 │                                              │          │         unique answer     │
 │ src/ar                     live client review│ ◄──────► │ live.ts  review relay     │
 └──────────────────────────────────────────────┘          └───────────────────────────┘
```

- **Keys stay on the server.** Every model call goes through `server/`; the browser never sees a key.
- **Every answer is cached**, one file per unique request: the source of our numbers and of the offline demo.
- **The pattern is code, not a picture.** `src/pattern/engine` drafts the pieces from the spec and the named parts, and
  `src/three` sews those same pieces onto the avatar: the 3D garment is the pattern you would cut.
- **The phone page is static** (`docs/ar/`, on [GitHub Pages](https://shabarish001.github.io/f13shion/ar/)); the relay
  (`server/live.ts`) holds no key and calls no service.

| Folder | What's in it |
| --- | --- |
| `server/` | The API: F13 Espresso client (`f13.ts`), Gemini client (`ai.ts`), Gradium voice (`gradium.ts`), Tavily search (`tavily.ts`), one route per task, the review relay |
| `src/` | The app: brief and voice, sketch and versions, pattern engine, 3D, region and mark tools, factory pack, client review |
| `cache/` | One file per unique F13 Espresso, Gemini or Tavily answer |
| `docs/` | Demo script, deploy notes, proofs (`docs/proof/`), the phone page (`docs/ar/`), README media, the F13 report |
| `patterns/` | The first pattern generator, in Python (reference for the TypeScript engine) |
| `experiments/espresso/` | The first tests of the F13 Espresso API: 24 requests, results, timings |
| `mocks/`, `src/contract.ts` | Stand-ins and shared types that let three people build in parallel from hour one |
| `scripts/qa/` | Playwright checks, the control audit and the demo video |

</details>

## Models

Four services, all called only from the server (`server/`): no key ever reaches the browser. F13 Espresso and Gemini
are the main path; Gradium is the voice and Tavily the web search.

**F13 Espresso** (`espresso`, client in `server/f13.ts`) draws everything that is a drawing, as editable SVG vectors:
the garment sketch (front and back, with named parts), the redraw after an edit, the motifs and prints that go onto
the pattern, the factory pack's labelled drawings and charts (size chart, sewing flowchart, cost donut, production
Gantt, factory map, fit report), and a photo that lines up with the sketch.

**Google Gemini** is how the designer talks to the app, and it reads images and writes the words (shared client in
`server/ai.ts`, one route per task in `server/routes/`). It sits on the main path: the brief and the spoken or typed
changes go through it before F13 draws (a few plain commands, such as undo, are handled in the browser).

<details>
<summary><b>Gemini models, task by task, and how to override them</b></summary>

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

</details>

**Gradium** (`server/gradium.ts`) is the voice when `GRADIUM_API_KEY` is set: speech to text for dictation and spoken
commands (`/api/transcribe`, with the app's command words boosted) and text to speech for the spoken answers
(`/api/say`, `/api/talk`). If Gradium fails or is slow, the Gemini models above take over; `VOICE_PROVIDER=gemini`
forces the Gemini path.

**Tavily** (`server/tavily.ts`, `POST /api/research`) searches the live web for the factory pack. On the cost sheet,
"Find real <fabric> suppliers" lists shops with the € per metre their page states, and "Use" puts that price into the
cost of one garment, with the source link and date printed on the page. Next to the factory map, "Find <garment>
factories in <country>" lists real manufacturers, and the one picked is printed on the cover. Nothing is filled in on its
own. Answers are saved in `cache/research-*.json`, so demo mode replays them.

## Honest limits

- **Demo mode replays, it does not invent.** With `CACHE_ONLY=1` only requests made before can be answered.
- **Speed.** About 11 s per drawing in isolation, 18.7 s median end to end under hackathon load. We show progress and
  draw charts in parallel, but it is not instant.
- **What the pattern engine drafts.** 11 garment types. Some details are not drafted yet (halter, one-shoulder and
  strapless bodices, straps with sleeves or a collar), and the pattern editor says so instead of guessing.
- **3D.** Cloth physics runs in the browser; when a garment cannot settle, the app falls back to a static drape.
- **Web prices are what the page says.** Tavily finds real shops and factories; a price is the one a page stated when
  it was searched, and only what the designer picks goes into the pack.
- **Not production-validated.** Patterns, size charts and costs are generated and checked by our tests, not yet by a
  pattern maker or a factory.

## Team

Built in two days at the **Big Berlin Hack** by **Luc** (app and design), **Juan** (pattern) and **Boris** (3D).

## Security

We scanned the repository with **Aikido** during the hack and fixed what it found ([PR #4](https://github.com/Shabarish001/f13shion/pull/4): an `eval` in a test script, missing security headers, now set by Helmet, and false-positive "secrets" in cached answers). The scan went from **105 open issues to 14**, with 113 marked solved.

<table>
<tr>
<td width="50%"><img src="Aikido/BEFORE-f13shion-Aikido.jpg" alt="Aikido before the fixes: 105 issues, including a critical eval and missing Express security headers"></td>
<td width="50%"><img src="Aikido/AFTER-f13shion-Aikido.jpg" alt="Aikido after the fixes: 14 issues, 113 issues solved"></td>
</tr>
<tr>
<td align="center"><sub>Before: 105 issues</sub></td>
<td align="center"><sub>After: 14 issues, 113 solved</sub></td>
</tr>
</table>

The 14 left are still open; the top ones are resource limits on the voice and live routes, no login on the review relay and the live routes, outbound requests flagged as possible SSRF (to fixed service addresses) and a file read in a test script. Keys never leave the server, and `RATE_LIMIT` caps AI calls per visitor on the public deployment.

## License

[MIT](LICENSE). The code is open source. The F13 Espresso, Gemini, Gradium and Tavily answers saved in `cache/` and the media in `docs/` are outputs of those services, included so the demo runs offline; each service's own terms apply to them.

<p align="center"><sub>Thank you, F13. In two days F13 Espresso became the backbone of a product that goes from a spoken idea to a factory-ready garment. We would love to keep building on it.</sub></p>
