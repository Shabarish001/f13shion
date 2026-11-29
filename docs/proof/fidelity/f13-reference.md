# Can F13 take a reference? (29 Nov, live)

Luc asked whether an edit can say "keep this exact skirt, change only X". I tried every way the endpoint
(`server/f13.ts`, OpenAI-style `chat/completions`, model `espresso`) might take a reference. Each test started from
the navy pleated school skirt V1, with one request per variant. Picture: `f13-reference.png`.

| sent | answer | what F13 did |
|---|---|---|
| `image_url` (the V1 drawing as a PNG) + "Keep this exact skirt…; change only the length: ankle-length maxi…" | 200, 31 s | **Traced V1 almost exactly** (same pleats, flare, waistband). The length was ignored. |
| `image_url` + "the same skirt in bright red" | 200, 24 s | Traced V1 and **made it red**. Colour changes are applied. |
| `image_url` + "this exact pleated skirt with a high slit on the left side seam" | 200, 24 s | Traced V1. **No slit.** |
| the V1 SVG as an earlier chat message, then the request | 200, 10 s | Ignored: same drawing as the plain request. |
| `seed: 42`, twice, same request | 200, 10 s | Ignored: two different drawings (and the same two came back for other variants). |
| `image: <png>` top-level field | 200, 10 s | Ignored. |

So F13 has no edit mode. An image is a picture to vectorise: it keeps the shape and takes a colour, but not a
change of shape. Text is drawn from scratch every time, and a seed does not pin it.

## What the app does instead (`src/voice/redraw.ts`)

1. **Local vector edit** of the current drawing when the change allows it (`src/sketch/vectorEdit.ts`). The garment
   stays exactly the same:
   - length: the skirt or leg components are stretched or shortened below the waistband to the length's proportion
     (mini 0.62, knee 0.95, midi 1.25, ankle 1.7 height/width for skirts);
   - slit: an opening cut up from the hem on the asked side;
   - patch pockets: two pockets laid on the front, in the garment's colour;
   - colours and prints were already local.
2. **F13 redraw** only for the rest (box pleats, a new collar, short sleeves…), from the minimal-diff request.
   - Gated: the redraw must show the ask, and must still be the same garment (same structural parts, same main
     colour). Otherwise it is redrawn once and the closer drawing is kept.
   - Reconciled: details the design already has (length, slit, pockets) are put back locally if F13 dropped them.

Not used yet: the image round-trip (edit the PNG, let F13 trace it back to vectors) for recolours of a single
component. Colours are already exact locally.
