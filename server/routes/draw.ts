// POST /api/draw: words -> F13 drawing. Owned by the Sketch subchat.
//   { brief, view? }    a designer brief in any language: Gemini rewrites it as an English drawing request
//                       (cached in cache/describe/), then F13 draws it. The brief's own garment is kept.
//   { request, view? }  an exact F13 request (edit loop, factory pack). view "back": the request is rewritten for the
//                       back (backRequest: only what shows from behind, cached in cache/back/); "front" swaps the view.
//   labels?, language?, photo?  passed to F13.
// -> { svg, png?, cached, ms, request, description?, garment, describeMs?, describeModel? }
// Errors -> { error } with a human message; 422 from F13 becomes "F13 couldn't draw that...".
import { Router } from "express";
import { ai, FAST, MODELS } from "../ai.ts";
import { cachedJson, draw, F13Error, peekJson, type DrawOptions } from "../f13.ts";
import type { Garment } from "../../src/contract.ts";
import { briefToDescription, detectGarment, negatedParts, GARMENTS, requestFor, withClosure, withView, type View } from "../../src/sketch/request.ts";

/** Brief -> drawing request. Simple translation + rewrite: flash-lite matched Pro-class quality at ~0.8 s. */
export const DESCRIBE_MODEL = process.env.AI_MODEL_SKETCH_REQUEST ?? MODELS.fast;

const DESCRIBE_SYSTEM = `You turn a fashion brief (any language) into an English drawing request for a flat technical fashion sketch.
Return the garment type and a description: one English noun phrase starting with "a" or "an" that names the garment, its colour, fabric and every design detail in the brief (collar, neckline, sleeves, length, closure, pockets, cuffs, fit, print, trims).
Keep the brief's garment. Translate, don't embellish: never add details the brief does not give. No view, no background, no person, no model.
If the brief names no garment, pick the garment it most likely means.
The drawing model takes words literally, so make each asked detail concrete:
- Lengths as a body landmark: "mini" -> "mid-thigh mini length", "above the knee" -> "above-the-knee length with the hem just above the knee", "knee-length" -> "knee-length with the hem just below the knee", "midi" -> "mid-calf midi length", "maxi"/"floor-length" -> "ankle-length maxi length". Cropped trousers -> "ankle-length cropped legs".
- A skirt that is knee-length or longer -> also say "a long skirt, longer than it is wide" (the drawing model draws skirts short).
- A jumpsuit, trousers or dungarees with no leg length in the brief -> add "long trouser legs reaching the ankles" (shorts and rompers keep short legs).
- Say where and how a detail sits: "patch pockets" -> "patch pockets stitched onto the front", "button placket"/"button front" on a skirt or dress -> "buttons all the way down the centre front", "back slit" -> "a slit at the centre back hem", "sleeve pocket" -> "a zip pocket on the left sleeve".
- Two colours: name which part gets which colour ("a white body with navy sleeve bands").
The drawing model ignores negations: never write "no X", "without X" or "X-less". Describe what IS there instead:
"no buttons" -> "a plain pullover front" (a popover/pullover style with a plain front), "no pockets" -> "a clean plain chest",
"no collar" -> "a simple round neckline" or "a band neckline", "no sleeves" -> "sleeveless". Leave the ruled-out part out entirely.`;

// Bump when DESCRIBE_SYSTEM changes so cached rewrites are made afresh (the demo cache is then re-warmed).
const DESCRIBE_VERSION = "v5-concrete\n";
// Briefs with a negation ("no buttons") were once rewritten keeping the negation, which F13 ignores; keyed apart.
const NEGATION_KEY = "v2-positive\n";

const DESCRIBE_SCHEMA = {
  type: "object", additionalProperties: false, required: ["garment", "description"],
  properties: {
    garment: { type: "string", enum: [...GARMENTS, "other"] },
    description: { type: "string" },
  },
} as const;

export interface Described { garment: Garment | null; description: string; model: string }

/** Brief -> { garment, description }. Cached by brief; falls back to the deterministic rewrite if Gemini fails. */
export async function describeBrief(brief: string): Promise<Described & { ms: number; cached: boolean }> {
  const t0 = Date.now();
  const key = brief.trim().replace(/\s+/g, " ");
  try {
    const { value, cached } = await cachedJson<Described>("describe", `${DESCRIBE_MODEL}\n${DESCRIBE_VERSION}${negatedParts(key).length ? NEGATION_KEY : ""}${key}`, async () => {
      const r = await ai().chat.completions.create({
        model: DESCRIBE_MODEL,
        temperature: 0,
        messages: [{ role: "system", content: DESCRIBE_SYSTEM }, { role: "user", content: key }],
        response_format: { type: "json_schema", json_schema: { name: "drawing_request", strict: true, schema: DESCRIBE_SCHEMA } },
        ...FAST,
      } as Parameters<ReturnType<typeof ai>["chat"]["completions"]["create"]>[0]) as { choices: { message: { content: string | null } }[] };
      const j = JSON.parse(r.choices[0].message.content ?? "{}");
      const description = String(j.description ?? "").trim();
      if (!description) throw new Error("empty description");
      const garment = GARMENTS.includes(j.garment) ? (j.garment as Garment) : detectGarment(key);
      return { garment, description, model: DESCRIBE_MODEL };
    });
    return { ...value, ms: Date.now() - t0, cached };
  } catch (e) {
    console.warn(`[draw] describe fell back to the plain rewrite: ${(e as Error).message}`);
    return { garment: detectGarment(key), description: briefToDescription(key), model: "fallback", ms: Date.now() - t0, cached: false };
  }
}

// ---------- back view ----------
// F13 draws whatever the request names, whatever the view: "a shirt with a chest pocket, back view" gets a pocket on
// the back; a coat with "peak lapels" or a jumpsuit with a "V-neckline" comes back as a second front view; a bow
// blouse came back as its front. So the back request names only what can be seen from behind.

/** The user waits 10-30 s on F13 for the back anyway: take the model that follows the rules best. */
export const BACK_MODEL = process.env.AI_MODEL_SKETCH_BACK ?? MODELS.smart;

const BACK_SYSTEM = `You get a drawing request for the FRONT view of a garment (a flat technical fashion sketch).
Rewrite it as the request for the BACK view of the same garment: one English noun phrase starting with "a" or "an".
Keep: the garment type, colour(s) and which part has which colour, fabric, fit and silhouette, length, sleeves and their shape, cuffs, collar or hood (just "a collar", "a ribbed collar", "a hood"), straps, belt, waistband, hem bands, epaulettes, and every detail that sits at the back or the sides (yoke, back pleat, vent, slit, back pockets, sleeve pockets, back straps, back zip).
Leave out what only the front shows: the shape of the front neckline (V-neck, square, sweetheart, wrap), lapels and revers, single- or double-breasted fronts, front buttons, placket, front zip or fly, front, chest, patch, cargo-front and kangaroo pockets, prints, logos and graphics on the front, bows and ties at the neck, front ruffles, bibs.
Turn dungaree straps into "straps that cross at the back". A collared garment keeps "a collar"; a hooded one keeps "a hood".
Never write "no X" or "without X". No view words, no background, no person.`;
const BACK_VERSION = "v1\n";

/** The garment part of a request: "a red dress with straps, front view, laid flat" -> "a red dress with straps". */
export function garmentPhrase(request: string): string {
  return request.replace(/,?\s*\b(front|back) view\b.*$/i, "").replace(/,?\s*laid flat\b.*$/i, "").trim().replace(/[.,\s]+$/, "");
}

/** Front request -> the back view's F13 request (cached in cache/back/; falls back to a plain view swap). */
export async function backRequest(frontRequest: string): Promise<{ request: string; ms: number; model: string }> {
  const t0 = Date.now();
  const phrase = garmentPhrase(frontRequest);
  try {
    const { value } = await cachedJson<string>("back", `${BACK_MODEL}\n${BACK_VERSION}${phrase}`, async () => {
      const r = await ai().chat.completions.create({
        model: BACK_MODEL,
        temperature: 0,
        messages: [{ role: "system", content: BACK_SYSTEM }, { role: "user", content: phrase }],
        response_format: { type: "json_schema", json_schema: { name: "back_request", strict: true, schema: {
          type: "object", additionalProperties: false, required: ["description"], properties: { description: { type: "string" } },
        } } },
        ...FAST,
      } as Parameters<ReturnType<typeof ai>["chat"]["completions"]["create"]>[0], { timeout: 20_000 }) as { choices: { message: { content: string | null } }[] };
      const d = String(JSON.parse(r.choices[0].message.content ?? "{}").description ?? "").trim().replace(/[.\s]+$/, "");
      if (!d) throw new Error("empty back description");
      return d;
    });
    return { request: requestFor(value, "back"), ms: Date.now() - t0, model: BACK_MODEL };
  } catch (e) {
    console.warn(`[draw] back rewrite fell back to a view swap: ${(e as Error).message}`);
    return { request: withView(frontRequest, "back"), ms: Date.now() - t0, model: "fallback" };
  }
}

// ---------- front view ----------
// The other way round: "a hoodie with a large smiley print on the back, front view" puts the smiley on the FRONT
// (sketch loop, round 1). A request that names something at the back gets a front request without it.
const BACK_DETAIL = /\b(?:on|at|across|to|down) the (?:centre |center |upper |lower )?back\b|\bback (?:print|graphic|logo|motif|embroidery|pocket|pockets|pleat|vent|slit|yoke|zip|zipper|strap|straps|neckline)\b|\b(?:espalda|rücken\w*)\b/i;

const FRONT_SYSTEM = `You get a drawing request for the FRONT view of a garment (a flat technical fashion sketch) that also names details at the back.
Rewrite it as the request for the FRONT view only: one English noun phrase starting with "a" or "an". Keep everything that shows from the front, word for word where you can (garment, colours, fabric, length, sleeves, collar, neckline, closure, front pockets, front prints, trims).
Leave out every detail that sits at the back (back prints and graphics, back pockets, back pleats, vents, slits, back yoke, back zip, crossed back straps).
Never write "no X" or "without X". No view words, no background, no person.`;
const FRONT_VERSION = "v1\n";

/** Front request without back-only details (cached in cache/front/); unchanged when it names none. */
export async function frontRequest(request: string): Promise<string> {
  if (/\bback view\b/i.test(request) || !BACK_DETAIL.test(garmentPhrase(request))) return request;
  const phrase = garmentPhrase(request);
  try {
    const { value } = await cachedJson<string>("front", `${BACK_MODEL}\n${FRONT_VERSION}${phrase}`, async () => {
      const r = await ai().chat.completions.create({
        model: BACK_MODEL, temperature: 0,
        messages: [{ role: "system", content: FRONT_SYSTEM }, { role: "user", content: phrase }],
        response_format: { type: "json_schema", json_schema: { name: "front_request", strict: true, schema: {
          type: "object", additionalProperties: false, required: ["description"], properties: { description: { type: "string" } },
        } } },
        ...FAST,
      } as Parameters<ReturnType<typeof ai>["chat"]["completions"]["create"]>[0], { timeout: 20_000 }) as { choices: { message: { content: string | null } }[] };
      const d = String(JSON.parse(r.choices[0].message.content ?? "{}").description ?? "").trim().replace(/[.\s]+$/, "");
      if (!d) throw new Error("empty front description");
      return d;
    });
    return requestFor(value, "front");
  } catch (e) {
    console.warn(`[draw] front rewrite failed, drawing the request as given: ${(e as Error).message}`);
    return request;
  }
}

// ---------- demo cache compatibility ----------
// Demo mode (CACHE_ONLY=1) replays cache/. Drawings cached before the v3 describe prompt and the back rewrite are
// keyed by the old request wording; when the new wording is not cached yet, replay the old one instead of failing.

/** The request the pre-v3 code would have sent for this brief (from the old describe cache), or null. */
async function legacyRequest(brief: string, view: View): Promise<string | null> {
  const key = brief.trim().replace(/\s+/g, " ");
  const d = await peekJson<Described>("describe", `${DESCRIBE_MODEL}\n${negatedParts(key).length ? NEGATION_KEY : ""}${key}`);
  if (!d) return null;
  return requestFor(withClosure(d.description, brief, d.garment), view);
}

/** draw(), and on a demo-mode cache miss the first of `fallbacks` that is cached. */
async function drawOr(request: string, opts: Omit<DrawOptions, "request">, fallbacks: () => Promise<(string | null)[]>) {
  // Until the demo is re-warmed with the new wording, demo mode replays the old wording first, so every later step
  // (edits, the factory pack) finds the requests it was warmed with. Remove once cache/ holds the new wording.
  if (process.env.CACHE_ONLY === "1" && !process.env.DEMO_NEW_WORDING) {
    for (const alt of await fallbacks()) {
      if (!alt || alt === request) continue;
      try { return { r: await draw({ request: alt, ...opts }), request: alt }; } catch { /* not cached: try the new wording */ }
    }
  }
  try {
    return { r: await draw({ request, ...opts }), request };
  } catch (e) {
    if (!(e instanceof F13Error && e.code === "cache_miss")) throw e;
    for (const alt of await fallbacks()) {
      if (!alt || alt === request) continue;
      try { return { r: await draw({ request: alt, ...opts }), request: alt }; } catch { /* next */ }
    }
    throw e;
  }
}

/** Express handler body shared with tests: everything except HTTP. */
export async function drawFromBody(body: Record<string, unknown>) {
  const view: View = body.view === "back" ? "back" : "front";
  const opts = {
    labels: Boolean(body.labels),
    language: typeof body.language === "string" && body.language ? body.language : undefined,
    photo: Boolean(body.photo),
  };
  if (typeof body.request === "string" && body.request.trim()) {
    const asked = body.request.trim();
    // The back is drawn from its own request (only what shows from behind); `request` stays the front one, so a
    // client holding it can ask for either view again.
    const back = view === "back" ? await backRequest(withView(asked, "front")) : null;
    const plain = body.view ? withView(asked, view) : asked;
    const wanted = back ? back.request : await frontRequest(plain);
    const { r, request: drawnAs } = await drawOr(wanted, opts, async () => [back ? withView(asked, "back") : plain]);
    // The front keeps the full request as its identity (edits, the back view and the photo start from it).
    const drawn = back ? drawnAs : drawnAs === wanted ? plain : drawnAs;
    return { svg: r.svg, png: r.png, cached: r.cached, ms: r.ms, request: drawn, ...(wanted !== drawn && !back ? { drawnRequest: wanted } : {}), garment: detectGarment(asked), ...(back ? { frontRequest: withView(asked, "front"), backMs: back.ms, backModel: back.model } : {}) };
  }
  if (typeof body.brief === "string" && body.brief.trim()) {
    const d = await describeBrief(body.brief);
    const description = withClosure(d.description, body.brief, d.garment);
    const front = requestFor(description, "front");
    const wanted = view === "back" ? (await backRequest(front)).request : await frontRequest(front);
    const { r, request: drawnAs } = await drawOr(wanted, opts, async () => [await legacyRequest(body.brief as string, view)]);
    const request = view === "front" && drawnAs === wanted ? front : drawnAs;
    return {
      svg: r.svg, png: r.png, cached: r.cached, ms: r.ms, request,
      description, garment: d.garment, describeMs: d.ms, describeModel: d.model,
    };
  }
  throw new F13Error("Describe the garment first.", 400, "bad_request");
}

/** F13 / server errors -> HTTP status and a message a designer understands. */
export function sendError(res: import("express").Response, e: unknown) {
  if (e instanceof F13Error) {
    if (e.status === 422) {
      res.status(422).json({ error: "F13 couldn't draw that. Try naming the garment, e.g. \"a red linen dress\".", code: e.code });
      return;
    }
    const status = e.status >= 400 && e.status < 600 ? e.status : 502;
    const message =
      e.status === 429 ? "F13 is busy. Try again in a moment." :
      e.code === "cache_miss" ? "Demo mode: this drawing isn't cached yet. Turn CACHE_ONLY off to draw it live." :
      e.code === "timeout" ? "F13 took too long to draw this. Try again." :
      e.code === "network" ? "Can't reach F13 right now. Check the connection and try again." :
      e.message;
    res.status(status).json({ error: message, code: e.code });
    return;
  }
  console.error("[draw]", e);
  res.status(500).json({ error: "Drawing failed on the server." });
}

const router = Router();

router.post("/draw", async (req, res) => {
  try {
    res.json(await drawFromBody(req.body ?? {}));
  } catch (e) {
    sendError(res, e);
  }
});

export default router;
