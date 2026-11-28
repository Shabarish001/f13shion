# f13shion UI: design direction (Luc, 28 Nov 2026)

Source of truth: the design canvas https://claude.ai/artifact/2tApMVKXzgTTTUi5ArWaUC
(private to Luc's account; ask him to share it). The `.dc.html` files in `flow/` are those screens'
source (canvas markup; image `src="/_blob/..."` only resolves on the canvas).

## Flow: three separate screens, not one dashboard
1. **Sketch**: a blank start page like a chat (`flow/Main.dc.html`), then chat + iterate + pin comments on
   the drawing (`flow/SketchChat.dc.html`).
2. **Design & pattern**: look (photoreal + sketches + fabric) | pattern | inspector (`flow/Pattern.dc.html`).
3. **3D studio**: CLO 3D-like, 3D window and 2D pattern side by side, own toolbars, property editor
   (`flow/Studio.dc.html`).
A floating assistant (the wireframe orb, `flow/Orb.dc.html`) sits on every screen, talks back with a caption.

## Look: "Aceternity, black and white"
- **Colour:** `#000000` and `#ffffff` only. No greys, no gradients, no rainbow, no glow, no frosted glass,
  no shadows. Garment drawings keep their own colours; thumbnails become white silhouettes.
- **Shape:** sharp. `border-radius: 0` on every box, input, chip, card, tab, bubble. Only the orb is round.
- **Lines:** 1px solid `#fff` borders; layout is a grid of hairline cells (buttons share borders).
- **States:** active / selected / primary = inverted (white fill, black text). Hover inverts too.
- **Type:** display and logo in **Michroma** (uppercase, letter-spacing -0.02em); UI text in Instrument Sans;
  numbers, sizes, labels in JetBrains Mono uppercase.
- **Motion (Aceternity):** a white light sweeps around the prompt box border; white drops fall down two
  rails; nothing else animates except the orb.
- **Orb:** white wireframe globe (meridians + latitudes). Idle: slow turn. Speaking: fast spin + pulse.
  Listening: white rings.

## Next iteration (in progress on the canvas)
A **glass** theme of the same screens: white/grey ground, frosted white panels, dark hairlines, dark orb.
Every flow screen on the canvas has a `theme` tweak (black | glass). Colours are not final.
