// POST /api/render { image: PNG data URL of the 3D view, prompt } -> { png: image data URL, source, ms, cached }
// Person C. Turns the 3D drape into a studio photo. Tries, in order, and never fails:
//   1. Astra       only with ASTRA_API_KEY and its documentation; we have no docs, so it is skipped (no made-up API).
//   2. Gemini      image + text -> image, Google's native Interactions API (POST /v1beta/interactions, model
//                  gemini-nano-banana-2.1 as recommended on aistudio.google.com/docs/image-generation, 28 Nov 2026).
//                  server/ai.ts only covers the OpenAI-compatible endpoint, so the native call lives here.
//   3. F13 photo   draw({ request, photo: true }) from server/f13.ts with a description of the garment.
//                  Known limit: draw() takes no abort signal, so after our deadline F13 may still finish in the
//                  background (its answer then lands in F13's own cache).
//   4. mocks/render.png.
// Every answer is cached in cache/render-<sha1 of prompt + image>.json; CACHE_ONLY=1 serves only from it
// (and the mock on a miss). The whole chain stays under ~28 s.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import { GEMINI_BASE, geminiAuthHeaders } from "../ai.ts";
import { providerFetch } from "../provider.ts";
import { UsageCall, responseUsage, disposition, truncated, InferenceControlError } from "../usage.ts";
import { CACHE_DIR, draw } from "../f13.ts";

export const RENDER_MODEL = process.env.AI_MODEL_RENDER ?? "gemini-nano-banana-2.1";
const BUDGET_MS = 28_000;
/** Last resort if mocks/render.png cannot be read: a 1×1 light pixel. */
const TINY_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const MOCK = path.resolve(import.meta.dirname, "../../mocks/render.png");

type Source = "astra" | "gemini" | "f13" | "mock";
interface Result { png: string; source: Source }

const router = Router();

router.post("/render", async (req, res) => {
  const t0 = Date.now();
  const image = typeof req.body?.image === "string" ? req.body.image : "";
  const prompt = typeof req.body?.prompt === "string" && req.body.prompt.trim() ? req.body.prompt.trim() : "studio product photo of a shirt on a mannequin";
  const key = createHash("sha1").update(prompt).update("\n").update(image).digest("hex");
  const file = path.join(CACHE_DIR, `render-${key}.json`);
  const tried: string[] = [];

  try {
    const hit = JSON.parse(await readFile(file, "utf8")) as Result;
    disposition("render", "cache_hit"); return res.json({ ...hit, cached: true, ms: Date.now() - t0 });
  } catch { /* miss */ }

  let result: Result | null = null;
  if (process.env.CACHE_ONLY !== "1") {
    const left = () => BUDGET_MS - (Date.now() - t0);
    // 1. Astra: no documentation available, so never called.
    tried.push(process.env.ASTRA_API_KEY ? "astra: skipped (no API documentation)" : "astra: no key");
    // 2. Gemini
    if (image.startsWith("data:image/")) {
      try { result = { png: await gemini(image, prompt, Math.min(22_000, left())), source: "gemini" }; }
      catch (e) { if (e instanceof InferenceControlError) { res.status(e.status).json({ error: e.message }); return; } tried.push(`gemini: ${(e as Error).message}`); }
    } else tried.push("gemini: no input image");
    // 3. F13 photo
    if (!result && left() > 2_000) {
      try {
        const r = await withTimeout(draw({ request: f13Request(prompt), photo: true }), left() - 500);
        if (!r.png) throw new Error("F13 answered without a photo");
        result = { png: r.png.startsWith("data:") ? r.png : `data:image/png;base64,${r.png}`, source: "f13" };
      } catch (e) { tried.push(`f13: ${(e as Error).message}`); }
    }
  } else tried.push("CACHE_ONLY=1: cache miss");

  if (result) {
    try {
      await mkdir(CACHE_DIR, { recursive: true });
      await writeFile(file, JSON.stringify({ ...result, prompt, savedAt: new Date().toISOString() }));
    } catch (e) { console.warn(`[render] could not cache the answer: ${(e as Error).message}`); }
  } else {
    try { result = { png: `data:image/png;base64,${(await readFile(MOCK)).toString("base64")}`, source: "mock" }; }
    catch { result = { png: TINY_PNG, source: "mock" }; }
  }
  console.log(`[render] ${result.source} in ${Date.now() - t0} ms${tried.length ? ` (${tried.join("; ")})` : ""}`);
  res.json({ ...result, cached: false, ms: Date.now() - t0, tried });
});

async function gemini(image: string, prompt: string, timeout: number): Promise<string> {
  const m = /^data:(image\/[a-z+]+);base64,(.*)$/s.exec(image);
  if (!m) throw new Error("input image is not a base64 data URL");
  const account = new UsageCall("gemini", RENDER_MODEL, "render", "image");
  const r = await providerFetch("gemini", `${GEMINI_BASE}/interactions`, {
    method: "POST",
    signal: AbortSignal.timeout(Math.max(1_000, timeout)),
    headers: { "Content-Type": "application/json", ...geminiAuthHeaders() },
    body: JSON.stringify({
      model: RENDER_MODEL,
      input: [
        { type: "text", text: prompt },
        { type: "image", mime_type: m[1], data: m[2] },
      ],
      response_format: { type: "image", aspect_ratio: "3:4", mime_type: "image/jpeg" },   // the only one Gemini accepts
    }),
  }, { maxRetries: 0, account });
  const j: unknown = await r.json().catch(() => ({}));
  responseUsage(r)?.finish((j as any).usage ?? (j as any).usageMetadata, undefined, r.ok ? "success" : "http_error", r.status);
  if ((j as any).status === "incomplete" || (j as any).candidates?.some((c: any) => c.finishReason === "MAX_TOKENS")) throw truncated();
  if (!r.ok) {
    const err = (j as { error?: { message?: string } })?.error?.message ?? r.statusText;
    throw new Error(`${r.status} ${err}`.slice(0, 200));
  }
  const img = findImage(j);
  if (!img) throw new Error("answer without an image");
  return `data:${img.mime};base64,${img.data}`;
}

/** The image in an Interactions answer (output_image, or an image block in steps[].content), wherever it sits. */
function findImage(j: unknown): { data: string; mime: string } | null {
  const seen = new Set<unknown>();
  const walk = (v: unknown): { data: string; mime: string } | null => {
    if (!v || typeof v !== "object" || seen.has(v)) return null;
    seen.add(v);
    const o = v as Record<string, unknown>;
    const mime = (o.mime_type ?? o.mimeType) as string | undefined;
    if (typeof o.data === "string" && o.data.length > 100 && (o.type === "image" || mime?.startsWith("image/")))
      return { data: o.data, mime: mime ?? "image/png" };
    for (const k of ["output_image", "outputImage", "inlineData", "inline_data"]) {
      const hit = walk(o[k]);
      if (hit) return hit;
    }
    for (const x of Object.values(o)) { const hit = walk(x); if (hit) return hit; }
    return null;
  };
  return walk(j);
}

/** F13 draws from words only: the garment part of the prompt, asked as a photo. */
function f13Request(prompt: string): string {
  const garment = prompt.split(/\.\s/)[0].replace(/^studio product photo[^:]*:\s*/i, "");
  return `a realistic studio product photo of ${garment}, on a mannequin, plain light background`;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out after ${Math.round(ms / 1000)} s`)), Math.max(0, ms));
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export default router;
