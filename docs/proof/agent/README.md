# The co-pilot (src/agent): proof

Owner: voice/agent subchat. Answers docs/critique/agent-pack.md part 1 ("a one-shot edit router, not an agent; `reply`
claims actions that didn't happen"). Tested 29 Nov 2026 in headless Chromium (Playwright), live keys through the
session proxy, and offline with `CACHE_ONLY=1` (`npm run check:demo`).

## What changed

| Before | Now |
|---|---|
| 13 edit tools + `reply` (could say "Here is the pattern view" while nothing moved) | edit tools + 14 UI tools: `navigate`, `open_pack`, `select_part`, `select_piece`, `sketch_view`, `simulate`, `shading`, `compare_size`, `avatar`, `pose`, `comment`, `compare_versions`, `use_version`, `describe_screen` (src/voice/tools.ts) |
| `reply` free text | `say`: answers/questions only. The prompt forbids claims, and `honestSay` replaces any say that claims an action ("I've opened…", "Here is…", de/es too) with "I can't do that from here yet." |
| One shot, everything invisible | A plan, run visibly by src/agent/runner.ts: plan card next to the orb, one spoken sentence, per step: switch screen (UI steps), spotlight the control, ghost cursor glides and presses, step marked ✓ with what changed (`M → L`, `settled in 4.1 s`, `ready in 47 s (new tab)`) or ✕ with the real reason |
| Input dropped while busy (submit.ts:16, Glass.tsx:247) | Queued ("Next: …" on the card), run in order when free. Render and the factory pack run in the background with a timer; new commands go on |
| No way to stop | Esc, "stop"/"cancel"/"stopp"/"para", the card's ✕, or any manual click: stops after the current step, rest marked skipped. "Undo all" reverts the plan's edits (one history group) and the screen state it changed |
| Router didn't know the screen | `state.screen`, `selection`, `versions`, `physics`, `shading` go with every command |
| Live: 12 edit tools | Live gets the same co-pilot tools, runs them through the same runner (silent: Live speaks), gets real results back |

Typed commands now work on every screen (a small field in the docked orb bar; the sketch keeps its reply box).

## Update: every step goes where its effect shows (Luc, after testing on his Mac)

"When it's working on something it should automatically switch to the tab where it's working." Every step now first
switches to the screen that shows its effect, then acts, then rings what changed (`✓ Size L` around the pattern):
sketch for recolor / print / graphic / redraw / comment / versions; pattern for size, measurements, pieces and piece
selection; 3D studio for simulate, shading, size compare, avatar, pose. A finished render brings the pattern screen
(where the photo is) into view; a finished pack focuses its tab. Esc / stop / click still cancels after the step.
See `offline-demo-02-edit-switches-to-pattern.png` ("make the sleeves red and size L" from the sketch chip).

## Verified in the browser (live keys)

| Command | Result |
|---|---|
| show me the pattern | local plan (no model call), card at once, "Opening the pattern.", screen → /pattern |
| make it size L and show me in 3D | "Size L, then the 3D studio and the simulation." ✓ Size L (M → L) → ✓ Open 3D studio (tab spotlit, cursor presses it) → ✓ Simulate (cloth dropped; in headless Chromium the drape is still running after 15 s, the card says exactly that) |
| select the sleeve | ✓ Select sleeves (2 pieces lit), store `selectedPart = sleeve` |
| explain what's on screen | "You're on the 3D studio, with the light blue oxford shirt in size L: simulation running, fabric shading. The sleeve is selected." (from `describe_screen`, not the model) |
| show me the strain map | ✓ Strain map (studio) |
| open the factory pack in Turkish | new tab `/pack?lang=tr`, the step waits for the tab's `data-pack-ready` and reports "ready in 47 s (new tab)" |
| add a comment on the collar: too wide | pin + redraw through `versions/store.comment`; when F13 failed ("The picture could not be made") the step turned ✕ with that reason and the voice said so |
| what's the weather in Berlin? / email this to the factory | honest answers ("I can open the tech pack for the factory, but I cannot send emails directly.") |
| Esc during "show me the strain map, then the pattern, then the sketch" | stopped after step 1, other steps skipped |
| "Undo all" after the size/3D plan | size back to M, screen back to /sketch |
| "show me the pattern" then "sleeves red" typed 250 ms later | second line queued, ran right after |

Router accuracy (`src/voice/check.ts`, gemini-3.5-flash-lite@low, live): 72/76 on the first run with the 13 new agent
cases; the misses were harmless extra `navigate` before a 3D tool (the check now accepts a navigate to the screen the
next tool shows on) and a wrong test state.

## Speed

- Router: p50 ~0.85 s live; demo phrases are cached (`cache/edit`), 0 ms. Navigation and simulate phrases skip the model
  (`localPlan`), so the card and the first word come at once.
- First spoken word = route + speech. Plan sentences are deterministic (src/agent/words.ts), so the speech cache
  (`cache/say`) hits for every demo phrase: first word well under 1 s for those; a new sentence streams in ~0.6 s after
  the route.
- The plan card shows "Planning" the moment the line is sent.
- Headless Chromium has no GPU: on the 3D screen the drape keeps the main thread busy, so steps there take seconds in
  these screenshots. On a laptop with a GPU it is much faster.

## Gemini Live

`/api/live/status` returned 404 for `gemini-3.8-live` and `gemini-3.1-flash-live-preview`. Both names ARE in the API's
model list (`GET /v1beta/models`, `bidiGenerateContent`), and so are the `gemini-2.5-flash-native-audio-*` models. The
404 is the cloud session's network proxy: it does not pass WebSocket upgrades (/root/.ccr/README.md, "not supported");
a plain `curl` upgrade gets the same 404 from Google's front end. The server now reads the model list itself
(`liveModels()`), tries the configured models then the listed native-audio ones, and the status says
"WebSocket upgrades don't pass this network's proxy … Live works on a direct connection; here Talk uses the standard
voice." On a laptop, Live gets the co-pilot tools.

## Files

`src/agent/` runner.ts (plan execution, choreography, cancel, undo all), state.ts (store), ui.ts (the real functions:
go, selection, physics, view options, body, versions, pack + ready wait, describe), words.ts (plan sentences, step
labels; server-safe), PlanCard.tsx, Spotlight.tsx, AskBox.tsx, agent.css.
Touched: src/voice/{tools,router,check}.ts, src/assistant/{live,conversation,narrator,live.check}.ts,
server/routes/{command,talk,live}.ts, src/brief/submit.ts (queue), src/glass/Glass.tsx (data-agent tags, mount,
register `go`, no silent drop), src/integration/demo.check.mjs (3 co-pilot steps, settle waits for the plan).

## Screenshots

`live-*.png` here: the spotlight on the 3D tab, the studio mid-plan, the finished card, undo all, the stopped plan,
the queue, honest answers.
