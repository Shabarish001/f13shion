# f13shion UI: design direction (Luc, 28 Nov 2026)

Source of truth: the design canvas https://claude.ai/artifact/2tApMVKXzgTTTUi5ArWaUC
(private to Luc's account; ask him to share it). The `.dc.html` files are those screens' source
(canvas markup; image `src="/_blob/..."` only resolves on the canvas).

## Flow: three separate screens, not one dashboard
1. **Sketch**: a blank start page like a chat (`flow/Main.dc.html`), then chat + iterate + pin comments on
   the drawing (`flow/SketchChat.dc.html`).
2. **Design & pattern**: look (photoreal + sketches + fabric) | pattern | inspector (`flow/Pattern.dc.html`).
3. **3D studio**: CLO 3D-like, 3D window and big 2D pattern side by side, own toolbars, property editor
   (`flow/Studio.dc.html`).
A floating assistant (the white wireframe orb, `flow/Orb.dc.html`) sits on every screen and talks back.

## Current baseline: `flow/` (build from this)
Luc preferred this version over the strict black-and-white one ("easier to see").
- Deep black ground (`#000`), near-white text (`#fafafa`), mid-grey secondary text (`#a3a3a3`), hairline borders.
- Sharp corners: `border-radius: 0` everywhere (canvas tweak `corners` = sharp). Only the orb is round.
- Soft moving aurora behind the start page; palette tweak default **mono** (white glow). No orange.
- Type tweak (`wide` Archivo by default); display font still open. Michroma is Luc's favourite so far.
- Orb: white wireframe globe. Idle slow turn, speaking fast spin + pulse, listening rings.

## Iterations (not final, on the canvas below the flow)
`iterations/Ac*.dc.html` hold one template with a `theme` tweak:
- **black**: pure `#000`/`#fff`, Michroma, hairline grid (Luc found it too harsh).
- **graphite**: soft dark, quieter lines.
- **paper**: warm white, black type.
- **glass**: white frosted panels, dark lines.
Colours are still being decided.
