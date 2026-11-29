# f13shion review: the voice assistant as an agent, and the factory pack

Read-only review, 29 Nov 2026. Dev server on :8814 / :5214, live keys (F13 and Gemini ok; Gemini Live **unreachable**:
`/api/live/status` → `{"live":false,"error":"gemini-3.8-live: upgrade answered 404; gemini-3.1-flash-live-preview: upgrade answered 404"}`,
so hands-free used the standard chain `/api/talk`).
Screenshots are in this folder: `agent-*.png` (Part 1), `pack-{shirt,trousers}-{en,tr}-pNN.png` and `-full.png` (Part 2, current code),
`old/pack-shirt-*.png` (the pack **before** commit 8d5ed8f: 48 px thumbnails only).

> Note: commit **8d5ed8f "Factory pack: B's pieces at true scale, the marker and the cutting table"** landed *during* this review.
> The owner's complaint ("technical design with no patterns") was true for the code before it (see `old/pack-shirt-en-p09.png`).
> Part 2 judges the pack at HEAD (screenshots re-taken after the commit).

---

## 1. Verdicts

**Part 1, agent: NOT an agent.** The assistant is a fast *edit router*: one sentence → 0..n calls from 12 store-mutating
tools → toast + spoken confirmation. It has **no navigation, no selection, no 3D/simulation, no versions/comments, no
"look at the screen" tool**. It never calls `go()`, so everything happens wherever the user is looking, usually invisibly
(pattern and 3D change while the user is on the sketch). Worse, when it has no tool the `reply` tool **claims success it
didn't do**: "Here is the pattern view of your oxford shirt." (stays on /sketch), "Selected the sleeve." (selection null),
"Comment added to the collar: too wide." (router API). "go to 3D and simulate" and "run the simulation" become `render`
(a 28 s photoreal image), and the input box is then silently dead for those 28 s.

**Part 2, pack: patterns now present; still not a pack a factory would accept without questions.**
At HEAD the shirt pack has 59 pages (tr), the trousers 42: cutting table with correct per-garment counts, marker drawing,
fabric per size, 1:1 tiled pattern with cut line / sewing line / notches / grain / B's marks, in Turkish. Missing or wrong:
garment points-of-measure with tolerances and grade rules (the "size chart" is a *body* chart), a uniform 1 cm seam allowance
on every edge (no hem / pocket-facing / waistband allowances), no stitch/seam-type spec, interfacing not cut as pieces,
the trousers have no fly/closure/pocket bags in the pattern **while the Gemini sewing order tells the factory to set an 18 cm
fly zip and a button** (BOM has neither), and the trousers' M marker uses 39 % of the fabric (2.29 m) vs 70 % for XS (1.17 m).

---

## 2. Part 1: the assistant as an agent

### 2.1 How it is wired today

| Path | Files | What happens |
|---|---|---|
| Typed (reply box / chips) | `src/glass/Glass.tsx:240-256` → `src/brief/submit.ts:14` `submitText` → `src/voice/router.ts` `routeText` → `POST /api/command` (`server/routes/command.ts`, model `gemini-3.5-flash-lite@low`, OpenAI-style function calling with `TOOL_DEFS`) → `runCalls` → `dispatch` (`router.ts:61-84`) → store | One shot, no loop, no tool results back to the model. ~0.5-0.7 s routing. |
| Push-to-talk / Talk (standard) | `src/assistant/conversation.ts` VAD → `POST /api/talk` (`server/routes/talk.ts`: transcribe → `routeCommand` → early TTS) → same `runCalls` | Same tool set; speech starts before the edit applies. |
| Talk (Gemini Live) | `src/assistant/live.ts` ↔ WS `/api/live` (`server/routes/live-ws.ts`, `live.ts:35-71`) | **Yes, function calling**: `liveTools()` = the same `TOOL_DEFS` minus `reply`, `systemInstruction` with the design state; `toolCall` → `runTools` → `runCalls`, `toolResponse` back with `{ok, design}` or `{status:"started"}`; slow tools later send an `[app]` note. This is the only multi-turn, tool-result-aware loop, and it was unreachable here (404). |
| Narration | `src/assistant/narrator.ts`, `confirm.ts` | Speaks a templated confirmation per log entry ("Factory pack is ready." `confirm.ts:128`, said when the tab *opens*, the pack takes 3-240 s). |

### 2.2 Tools it can call (complete list, `src/voice/tools.ts:21-35`, `TOOL_DEFS` :46-138)

`change_design(change)`, `recolor(part,color,colorName)`, `set_print(part,type)`, `place_graphic(prompt,pieceId)`,
`set_size(size)`, `set_measurement(name,cm)`, `add_piece(type)`, `remove_piece(id)`, `factory_pack(language)`, `render()`,
`undo(steps)`, `new_design(brief)`, `reply(message)`. That's all. Nothing reads UI state, nothing changes screens.

### 2.3 Tested commands (typed in the reply box on /sketch, and via `POST /api/command`)

| Said | Router output | What actually happened | Visible? | Screenshot |
|---|---|---|---|---|
| show me the pattern | `reply("Here is the pattern view…")` | nothing; stays on /sketch | **false claim** | `agent-02-show_me_the_pattern.png` |
| go to 3D and simulate | `render()` | 28 s photoreal render; no route change, no sim; input dead meanwhile (next 6 commands silently dropped, `submit.ts:16`, `Glass.tsx:247`) | toast "render · drawing…" only | `agent-03-…png` |
| make it size L and show me in 3D | `set_size(L)` + `render()` | size L applied to pattern/3D off-screen; stays on /sketch | toast only | `agent-04-…png` |
| select the sleeve | `reply("Selected the sleeve.")` | `selectedPieceId` stays null | **false claim** | `agent-05-…png` |
| add a comment on the collar: too wide | `reply(...)` (API run: "Comment added to the collar" = **false claim**; UI run: "not supported yet") | nothing | no | `agent-06-…png` |
| compare with the previous version | `reply("I can only track the current version…")` | nothing (but `src/versions/store.ts:162 compare(a,b)` exists) | no | `agent-07-…png` |
| explain what's on screen | `reply(` spec summary `)` | describes the *design*, not the screen; doesn't know the route | text only | `agent-08-…png` |
| open the factory pack in Turkish | `factory_pack(tr)` | new tab `/pack?lang=tr` (popup); says "ready" immediately | new tab | `agent-09-…png` |
| go to the 3D studio / run the simulation | nothing / `render()` | no navigation; render again | no | `agent-010/011-…png` |

Root causes: no navigation/selection/sim/version tools in `TOOL_DEFS`; router prompt `server/routes/command.ts:23-38`
says "If nothing fits, use reply" with no instruction to *never claim an action*; `liveSystem` (`server/routes/live.ts:44-54`)
has that rule but Live is down; `dispatch` never calls `go()` (`Glass.tsx:44`); the route is not in `CommandState`
(`tools.ts:140-149`), so the model cannot know what is on screen; `runCalls` awaits slow tools inside `submitText`'s
`briefUi().setTask("routing")`, so a render blocks all input with no feedback; barge-in (`conversation.ts` `stopSpeaking`)
stops the voice but there is no way to cancel a running command.

### 2.4 Capability: today vs target

| Capability | Today | Target |
|---|---|---|
| Navigate screens | ✗ (manual tabs only) | `navigate(screen)` → `go()`, announced and animated |
| Open factory pack | ✓ new tab, no language confirm, "ready" said too early | ✓ + wait for `data-pack-ready`, then say "ready in N s" |
| Select a piece / part | ✗ (claims it did) | `select_piece(id)` / `select_part(part)` → `selectPiece`, `selectPart` (highlights in 2D+3D already work) |
| Change size / measurement | ✓ invisible if not on pattern/3D | ✓ + auto-navigate to where it shows, spotlight size bar |
| Run 3D simulation | ✗ (mapped to render) | `simulate(on)` → `setPhysics`; `set_shading(strain|fabric)` → `useView3D` |
| Photoreal render | ✓ blocks input 28 s | ✓ in background, non-blocking, progress step |
| Compare versions / sizes | ✗ | `compare_versions(a,b)` → `versions/store.compare`; `compare_size(size)` → `useView3D.compare` |
| Comment on a part | ✗ (claims it did) | `comment(part,text)` → `versions/store.comment(part,text,fx,fy)` |
| Explain what's on screen | partial (spec only) | `describe_screen()` returns route, selection, visible panels, last errors |
| Multi-step planning | ✗ single shot (Live: multi-call in one turn only) | plan → visible step list → execute with tool results → re-plan |
| User sees actions | toasts + chat line | step list, screen switch, spotlight ring on the control, ghost cursor, narration |
| Interruptible | voice only (barge-in), actions not | "stop"/Esc/click cancels the plan at the next step; undo of the whole plan |
| Honest failure | reply can lie | `reply` forbidden from asserting actions; every claim comes from a tool result |

### 2.5 Tool spec for the agent (names, args, implementation)

UI tools (new, client-side, instant; all return `{ok, screen, note?}`):

| Tool | Args | Maps to |
|---|---|---|
| `navigate` | `screen: "start"\|"sketch"\|"pattern"\|"studio"` | `go()` `src/glass/Glass.tsx:44` (export it to an `src/agent/ui.ts` bridge) |
| `open_pack` | `language: string, wait?: boolean` | `openPack` `src/pack/snapshot.ts:51`; with `wait`, poll the tab's `data-pack-ready` |
| `select_piece` | `id: pieceId` | `store.selectPiece` `src/pattern/actions.ts` |
| `select_part` | `part: PartName` | `store.selectPart(part, pieceIdsOf(part))` |
| `sketch_view` | `view: "front"\|"back"` | `setSketchUi({view})` `src/sketch/state.ts:47` |
| `simulate` | `on: boolean` | `setPhysics` `src/three/physics.ts:14`; result waits for `usePhysics.status === "settled"` |
| `shading` | `mode: "fabric"\|"strain"` | `useView3D.setState({fitMap})` `src/three/viewOptions.ts:7` |
| `compare_size` | `size: Size\|null` | `useView3D.setState({compare})` |
| `avatar` | `body: "auto"\|"man"\|"woman"` | `useBody.setState({choice})` `src/three/body.ts:9` |
| `comment` | `part: PartName, text: string` | `comment(part,text,fx,fy)` `src/versions/store.ts:95` (fx,fy = part box centre from `versions/boxes.ts`) |
| `compare_versions` | `a: number, b: number` | `compare(a,b)` `src/versions/store.ts:162`; `view(n)`, `restoreVersion(n)` too |
| `set_fabric` | `fabric: string` | existing `submitText("make it in …")` path or a direct spec patch |
| `describe_screen` | – | returns `{route, selection, size, physics, fitMap, versions, lastError, busy}` |
| `say` / `ask` | `message`, `options?: string[]` | narrator + the "Answer buttons" gap (`gaps.ts` `reply-chips`) |

Existing edit tools stay as they are (`recolor`, `set_print`, `change_design`, `place_graphic`, `set_size`,
`set_measurement`, `add_piece`, `remove_piece`, `render`, `undo`, `new_design`). Add `CommandState.screen` and
`selection` so the model knows context. Each tool declares `{shows: Screen, control: selector}` so the runner knows
where to go and what to spotlight.

### 2.6 UX spec: what the user sees ("make it size L and show me in 3D, simulate")

1. **Hear / understand (≤1 s)**: orb turns "thinking"; under the orb bar a *plan card* slides in: "1 Size L · 2 Open 3D studio · 3 Simulate". Spoken: "Size L, then the 3D." (one short sentence, the plan).
2. **Step 1**: if size control isn't on screen, it stays where it is but the step shows ✓ with the diff ("Chest 104 → 110"); if on Pattern, a spotlight ring pulses on `SIZE L` in `SizeBar` (`Glass.tsx:410`) and a ghost cursor glides to it (300 ms), then it presses.
3. **Step 2**: screen transition to /studio (the tab "03 3D studio" gets the ring first, so the user learns where it lives).
4. **Step 3**: ring on "▶ SIMULATE" (`Glass.tsx:497`), press, step shows "running…" until `usePhysics.status` settles; narration "Settled. It's a bit tight across the chest" (from `describe_screen`/fit map).
5. **Interrupt** at any time: Esc, "stop", the plan card's ✕, or any manual click on the app → the runner aborts after the current step, the card shows "stopped at step 2", one "Undo all" button reverts the plan's history group.
6. **Failure**: a step that fails turns red with the reason; the agent says it plainly and offers the next action as a button.
7. **Long jobs** (render, change_design, pack): the step shows a progress bar; input stays open (queue or new plan), never silently dropped.

### 2.7 Files to change

- `src/voice/tools.ts`: add UI tool schemas + defs; add `screen`, `selection` to `CommandState`; split `reply` into `say` (no claims) and `ask`.
- **new** `src/agent/runner.ts`: plan state (zustand: steps, current, status, abort controller), `executePlan(calls)` with `navigate`-before-act per tool's `shows`, spotlight + ghost cursor timing, abort, one history group.
- **new** `src/agent/ui.ts`: bridge to `go`, `selectPiece/selectPart`, `setPhysics`, `useView3D`, `useBody`, `versions/store`, `openPack`, `describeScreen()`.
- **new** `src/agent/Spotlight.tsx` + `PlanCard.tsx` (mounted in `Glass.tsx` next to `OrbBar`); controls get `data-agent="size-L"`, `"simulate"`, `"tab-studio"`… for targeting.
- `src/glass/Glass.tsx`: export `go`/route store; add `data-agent` attributes; Reply box: no silent drop while busy (queue or show "busy" hint).
- `src/voice/router.ts`: `dispatch` handles UI tools; `runCalls` → runner; slow tools not awaited inside `submitText`.
- `server/routes/command.ts:23-38`: system prompt: plan multi-step, use UI tools, never state an action in `reply`; include screen. Consider a two-call loop (plan, then tool results → next calls) for compound requests.
- `server/routes/live.ts:35-54`: same tool set for Live (it already does function calling); fix the 404 model names (`gemini-3.8-live`, `gemini-3.1-flash-live-preview`) or update `LIVE_MODEL`.
- `src/assistant/live.ts` `runTools`: route through the runner so Live's actions are visible too; return real results for UI tools.
- `src/assistant/confirm.ts:128`: "Opening the factory pack…" then "ready" when the tab reports ready.

---

## 3. Part 2: the factory pack

Opened for "Light blue oxford shirt, button-down collar, chest pocket" (en 47 sheets, tr 59) and "High-waisted wide-leg
trousers in camel wool" (en, tr 42). Order: cover · sketches · spec + BOM · cost · size chart · cutting table · marker ·
sewing order · schedule · construction/care/QC · true-scale pattern (legend, test square, page map, tiles).

### 3.1 Present at HEAD (since 8d5ed8f)
- Pattern pieces at **true scale**, tiled 17×23 cm (A4/Letter), cut line + dashed sewing line, notches as snips, labelled grain arrows, B's marks (buttons, buttonholes, pocket placement), translated labels (`pack-shirt-tr-p13.png`).
- **Cutting table** with per-garment counts via `copiesOf` (front L ×1, R ×1, cuffs ×2; total 18) (`pack-shirt-en-p06.png`).
- **Marker** drawing with selvedge, 10 cm ticks, numbered pieces, width/length/usage, fabric per size XS-XL (`pack-shirt-en-p07.png`).
- Size chart (trousers now waist/hip/rise/inseam), sewing order + flowchart, BOM, care/QC, all in Turkish.

### 3.2 Before 8d5ed8f (what the owner saw)
`old/pack-shirt-en-p09.png`: "Pattern pieces" = a table of 48×48 px thumbnails + `.svg` download links (dead on paper),
cut counts doubled (Front left ×2 *and* Front right ×2, cuffs ×4 each: raw `cutInFabric`), no marker drawing, shirt body
chart for every garment. `src/pattern/export.ts` (`exportPieceSvg`, `exportMarkerSvg`, `cuttingTable`) existed but the
pack never imported it.

### 3.3 Still missing / wrong vs a tech pack a factory accepts

| # | Gap | Evidence | Root cause (file:line) | Fix | Size |
|---|---|---|---|---|---|
| P1 | **Sewing order contradicts the pattern and BOM** (trousers: "set 18 cm fly zip", "3 cm waistband with button"; BOM has no zip, button, interfacing; pattern has no fly facing/shield, pocket bags) | `pack-trousers-tr-p08.png`, `pack-trousers-en-p03.png` | B's trousers draft has no closure seam (`docs/handoffs/pack-patterns.md` #1); `sewingSteps` (`src/pack/build.ts` `sewingSteps`) gives 3 steps and `/api/pack/text` lets Gemini "rewrite" them with invented construction | Gemini may only translate steps, not add operations; until B adds fly pieces, BOM gets a "Closure: to confirm" row; spec "Pocket_style: Side-seam" must create pocket-bag pieces or be flagged | M (pack) + M (B) |
| P2 | **No garment measurement spec (POM) with tolerances / grade rules** | size chart = body measurements (chest 104 = body + ease? unclear), no "½ chest 2 cm below armhole", "body length from HPS", no ± tol | `src/pack/build.ts` `MEAS`/`sizeRowsOf` read `input.grading` (body) | Measure the finished pattern per size (B's pieces: chest width at underarm, length CB/HPS, sleeve, cuff, collar length; trousers waist, hip, thigh, knee, hem, inseam, front/back rise), add tolerance column and grade increments | M |
| P3 | **Uniform 1 cm seam allowance everywhere** (hem, pocket top, cuff/collar edges, waistband fold) | every piece `sa1` (`pack-*.log`) | `SEAM_CM` constant `src/pattern/engine/build.ts:263`; `Piece.seamAllowanceCm` is one number | per-edge allowance in the contract (seam 1, hem 2-3, pocket facing 3, felled seams 1.5/0.7), drawn per edge in `patternSheets.ts pieceArt` | L (B + contract) |
| P4 | **Marker is not production-grade**: one garment, single ply; trousers M 2.29 m at 39 % vs XS 1.17 m at 70 % (non-monotone) | `pack-trousers-en-p07.png` | `shelfPack`/`bestPack` `src/pattern/engine/layout.ts:24,143` (skyline, no 180° rotation/flip, no nesting) | allow 180° rotation within grain, try piece orders, nest small pieces, multi-size ratio marker (e.g. S1 M2 L2 XL1), ply count / spreading mode (face-to-face pairs) | M |
| P5 | Interfacing / fusing not cut as pieces | BOM row only, no fusing pieces in cutting table/tiles | `src/pack/build.ts:213-217` computes metres only | emit fusing pieces (collar, stand, cuffs, waistband) with their own table rows and tiles, "fuse before cutting" note | S |
| P6 | No stitch spec: stitch type (301/401/504), SPI, seam types (flat-felled side seam, edgestitch 1/16"), thread colour/ticket | construction notes are prose | no data in `Seam`; notes from Gemini | per-seam `stitch` + `seamType` table (from `Seam.type` + garment defaults), thread ticket in BOM | M |
| P7 | Trims spec incomplete: button size (ligne), material, colour; labels placement (main label CB neck 2 cm below), care label position, hangtag, packing/folding | BOM says "Buttons 18", "Main label 1" | `patternBom` `src/pack/build.ts` | add trims table with size/colour/placement, label placement diagram from B's marks, packing page | S-M |
| P8 | No colourway / material spec (Pantone/TCX, composition, GSM, shrinkage, wash) | spec shows `#9dbdeb` hex only, "Oxford" | spec has no fabric data | fabric card: composition, weight, width, shrinkage test, colour standard | S |
| P9 | Flats sometimes missing (F13 front/back failed live; "picture could not be made") | `pack-trousers-en-p02.png`, shirt en front failed in 1st run | F13 flakiness, `/api/pack/sketch` | fall back to the app's own sketch SVG (`input.sketch.svg`) for front, show retry; add construction callouts on flats | S |
| P10 | Cost/schedule pages partly English in tr (shirt) | "Cost of one garment (M)", "Production schedule" in `pack-shirt-tr` headings | Boris's `/api/pack/text` count-mismatch fallback (handoff note) | chunk like `usePatternWords` (10 strings/request) | S |
| P11 | Voice says "Factory pack is ready" when the tab merely opens (live pack took 116-242 s, two runs hit the 240 s timeout) | `pack-*.log` | `confirm.ts:128`, `snapshot.ts:51-57` | see agent tool `open_pack(wait)` | S |
| P12 | Pack snapshot / design lost on reload (store is memory-only); voice `factory_pack` works only from the live tab | review script: `page.goto('/pattern')` produced the mock shirt pack | `gaps.ts` "projects" | persist design to localStorage/IndexedDB | M |

Compared with a tech pack a factory signs off (cover, flats with callouts, BOM with trims spec, **POM spec with tolerances
and grade rules**, colourways, construction/stitch page, label/packing, pattern + marker + cutting ticket), f13shion now
covers cover, flats, BOM (partly), pattern, marker, cutting table, sewing order, care, cost. The blockers for a real
sample order are P1 (contradictory instructions), P2 (no POM/tolerances), P3 (hem allowances), then P4/P5/P6.

---

## 4. Top fixes, ranked

1. **Stop false claims** (S): `server/routes/command.ts` prompt + `reply` → `say` that may not assert actions; the narrator only confirms from tool results. Removes "Here is the pattern view" / "Selected the sleeve" / "Comment added".
2. **Navigation + UI tools** (M): `navigate`, `select_piece/part`, `simulate`, `shading`, `compare_size`, `comment`, `compare_versions`, `describe_screen`; `CommandState.screen`; auto-navigate before acting. Makes "show me the pattern", "go to 3D and simulate" work.
3. **Visible co-pilot runner** (L): plan card, spotlight ring + ghost cursor on `data-agent` controls, narration per step, abort (Esc/"stop"/✕), one undo group; slow tools non-blocking (fixes the 28 s dead input).
4. **Pack P1 contradictions** (M): Gemini translates steps only; flag missing closure/pockets in BOM; B adds trousers fly + pocket bags.
5. **Pack P2 POM spec with tolerances and grade rules** measured from B's pieces (M).
6. **Per-edge seam/hem allowances** (P3, L, contract change with B).
7. **Marker quality** (P4, M): rotation/nesting, ratio markers, plies; fix the non-monotone trousers usage.
8. **Fix Gemini Live** (S): model names 404; Live already does function calling and would give multi-call turns with tool results.
9. **open_pack waits for ready; "Opening…" narration** (S).
10. Fusing pieces, stitch spec, trims/labels/packing, fabric card, sketch fallback, tr cost/schedule translation (P5-P10, S-M each).
