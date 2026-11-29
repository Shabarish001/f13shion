# f13shion API, frameworks and tools

Everything the app calls, everything it is built with, and how the parts talk to each other.
For setup, see the [README](../README.md#run-it). For deployment, see [DEPLOY.md](DEPLOY.md).

- [Live deployments](#live-deployments)
- [External APIs](#external-apis-what-the-server-calls)
- [The app's HTTP API](#the-apps-http-api-server)
- [Frameworks and libraries](#frameworks-and-libraries)
- [Tools, checks and hosting](#tools-checks-and-hosting)
- [Environment variables](#environment-variables)

## Live deployments

| Address | What it is |
| --- | --- |
| **https://f13shion.onrender.com** | The whole app on Render: the built page and the API server, one Node web service (`render.yaml`). |
| **https://f13shion.vercel.app** | The same page on Vercel's CDN. `vercel.json` forwards every `/api/*` call to the Render server, so both addresses use the same backend. |
| https://shabarish001.github.io/f13shion/ar/ | The static client-review phone page (`docs/ar/`, GitHub Pages). |
| https://f13shion.onrender.com/api/health | Status: which keys are set and whether F13 and Gemini answer right now. |

Render's free plan sleeps after 15 minutes idle; the first visit after that can take about a minute to wake it.

## External APIs (what the server calls)

Every external call is made from `server/`. No key ever reaches the browser.

| Service | Used for | Endpoint | Client code | Key |
| --- | --- | --- | --- | --- |
| **F13 Espresso** | Every drawing as editable SVG: garment sketches with named parts, redraws, motifs and prints, the factory pack's labelled drawings and charts, the aligned photo (`photo: true`) | OpenAI-style `POST …/v1/chat/completions` on F13's Espresso service, model `espresso` | `server/f13.ts` (2 requests per second queue, retries, cache) | `ESPRESSO_API_KEY` |
| **Google Gemini** (text, vision, audio, structured output) | Brief to drawing request, brief to garment spec (strict JSON), the command router (tool calling), edits, image import, speech to text, pack text and translation | `generativelanguage.googleapis.com/v1beta/openai` (Gemini's OpenAI-compatible endpoint, through the `openai` npm SDK) | `server/ai.ts`, `server/routes/*` | `GEMINI_API_KEY` |
| **Gemini Live** | Hands-free conversation with tool calls, over WebSocket | `generativelanguage.googleapis.com` Live API (WebSocket) | `server/routes/live.ts`, `server/routes/live-ws.ts` | `GEMINI_API_KEY` |
| **Gemini TTS** | The app's spoken answers (streamed WAV) | `generativelanguage.googleapis.com/v1beta` `:streamGenerateContent` | `server/routes/say.ts` | `GEMINI_API_KEY` |
| **Gemini image** | "AI photo": repaints the 3D drape as a studio photo; the factory pack cover | `generativelanguage.googleapis.com/v1beta/interactions` (AI photo), `:generateContent` (pack cover) | `server/routes/render.ts`, `server/routes/pack.ts` | `GEMINI_API_KEY` |
| **Gradium** | Speech to text (dictation and spoken commands, with the app's words boosted) and text to speech | `api.gradium.ai/api/speech/asr`, `api.gradium.ai/api/post/speech/tts` | `server/gradium.ts` | `GRADIUM_API_KEY` (optional: Gemini takes over without it) |
| **Tavily** | Live web search for the factory pack: fabric suppliers with their € per metre, garment factories in a country | `api.tavily.com/search` | `server/tavily.ts` | `TAVILY_API_KEY` (optional: the search buttons are hidden without it) |

The Gemini model behind each task, and the variable that overrides it, are listed in the
[README's Models section](../README.md#models).

**Caching.** Every answer is saved as one file per unique request in `cache/` (F13 at the top level; Gemini, voice,
render and Tavily answers in named subfolders or prefixes). A repeated request is answered from disk. With
`CACHE_ONLY=1` the app uses the cache only and needs no network or keys.

## The app's HTTP API (`server/`)

An Express 5 server (`server/index.ts`) mounts every route under `/api`. Requests and responses are JSON unless noted.
Errors come back as `{ error }` with a readable message. With `RATE_LIMIT=<n>` each visitor gets n AI calls per
10 minutes (`server/limit.ts`; Render sets 120).

### Health

| Method and path | Body | Returns |
| --- | --- | --- |
| `GET /api/health` | | `{ ok, commit, keys: { espresso, gemini, astra, tavily }, cacheOnly, live: { espresso, gemini, checkedAt, detail, draws } }` |
| `POST /api/health/check` | | Re-runs the live key check now (the header's "check again"). |

### Sketch: F13 Espresso drawing

| Method and path | Body | Returns |
| --- | --- | --- |
| `POST /api/draw` | `{ brief, view? }`: a brief in any language. Gemini rewrites it as an English drawing request, then F13 draws it. Or `{ request, view? }`: an exact F13 request. Optional `labels`, `language`, `photo`. `view: "back"` draws the back. | `{ svg, png?, cached, ms, request, description?, garment }` (F13's 422 becomes "F13 couldn't draw that…") |
| `POST /api/import` | `{ image: "data:image/…;base64,…", redraw?, view? }` (20 MB limit): a photo, scan or hand drawing | `{ brief, garment, description, confidence, visionMs, visionModel, sketch?: { svg, request, cached, ms } }` |

### Spec: the garment spec that drives the pattern

| Method and path | Body | Returns |
| --- | --- | --- |
| `POST /api/spec` | `{ brief, parts }`: the brief and the sketch's part names | `{ spec, model, ms, attempts, warning? }`, a spec validated with zod (`src/contract.ts`), one retry, then the last good spec with a warning |
| `GET /api/spec/vocab` | | `{ features, garments }`: the feature words and garment rules the spec understands |

### Edits and the co-pilot

| Method and path | Body | Returns |
| --- | --- | --- |
| `POST /api/command` | `{ text, state }`: one sentence and the screen state (selection, recent edits) | `{ calls: [{ name, args }], reply?, model, ms }`: a plan of tool calls (`src/voice/tools.ts`) that `src/agent/runner.ts` runs visibly |
| `POST /api/command/revise` | `{ brief, request?, change, garment?, spec? }` | `{ brief, request, retryRequest, patch, changed, keepColors, want, model, ms }`: rewrites only the phrases and spec fields the change asks for |

### Voice

| Method and path | Body | Returns |
| --- | --- | --- |
| `POST /api/transcribe` | multipart, field `audio` (16 kHz mono WAV, or MP3) | `{ text, model, ms }` (Gradium, or Gemini with two prompts in parallel) |
| `POST /api/transcribe/warm` | | Warms the speech-to-text connection before the user speaks |
| `POST /api/say` | `{ text, language?, voice? }` | `audio/wav` (24 kHz, 16-bit mono), streamed |
| `POST /api/talk` | multipart: `audio`, `state` (JSON), `hasDesign`, `lang`, `voice?` | `application/x-ndjson`, one event per line: `heard`, `route`, `say`, `audio` (base64 PCM chunks), `error`, `end`. A whole hands-free turn in one round trip. |
| `GET /api/live/status` | `?force=1` to retry now | `{ live: true, model, ms }` or `{ live: false, error }` |
| `WS /api/live` | Browser sends 16 kHz PCM (binary) and `{type:"start"}`, `{type:"toolResponse"}`, `{type:"note"}` | Server sends 24 kHz PCM (binary) and `ready`, `heard`, `said`, `interrupted`, `turnComplete`, `toolCall`, `toolCancel`. A proxy to Gemini Live that keeps the key on the server. |

### Factory pack

| Method and path | Body | Returns |
| --- | --- | --- |
| `POST /api/pack/sketch` | `{ request, view: "front"\|"back", language }` | `{ svg, cached, ms }`: a labelled F13 drawing in the factory's language |
| `POST /api/pack/chart` | `{ request }` | `{ svg, cached, ms }`: size chart, sewing flowchart, cost donut, Gantt, factory map (F13) |
| `POST /api/pack/text` | `{ language, strings[], steps[] }` | `{ strings[], steps[], model, cached, ms }`: translated labels and sewing steps |
| `POST /api/pack/notes` | `{ language, spec, hasPattern, … }` | `{ construction[], care[], quality[], … }` |
| `POST /api/pack/cover` | garment description | Cover image, labelled as AI |
| `POST /api/research` | `{ kind: "fabric"\|"factory", garment, fabric?, country? }` | `{ kind, query, answer, results: [{ title, url, site, snippet, price? }], cached, ms, source: "tavily" }` |

### 3D

| Method and path | Body | Returns |
| --- | --- | --- |
| `POST /api/render` | `{ image: PNG data URL of the 3D view, prompt }` (20 MB limit) | `{ png, source, ms, cached, tried }`. Tries Gemini image, then an F13 photo, then a placeholder, and never fails. |

### Client review relay

`server/live.ts` (`npm run live`) relays the phone review page (`docs/ar/`): comments, votes and approved changes. It
holds no key and calls no external service.

## Frameworks and libraries

From `package.json`. Versions are the ones pinned in `package-lock.json`.

**Front end**

| Library | What it does here |
| --- | --- |
| [React 19](https://react.dev) + React DOM | The whole UI (`src/`) |
| [Vite 8](https://vite.dev) + `@vitejs/plugin-react` | Dev server, hot reload and production build (`vite.config.ts`); proxies `/api` to the server in dev |
| [three.js](https://threejs.org) | The 3D studio: avatar, cloth physics drape, scenes (`src/three/`) |
| [Zustand](https://zustand.docs.pmnd.rs) | The shared app store (`src/store.ts`) |
| [DOMPurify](https://github.com/cure53/DOMPurify) | Sanitises every SVG from F13 before it goes into the page |
| [cdt2d](https://github.com/mikolalysenko/cdt2d) | Constrained Delaunay triangulation: turns 2D pattern pieces into cloth meshes |
| Fontsource: Instrument Sans, JetBrains Mono, Michroma | Self-hosted fonts |

**Server**

| Library | What it does here |
| --- | --- |
| [Node.js 22](https://nodejs.org) + [tsx](https://tsx.is) | Runs the TypeScript server directly, no build step for `server/` |
| [Express 5](https://expressjs.com) | HTTP server and routes (`server/index.ts`, `server/routes/`) |
| [Helmet](https://helmetjs.github.io) | Security headers and content security policy |
| [Multer](https://github.com/expressjs/multer) | Multipart audio uploads (`/api/transcribe`, `/api/talk`) |
| [Zod 4](https://zod.dev) | Validates the garment spec and AI answers against `src/contract.ts` |
| [openai](https://github.com/openai/openai-node) SDK | Used only as the client for **Gemini's OpenAI-compatible endpoint** (`server/ai.ts`). No OpenAI model is called. |
| Own WebSocket (`server/routes/live-ws.ts`) | A small RFC 6455 implementation for the Gemini Live proxy, so there is no `ws` dependency |

**Languages:** TypeScript 7 (app, server, pattern engine), Python (`patterns/`: the first shirt pattern generator, kept as
the reference for the TypeScript engine).

## Tools, checks and hosting

| Tool | Use |
| --- | --- |
| TypeScript compiler (`tsc -b`) | Type check, part of `npm run build` |
| `concurrently` | `npm run dev` starts the Vite app and the API server together |
| Own check scripts (tsx/Node) | `check:pattern` (pattern engine), `check:3d` (drape), `check:region`, `check:chain`, `check:demo` (the demo, offline), `check:fidelity`, `check:gradium`; `check:all` runs them all (`scripts/qa/check-all.mjs`) |
| [Playwright](https://playwright.dev) | Browser checks, the control audit, screenshots in `docs/proof/` and the demo video (`scripts/qa/`). Not a project dependency: `npm install --no-save playwright && npx playwright install chromium` |
| [Render](https://render.com) | Hosts the app and API (`render.yaml` blueprint, Frankfurt, health check `/api/health`) |
| [Vercel](https://vercel.com) | Hosts the page on a CDN, forwards `/api` to Render (`vercel.json`) |
| GitHub Pages | Hosts the static phone review page (`docs/ar/`) |
| Aikido | Security scan of the repository; its findings were fixed in PR #4 (`security/aikido-fixes`): 105 issues down to 14, screenshots in `docs/proof/aikido/` |
| Claude Code | AI coding assistant used by the team while building |

## Environment variables

Copy `.env.example` to `.env`. It is ignored by git and must never be committed.

| Variable | Needed | Meaning |
| --- | --- | --- |
| `ESPRESSO_API_KEY` | yes (unless `CACHE_ONLY=1`) | F13 Espresso |
| `GEMINI_API_KEY` | yes (unless `CACHE_ONLY=1`) | Google Gemini |
| `GRADIUM_API_KEY` | no | Gradium voice; without it voice runs on Gemini |
| `TAVILY_API_KEY` | no | Tavily web search; without it the factory pack's search buttons are hidden |
| `ASTRA_API_KEY` | no | Reserved; not called (no public API documentation was available) |
| `GEMINI_AUTH` | no | `bearer` to send the Gemini key as `Authorization: Bearer` instead of `x-goog-api-key` |
| `VOICE_PROVIDER` | no | `gemini` forces the Gemini voice path |
| `AI_MODEL_*`, `SAY_VOICE` | no | Model overrides, see the [README](../README.md#models) |
| `CACHE_ONLY` | no | `1` = demo mode, answers from `cache/` only |
| `PORT`, `HOST`, `SERVE_APP` | no | Server port (8787), bind address, and whether the server also serves the built page |
| `RATE_LIMIT` | no | AI calls per visitor per 10 minutes (off when unset) |
| `ALLOWED_ORIGINS` | no | Extra origins allowed to call `/api` (Render sets the Vercel address) |
