# Motion (Glass)

How f13shion moves. Tokens live in `src/glass/glass.css` (`:root`, so the plan card, floating chat and the pack
tab, which are mounted outside `.gl`, read them too); the rules in `src/glass/motion/motion.css` (app) and
`src/glass/motion/pack.css` (factory pack tab); the few pieces that need JavaScript in `src/glass/motion/`.

## Rules
1. **Motion explains what changed or where something went.** A screen slides in from the side its dot is on; a
   new drawing draws itself; a recoloured part pings once; pattern pieces travel to their new place. If a motion
   does not say something, it is not there.
2. **Nothing bounces for no reason.** One soft overshoot is allowed where something physical lands (the active
   page dot, a comment pin, a done tick). No elastic loops, no wobble.
3. **60 fps: transform and opacity.** Paint-heavy properties (`stroke-dashoffset`, `clip-path`, `d`) only for
   one-shot reveals under 0.8 s on a single element tree, and loops only while something is really working.
   No animation reads layout per frame; the one layout animation is the version chip (a 64 px wide inline item).
4. **Nothing blocks input.** No animation holds a click: screens are interactive the frame they mount, overlays
   are `pointer-events: none`, durations are short (a panel is in place in 0.36 s).
5. **Loading is never a generic spinner.** Every wait shows what is being made, in the brand: a pen tracing the
   garment, the pattern pieces travelling, a plum line under the 3D toolbar that follows the real solver, pages
   of the pack filling in.
6. **Reduced motion is calm, not broken.** With `prefers-reduced-motion: reduce` nothing travels, scales or
   loops: things fade (≤ 160 ms) or appear; loaders show a still state with the same words and the seconds.

## Tokens
| token | value | use |
| --- | --- | --- |
| `--mo-d0` | 80 ms | press feedback |
| `--mo-d1` | 120 ms | hover, colour, focus ring |
| `--mo-d2` | 200 ms | small things in/out: chips, toasts, chat bubbles, tooltips, ticks |
| `--mo-d3` | 320 ms | panels, page transitions, the dot thumb, the ghost cursor |
| `--mo-d4` | 480 ms | big reveals: a drawing arrives, the garment fades in, pieces travel |
| `--mo-ease` | `cubic-bezier(.2,.7,.2,1)` | crisp ease-out for UI |
| `--mo-ease-panel` | `cubic-bezier(.32,.72,0,1)` | soft, spring-like settle for panels and travel |
| `--mo-ease-land` | `cubic-bezier(.34,1.4,.64,1)` | the one allowed overshoot (dot, pin, tick) |
| `--mo-ease-inout` | `cubic-bezier(.65,0,.35,1)` | loops that go and come back (the pen trace) |
| linear | | progress and steady rotation only |
| `--mo-stagger` | 40 ms | between siblings entering (panels, plan steps, chat) |
| `--mo-dist` | 18 px | how far a screen travels; `--mo-rise` 6 px for small things |
| `--mo-loop` | 2.4 s | breathing and shimmer loops (slow on purpose) |

Reduced motion sets `--mo-dist` and `--mo-rise` to 0, shortens `--mo-d3`/`--mo-d4` to 160 ms and stops loops.

## What moves
- **Entrance (every load).** On the light Glass ground a swarm of agent cursors draws the logo: one rides around the
  oval badge while it is drawn (the orb's outline, with its equator and meridians); each of the others takes a letter
  of F13SHION and traces its real outline (taken from the Michroma glyph), its pen line following it in its colour.
  The letters fill with the brand gradient (plum → rose → blue), a shine passes, then the wordmark takes a breath
  (swells 2.5 %) and glides on a slow arc (lift first, long soft landing, 2 s, scale shrinking evenly) into the header
  logo, handing over to it as it lands, while the ground recedes upward behind it. A boot-up sound plays along (Web Audio, no files: a pad
  that opens, a rising pluck per letter, a sparkle with the shine, a warm chord as the site opens); it follows the
  header's speaker (mute) button, and when the browser holds audio until a gesture, the first click plays the chord.
  Letters rise and glow near the pointer; a click, key or wheel enters at once; reduced motion fades the finished
  lockup in and out. Skipped under automation; `?intro` forces it, `?nointro` skips it.
  (`src/glass/motion/Intro.tsx`, `bootSound.ts`, `intro.css`)
- **Screens.** The new screen's panels slide 18 px from the side of the dot you went to (→ from the right,
  ← from the left, from the start page they rise), 320 ms soft, 40 ms apart. No exit animation: the old screen
  goes at once, so nothing waits. The dot pill's white thumb slides to the active dot and stretches on the way.
- **Busy dots.** While F13 draws, redraws or the pack is made, a soft light travels across the pill and lights
  each dot as it passes (instead of three dots blinking).
- **Buttons.** Hover/colour 120 ms; press scales to 0.97 with a darker ink (80 ms); focus ring snaps in from
  4 px to 2 px; CTA arrows nudge 3 px on hover; a busy button ("Opening…", "Rendering…") carries a slow sheen.
- **F13 is drawing.** The asked-for garment's outline is drawn by a pen (draw, hold, lift; 2.8 s) over the faint
  dashed sewing line; a redraw of the same garment retraces the current drawing instead. A mono chip under it
  says what and counts seconds next to the thinking orb. When the SVG arrives its parts draw in one after the
  other (ink stroke, then the fill fades up), 35 ms apart, done in about 1.2 s.
- **A new version.** The old drawing wipes off left to right behind a thin ink line (480 ms) over the new one;
  the parts that changed ping once (a square outline that settles). A recolour pings its part the same way.
- **Pattern rebuild.** Pieces glide to their new place and their outlines morph to the new shape (480 ms soft);
  the seams flash once when they land. Dragging stays direct (no easing under the hand).
- **3D.** A 2 px plum line under the studio toolbar follows the solver: the arrange-and-sew intro (2.1 s) fills
  the first third, then the cloth's own time (up to its 6 s cap); it completes and fades when it settles. The 3D
  canvas fades in instead of popping.
- **Factory pack.** While the pack is written, A4 skeleton sheets shimmer; sheets rise in one after the other as
  they land; each task's dot becomes a tick; drawings still loading shimmer in their frame.
- **Voice.** Listening: a halo that grows with the real mic level and a five-bar wave of the same level;
  thinking: the orb's meridians spin up smoothly (playback rate eased, never a jump); speaking: a slow breath.
  Pressing the orb dips it (0.92) and it swells while held.
- **Co-pilot.** The plan card rises in; steps appear 40 ms apart, the running step's dot breathes, a finished step's
  tick lands; the ghost cursor glides with the soft ease; the spotlight ring contracts onto its target and breathes.
- **Small things.** Chat bubbles rise in; toasts slide in from the right and out again; comment pins drop in; the
  version strip makes room for a new version; the region box settles when you let go and its handles pop in;
  centimetres, piece counts and percentages count to their new value.
- **Skeletons.** Empty or loading panels (photo while rendering, the pattern before the first pieces, the 3D before
  its canvas) show a slow glass shimmer (2.4 s), never a spinner.

## Proof
`docs/proof/motion/`: `before-*.webm` / `after-*.webm` (recorded with `record.mjs`, demo cache with an artificial
delay so the loaders show), `*-reduced.webm`, `contact-sheet.jpg`, `perf.json` (long tasks while animating).
