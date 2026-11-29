# F13SHION — "Patterned" (60 s promo)

GOAL:    A designer watches one tee go from a sentence or a sketch to an exact pattern, a sewn 3D garment, a live
         2D↔3D edit and a product page, and thinks "F13 does the whole chain for me".
OUTPUT:  HyperFrames, 1920 x 1080, 30 fps, 16:9 only (Luc, 2026-11-29).
TIME:    60 s x 30 = 1800 frames. Music bed ~ 100–110 BPM if one is available; cuts on motion.
RULES:   Nothing from the existing website or app: no app screenshots, no app GLBs/people, no mock files.
         Only the F13SHION wordmark (Michroma) and the brand colours. Every 3D body, garment, colour and photo is
         made new for this film (Blender from code on a CC0 MakeHuman base downloaded fresh; Codex images).

LOOK
  ground   brand sky: linear 180° #EEF0FA 0% → #C3CFF4 40% → #5D84E2 78% → #2A4A8F 100% (the brand's own ground);
           studio cyc in 3D lit to the same values; 2% film grain over the whole film.
  ink      plum #1A1423 for every word and structural line; cream #FFF8F1 for type on plum.
  accent   cobalt #2A4A8F → used for the edited garment, seam highlights and one word per shot.
  seam     seam pairs: plum, cobalt, #C8553D brick, #3E7D5A pine (one colour per seam pair, 2 px).
  type     display Michroma 400, uppercase, tracking -2%, 88–120 px for beat words; body Instrument Sans 500 32 px;
           measurements JetBrains Mono 500 26 px (cm values only, never decoration).
  panels   white panels, square corners, 1 px rgba(26,20,35,.16) line, shadow 0 24px 60px rgba(26,20,35,.18).
  3D       Eevee, 1920x1080, chrome mannequin (metal, rough 0.22), heavyweight jersey (rough 0.9, sheen 0.5,
           fine knit normal), key upper-left 900 W, cool rim from behind, contact shadow.

OBJECTS
  tee      oversized drop-shoulder tee: body 62 cm half-width, 70 cm long, armhole 23 cm, sleeve 25 cm, crew neck;
           cream #EFE7DA, plum "F13" circle print 8 cm on the left chest.
  edit     same tee cropped 8 cm, sleeves 5 cm shorter, cobalt #2A4A8F with a tonal F13 monogram repeat.
  pattern  the 4 pieces (front, back, 2 sleeves) drawn from the same numbers as the 3D (garment.py), cm labels.
  n8n      a workflow graph: Trigger → F13 Draw → F13 Pattern → 3D Sew → PDP, nodes as square white cards.

MOTION
  enter    power3.out 18–24 f; move power2.inOut 14–18 f; exit power2.in 10–12 f; camera sine.inOut.
  stagger  4 f between siblings; one hero move per shot, secondaries 60% travel, +4 f late.

SHOTS (frames)
  1  0–120     MARK: plum ground; the F13SHION wordmark is cut from cloth: its letters split along seam lines into
               pattern pieces that slide apart, revealing the sky. Read: "F13SHION".
  2  120–300   DESCRIBE: a voice line becomes text in one white field; the n8n graph lights node by node, each node
               producing its output (sketch thumb, pattern thumb, 3D thumb, PDP thumb). Read: "Say it."
  3  300–450   SKETCH: the hand sketch photo; a scan bar passes; clean vector lines draw over it, then the paper
               falls away. Read: "Or sketch it."
  4  450–690   PATTERN: the vector flat splits into the 4 pieces, measurements tick in, seams pair up by colour,
               the F13 print lands on the front piece, grading XS–XL nests. Read: "Exact pattern. Every size."
  5  690–1050  SEW: Blender — the same pieces, flat, fly onto the chrome mannequin, seam lines pull shut, the tee
               drapes; camera arcs 35°. Read: "Sewn in 3D."
  6  1050–1320 EDIT: split screen, pattern left / 3D right; the cursor drags the hem up 8 cm and the sleeve up 5 cm,
               picks cobalt and the F13 monogram; the 3D follows on the same frames. Read: "Edit 2D. 3D follows."
  7  1320–1590 PDP: the 3D tee becomes the product photo; the product page builds: gallery, title, price, sizes,
               "Add to bag", a "3D" view chip. Read: "Live on your product page."
  8  1590–1800 END: the wordmark is sewn back together; "Powered by F13 × n8n"; "Describe. Pattern. Sew. Sell."

BANNED: dark void ground; glow, bloom, flares, particles; glass blur cards; everything centred; everything fading in
        at once; text moving while read; corner labels/HUD decoration; three cards in a row; logo docked in a corner;
        typing into a prompt box as the opener; app screenshots or any existing app asset.

QA: frames 60, 200, 380, 600, 760, 900, 1040, 1180, 1300, 1450, 1700, 1790.
