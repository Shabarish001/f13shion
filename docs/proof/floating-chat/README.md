# Floating chat + comments on the 3D model: proof

Luc (tested on his Mac): "on the 3D screen there's no place to edit. It would be nice to add comments on the 3D model
or talk with it, and it does the edits, with a floating chat window."

## What's new

**Floating chat** (`src/agent/FloatingChat.tsx`, mounted next to `<PlanCard/>` in `src/glass/Glass.tsx`)
- On every screen, portalled to `document.body`. Drag it by its head; `–` folds it to an orb (click to open again).
  Position and open/folded state are kept in `localStorage` (`f13.floatingChat`, guarded with try/catch).
  It starts folded on the start page and the sketch, which have the conversation docked already; open on pattern and 3D.
- Inside: what is running now with seconds ("arranging and sewing… 2 s", "3D settling… 10 s", "rendering the photo…",
  "drawing the design…") from `usePhysics`, `useRenderState` and the store; the co-pilot's plan (the plan card's
  `PlanView`, exported); the conversation (`ChatLog`); a text box (`submitText`: queued while a plan runs, shown as
  "Next: …", never dropped); hold-to-talk (the app's one `usePushToTalk`; SPACE still works).
- While it is open the separate plan card hides, so the plan shows once. Clicks in the chat don't cancel a running plan.

**Comments on the 3D garment** (`src/agent/comments3d.ts`, `src/agent/Comments3D.tsx`)
- Studio toolbar **COMMENT** (or key `C`; Esc leaves). Click the cloth: a raycast gives the piece and the point on it in
  piece cm (the mesh's uv is the piece box). A box opens there: type what should change, Enter.
- It runs as a co-pilot plan (`runPlan`, one undo step, shown in the chat, cancellable like any plan):
  - "make this longer / shorter / tighter / looser / wider (by 3 cm, a little, a lot)" → `set_measurement` on that
    piece's dimension: sleeve → sleeve length, cuff → sleeve / wrist, front/back → back length / chest, collar → neck,
    yoke → back length / shoulder. Local, instant, offline. The studio stays on screen.
  - "put the logo here", "add a bee here" → `place_graphic` at that point (the region subchat's parser and placement,
    `src/region/ops.regionCalls`, kept on the piece, off the seams); "make this navy" → recolor that part.
  - anything else → `comment(part, text, fx, fy)`: the piece maps to the sketch part (`partForPiece`), a numbered pin
    lands on the sketch at the same spot (`versions/store.comment`), and F13 draws the new version (V1 | V2).
- The pin is a numbered billboard riding on the cloth (the nearest vertex of the piece, so it follows the drape, the
  pose and the orbit); it dims when the garment turns it away. Orange while working, green done, red failed.
  Hover: the text, what was done ("✓ sleeve 64 → 66 cm") or why it failed, **Resolve** / **Delete**.
- `src/three/` change (minimal): `Shirt3D.tsx` exports `onPick` (a click goes there first in comment mode) and
  `current3D()`. Runner: `RunOpts.stayOn`, the `comment` tool takes optional `fx`/`fy`.

## Verified (headless Chromium, `CACHE_ONLY=1`)

| | |
|---|---|
| Oxford shirt → 3D → COMMENT → click right sleeve → "make this longer" | plan ✓ `sleeve 64 → 66 cm` in 1.8 s, stays on /studio, pin 1 on the sleeve, hover card (04) |
| "make it size L" then "show me the strain map" typed 150 ms apart in the floating chat during the drape | second queued ("Next: …"), ran after (05) |
| Drag, fold, reload | position and per-screen open state kept |
| `npm run check:demo` (offline) | 30/30, new step 22 "comment on the 3D sleeve": sleeve 66 → 68 cm in 5.8 s, stays on /studio, pin on the cloth (07) |

## Screenshots
07 the demo check step. 01 sketch (chat folded to the orb, the sketch's own chat column) · 02 studio while the 3D loads · 03 the comment box on
the sleeve · 04 pin and hover card · 05 typed while busy, queued · 06 plan in the chat.
