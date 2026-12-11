// POST /api/spec  { brief, parts } -> { spec, model, ms, attempts, warning? }
// Brief (any language, any garment) + the sketch's part names -> a valid contract Spec, via Gemini strict
// structured outputs. Validated with zod; one retry on failure; then the last good spec (or the defaults)
// with a warning (the pipeline keeps the current design and shows the warning).
import { createHash } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import { CACHE_DIR, cachedJson, trySave, alreadySaved } from "../f13.ts";
import { FAST, MODELS, ai } from "../ai.ts";
import { InferenceControlError, inferenceErrorTag } from "../usage.ts";
import type { Sketch, Spec } from "../../src/contract.ts";
import { ModelSpecSchema, PART_NAMES, SpecSchema, defaultSpec, modelJsonSchema, specConflicts, toSpec } from "../../src/spec/schema.ts";
import { FEATURES, GARMENT_RULES } from "../../src/spec/vocab.ts";

/** Brief -> spec runs in the live loop, so it takes the best model that answers in under 2 s.
 *  Measured with src/spec/check.ts; override with AI_MODEL_SPEC. */
export const SPEC_MODEL = process.env.AI_MODEL_SPEC ?? MODELS.fast;
/** Per-attempt timeout. The live loop keeps it short; raise AI_SPEC_TIMEOUT_MS to compare slow models offline. */
const TIMEOUT_MS = Number(process.env.AI_SPEC_TIMEOUT_MS ?? 6000);

const vocab = Object.entries(GARMENT_RULES)
  .map(([g, r]) => `  ${g}: ${r.features.join(", ")}`)
  .join("\n");

export const SYSTEM_PROMPT = `You are a senior fashion technical designer. Turn a client's brief into a design spec.
The brief can be in any language (English, German, Spanish...). Always answer with the schema's English values.

Garment: pick the garment the brief names (Hemd/camisa = shirt, Bluse/blusa = blouse, Kleid/vestido = dress,
Rock/falda = skirt, Hose/pantalón = trousers, kurze Hose/pantalón corto = shorts, Jacke/chaqueta/blazer = jacket,
Mantel/abrigo/trench = coat, Hoodie/Kapuzenpullover/sudadera con capucha = hoodie, Overall/mono = jumpsuit,
T-Shirt/camiseta/tee = t-shirt). If the brief names none, choose the one it suggests most; if nothing, shirt.

Shirt-style fields:
- collar: shirt collars only (button-down, spread, cutaway, mandarin/band/grandad). "none" when the garment has no
  shirt collar: t-shirts, hoodies, skirts, trousers, shorts, most dresses, and jackets/coats with lapels.
- cuff: shirt cuffs only (barrel-1, barrel-2, french). "none" for short or no sleeves and garments without shirt cuffs.
- pocket: chest pockets on any top (shirt, blouse, t-shirt, dress, jacket, coat, jumpsuit): "chest" for one or
  plain chest pockets, "two-flap" for two chest pockets with flaps (e.g. a denim jacket); "none" otherwise. Side, kangaroo, cargo and welt pockets
  go in features.pocket_style.
- sleeve: long, short, three-quarter, or "none" for sleeveless garments and for skirts, trousers and shorts.
- fit: slim, regular, oversized (relaxed/loose/weit/holgado = oversized; tailored/fitted/tailliert/entallado = slim).

Features: a list of "key:value" pairs, only keys that belong to the garment, from this list:
${vocab}
Use what the brief says and the obvious implications (a wrap dress has silhouette "wrap" and closure "wrap tie";
a bomber jacket has style "bomber", cuff_style "ribbed" and hem "ribbed"; a utility jumpsuit has style "utility";
ribbed/elastic cuffs on a jacket, coat, hoodie, dress or blouse go in cuff_style (Spec.cuff is only for shirt cuffs);
smocking, ruffles, shirring, pintucks, embroidery, quilting go in detail (patterns like floral or paisley are a print, not a detail);
a hoodie with Kordelzug has hood "drawstring"; "Kängurutasche" is pocket_style "kangaroo"; "peak lapels" is lapel "peak";
double-breasted is breasted "double"; wide-leg is leg "wide"; high-waisted trousers have rise "high").
Set a feature ONLY when the brief states it or it is the defining trait of the style the brief names. Never fill
in generic defaults the brief does not mention (no "set-in" sleeves, "buttons" on a shirt, "curved" hem, "pullover",
"natural" waist or a silhouette unless asked). A plain shirt brief gives no features at all.

Colours: main_color is the main fabric colour as hex #rrggbb. Translate colour words into a realistic fabric shade
in any language (light blue oxford ~ #9dbdeb, white ~ #f5f5f2, cream ~ #f2ead8, black ~ #1c1c1c, navy ~ #1f2a44,
denim blue ~ #3b5b8a, grey/grau/gris ~ #8a8d91, camel ~ #c19a6b, khaki ~ #c3b091, emerald ~ #1f7a5a, sage ~ #a8b89a,
mint ~ #b8e6cf, burgundy ~ #6d1f2f, olive ~ #6b6b3a, beige ~ #d8c8ad, red/rot/rojo ~ #b3262e, pink ~ #e8a0b0,
pastel pink/rosa pastel ~ #f8c8dc, blush ~ #ecc5c0, lilac/lila/flieder ~ #c8a2c8, lavender ~ #b9a5d6, mustard ~ #c9a227).
Jeans or denim with no colour named are denim blue #3b5b8a, not navy.
part_colors lists only parts whose colour differs (e.g. "white collar on a blue shirt").
Prints: stripes, check (gingham, plaid, tartan, Karo, cuadros) and dots go in prints, with ground colour first,
the parts that carry them (a striped shirt: body, sleeve, collar, cuff, placket) and the repeat width in cm
(pinstripe ~0.3, classic stripe ~1, gingham ~0.6, polka dot spacing ~2). With no stripe colour named, use the main
colour plus a classic mid blue #3b5ba5. Other prints (floral, paisley, animal, camouflage...) go in features.print.

Fabric: the main fabric in English, one or two lowercase words (Seide/seda = silk, Wolle/lana = wool, Leinen/lino =
linen, Baumwolle/algodón = cotton, Jeans/vaquero = denim). If none is named, choose the usual fabric for the garment
(a named style first: bomber nylon, biker leather, trench cotton gabardine, puffer nylon, trucker denim; otherwise
shirt oxford, t-shirt cotton jersey, hoodie cotton fleece, trousers/jacket/coat wool, dress/blouse crepe).

PARTS: you get the parts present in the sketch. The brief wins over the sketch: anything the brief states (a chest
pocket, long sleeves, "no sleeves", "no pocket") holds even if the sketch disagrees. The sketch only fills what the brief
leaves open: a part present in the sketch that the brief does not mention exists; a part the brief does not mention and
the sketch lacks is absent (e.g. no "pocket" part and no pocket in the brief means pocket "none").

NEGATIONS are stated facts: "no buttons"/"buttonless"/"ohne Knöpfe"/"sin botones" means features closure "pullover" (a shirt
or blouse you pull over the head; never a button-down collar then: use spread, or mandarin for a band collar);
"no pocket"/"ohne Tasche"/"sin bolsillo" means pocket "none"; "collarless" means collar "none". Never list a negated value
in assumed, and never add back a part the brief rules out, even if the sketch shows it.

Briefs can have typos, slang and fragments ("blak lether jaket", "smth comfy"): read them generously.
For vague briefs ("make it look expensive", "something for a wedding") make tasteful, specific choices.

WHAT THE BRIEF SAYS: set garment_named, fabric_named and color_named to true only when the brief itself names the
garment, the fabric, or a colour ("jeans" names the garment and the fabric denim but no colour; "no sleeves" names no colour).
Then list in "assumed" every other field you inferred instead of reading it from the brief: "fit" unless the brief says
slim/regular/relaxed/oversized, shirt fields you chose, and every features.* you set that the brief does not state
(e.g. a lining, a length or straps you chose). Do not list values the brief states or directly implies
(a "wrap dress" states features.silhouette; "no sleeves"/"ärmellos"/"sin mangas" states sleeve).
Do not list "none" values forced by the garment.

Defaults for a shirt when the brief does not say: fit regular, cuff barrel-2, sleeve long, collar button-down,
fabric oxford, colour white #f5f5f2.`;

export function userMessage(brief: string, parts: Sketch["parts"]) {
  const names = Object.entries(parts ?? {})
    .filter(([p, ids]) => (PART_NAMES as readonly string[]).includes(p) && ids && ids.length)
    .map(([p]) => p);
  return `Brief: ${brief}\nParts in the sketch: ${names.length ? names.join(", ") : "(unknown, follow the brief)"}`;
}

/** Raw model text -> valid Spec, or throws. Anything invalid never leaves this function. */
export function parseModelAnswer(brief: string, content: string, parts: Sketch["parts"]): Spec {
  const m = ModelSpecSchema.parse(JSON.parse(content));
  return SpecSchema.parse(toSpec(brief, m, parts));
}

// ai() maps reasoning_effort "none" to each model's fastest accepted thinking setting.
async function askModel(brief: string, parts: Sketch["parts"], model: string): Promise<Spec> {
  return askModelOnce(brief, parts, model, FAST.reasoning_effort);
}

async function askModelOnce(brief: string, parts: Sketch["parts"], model: string, reasoning_effort: "none"): Promise<Spec> {
  const res = await ai().chat.completions.create(
    {
      model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userMessage(brief, parts) },
      ],
      response_format: { type: "json_schema", json_schema: { name: "garment_spec", strict: true, schema: modelJsonSchema() } },
      temperature: 0,
      reasoning_effort,
    },
    { timeout: TIMEOUT_MS, maxRetries: 0 },
  );
  const content = res.choices[0]?.message?.content;
  if (!content) throw new Error(`empty answer (${res.choices[0]?.finish_reason ?? "no choice"})`);
  return parseModelAnswer(brief, content, parts);
}

export async function generateSpecServer(brief: string, parts: Sketch["parts"], model = SPEC_MODEL) {
  const t0 = Date.now();
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const spec = await askModel(brief, parts, model);
      return { spec, model, ms: Date.now() - t0, attempts: attempt };
    } catch (e) {
      if (e instanceof InferenceControlError) return { spec: defaultSpec(brief), model, ms: Date.now() - t0, attempts: attempt, warning: e.message };
      lastErr = e;
      console.warn(`[spec] attempt ${attempt} failed:`, inferenceErrorTag(e));
    }
  }
  console.warn("[spec] giving up:", inferenceErrorTag(lastErr));
  return {
    spec: defaultSpec(brief),
    model, ms: Date.now() - t0, attempts: 2,
    warning: "Couldn't read the design details just now, so default details are shown. Try again in a moment.",
  };
}

// ---------- cache: the demo replays offline ----------
// Key: model + brief + the sorted part names (the parts change the spec; their component ids do not).
// File: cache/spec/<sha1 of key>.json, the same format as cachedJson in server/f13.ts.
//   CACHE_ONLY=1: serve from the cache; on a miss try a live call (and cache it), else defaults + a warning.
//   otherwise:    always call live, and save a good answer if this brief has none yet (see alreadySaved).
export function specCacheInput(brief: string, parts: Sketch["parts"], model = SPEC_MODEL) {
  const names = Object.entries(parts ?? {})
    .filter(([p, ids]) => (PART_NAMES as readonly string[]).includes(p) && ids && ids.length)
    .map(([p]) => p).sort();
  return `${model}\n${brief.trim()}\n${names.join(",")}`;
}

let tmpSeq = 0;
async function writeSpecCache(input: string, spec: Spec) {
  const file = path.join(CACHE_DIR, "spec", `${createHash("sha1").update(input).digest("hex")}.json`);
  await trySave("spec", async () => {
    if (await alreadySaved(file)) return;
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${++tmpSeq}.tmp`;
    await writeFile(tmp, JSON.stringify({ input, value: spec, savedAt: new Date().toISOString() }, null, 1));
    await rename(tmp, file);
  });
}

/** The /api/spec answer plus where the brief and the drawing disagree (response only, not the contract). */
export async function specWithCache(brief: string, parts: Sketch["parts"]) {
  const r = await specWithCacheInner(brief, parts);
  return { ...r, conflicts: specConflicts(brief, r.spec, parts) };
}

async function specWithCacheInner(brief: string, parts: Sketch["parts"]) {
  const input = specCacheInput(brief, parts);
  if (process.env.CACHE_ONLY === "1") {
    const t0 = Date.now();
    try {
      const { value, cached } = await cachedJson<Spec>("spec", input, async () => {
        const r = await generateSpecServer(brief, parts);
        if (r.warning) throw new Error(r.warning); // never cache a fallback
        return r.spec;
      });
      const ok = SpecSchema.safeParse(value);
      if (ok.success) return { spec: ok.data, model: SPEC_MODEL, ms: Date.now() - t0, attempts: cached ? 0 : 1, cached };
      console.warn("[spec] cached spec no longer valid; asking live:", ok.error.issues[0]?.message);
    } catch (e) {
      console.warn("[spec] offline miss and no live answer:", inferenceErrorTag(e));
      return {
        spec: defaultSpec(brief), model: SPEC_MODEL, ms: Date.now() - t0, attempts: 0, cached: false,
        warning: "This design isn't in the offline cache and the AI service can't be reached, so its details couldn't be read.",
      };
    }
  }
  const r = await generateSpecServer(brief, parts);
  if (!r.warning) await writeSpecCache(input, r.spec).catch((e) => console.warn("[spec] cache write failed:", e));
  return { ...r, cached: false };
}

const router = Router();

router.post("/spec", async (req, res) => {
  const { brief, parts } = (req.body ?? {}) as { brief?: unknown; parts?: unknown };
  if (typeof brief !== "string" || !brief.trim()) {
    res.status(400).json({ error: "Describe the garment first." });
    return;
  }
  if (brief.length > 2000) {
    res.status(400).json({ error: "That brief is too long; keep it under 2000 characters." });
    return;
  }
  const p = parts && typeof parts === "object" && !Array.isArray(parts) ? (parts as Sketch["parts"]) : {};
  res.json(await specWithCache(brief.trim(), p));
});

/** GET /api/spec/vocab: the controlled vocabulary, for dev pages and other stages. */
router.get("/spec/vocab", (_req, res) => {
  res.json({ features: FEATURES, garments: GARMENT_RULES });
});

export default router;
