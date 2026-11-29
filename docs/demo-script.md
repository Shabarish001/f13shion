# Demo script

The same steps run automatically, with the internet off, in `npm run check:demo`
(`src/integration/demo.check.mjs`). If that passes, this script works on stage without Wi-Fi.

## Before you go on stage

1. Start the app in demo mode: `CACHE_ONLY=1 npm run dev`, then open http://localhost:5173.
   With `CACHE_ONLY=1`, every drawing, AI answer and pack section comes from `cache/`. Nothing needs the
   network, and nothing new can be drawn.
2. Check the pill in the header, left of **Missing** (hover it for the details of each key):
   - **Live** (green): F13 and Gemini both answer. The live app works too.
   - **Demo cache** (amber): demo mode without a working key or network, but the demo still works from the cache.
   - **F13 key rejected**, **No F13 key** (or the same for Gemini) (red, outside demo mode): fix `.env` before going
     live. Click the pill to check again.
3. Run `npm run check:demo` once (about 2 minutes). Every step must say PASS.

## The script (about 4 minutes)

| # | Do | Say | You should see |
|---|----|-----|----------------|
| 1 | On the start page, click **Oxford shirt** | "I describe a shirt; F13 draws it as editable vectors." | Light blue oxford shirt with button-down collar and chest pocket |
| 2 | Chip **make the sleeves red and size L** | "Edits are just sentences: two commands in one." | Red sleeves; the size is L |
| 3 | Chip **make the collar black** | "Edits are plain sentences, typed or said." | Black collar |
| 4 | Chip **put a bee on the chest** | "F13 draws the motif, and it goes onto the pattern piece." | A bee on the left front |
| 5 | Chip **add stripes in navy** | | Navy stripes everywhere |
| 6 | Chip **undo that** (or the **Undo** button) | "Every step can be undone." | The stripes are gone; the bee and colours stay |
| 6a | Toolbar **Region** (or R), drag a box over the left chest above the pocket, type *put the logo here*, Enter. Then type *8 cm wide*; click the logo and drag a corner | "Point at an area and say what goes there. Sizes are real centimetres." | The F13 logo in the box (pin R1); 8 cm wide; the corner drag shows the size in cm, and the pattern piece and 3D take it |
| 6b | Click the **collar** on the drawing | "Click a part, and it lights up everywhere." | The collar is outlined; its pattern piece is selected, so the pattern and 3D highlight it too |
| 7 | Drag the **drawing ↔ photo** slider on the sketch to the photo side | "The drawing lines up with a real photo." | Photo of the same shirt |
| 8 | **Comment** mode, click the collar, type *Points a little longer*, Enter | "Designers comment; F13 redraws a new version." | V1 and V2 side by side, pin 1 on the collar |
| 9 | Second page dot at the bottom (or →): **Design & pattern**, size **L**, click a piece | "The exact sewing pattern, in centimetres." | The pattern in size L, the clicked piece selected |
| 10 | Third page dot (or →): **3D studio** | "And it drapes in 3D." | The garment on the body |
| 11 | Header **Factory pack**, then on the pack page **Factory language: Turkish** | "The factory gets a tech pack in its own language." | New tab: *Üretim dosyası* with sketches, spec, BOM, size chart and sewing order in Turkish |
| 12 | Start page, **Wrap dress** | "Not only shirts." | Emerald silk wrap dress |
| 13 | Chip **make it maxi length** | "A design change redraws the whole garment and keeps everything else." | Maxi-length dress, still V-neck and three-quarter sleeves |
| 14 | **Comment** on the skirt: *Add a high slit on the left side* | | V2 with a slit, next to V1 |
| 15 | Start page, **Grauer Hoodie** | "German in, design out." | Grey hoodie with kangaroo pocket and drawstrings |
| 16 | Start page, type *Navy pleated school skirt*, **Draw it** | | Navy knife-pleated skirt |
| 17 | Type *make it ankle length* | "An edit changes exactly what I asked, and nothing else." | Long, narrow pleated skirt; only `length` changes in the recipe, only the skirt pieces in the pattern |
| 18 | Type *add a slit on the left side* | | A slit on the left; the pattern notches the left side seam only (front and left back) |
| 19 | Type *make it knee length*, then *add two patch pockets* | | Knee length with the slit kept; two pockets added to the drawing, the recipe and the pattern |

## If something goes wrong

- **A step shows "not cached yet":** that exact request was never warmed. Run it once online
  (`DEMO_ONLINE=1 npm run check:demo` warms the whole script), then commit `cache/`.
- **Only some edits are cached.** Each chip is warmed on each start design (7 × 7), plus the sequence above. A
  different order of design changes (for example maxi length after a comment) is a new F13 request and needs the
  network.
- **The header pill is red in live mode:** a key is missing or rejected. Switch to demo mode
  (`CACHE_ONLY=1 npm run dev`) and the script above still works.

## Keeping it working

Whenever a stage changes its prompts, models or requests, run `DEMO_ONLINE=1 npm run check:demo` (it warms the
cache), then `npm run check:demo` (offline, must pass), and commit `cache/`.
