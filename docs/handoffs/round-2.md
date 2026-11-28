# Round 2: any garment, any input, Gemini, best-in-class

Person A asked for the best possible version of A's stages: not only shirts but every garment, every common
input a designer uses, and polished enough that it "just works super good". This file is the shared brief for
every A subchat in round 2. Read it with `person-a-orchestrator.md` sections 2, 3 and 5 (still valid unless
this file says otherwise).

## How the loop works

**Team rule (from 28 Nov, 15:30): `main` is the one integration branch.** `claude/pensive-brahmagupta-v319ct`
is retired. Work on a short-lived local branch, keep it current with `git pull --rebase origin main`, and before
every push run `npm run build`; it must pass. Never force-push `main`. Don't delete the old branches yet.

1. Start from `main`: `git fetch origin main && git rebase origin/main` (or merge it in, if your branch has
   merge commits you need to keep).
2. Build your round-2 list. Push your branch (`a/<name>`) and report to the orchestrator with `send_message`
   to `session_01QQjXZiU7Yj8PZ84U7vPgbp`: commit, each "done when" with pass or fail and evidence (timings,
   real outputs), what is weak, any contract change you need.
3. The orchestrator reviews, runs it, merges it into `main` as soon as it works, and sends a critique. Fix it, push, report again. Repeat until the
   orchestrator says **approved**. Expect two or three rounds; it is normal, not a failure.
4. Never wait on another subchat: keep your `/dev/...` page working with mocks and stubs.

## What changed since Phase 1

- **AI provider: Google Gemini, not OpenAI.** Use `server/ai.ts` (`ai()`, `MODELS`, `FAST`, `geminiFetch`).
  `ai().chat.completions.create(params, { timeout })` takes and returns OpenAI shapes, but since 28 Nov 15:40 it
  calls Google's **native** API with the `x-goog-api-key` header (the only Gemini auth the cloud proxy injects now;
  the OpenAI-compatible endpoint no longer works here). Never create your own Gemini client.
  - Works (tested natively): chat, strict `json_schema` output, tool calling (several calls per answer), image input
    (`image_url` data URLs), audio input (`input_audio`, wav or mp3), **speech out** (gemini-2.5-flash-preview-tts,
    24 kHz PCM) and **image out** (gemini-3.1-flash-image, JPEG) via `geminiFetch("<model>:generateContent", body)`.
    Live API: not tested yet.
  - `reasoning_effort` maps to each model's accepted thinking setting automatically (some models reject "none" or
    "minimal"; the client falls back and remembers). Not supported: streaming.
  - Keys: the proxy injects the Gemini key; set `GEMINI_API_KEY=proxy-injected` in your local `.env`.
    Start the server with `npm run dev` (it already sets `NODE_USE_ENV_PROXY=1`).
  - Models: `MODELS.fast` gemini-3.1-flash-lite (~1 s), `MODELS.smart` gemini-3.8-flash (~1.6 s),
    `MODELS.audio`, `MODELS.vision`, `MODELS.best` gemini-4-neon (Google's strongest, 3.5-6 s even with
    `reasoning_effort: "none"`: too slow for the live loop, right for import, factory pack text and checks).
    Measure before you pick; `gemini-2.5-*` is retired.
  - **Model rule from Person A: use the best model for each task, whatever it costs, as long as it is fast
    enough for that moment.** Cost is not a factor; quality and speed are. Pick per task by measuring:
    - in the live loop (voice → transcript, command → action, brief → spec) the answer must feel instant,
      so take the best model that meets that stage's time target;
    - where the user is already waiting on F13 (10-30 s) or the step runs once (import, factory pack text,
      accuracy checks), take the strongest model available (Pro-class, more reasoning) if it is better.
    - Every model name stays switchable by env var (see `server/ai.ts`), so it can go up or down without code.
    Report which model you chose for each call, its quality and its time, and the runner-up.
  - Keys: the proxy injects the Gemini key; set `GEMINI_API_KEY=proxy-injected` in your local `.env`.
    Start the server with `npm run dev` (it already sets `NODE_USE_ENV_PROXY=1`).
  - Remove OpenAI usage from your files. `OPENAI_API_KEY` goes away.
- **Contract v2** (`src/contract.ts`): `Garment` (shirt, blouse, t-shirt, dress, skirt, trousers, shorts, jacket,
  coat, hoodie, jumpsuit), more `PartName`s (bodice, skirt, waistband, leg, hood, lapel, strap, belt, yoke, hem,
  lining), `Spec.features` (garment-specific facts, e.g. neckline, length, silhouette, closure), `"none"` for
  collar and sleeve, `"three-quarter"` sleeve, `Sketch.source` and `Sketch.request`, `Commands.undo`.
  `PATTERN_GARMENTS` = shirts only: B's pattern and C's 3D support shirts; every other garment gets sketch,
  spec, edits and factory pack.
- **Store** (`src/store.ts`): `addGraphic(pieceId, svg, place?)` exists (simple default; B owns the real one).
- **Pipeline** (`src/pipeline.ts`): `runImport(file)` next to `runDesign(brief)`.
- **New files with stubs:** `server/routes/import.ts` + `src/sketch/import.ts` (Sketch), `server/routes/command.ts`
  + `src/voice/router.ts` + `src/voice/DevPage.tsx` at `/dev/edit` (Edit loop), `server/routes/pack.ts` +
  `src/pack/PackPage.tsx` at `/pack` (Factory pack).

## The quality bar (every subchat)

- **Any garment.** Test with at least: shirt, dress, trousers, jacket, skirt, t-shirt, hoodie.
- **Any language.** Briefs and commands in English, German and Spanish work as well as English alone.
- **Fast and honest.** Every wait over 300 ms shows progress; every failure shows a clear, human message and
  leaves the app usable. No mocked or made-up results presented as real.
- **No regressions.** The three shirt chips still work. `npx tsc -p tsconfig.json` passes. No console errors.
- **Proven.** Keep a runnable check script for your stage (like `src/spec/check.ts`) and report real numbers.
- **Polished.** Keyboard works, focus is visible, nothing jumps around while loading, it looks good at 1280 px
  and on a phone.
- **Stay in your files.** Contract or store changes go through the orchestrator.

## Round-2 lists

### Brief (owns `src/brief/`, `src/app/CommandBar.tsx`, `server/routes/transcribe.ts`)
1. Transcription on Gemini (`MODELS.audio`, audio input). Keep the shirt/fashion vocabulary hint, and keep it under
   1.5 s after release for 5 s of speech. Any spoken language; the transcript stays in that language.
2. **Import:** an upload button, drag-and-drop anywhere on the app, and paste (Ctrl/Cmd+V) of an image or SVG.
   They call `runImport(file)`. Accept PNG, JPEG, WEBP, HEIC if the browser decodes it, SVG; reject others clearly.
3. Example chips that show range: shirt, dress, trousers, jacket, plus one German brief.
4. **Routing:** in `submitText`, once a design exists (`store().brief` is set), call `routeText(text)` from
   `src/voice/router.ts`; on `"new-design"` call `runDesign(text)`. Before a design exists, always `runDesign`.
5. Progress for import ("Reading your sketch…"), and the busy states from round 1.

### Sketch (owns `server/f13.ts`, `server/routes/draw.ts`, `server/routes/import.ts`, `src/sketch/`, `cache/`)
1. **Any garment:** `briefToRequest` builds a good F13 request for every `Garment` (keep the brief's own garment;
   don't append "shirt"). Set `Sketch.request` and `Sketch.source = "f13"`.
2. `indexParts` knows the v2 parts in English, Spanish and German, with position fallbacks per garment.
3. **Import:** an SVG file is sanitised and indexed as-is (`source: "import"`). An image goes to `POST /api/import`:
   Gemini vision (`MODELS.vision`) describes the garment as a brief, then F13 redraws it as a clean vector.
   Return `{ sketch, brief }`. Show the user's original image small next to the redraw.
4. **Back view:** a front/back toggle (F13 request with "back view"), cached like the front.
5. Panel extras: download SVG, zoom to fit, click a part keyboard-accessibly.
6. Cache the demo briefs for every new chip (ask Brief for its chip list, or use the list below).

### Design spec (owns `server/routes/spec.ts`, `src/spec/`)
1. Gemini (`MODELS.fast`; measure `MODELS.smart` too). Under 2 s.
2. **Any garment:** detect `garment`; fill `features` from a controlled vocabulary per garment (neckline, length,
   silhouette, closure, waist, rise, leg, lapel, hood...). Shirt-only fields get sensible values for other
   garments (`collar: "none"` when there is no collar, `cuff: "none"`, and so on). Parts win, as before, for every part.
3. An accuracy suite of at least 20 briefs: every garment, prints, multilingual (de, es), contradictions with parts,
   vague briefs. Report the pass rate.
4. `describeSpec(spec, language?)`: a one-line human summary for the UI and the edit loop.
5. Remove the orchestrator's v2 patch comments in `schema.ts` once you own the real logic.

### Edit loop (new; owns `server/routes/command.ts`, `src/voice/`, and A's actions in `src/store.ts`:
`change_design`, `recolor`, `place_graphic`, `undo`). Brief: `person-a-orchestrator.md` 6.4, plus:
1. Gemini tool calling (`MODELS.fast`), one tool per `Commands` entry, **several calls per sentence**
   ("make it navy and size L").
2. `routeText(text)` in `src/voice/router.ts` (see Brief item 4): `"new-design"` when the text describes a new
   garment rather than an edit.
3. `change_design` resends the full `Sketch.request` plus the change to F13, then the spec. `recolor` reuses
   `src/sketch/actions.ts`. `place_graphic`: F13 draws the motif, `store().addGraphic(pieceId, svg)`.
4. `undo` with a history of sketch + spec (at least 20 steps). "Undo that" by voice works.
5. A toast per command (transcript + chosen command). Non-F13 commands apply in under 1.5 s from text.
6. `/dev/edit` with the command buttons from `mocks/commands.tsx` and a text box. 10 spoken and typed
   commands work end to end, in English and German.

### Factory pack (new; owns `src/pack/`, `server/routes/pack.ts`, and the `factory_pack` action in
`src/store.ts`). Brief: `person-a-orchestrator.md` 6.5, plus:
1. `/pack` is a printable tech pack (A4 print CSS; `window.print()` gives a clean PDF), in the factory's language
   (any of F13's 55; test `pt`, `tr`, `zh`, `es`).
2. Sections: cover (C's `renderImage`, else the sketch); labelled sketch front and back (F13 `labels: true, language`);
   spec table; bill of materials (fabric metres, buttons, interfacing, thread, labels) from spec + layout;
   size chart (F13 chart from `store.grading`); sewing-order flowchart (F13, from the seams' `order`);
   construction and care notes (Gemini, in the factory's language); links to B's piece SVGs.
3. Garments not in `PATTERN_GARMENTS` get a pack without pattern sections, clearly marked.
4. All F13 calls through `server/f13.ts` `draw()` (Sketch owns it; don't edit it, ask if you need more).
5. From cache it renders in under 2 s.

## Demo chips (shared list)

- Light blue oxford shirt, button-down collar, chest pocket
- White linen shirt, mandarin collar, short sleeves
- Striped poplin shirt, spread collar, French cuffs
- Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves
- High-waisted wide-leg trousers in camel wool
- Black double-breasted wool coat with peak lapels
- Grauer Hoodie mit Kängurutasche und Kordelzug
