// POST /api/draw: words -> F13 drawing. Owned by the Sketch subchat.
//   { brief, view? }    a designer brief in any language: Gemini rewrites it as an English drawing request
//                       (cached in cache/describe/), then F13 draws it. The brief's own garment is kept.
//   { request, view? }  an exact F13 request (edit loop, factory pack). view swaps "front view"/"back view".
//   labels?, language?, photo?  passed to F13.
// -> { svg, png?, cached, ms, request, description?, garment, describeMs?, describeModel? }
// Errors -> { error } with a human message; 422 from F13 becomes "F13 couldn't draw that...".
import { Router } from "express";
import { ai, FAST, MODELS } from "../ai.ts";
import { cachedJson, draw, F13Error } from "../f13.ts";
import type { Garment } from "../../src/contract.ts";
import { briefToDescription, detectGarment, negatedParts, GARMENTS, requestFor, withClosure, withView, type View } from "../../src/sketch/request.ts";

/** Brief -> drawing request. Simple translation + rewrite: flash-lite matched Pro-class quality at ~0.8 s. */
export const DESCRIBE_MODEL = process.env.AI_MODEL_SKETCH_REQUEST ?? MODELS.fast;

const DESCRIBE_SYSTEM = `You turn a fashion brief (any language) into an English drawing request for a flat technical fashion sketch.
Return the garment type and a description: one English noun phrase starting with "a" or "an" that names the garment, its colour, fabric and every design detail in the brief (collar, neckline, sleeves, length, closure, pockets, cuffs, fit, print, trims).
Keep the brief's garment. Translate, don't embellish: never add details the brief does not give. No view, no background, no person, no model.
If the brief names no garment, pick the garment it most likely means.
The drawing model ignores negations: never write "no X", "without X" or "X-less". Describe what IS there instead:
"no buttons" -> "a plain pullover front" (a popover/pullover style with a plain front), "no pockets" -> "a clean plain chest",
"no collar" -> "a simple round neckline" or "a band neckline", "no sleeves" -> "sleeveless". Leave the ruled-out part out entirely.`;

// Briefs with a negation ("no buttons") were rewritten by an older prompt that kept the negation, which F13
// ignores; key them afresh. Other briefs keep their cached rewrites (and so the demo cache still hits).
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
    const { value, cached } = await cachedJson<Described>("describe", `${DESCRIBE_MODEL}\n${negatedParts(key).length ? NEGATION_KEY : ""}${key}`, async () => {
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

/** Express handler body shared with tests: everything except HTTP. */
export async function drawFromBody(body: Record<string, unknown>) {
  const view: View = body.view === "back" ? "back" : "front";
  const opts = {
    labels: Boolean(body.labels),
    language: typeof body.language === "string" && body.language ? body.language : undefined,
    photo: Boolean(body.photo),
  };
  if (typeof body.request === "string" && body.request.trim()) {
    const request = body.view ? withView(body.request.trim(), view) : body.request.trim();
    const r = await draw({ request, ...opts });
    return { svg: r.svg, png: r.png, cached: r.cached, ms: r.ms, request, garment: detectGarment(request) };
  }
  if (typeof body.brief === "string" && body.brief.trim()) {
    const d = await describeBrief(body.brief);
    const description = withClosure(d.description, body.brief, d.garment);
    const request = requestFor(description, view);
    const r = await draw({ request, ...opts });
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
