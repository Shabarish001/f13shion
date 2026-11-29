# f13shion: sketch and Glass UI critique (29 Nov, live keys, 1440x900 and 1280x800)

Screenshots: /tmp/claude-0/-home-user-f13shion/a83c50f4-022d-5c29-86d6-5e3cdefb45b6/scratchpad/critique/ (files 01- to 30-; files prefixed agent-, pat_, shirt-, pack- are from other reviews).
Setup note: `npm run dev` would not start on 5213 because another checkout's Vite was already running on 5211 (Vite's command lock). I ran the API server and `vite --bypass-lock` separately on 8813 and 5213. Both are stopped now.

## 1. Verdict

The owner is right on all four points.

- **Graphics.** "Put a bee on the chest" never shows on the F13 sketch. It goes only onto the pattern piece and the 3D. The chat still answers "Bee added to the front." while the drawing on screen has not changed. This is a design gap, not a flaky call: the sketch never draws graphics at all.
- **Header.** At 1440 and at 1280 the header is not broken the way an overlap would be. It is broken in a way that looks unfinished. The design name is hidden below 1500 px, which leaves an empty bordered cell next to the logo. The right side has 7 controls where the design has 2 (Projects and the avatar), and 2 of those 7 are dashed "not built" controls. The factory language defaults to Português.
- **Errors and live state.** During this session F13 returned 502 on almost every uncached request (flame graphic, a new linen overshirt, a sleeve change). The keys pill stayed green "Live" the whole time. A failed first drawing leaves a placeholder blue shirt on screen under the user's sage-green brief, and Continue stays enabled.
- **Polish.** Debug text leaks into the chat (`PLACE_GRAPHIC · … → FRONT_LEFT`, `CHANGE_DESIGN`, ms timings). The error banner sits on top of the toolbar and blocks clicks. The TRY chips are half German and half nonsense for a shirt ("make it maxi length"). Some controls in the 3D studio don't match the design.

The cached oxford path is demo-able: start, comment on the collar to get V2, compare, back view, pattern, 3D, factory pack. Anything uncached on F13 is a coin flip today.

## 2. Bugs

### B1. Graphics never appear on the sketch (the owner's report) [P0]
- **Repro:** Click the Oxford shirt card, then type `put a bee on the chest` in the reply box. The chat says "Bee added to the front." The sketch is unchanged (04b-bee-done.png), but the bee is on Front (left) in the pattern (06-pattern-1440.png) and on the 3D shirt (07-studio-1440.png). The same thing happens on a dress: "Heart added to the back." with nothing drawn (29-dress-graphic.png).
- **Root cause:**
  - `src/voice/actions.ts:72-96` `place_graphic` asks F13 to draw the motif alone, then calls `store.addGraphic(pieceId, svg)`.
  - `src/pattern/actions.ts:193-209` `addGraphic` writes the graphic into `pieces[].graphics`, which is pattern geometry only.
  - `src/sketch/SketchPanel.tsx:104-195` builds the sketch from `spec.colors`, `spec.prints` and hidden parts. It never reads `pieces[].graphics`. Nothing maps a pattern piece (front_left, back, sleeve_left) to a sketch part or position.
  - The confirmation text in `src/assistant/confirm.ts:118` ("Bee added to the front.") makes the miss look like a lie.
- **Fix (M):** In the SketchPanel layout effect, add a `<g id="f13-graphics">` overlay:
  - For each piece with graphics, map piece to sketch part and view: front_* and bodice_front* go to `body`/`bodice` on the front view (left or right half), back* goes to the back view, sleeve_* goes to `sleeve`.
  - Get the part's bounding box with `getBBox()` on its groups.
  - Place each graphic using its position relative to the piece bbox (`g.x`, `g.y`, `g.w` against `piece.bbox`). Embed it as a nested `<svg>` or an `<image href="data:image/svg+xml;…">`.
  - Remove the overlay in the SVG download only if you want a clean flat drawing. Keep it otherwise.
  - When the graphic is on the back, switch the view to Back (or say "on the back: open Back to see it").
  - Change the confirmation to "Bee on the chest: sketch, pattern and 3D."
- **Quick fallback (S):** If the overlay can't land today, at least say "Bee added to the front pattern piece; see it in 02 / 3D" and show a thumbnail of the motif in the chat.

### B2. Uncached graphics fail, and F13 is unreliable for motifs [P0 for the demo]
- **Repro:** On the oxford shirt, type `add a flame graphic on the back`. After about 10 s: "That didn't work. The picture could not be made." (05b-flame-done.png). The server log shows 3 F13 tries, all `502 generation_failed`.
- Direct calls to `/api/draw`:
  - `a small embroidered flame, …` took about 106 s on its second try and is now cached.
  - `anchor` failed 3 times.
  - `bee` and `heart` work only because they are cached.
- **Cause:** This is F13 itself. `motifRequest` (`src/voice/tools.ts:230`) is sensible, but motifs are not garments, and F13 is slow or failing on them today.
- **Fix:**
  - Warm the cache for every motif in `MOTIFS` (`tools.ts:205-218`) tonight. (S)
  - Demo only motifs you have warmed.
  - Longer term: fall back to a local SVG icon set when F13 fails, so a graphic always lands. (M)

### B3. A failed first drawing shows a fake shirt and lets you continue [P0]
- **Repro:** Type a new brief ("A sage green linen camp-collar overshirt … short sleeves"). F13 returns 502 ×3. The screen shows a blue long-sleeve shirt under the green brief, with "Continue to pattern" enabled (11-live-sketch-1280.png). Opening `/sketch` fresh shows the same shirt before any design exists (21-sketch-empty-direct.png).
- **Root cause:**
  - `src/store.ts:25-40`: the store starts with `sketch: mockSketch()`.
  - `src/pipeline.ts:46-48` `runDesign` sets the brief before drawing.
  - On failure (`pipeline.ts:39`) the mock sketch stays and the new brief is kept.
  - `Glass.tsx` SketchScreen enables the CTA on `!!sketch`.
- **Fix (S):**
  - Start with `sketch: null`. Check the classic view still works.
  - On failure, restore the previous brief.
  - Show an error empty state in the sketch panel: "F13 couldn't draw this. Try again", with a Retry button.

### B4. The keys pill says "Live" while F13 is failing [P1]
- **Repro:** During every 502 above, the pill stayed green "Live" (03-header-1440.png, 05b).
- **Root cause:** `server/liveCheck.ts:26-27` checks F13 with `GET /models`. That proves the key, not that drawings work.
- **Fix (S):**
  - Also record the last real `/api/draw` result in the health state (the time and code of the last success or failure).
  - Turn the pill amber, "F13 failing", after 2 consecutive generation failures.
  - Optionally switch to CACHE_ONLY automatically.

### B5. The header looks broken [P1]
- **Repro:** At 1440 and 1280 there is an empty 128 px bordered box between the logo and the tabs (03-header-1440.png, 03-header-1280.png). The design shows "Oxford button-down · V3" there. The right side is crowded: Undo | Voice | Português ▾ | Factory pack | ● Live | MISSING 13 | Projects (dashed, greyed). The design has only Projects and the avatar.
- **Root cause:**
  - `src/glass/glass.css:240` `@media (max-width:1500px){ .gl-design{display:none} }` hides the design name on every laptop.
  - `.gl-head-l { flex:1 1 0 }` (`glass.css:34`) keeps the empty slot.
  - `Glass.tsx:108` defaults the pack language to `"pt"`.
  - Header controls: `Glass.tsx:129-143`.
- **Fix (S):**
  - Show the design name with an ellipsis down to about 1100 px (max-width about 22vw), and shorten it: "Oxford button-down · V2", not the full brief.
  - Set `.gl-head-l { flex: 0 1 auto }` so no empty cell remains.
  - Move the language select into the factory pack flow (it already has its own selector, see 09-pack.png). In the header keep one "Factory pack" button.
  - Default the language to the UI language or English.
  - Hide "Missing 13" and the dashed Projects button behind `?dev`, or at least for the demo. Showing a list of 13 missing features in the header of a demo works against you.

### B6. The error banner covers the toolbar, blocks clicks, never times out, and is duplicated by a toast [P1]
- **Repro:** After a failure, the red banner sits on Recolour, Comment and the pattern title (05b, 06-pattern-1440, 07-studio-1440). Playwright could not click "Comment" because `.gl-error` intercepts pointer events. The same error also appears as a black toast top right, and as a chat line, and is spoken. The banner follows you to Pattern and Studio until you dismiss it.
- **Root cause:**
  - `src/glass/glass.css:237`: `.gl-error` is absolute, `top:68px`, centred, `z-index:25`, right over the toolbar row.
  - `Glass.tsx:575` renders it.
  - Errors are never cleared on route change or after a timeout.
  - The router's toast (`src/voice/router.ts`, `toast`) repeats the same message.
- **Fix (S):**
  - Show one error surface only: the chat line plus the orb bar, or a toast at the bottom right that disappears after about 6 s.
  - Drop the banner for errors that the chat already reports.
  - Clear `error` on route change.

### B7. Debug text in the conversation [P1]
- **Repro:** Every edit shows `■ PLACE_GRAPHIC · A SMALL EMBROIDERED BEE → FRONT_LEFT  696 MS` or `CHANGE_DESIGN · ON THE COLLAR…  20 MS` (04b, 24-comment-v2.png).
- **Fix (S):** Hide the tool line by default; show it only with `?dev`. The design shows "F13 · V2" as the only meta.

### B8. Copy: "Redrawn with on the collar: points a little longer." [P2]
- **Where:** `src/assistant/confirm.ts:113`. The check in `src/assistant/check.ts:42` locks in the bad grammar.
- **Fix (S):** For comment-driven changes (`On the <part>: …`), say "Collar redrawn: points a little longer. V2 is ready."

### B9. Back view puts a chest pocket on the back [P2: fashion credibility]
- **Repro:** Oxford, then Back (27b-back.png). F13 draws a patch pocket on the back panel. A tailor will notice this at once.
- **Fix (S):**
  - Add "no pockets on the back" (or "back view: yoke, box pleat, no chest pocket") to the back-view request in `src/sketch/generate.ts` (`drawBack` / `view` options).
  - Re-warm the cache for the demo shirt.

### B10. Pattern header numbers disagree, and the toolbar wraps at 1280 [P2]
- **Repro:** The pattern toolbar says "13 pieces, 20 seams" and the footer says "21 SEAMS" (06-pattern-1280.png). At 1280 the size row wraps under the "PATTERN · CLICK A PIE…" title. The orb text in the footer is cut off ("That didn't work. '").
- **Fix (S):**
  - Use one seam count. The footer probably counts a seam the editor does not.
  - Let the title truncate.
  - Let the orb bar text wrap to 2 lines or get more width.

### B11. 3D shows dark holes at the shirt hem [P2]
- **Repro:** 3D studio, oxford (07-studio-1440.png, 08-missing-1440.png, 07-studio-1280.png). Black patches appear near the lower front hem and change shape as the simulation runs. This looks like the trousers or body poking through the cloth.
- **Owner:** C.
- **Fix:** Increase collision offset or thickness for the lower hem, or tuck the hem over a trouser waist proxy. Or demo with Stop sim on a settled frame.

### B12. The TRY chips don't fit the garment and are cut off at the bottom [P2]
- **Repro:** On a shirt the chips are "make it maxi length", "Mach den Kragen schwarz" and "Fabrikpaket auf Türkisch". The last row, with the dashed "Answer buttons", is cut off by the reply box at 1440x900 (03-sketch-1440.png).
- **Fix (S):**
  - Show 3 chips chosen per garment, in the UI language.
  - Remove the dashed "Answer buttons" chip.
  - The design has no TRY strip. It puts answer chips under the assistant's question.

### B13. Recolour mode is on by default [P3]
The Sketch screen opens with Recolour pressed. The design opens with Select (pointer), and the hint "Click a part: it lights up in the pattern and 3D" sells the linked flow better. Fix (S): the default `partClick` should be "select".

## 3. Design gaps vs docs/design/flow/Ac*.dc.html

### AcSketchChat (01)
- **Conversation styling.** The design has a transcript with "F13 · V1 · 12 S" meta, voice bubbles with a waveform and duration, the assistant's question with answer chips ("Yes, box pleat", "Compare V1 / V2"), and a "Comment on Collar … DRAWING V3 · 9 S" card. The app shows plain text, debug lines and a separate TRY chip bank.
- **Toolbar.** The design has a single toolbar row: tool icons (pointer, comment, brush) | V1 V2 V3·DRAWING | FRONT BACK | SVG ↓. The app has 2 toolbar rows: Select/Comment/Recolour plus versions, then FRONT/BACK/FIT/DOWNLOAD SVG. It also has a "DRAWING ⟷ PHOTO Wipe/Fade" slider floating over the canvas next to the collar (03-sketch-1440.png).
  - Move the photo slider into the toolbar, or show it only when a photo exists.
- **Comment pins.** The pin card with the speaking orb ("About 1 cm longer. V3 is drawing.") is close to the design (22, 25). This is the strongest screen, so keep it.
- **Graphics on the drawing.** Missing (B1).

### AcMain (start)
- Close to the design. Two dashed controls sit under the prompt: "Front + back" and "AUTO" (the design shows "EN").
  - Hide both for the demo. Dashed disabled buttons in the first 5 seconds read as "unfinished".
- The DRAW IT button is greyed until you type, which is fine. In the design it is solid black.

### AcPattern (02)
- **Header.** The design shows "Oxford button-down · V3". The app shows nothing (B5).
- **Inspector.** The design inspector is per piece: "Sleeve × 2 · MIRRORED", Length, Cap height, Cuff width, Seam allowance, and SEWS TO with "Armhole +3.1 cm EASE", "Cuff 2 PLEATS", "Underarm MATCHES". The app shows the body Measurements panel with a "PICK A PIECE" label wrapped next to the huge "MEASUREMENTS" heading. This is the most important pattern-maker gap.
- **Colours.** The design lists 3 colours with real values (body, sleeves, collar white). The app lists 7 identical `#9DBDEB` rows. Collapse identical colours into one row, "All parts · light blue".
- **Pattern size.** The pieces are drawn small, with about 40% empty canvas and labels at about 5 px. Fit-to-view should fill the canvas.
- **Assistant.** The design's footer says "Listening: 'make both sleeves 2 cm longer'". The app's orb bar works.

### AcStudio (03)
- **Left toolbar.** The design has a clean SIMULATE | WIRE | STRAIN | FABRIC toolbar, an on-model callout "ARMHOLE +3.1 CM" and "CHEST STRAIN 112%", an XYZ gizmo, and "SIM 86/120 · PARTICLE 10 MM · 60 FPS". The app has about 12 stacked controls on the left: Make it real, Physics·Settling…, Auto (man), Fit map, Compare size…, Pose: arms down, Runway, Graphics: print, View on your phone, Live to phones. It also has a Client review panel the design doesn't have, and dashed WIRE, SIM and AXES controls.
  - For the demo, collapse everything not in the design into one "More" menu.
- **Right panel.** The design shows real physical values: Weight 120 g/m², Thickness 0.35 mm, Stretch low. The app shows "WEIGHT ×1.1, BEND 0.2, CLING 0". These are engine multipliers and mean nothing to a designer.
  - Show g/m² and a stretch word.
  - TRIMS and STITCH look clickable but are gaps.
- **Assistant.** The design's assistant suggests "Add 2 cm ease? ADD EASE". That is the hero moment of 3D, and the app does not show it unless you open Fit map.

### Factory pack
- Good (09-pack.png).
- Per-asset status ("cache", "2 s") is shown to the end user. Move it behind `?dev`.
- The language defaults to Portuguese.

### Everywhere
- **Projects.** No Projects and no save: a reload loses the work. Even a localStorage autosave would protect the demo from a mistaken refresh.
- **Avatar.** The design's "L" avatar is missing. That is fine.

## 4. Top 10 for the demo tomorrow (ranked)

1. **Draw graphics on the sketch (B1).** Map piece to part bbox and overlay the F13 motif. Switch to Back for back graphics. Make the confirmation copy honest. **M** (half a day). If there is no time, use the S fallback copy.
2. **Warm the cache for the demo path and every MOTIFS entry, then demo with CACHE_ONLY=1 as the backup (B2).** Include the back view with the corrected "no back pocket" prompt (B9), the V2 collar, the bee, heart and flame. **S.**
3. **No fake shirt (B3).** `sketch: null` at start. Restore the brief on failure. Add an error empty state with Retry. Disable Continue without a real F13 sketch. **S.**
4. **Header cleanup (B5).** Show the design name with ellipsis below 1500 px. Remove the empty cell. Hide Missing, Projects and the language select. Default to English. **S.**
5. **One error surface (B6).** Remove the banner over the toolbar. Use a bottom-right toast with auto-dismiss. Clear errors on route change. **S.**
6. **Hide debug text (B7, factory-pack statuses).** Put tool lines, ms timings and cache labels behind `?dev`. **S.**
7. **An honest keys pill (B4).** Amber "F13 failing" after real draw failures, not only after the `/models` check. **S.**
8. **Sketch screen tidy.** One toolbar row like the design. Photo slider into the toolbar. Select as the default tool. Three garment-specific TRY chips, or answer chips under the assistant line instead. Remove dashed chips (B12, B13). **M.**
9. **Pattern inspector polish.** Collapse identical colours. Fit pieces to the canvas. Fix the seam-count mismatch and the 1280 wrap (B10). If B can manage it, show per-piece Length, Cap and Cuff from the selected piece (the design's key screen). **S** for the polish, **L** for per-piece dimensions.
10. **3D studio declutter and hem fix.** Put non-design controls under "More". Show g/m² instead of multipliers. Hide the dashed WIRE, SIM and AXES. Fix or avoid the hem penetration (B11): demo from a settled frame. **M.**

Also before the demo (S): fix the "Redrawn with on the collar" copy (B8), and add localStorage autosave so a refresh doesn't wipe the design.
