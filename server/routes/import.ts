// POST /api/import  { image: "data:image/...;base64,...", redraw?: boolean, view?: "front"|"back" }
// Gemini vision reads the garment (photo, scan, hand drawing, flat sketch, or a rasterised SVG) and writes a
// brief; with redraw (default) F13 redraws it as a clean vector. Vision results are cached by image bytes.
// -> { brief, garment, description, confidence, visionMs, visionModel, sketch?: { svg, request, cached, ms } }
// Owned by the Sketch subchat.
import { createHash } from "node:crypto";
import { Router } from "express";
import { ai, MODELS } from "../ai.ts";
import { cachedJson, draw, F13Error } from "../f13.ts";
import { InferenceControlError, inferenceErrorTag } from "../usage.ts";
import type { Garment } from "../../src/contract.ts";
import { GARMENTS, requestFor } from "../../src/sketch/request.ts";
import { backRequest, sendError } from "./draw.ts";

/** Import runs once and the user then waits ~15 s on F13 anyway, so take the strongest vision model.
 *  Measured 28 Nov: gemini-4-neon ~10 s, most accurate details (read handwritten notes, "no pockets");
 *  runner-up gemini-3.1-pro-preview ~5 s; gemini-3.8-flash 12-27 s; flash-lite 1.5 s but misses details. */
export const IMPORT_MODEL = process.env.AI_MODEL_IMPORT ?? MODELS.best;
const IMPORT_FALLBACK_MODEL = process.env.AI_MODEL_IMPORT_FALLBACK ?? MODELS.vision;

const SYSTEM = `You are a fashion technical designer. The image shows one garment: a photo, a scan, a hand drawing or a flat sketch.
Return:
- garment: the garment type ("none" if the image shows no garment at all).
- brief: a short designer brief in English, like "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves": garment and colour first (and fabric if you can tell), then the design details (collar or neckline, sleeves, length, closure, pockets, cuffs, fit, print). Read handwritten notes on the drawing and apply what they ask for.
- description: the same garment as one English noun phrase starting with "a" or "an", for redrawing it as a flat technical sketch. Mention colour and every visible design detail.
- confidence: 0 to 1, how sure you are that this is a garment and the details are right.
Describe only what you can see or what the notes say. Ignore the person, pose, background, hanger and mannequin.`;

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["garment", "brief", "description", "confidence"],
  properties: {
    garment: { type: "string", enum: [...GARMENTS, "other", "none"] },
    brief: { type: "string" },
    description: { type: "string" },
    confidence: { type: "number" },
  },
} as const;

interface Vision { garment: Garment | "other" | "none"; brief: string; description: string; confidence: number; model: string }

const MAX_BYTES = 12 * 1024 * 1024;
const MIMES = /^data:(image\/(png|jpeg|webp|gif|heic|heif));base64,([A-Za-z0-9+/=\s]+)$/;

async function readGarment(dataUrl: string): Promise<Vision> {
  const ask = async (model: string): Promise<Vision> => {
    const r = await ai().chat.completions.create({
      model,
      temperature: 0,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: [
          { type: "image_url", image_url: { url: dataUrl } },
          { type: "text", text: "Describe this garment." },
        ] },
      ],
      response_format: { type: "json_schema", json_schema: { name: "garment", strict: true, schema: SCHEMA } },
    } as Parameters<ReturnType<typeof ai>["chat"]["completions"]["create"]>[0], { timeout: 45_000 }) as { choices: { message: { content: string | null } }[] };
    const j = JSON.parse(r.choices[0].message.content ?? "{}");
    return {
      garment: j.garment, brief: String(j.brief ?? "").trim(), description: String(j.description ?? "").trim(),
      confidence: Number(j.confidence ?? 0), model,
    };
  };
  try {
    return await ask(IMPORT_MODEL);
  } catch (e) {
    if (e instanceof InferenceControlError) throw e;
    console.warn(`[import] ${IMPORT_MODEL} failed (${inferenceErrorTag(e)}); trying ${IMPORT_FALLBACK_MODEL}`);
    return ask(IMPORT_FALLBACK_MODEL);
  }
}

const router = Router();

router.post("/import", async (req, res) => {
  const { image, redraw = true, view } = req.body ?? {};
  const m = typeof image === "string" ? image.match(MIMES) : null;
  if (!m) {
    res.status(400).json({ error: "Send a PNG, JPEG, WEBP or HEIC image." });
    return;
  }
  const bytes = Buffer.from(m[3], "base64");
  if (bytes.length > MAX_BYTES) {
    res.status(413).json({ error: "That image is too large (max 12 MB)." });
    return;
  }
  try {
    const t0 = Date.now();
    const hash = createHash("sha1").update(bytes).digest("hex");
    const { value: v, cached: visionCached } = await cachedJson<Vision>("import", `${IMPORT_MODEL}\n${hash}`, () => readGarment(image));
    const visionMs = Date.now() - t0;
    if (v.garment === "none" || !v.description || v.confidence < 0.3) {
      res.status(422).json({ error: "That doesn't look like a garment. Try a photo or drawing of one piece of clothing.", visionMs });
      return;
    }
    const out: Record<string, unknown> = {
      brief: v.brief, garment: GARMENTS.includes(v.garment as Garment) ? v.garment : null,
      description: v.description, confidence: v.confidence, visionMs, visionCached, visionModel: v.model,
    };
    if (redraw) {
      const request = view === "back" ? (await backRequest(v.description)).request : requestFor(v.description, "front");
      const r = await draw({ request });
      out.sketch = { svg: r.svg, request, cached: r.cached, ms: r.ms };
    }
    res.json(out);
  } catch (e) {
    if (e instanceof F13Error) { sendError(res, e); return; }
    console.error("[import]", e);
    res.status(502).json({ error: "Couldn't read that image. Try a clearer photo or a JPEG/PNG." });
  }
});

export default router;
