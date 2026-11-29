# Glass UI loop

A design-review loop on the Glass UI (`src/glass/`) against the designed screens (`docs/design/flow/Ac*.dc.html`).
Each round: run the demo steps in demo mode (`CACHE_ONLY=1 npm run dev`) with Playwright at 1440×900, 1280×800 and
390×844 (phone), screenshot every state (start, busy, design, edits, comment, compare, pattern with a piece,
studio, error, factory pack, Missing panel, keys pill), critique against the design, fix the top issues, compare.
Screenshots: `docs/proof/ui-loop/` (`rN-before-*` / `rN-after-*`; `design-*` are the Ac screens rendered with the
Glass tokens, images missing because they only resolve on the canvas). `npm run check:demo` must pass offline after
every round that touches the flow.

Reused panels (Sketch's bar, B's pattern editor, C's 3D controls, the chat log, the edit toasts) are restyled from
`glass.css` only (`.gl …` overrides and the shared tokens `--accent`, `--stitch`, `--r-control`…); their files are
not edited.

## Round 1 (29 Nov)

**Seen**
- The floating orb bar covered work on every screen: the sketch's parts row, the pattern's piece actions
  ("Download at 1:1", "Join two edges"), the 2D window in the studio.
- Header overflowed at 1440 once a design existed: "Projects" and "Classic" were pushed off screen; the keys pill
  alone took 250 px ("F13 no key · Gemini ok · demo cache"); tabs were not centred as in the design.
- The reused panels still wore the old theme: B's dark green cutting mat, a green "Make pattern" button, rounded
  controls with a green dashed underline; Sketch's Front/Back/Fit with the green underline; green slider knob;
  C's green "Make it real" button and rounded selects. Toasts rounded and over the orb bar.
- B's bar repeated the size (a second size select next to ours).
- Chat: every line had a YOU/SAID/DID label in a box; tool calls read like logs.
- Sketch footer: a two-line, uppercase, 30-word hint.
- Phone: header text overlapped (logo over tabs), the factory language select was hidden, so the pack could not
  be opened in another language.

**Changed**
- Orb bar docks into the footer of the main panel on Sketch, Pattern and Studio (left of "Continue to pattern",
  right of the pattern stats, in the 2D window); it floats only on the start page, where nothing is under it.
- Header: tabs centred between the left and right groups; Undo and Voice as icon buttons (with labels); language
  select joined to "Factory pack"; keys pill says one or two words (Live / Demo cache / F13 key rejected / No F13
  key…) with the per-key detail in the tooltip; "Classic" moved into the Missing panel; the design name hides
  below 1500 px instead of being cut to "Light".
- Glass tokens for the reused panels (`--accent` = ink, `--stitch: none`, square corners), the pattern mat is
  the Glass light grid with white seam allowance and a black selected piece, the size select in B's bar is hidden
  (ours drives it), Sketch's bar and parts row are joined mono buttons, the sketch stage has the design's grid.
- Chat: you = black bubble right, assistant = plain text, tool calls = small mono line with a square marker.
- One short hint in the sketch toolbar ("Click a part to comment" / "…to recolour it"), footer hint removed.
- Toasts: square, under the toolbar on the right, at most two (one on a phone).
- Phone: header in two rows (logo + scrollable actions, then the three tabs), rails hidden, start page padding 16 px.
- Studio at 1280: size buttons no longer wrap; the 3D footer stays on one line.
- `docs/demo-script.md`: the pill's new words.

**Before/after**: `r1-before-{start,sketch,pattern,studio}.jpg`, `r1-after-{start,sketch,pattern,studio,phone}.jpg`.
`npm run check:demo` offline: 19/19.

**Next**: C's 3D overlay controls (a column of buttons over the figure, a second "Make it real" next to our Render,
a physics checkbox next to Simulate); two toolbars on the pattern screen; the studio's Client review sitting
above the property tabs; empty and busy states; keyboard and focus pass.

## Round 2 (29 Nov)

**Seen**: C's 3D overlay repeated our toolbar (a second "Make it real" next to Render, a physics checkbox next to
Simulate, a body select next to Avatar, "Fit map" next to Strain) in a column over the figure; the pattern screen
had two toolbars (ours + B's) and B's undo/redo wrapped at 1280; the studio's Client review sat above the property
tabs; with no design the sketch screen showed a sample shirt with no explanation.

**Changed**: the duplicates are hidden in Glass (CSS only), C's remaining tools (compare size, pose, runway,
graphics) are one row at the top of the 3D window, "View on your phone" top right; the size bar sits inside B's bar
row (one toolbar), B's duplicated stats are hidden (the footer has them); Client review moved to the bottom of the
properties; a "No design yet" card with the three examples in the chat; studio size buttons and the 3D footer stay
on one line at 1280. Keyboard: tab order checked on the start page (header, brief, mic, import, cards, orb), every
stop has a visible ring.

**Before/after**: `r2-before-{studio,pattern}.jpg`, `r2-after-{studio,pattern,empty-sketch}.jpg`. check:demo 19/19.

## Round 3: brand pass (29 Nov, Luc's notes)

Luc: "The top is super crowded. We don't need the Portuguese, only English. More modern, spacey, with depth; like
the squares; a brand. Add the Waves shader behind."

**Changed**
- `src/glass/Shader.tsx` + `waves.frag`: the "Waves" flow shader (21st.dev Shader Builder, fragment shader verbatim)
  on a plain WebGL1 fullscreen triangle behind every screen; colours #1A1423 #B75D69 #EACDC2 #FFF5EB in OKLab and the
  uniforms exactly as specified (hue 130° turns the rose palette into cobalt blue over deep green: that is the spec
  as given), cursor off, DPR capped at 2, paused while the tab is hidden, one still frame with reduced motion, 30 fps
  (the waves are slow; it looks the same as 60), and a light mode on software WebGL (half size, 8 fps) so machines
  without a GPU (and the headless checks) stay fast. A CSS gradient of the same look shows if WebGL is off.
- Header: five things on the right (Undo, Voice, Factory pack, status, Missing). The language select is gone: the
  UI is English; Factory pack opens in English and the factory's language is picked on the pack page (it already had
  a picker). "Projects" lives only in the Missing panel.
- Floating squares with depth: header and every panel float 12 px apart over the shader, white glass edge, soft
  long shadow; ink is the brand plum #1A1423; canvases inside panels stay calm (warm white grid).
- `src/integration/demo.check.mjs` step 6 and `docs/demo-script.md` step 11: pick Turkish on the pack page.

**After**: `r3-after-{start,sketch,compare,pattern,studio,studio-1280,phone}.jpg` (headless screenshots use the
software light mode, so the shader looks softer and grainier than on a GPU). check:demo offline 19/19 (one earlier
run missed step 14 by a timing race under the software shader at full rate; fixed by the light mode).

## Round 4: the reviewer's critique (docs/critique/sketch-ui.md, 3d.md), orchestrator's order

**Changed**
- No fake shirt: the store starts with no drawing (`src/store.ts`); the sketch panel shows "No drawing yet" with the
  three examples; Continue to pattern is disabled until F13 has drawn. A failed first drawing restores the previous
  brief (`src/pipeline.ts`, `useLastFail`) and shows "F13 couldn't draw this" with **Try again**.
- Header: the design's short name ("Light blue oxford · V2 · L") with an ellipsis at every width, no empty cell;
  Missing, Projects and Classic moved into one "⋯" menu; the pack opens in English.
- One error surface: a dark toast bottom right that goes after 7 s and on the next screen; no banner over the
  toolbar (when an edit's own toast already shows the failure, only that one shows).
- Debug text (tool lines, ms timings, toast details) only with `?dev`; dashed "not built" controls only with `?dev`
  (the menu still lists them).
- Keys pill: `server/liveCheck.ts` records every real `/api/draw` and `/api/import` result; after 2 failures in a
  row the pill turns amber "F13 failing" (tooltip: the last code), and it re-reads health after each drawing.
- Sketch: one toolbar row (Sketch's Front/Back/Fit/SVG bar lifted into the Glass toolbar by CSS), Select is the
  default tool, three TRY chips that fit the garment (the next ones appear as you use them; only the demo-cached
  chips, so they work offline), no "Answer buttons" chip.
- Pattern: identical colours merged ("Body, collar, cuff… · light blue"; "All parts" when one colour), one seam
  count (B's count hidden, the footer's stays), B's bar and our size bar in one row at 1280, info panel no longer
  clipped.
- Studio: fabric chips set `spec.fabric` directly (one undo step, re-drapes without the AI, works in demo mode);
  WIRE/AXES/SEGMENT/SIM readout/Trims/Stitch hidden; real solver status (SETTLING… / SETTLED / NO PHYSICS) and its
  info line in the footer; C's extra controls under **MORE**; Client review is a tab; weight in g/m², stretch and
  drape in words; "Render" is "AI photo"; ThreeDPanel's failure text names the garment.
- Autosave (`src/glass/autosave.ts`): the design (brief, drawing, spec) is kept in this browser; a refresh on a
  work screen brings it back, the start page offers "Continue". (Restoring it automatically on the start page made
  the next design undoable, which changed the edit commands' cache keys: the offline demo then missed step 14.)

**After**: `r4-after-{sketch,pattern,pattern-1280,studio,menu,error,empty-sketch}.jpg`. check:demo offline 19/19.

## Round 5: page dots instead of tabs (Luc via A)

**Changed**: the "01 Sketch · 02 Design & pattern · 03 3D studio" tabs are gone from the top bar (the steps are
internal). The screens are three page dots in a dark frosted pill at the bottom centre, like the iOS home screen:
the current dot white and larger, no labels (tooltip and an accessible name per dot), ‹ › arrows at the ends. ← →
also move between screens (unless the pattern editor used the key to nudge a point, or focus is in a field, a
drawing or the 3D), and so does a horizontal trackpad or touch swipe outside drawings. While a drawing, redraw or
factory pack runs the dots pulse in sequence (static with reduced motion). The panels end 62 px above the bottom
so the pill sits on the shader between nothing: no collision with the docked orb bars; toasts moved above the
footers. The pill is hidden on the start page. Top bar: logo, design name, Undo, Voice, Factory pack, status, ⋯.
No language picker remains (UI English; the factory language is chosen on the pack).
`demo.check.mjs` and `docs/demo-script.md` go to Pattern and Studio with the dots.

**Cache note**: step 14 ("make it maxi length" on the dress) missed offline because the dress now uses the women's
size chart (f71ecb6): the command's cache key includes the measurements. Re-warmed that one command with live
Gemini (`cache/edit/route-52d16cc…json`); the other chips on women's-chart garments need a `DEMO_ONLINE=1` warm.

**Before/after**: `r5-before-{sketch,pattern}.jpg`, `r5-after-{sketch,pattern,studio,phone}.jpg`. check:demo 19/19.

## Round 6: English chips, calm ground without a GPU

- TRY chips are English only: "make the collar black" replaces "Mach den Kragen schwarz" in Glass (the German entry
  stays in DesignPanel for /classic). Warmed for the demo sequence and for a fresh Oxford shirt; demo step 3 and
  `docs/demo-script.md` use it.
- Software WebGL (SwiftShader, llvmpipe: CI, headless, remote desktops) no longer runs the shader: the canvas hides
  and a calm static gradient of the same blues shows. GPUs get the Waves shader as before.
- Seen, next: offline (stage without Wi-Fi) the Google Fonts don't load, so Michroma / Instrument Sans / JetBrains
  Mono fall back to system fonts (`r6-after-english-chip-calm-ground.jpg` is from the offline check). Self-host them.

check:demo offline 19/19.

## Round 7: fonts without Wi-Fi

Michroma, Instrument Sans (variable) and JetBrains Mono are self-hosted with Fontsource (`@fontsource/*`, imported
in `Glass.tsx`); the Google Fonts `@import` is gone from `glass.css`. The offline check (browser limited to localhost)
now renders the brand type: `r7-after-offline-fonts.jpg`. check:demo offline 19/19.

## Round 8: motion (Luc: "UI animations… really nice loading animations, on brand, for every part")

A motion system first (`docs/design/motion.md`: tokens 80/120/200/320/480 ms, a crisp ease-out, a soft settle, one
allowed overshoot, in-out for loops; rules: motion says what changed or where it went, transform/opacity, nothing
blocks input, reduced motion fades instead), then every part: `src/glass/motion/` (`motion.css`, `pack.css`,
`motion.tsx`), tokens on `:root` in `glass.css`, markup touched only where a hook or a class was needed (Glass.tsx,
the sketch ghost's pen path, the shader's no-GPU flag).

- Screens slide 18 px from the side of the dot you went to (from the start page they rise), panels 40 ms apart; the
  dot pill's thumb slides and stretches; while busy a light travels across the pill.
- F13 drawing: a pen draws the asked-for garment (draw, hold, lift) on the cream grid (the first-drawing stage used to
  collapse to a 1 px column, seen as a stray vertical line), a redraw retraces the current drawing; a mono chip with the
  thinking orb says "DRAWING YOUR DRESS · 12 S". The SVG arrives part by part (ink, then fill). A new version (redraw,
  undo, restore) wipes the old drawing off behind an ink line; the parts that changed ping once; a recolour pings its
  part; the compare view's outline settles onto V2.
- Pattern rebuild: pieces travel, outlines and their textures morph, the auto-fit view glides, grain/notches/labels step
  aside in flight, seams flash in ink as the pieces land; the user's own drags stay direct.
- 3D: a plum line under the toolbar follows the arrange intro and the cloth's own time to settled; the canvas fades in.
- Pack tab: A4 skeleton sheets shimmer while it is written, sheets rise in, task dots become ticks, drawings shimmer
  in their frames.
- Voice: halo + five-bar wave from the real mic level, the orb's spin eases between states (playback rate), press dips.
- Co-pilot: card rises, steps appear 40 ms apart (hollow square → turning square → landing tick), spotlight contracts
  and breathes, ghost cursor glides; toasts slide in and out; chat bubbles, chips, pins, the version chip, region
  handles, centimetre and percent readouts all move once, briefly.
- Performance: the panels' backdrop blur, composited on the CPU, held any animation to ~15 fps without a GPU (it did
  before this round too, for the orb's idle spin). No GPU (the shader's software-GL check) now drops the blur — same
  look over the still gradient — and every measured animation holds 16.7 ms frames; the only long tasks are screen
  mounts and the rebuild itself, identical with reduced motion (`docs/proof/motion/perf.json`).

**Proof**: `docs/proof/motion/` — `before-*.webm`, `after-*.webm` (demo cache with 1.5–3.5 s added to requests so the
loaders show), `after-*-reduced.webm`, `contact-sheet.jpg`, `perf.json`; `record.mjs` / `perf.mjs` / `contact.mjs` remake them.
check:demo offline: 36/37 — step 22 (comment on the 3D sleeve: "no sleeve to click") fails the same way on the
commit before this round in this container; not a motion regression.

## Round 8: adjustable studio and an immersive 3D view (Luc)

- **Split you can drag**: a handle between the 3D and the pattern (drag, ← → when focused, double-click resets to
  the default). The ratio is remembered in this browser.
- **Immersive** (button in the 3D toolbar, or F; Esc or EXIT leaves): the top bar goes away and the 3D fills the
  window under its two toolbars. The pattern becomes a frosted drawer on the left and the properties one on the right;
  PATTERN and PROPERTIES in the toolbar slide them in and out. The swatch tray floats at the bottom centre, above the
  page dots. It's the same React tree, only CSS changes, so the 3D is not rebuilt when you switch.
- Seen, not mine: the floating "Assistant" panel (another chat) sits over the properties at the right in both views.

Shots: `r8-studio-{split,split-dragged,immersive,immersive-drawers-closed}.jpg`. check:demo offline: all 37 steps pass.

## Round 9: the floating Assistant never covers a panel

`src/agent/FloatingChat.tsx` + `floatState.ts`: the chat (and its folded orb) lives inside the free area of the screen:
the 3D canvas on /studio (starts bottom-left), the pattern canvas on /pattern (bottom-left), and in the immersive 3D the
space between the open drawers, docked above the swatch tray (bottom centre). A drag is kept per layout and always
clamped back into the area (drawers opening, the split handle, a resize); its height shrinks to fit. Start and sketch
keep the old window-wide behaviour. In the split studio (a small canvas) it starts folded to its orb and, when
opened, takes at most half the canvas height so the garment stays visible (open, it covered the sleeve the demo clicks
to comment). Shots: `r9-assistant-{split,immersive,pattern}.jpg`.

## Round 10: decluttering the studio (Luc: "too, too crowded"), and where the photoreal goes

**Seen** (`r10-before-{studio,immersive}.jpg`): about 25 text controls around the 3D, in two toolbar rows: simulate,
4 shading buttons, MORE, COMMENT, IMMERSIVE, a scene select, 6 camera buttons, runway, record. Below that a solver
debug line and an always-open swatch tray (130 px) that repeated the fabric chips of the properties, which repeat
them a third time. Properties: one long column (fabric, size, avatar, height/inseam sliders, measurements, physics
sliders, AI photo). A second talk bar in the 2D window, on top of the floating Assistant. Immersive opened with
both drawers. Rules applied: one primary action per area, progressive disclosure, no duplicates, icon plus tooltip
for frequent tools, large targets (36 px), motion only to explain (menus rise, drawers slide, reduced-motion safe).

**Changed**
- `src/glass/icons.tsx`: our own icon set (24 px grid, 1.6 px square-cap strokes, sharp like the brand): simulate,
  stop, strain, fabric, wire, comment, camera, scene, runway, record, swatches, more tools, 3D, real, immersive,
  pattern, properties, turntable.
- `src/glass/StudioDock.tsx` + `dock.css`: one floating icon dock over the canvas (the canvas gets the panel's whole
  height). Left: Simulate (dark; the solver state in words with a coloured dot, details in the tooltip) | Strain,
  Fabric, Wire | Comment, Camera ▾, Scene ▾, Swatches ▾, More tools. Right: 3D | Real, then Immersive (plus
  Pattern / Properties in immersive). Camera holds the 4 views, full body and turntable; Scene holds the 5 presets,
  runway poses and the 8 s clip; Swatches rises from the bottom of the 3D. Tooltips after 350 ms; Esc closes menus.
- **Real** (the photoreal "render to reel" another chat is building as a 4th properties tab): a second *view* of
  the same 3D window instead of another box. The sparkle next to the cube switches to it; a dot on it says
  rendering (amber) or ready (green). It shows the photo (the old one blurred while a new one renders), or "See
  this design as a photo · Make it real"; a thin bar carries the honest note, re-render and the exact studio still.
  The AI photo block left the properties.
- Properties: name and 3 facts, fabric, size; "Avatar & physics" folds behind a + (animated). Studio's 2D keeps
  view and select; drafting tools (Make pattern, darts, dart, ruler, nest, DXF) stay on the Pattern screen.
- The 2D window's talk bar is gone in the studio: the floating Assistant is the one place to talk there
  (`demo.check.mjs` types into it, opening it from its orb if folded).
- Immersive starts clean: just the 3D and the dock; drawers open from the dock icons.
- Main's new WIRE shading and seam readout (cd8de97) are in the dock and a quiet seam tag at the canvas corner.

**After**: `r10-after-{studio,camera-menu,tooltip,immersive,immersive-drawers,real}.jpg`. check:demo offline 38/38.

## Round 11: pattern screen alignment (Luc's screenshot)

**Seen**: clicking a piece made B's bar wrap to a second row (NEST appears), so the board shrank and the pieces
jumped; under the board a fixed 96 px info box left a dead band below "Click a piece…"; the folded Assistant orb was
placed from the open chat's top, so it sat on the Front piece; the footer overflowed at 1440 ("HUSH" past the edge);
"MEASUREMENTS / PICK A PIECE" wrapped.

**Changed**: B's bar is one row always (nowrap, compact, scrolls if ever too narrow); the size buttons moved from
over the bar into the inspector next to BODY (where the measurements are); the info line overlays the bottom of the
board (one 38 px line reserved, it grows over the board instead of pushing it), so the board never resizes; the
folded orb sits in the board's bottom-right corner (studio: canvas corner; immersive: centre); the floating chat
starts folded on the pattern screen (the docked ask box is there); extra stats only above 1600 px; the inspector
heading has its hint on its own line. Shots: `r11-after-pattern-{selected-1440,selected-1280,2000}.jpg`.
check:demo offline 38/38.

## Round 12: the Assistant orb, free to move; the MORE row

- The folded Assistant is the brand's wireframe orb (idle / listening / thinking / speaking, same as the orb bar,
  now in `src/glass/Orb.tsx`) in a frosted round pill with a **Talk** switch (hands-free live conversation), instead
  of a flat black dot. The open chat's header has the small orb and the same Talk switch.
- Drag it anywhere: the orb and the open chat are no longer locked to the free area. A press without a move opens
  the chat; a drag moves it (kept per layout, clamped to the window). The free area is only where it starts.
- C's MORE tools (sewing, compare size, pose, graphics, view on your phone) are a row under the dock, no longer
  behind it.
Shots: `r12-{orb-pill,orb-dragged-more-row,assistant-open}.jpg`. check:demo offline 38/38.
