# Handoff: Person A, orchestrator chat

Paste this into a new Claude Code chat on the `Shabarish001/f13shion` repo:

> Act as the orchestrator for Person A. Read `docs/handoffs/person-a-orchestrator.md` and follow it.
> Start with Phase 0, then open the three Phase 1 subchats.

Everything below is for that chat.

---

## 1. Your role

You are the orchestrator for Person A on f13shion. You don't build features yourself. You:

1. Build the small foundation that every subchat needs (Phase 0). It is short and must come first.
2. Open one subchat per part, giving each the brief from section 6 word for word. Use a sub-agent or a
   separate Claude Code session, each on its own git branch or worktree.
3. Review what each subchat delivers against its "done when" list, merge it, and run the whole flow.
4. Guard the shared contract (`src/contract.ts`). Subchats never change it themselves; they ask you.
5. Keep the team plan current, and tell the user (Person A) what is done, what is blocked, and what is next.

Build order:

| Phase | What | Who |
| --- | --- | --- |
| 0 | Foundation: app shell, store, server, pipeline stub | You, before any subchat |
| 1 | **Brief**, **Sketch**, **Design spec**, in parallel | 3 subchats |
| 2 | Integration: brief → sketch → spec, end to end | You |
| 3 | **Edit loop** (voice and text commands) | 1 subchat |
| 4 | **Factory pack** | 1 subchat, last |

## 2. The project in one page

f13shion is a hackathon app for the F13 challenge at the Big Berlin Hack. The judges score creativity (70%) and
solving a real problem (30%), and the experience must benefit from F13's vector graphics.

The user describes a shirt by voice. F13 draws it as an editable sketch. Code turns it into an exact sewing pattern,
the pattern drapes into a 3D shirt, and a factory pack comes out in the factory's language. Any edit, by voice or by
hand, updates sketch, pattern and 3D together.

Three people build it:

- **A (you):** every AI call plus the app. Stages 1 Brief, 2 Sketch, 3 Design spec, 9 Factory pack, and the edit loop.
- **B:** exact 2D pattern and sewing (stages 4 to 6).
- **C:** 3D drape and render (stages 7 and 8).

Where to look:

- **Full plan (read it first):** https://claude.ai/artifact/GY49gpLQ2VHEMY6pZD9H6e. Read the Overview tab and the
  "A · AI, design and app" tab.
- **Mock pack:** `mocks/README.md`. A's row says what you load and what you own.
- **Shared types:** `src/contract.ts`.
- **F13 API tests:** `experiments/espresso/` (24 real requests and their results). It is background only.

## 3. Facts every subchat must know

**F13 Espresso API** (tested on 28 Nov 2026):

- **Call:** `POST https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1/chat/completions` with
  `model: "espresso"`. It is OpenAI-compatible; the last user message is the request.
- **Answer:** one SVG as the message content.
- **Extra fields:**
  - `labels: true` names the parts of a drawing.
  - `language` sets their language (55 codes, such as `pt`, `tr`, `es`).
  - `photo: true` also returns `generated_image.image.b64_json`, a PNG that lines up exactly with the drawing.
- **Parts in drawings:** each part is a `<g id="component-N">` group, with an HTML comment inside naming it in the
  request's language, such as `<!--collar-->` or `<!--cuello-->`. `mocks/sketch_parts.json` shows real examples.
- **Speed:**
  - Charts and flowcharts: about 2 s.
  - Drawings: 10 to 30 s.
  - Timeout: 300 s.
- **Rate limit:** 2 requests per second per key. Above that you get a 429 with a `Retry-After` header.
- **Retries:** `502 generation_failed` and `504 timeout` can be retried. `422 unsupported_request` means the words
  name nothing drawable.
- **Limits:** no memory between requests (to change a drawing, send the whole request again), no image input, no
  streaming.
- **Can't do:** exact measurements or pattern pieces. Asked for a 23.5 × 6.5 cm cuff, it drew a near square.
  Geometry belongs to B.
- **Browser access:** none. F13 must be called from our server, never from the browser.

**Keys:** `ESPRESSO_API_KEY`, `OPENAI_API_KEY`, `ASTRA_API_KEY`. They live only on the server in `.env`, and
`.env` is never committed. In a Claude cloud session the network proxy may inject them; if so, use a placeholder
value in `.env`.

**Stack:**

- Vite + React + TypeScript in the browser, with zustand for the store.
- Node + Express server on port 8787. Vite proxies `/api` to it.

**OpenAI models:** check OpenAI's docs for the current models.

- Transcription: a `gpt-4o-*-transcribe` model.
- Spec and command router: a model that supports structured outputs and function calling.

Don't guess model names from memory.

## 4. Phase 0: the foundation (you, about an hour)

All three subchats plug into these files. Make them, commit them to the integration branch, and only then open
the subchats.

1. **App.** Vite + React + TS at the repo root.
   - Layout: sketch panel left, 2D pattern centre (placeholder for B), 3D right (placeholder for C), command bar
     along the bottom (placeholder for the Brief subchat).
   - Dev pages: `/dev/sketch`, `/dev/spec` and `/dev/brief`, so each subchat can work alone.
2. **Contract.** Finalise `src/contract.ts`. Add to `StoreState`:
   - `brief: string`
   - `busy: { sketch: boolean; spec: boolean; transcribe: boolean }`
   - `error: string | null`
3. **Store (`src/store.ts`, zustand).**
   - All `StoreState` fields, starting from `mocks/spec.json`, `mocks/sketch.svg` plus `mocks/sketch_parts.json`,
     and `mocks/pieces_M.json`.
   - Setters: `setBrief`, `setSketch`, `setSpec`, `setBusy`, `setError`.
   - Stubs for every action in `Commands`. A stub logs a warning and does nothing.
4. **Server (`server/`).**
   - Express on 8787 with `GET /api/health`.
   - Empty route files for the subchats to fill: `server/routes/draw.ts`, `server/routes/spec.ts`,
     `server/routes/transcribe.ts`.
   - `.env.example` listing the three keys.
5. **Pipeline (`src/pipeline.ts`).** The one place where the stages meet:

   ```ts
   export async function runDesign(brief: string) {
     store.setBrief(brief);
     const sketch = await generateSketch(brief);           // Sketch subchat
     store.setSketch(sketch);
     const spec = await generateSpec(brief, sketch.parts); // Spec subchat
     store.setSpec(spec);
   }
   ```

   Until the subchats deliver, `generateSketch` and `generateSpec` are stubs that return the mocks after a 1 s delay.
6. **Scripts.** `npm run dev` starts both the app and the server.
7. **Commit and push.** Each subchat then starts its own branch from this commit, named `a/brief`, `a/sketch` and
   `a/spec`.

## 5. How subchats work

- **Brief first.** Give each subchat its brief from section 6 unchanged, plus sections 2 and 3 of this file.
- **Stay in your folders.** A subchat touches only the files listed under "You own". If it needs anything else, or
  a contract change, it asks you.
- **Keep working alone.** Each subchat keeps its `/dev/...` page working with mocks, so it never waits on another.
- **Finish properly.** Each subchat ends by running its "done when" list, committing, pushing its branch, and
  reporting to you: what works, what doesn't, and any contract change it needs.
- **Merge, then check the whole flow.** You merge in this order: Sketch, Spec, Brief. Then run Phase 2.

## 6. Subchat briefs (paste each one whole)

### 6.1 Subchat: Brief (stage 1)

**Goal.** The user can type or say what shirt they want, and that starts the design.

**You own:**
- `src/brief/` (text box, mic button, push-to-talk)
- `src/app/CommandBar.tsx`
- `server/routes/transcribe.ts`

**Build:**

1. A command bar at the bottom of the app with:
   - a text box;
   - a mic button that records while held, and the space bar doing the same when the text box isn't focused;
   - a send button.
2. Recording: use `MediaRecorder` (webm or opus) and post the audio to `POST /api/transcribe` as multipart form data.
   The server calls OpenAI speech-to-text and returns `{ text }`.
3. Show the transcript in the text box so the user can fix it, then send.
4. Sending calls `runDesign(text)` from `src/pipeline.ts`. Show progress from `store.busy` ("Drawing your
   shirt…", "Reading the design…") and errors from `store.error`.
5. Add three example chips above the box for the demo:
   - "Light blue oxford shirt, button-down collar, chest pocket"
   - "White linen shirt, mandarin collar, short sleeves"
   - "Striped poplin shirt, spread collar, French cuffs"

**Later (Phase 3):** the same bar will also send edit commands. Keep the send handler in one function,
`submitText(text)`, so the edit loop can route through it.

**Done when:**
- [ ] Typing a brief and pressing Enter calls `runDesign` and shows progress.
- [ ] Holding the mic for 5 s of speech fills the text box in under 3 s after release.
- [ ] Errors (no mic permission, transcription failure) show a clear message, and typing still works.
- [ ] `/dev/brief` works on its own with the stub pipeline.

### 6.2 Subchat: Sketch (stage 2)

**Goal.** F13 draws the shirt, and every part of the drawing is clickable and editable.

**You own:**
- `server/f13.ts` (the only F13 client, shared by everyone later)
- `server/routes/draw.ts`
- `src/sketch/`
- `cache/` (folder, saved F13 answers)

**Build:**

1. **`server/f13.ts`**, used for every F13 call in the project:
   - `draw({ request, labels?, language?, photo? })` returns `{ svg, png? }`;
   - a queue that allows at most 2 requests per second;
   - retries on 429 (wait for `Retry-After`), 502 and 504, at most 3 tries;
   - a 300 s timeout;
   - every answer saved in `cache/<sha1 of the full request body>.json`, and served from there on a repeat;
   - `CACHE_ONLY=1` in `.env` serves only from the cache (for the demo).
2. **`POST /api/draw`** wraps it. A 422 from F13 becomes a friendly message: "F13 couldn't draw that. Try naming
   the garment."
3. **`generateSketch(brief, opts?)`** in `src/sketch/generate.ts` returns a `Sketch`, `{ svg, parts }`.
   - Turn the brief into a drawing request: the garment, colour and details, front view, laid flat. Example:
     "a men's light blue oxford button-down shirt with a chest pocket, front view, laid flat".
4. **`indexParts(svg)`.**
   - For each `g[id^="component-"]`, read the comment inside it.
   - Map it to one name with an alias list:
     - collar, cuello → `collar`
     - sleeve, manga → `sleeve`
     - cuff, puño → `cuff`
     - pocket, bolsillo, chest pocket, bolsillo del pecho → `pocket`
     - body, cuerpo, cuerpo de la camisa, shirt interior → `body`
     - placket, pala, button-down tab → `placket`
     - collar stand, puente → `collar`
     - button, botón → ignore
   - When a comment is missing, fall back to position: the top-centre group is the collar, the outer groups are
     sleeves.
   - Test it on `mocks/sketch.svg` and `mocks/sketch_es.svg`. The expected results are in `mocks/sketch_parts.json`.
5. **`<SketchPanel/>`.**
   - Render the SVG inline, after running it through DOMPurify.
   - Hover highlights a part (all its groups).
   - Click opens a small menu: colour picker, print (stripes, check or dots, as an SVG `<pattern>` fill), hide.
   - Recolour and print also write `spec.colors[part]` and `spec.prints[part]` in the store, so B's 2D pattern and
     C's 3D follow.
6. **Loading state.** While drawing, show the previous sketch faded, with a progress label.

**Done when:**
- [ ] "Light blue oxford shirt, button-down collar, chest pocket" returns a sketch in under 30 s, and under 1 s on
  a repeat (cache).
- [ ] `indexParts` gives collar, sleeve, cuff, body and placket on both mock sketches.
- [ ] Clicking the left sleeve and choosing red turns both sleeves red and sets `spec.colors.sleeve`.
- [ ] Three requests sent at once are queued without a 429 reaching the user.
- [ ] `/dev/sketch` works on its own.

### 6.3 Subchat: Design spec (stage 3)

**Goal.** Turn the brief plus the sketch's part names into a valid `Spec`, which B's pattern engine then builds from.

**You own:**
- `server/routes/spec.ts`
- `src/spec/`

**Build:**

1. **`src/spec/schema.ts`:** a zod schema that matches `Spec` in `src/contract.ts` exactly:
   - collar: button-down, spread, cutaway or mandarin;
   - pocket: none, chest or two-flap;
   - cuff: barrel-1, barrel-2, french or none;
   - sleeve: long or short;
   - fit: slim, regular or oversized;
   - `colors` and `prints` per part.

   Export it as JSON Schema too, for OpenAI.
2. **`POST /api/spec`**, with input `{ brief, parts }`:
   - Call OpenAI with structured outputs (strict JSON schema).
   - The system prompt says: you are a menswear technical designer; choose only the allowed values; take colours
     as hex; when the brief and the parts disagree, the parts win (for example, no pocket in `parts` means
     `pocket: "none"`).
   - Validate with zod, retry once on failure, then return the last good spec with a warning.
3. **`generateSpec(brief, parts)`** in `src/spec/generate.ts` calls the route.
4. **Defaults** for anything the brief doesn't say: regular fit, barrel-2 cuff, long sleeve, oxford, white
   `#f5f5f2`.
5. **`/dev/spec`:** a brief box plus a parts picker (checkboxes), showing the resulting JSON. Also show a diff
   against `mocks/spec.json`, to make testing quick.

**Done when:**
- [ ] The three brief chips from the Brief subchat give the specs you'd expect: mandarin with short sleeves for the
  linen shirt, spread collar with french cuffs for the striped one.
- [ ] A brief that asks for a pocket, with no pocket in `parts`, gives `pocket: "none"`.
- [ ] Invalid model output never reaches the store.
- [ ] It answers in under 3 s.
- [ ] `/dev/spec` works on its own.

### 6.4 Subchat: Edit loop (Phase 3, open after Phase 2 works)

**Goal.** Every edit can be spoken or typed: "make the collar mandarin", "size L", "sleeves red", "put a bee on
the chest", "make it real".

**You own:**
- `server/routes/command.ts`
- `src/voice/router.ts`
- the real versions of A's actions in `src/store.ts`: `change_design`, `recolor`, `place_graphic`

**Build:**

1. **`POST /api/command`**, with input `{ text, state }`:
   - `state` is a short summary: size, parts, piece ids, current spec.
   - Use OpenAI function calling, with one tool per entry in `Commands` (`src/contract.ts`).
   - It returns `{ name, args }`, or `{ reply }` when nothing fits.
2. **`dispatch(name, args)`** calls the store action. Show a toast with the transcript and the chosen command, for
   example "set_measurement · neck 41 cm".
3. **`submitText` routing.** Text from the command bar goes to `runDesign` when no design exists yet, and to
   `/api/command` after that.
4. **Your own actions:**
   - `change_design(text)`: resend the full brief plus the change to F13 (no memory), then the spec.
   - `recolor`: set `spec.colors`.
   - `place_graphic(prompt, pieceId)`: F13 draws the motif, then `store.addGraphic(pieceId, svg)` hands it to B.
5. Commands that belong to B or C (`set_size`, `set_measurement`, `add_piece`, `remove_piece`, `render`) only call
   their store actions. Until those land, they stay stubs.

**Done when:**
- [ ] 10 spoken commands work end to end.
- [ ] Each command also works typed, and from `mocks/commands.tsx` buttons.

### 6.5 Subchat: Factory pack (Phase 4, last)

**Goal.** One printable page that a factory can work from, in their language.

**You own:**
- `src/pack/`
- the `factory_pack` action

**Build:** `factory_pack(language)` opens `/pack`, made of:

1. the sketch redrawn with `labels: true, language`;
2. a size chart from `store.grading`, as an F13 chart request;
3. the sewing-order flowchart from the seams' `order` (see `mocks/pieces_M.json`);
4. fabric metres and usage from `store.layout`;
5. links to B's true-scale piece SVGs;
6. C's `renderImage` as the cover.

Run the F13 calls through `server/f13.ts`.

**Done when:**
- [ ] The pack renders in Portuguese (`pt`) and Turkish (`tr`).
- [ ] The pack renders from cache in under 2 s.

## 7. Phase 2: integration (you)

1. Merge Sketch, then Spec, then Brief.
2. On a clean checkout, run `npm run dev`.
3. Type the first chip. The sketch should appear, then the spec, without touching a dev page.
4. Turn `CACHE_ONLY=1` on and run it again. It should finish in under 2 s.
5. Tell B and C that the real `spec` and `sketch` are on the integration branch, then open the Edit loop subchat.

## 8. Rules

- Never commit `.env` or a key.
- The contract changes only through you. Each change goes into `src/contract.ts`, then the "System overview and
  the shared data contract" section of the plan doc, then a message to B and C.
- Show a loading state for anything that calls F13. Drawings can take 30 s.
- Before the demo, run every request in the demo script once, so `cache/` holds them all. Then commit `cache/`.
- Report to the user in short lines: done, blocked (and on what), next.
