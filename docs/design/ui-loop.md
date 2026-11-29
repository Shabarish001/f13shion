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
