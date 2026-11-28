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

## Current baseline: Glass (`flow/Ac*.dc.html`), chosen by Luc
One template, `theme` tweak defaulting to **glass**: white/light-grey ground, white frosted panels,
dark hairlines, dark type, dark wireframe orb. Sharp corners everywhere (`border-radius: 0`); only the orb is round.
Display type Michroma (uppercase), UI text Instrument Sans, labels JetBrains Mono.
- Screens: `flow/AcMain` (start), `flow/AcSketchChat` (chat + iterate), `flow/AcPattern` (design & pattern),
  `flow/AcStudio` (CLO-like 3D | 2D pattern). Orb: `flow/Orb.dc.html`.
- The same files render the other themes (`black`, `graphite`, `paper`) if you set `theme`.

## Previous baseline (`previous/`)
The deep-black flow (sharp corners, mono aurora, white orb). Kept for reference.

## Built (A, 28 Nov)
The Glass screens are the app now: `src/glass/` (routes `/`, `/sketch`, `/pattern`, `/studio`; old layout at `/classic`).
Not built yet: `docs/design/gaps.md` (dashed controls in the UI, "Missing" in the header).
