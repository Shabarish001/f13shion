// Stage 2: brief -> F13 drawing -> Sketch. Calls our server (POST /api/draw), never F13 directly.
// The server rewrites the brief (any language, any garment) into an English drawing request with Gemini.
import type { Garment, Sketch } from "../contract";
import { store } from "../store";
import { indexParts, nameButtons } from "./indexParts";
import { detectGarment, type View } from "./request";
import { dropRuledOut, markRuledOut } from "./suppress";
import { setOriginal, setSketchUi, sketchUi } from "./state";

export { briefToRequest } from "./request";

export interface SketchOptions {
  labels?: boolean;            // ask F13 to name the parts in the drawing
  language?: string;           // language of those names, e.g. "es"
  view?: View;                 // "front" (default) or "back"
}

export interface DrawResponse {
  svg: string; request: string; garment: Garment | null; cached: boolean; ms: number;
  description?: string; describeMs?: number; describeModel?: string;
  png?: string;                // base64, only with photo: true
}

/** POST /api/draw with a human error on failure. `body` is { brief } or { request }, plus options. */
export async function postDraw(body: Record<string, unknown>): Promise<DrawResponse> {
  let res: Response;
  try {
    res = await fetch("/api/draw", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach the server. Is `npm run dev` running?");
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Drawing failed (${res.status}).`);
  return j as DrawResponse;
}

export function toSketch(r: Pick<DrawResponse, "svg" | "request" | "garment">, source: Sketch["source"] = "f13", brief = ""): Sketch {
  const svg = markRuledOut(nameButtons(r.svg), brief);
  return { svg, parts: dropRuledOut(indexParts(svg, r.garment), brief, r.garment), source, request: r.request };
}


export async function generateSketch(brief: string, opts: SketchOptions = {}): Promise<Sketch> {
  if (!brief.trim()) throw new Error("Describe the garment first.");
  setSketchUi({ stage: "Drawing your design…" });
  try {
    const r = await drawWithPhoto({ brief, labels: opts.labels, language: opts.language, view: opts.view });
    // A new design: front view, no stale back view, no imported original.
    setOriginal(null);
    setSketchUi({ view: "front", back: null, backError: null, importDescription: null, garment: r.garment ?? detectGarment(brief) });
    const sketch = toSketch(r, "f13", brief);
    if (r.png) setSketchUi({ photos: { ...sketchUi().photos, [sketch.svg]: `data:image/png;base64,${r.png}` } });
    return sketch;
  } finally {
    setSketchUi({ stage: null });
  }
}

/**
 * The drawing with its photo (F13 also returns a picture that lines up with the SVG). The photo is a bonus: when it
 * cannot be had (demo mode with only the plain drawing saved, or F13 fails on it), the drawing is asked without it.
 */
async function drawWithPhoto(body: Record<string, unknown>): Promise<DrawResponse> {
  try {
    return await postDraw({ ...body, photo: true });
  } catch {
    return postDraw(body);       // if this fails too, its message is the one to show
  }
}

/** Draw (or fetch from cache) the other view of the current drawing. Kept in the panel's own state. */
export async function drawBackView(front: Sketch): Promise<Sketch> {
  const ui = sketchUi();
  if (!front.request) throw new Error("This drawing has no F13 request, so there is no back view to draw.");
  if (ui.back?.forRequest === front.request) return ui.back.sketch;
  setSketchUi({ backBusy: true, backError: null });
  try {
    const r = await postDraw({ request: front.request, view: "back" });
    const sketch = { ...toSketch({ ...r, garment: ui.garment ?? r.garment }, front.source, store().brief), source: front.source };
    setSketchUi({ back: { forRequest: front.request, sketch } });
    return sketch;
  } catch (e) {
    setSketchUi({ backError: e instanceof Error ? e.message : String(e) });
    throw e;
  } finally {
    setSketchUi({ backBusy: false });
  }
}
