// Stage 2: brief -> F13 drawing -> Sketch { svg, parts }. Calls our server (POST /api/draw), never F13 directly.
import type { Sketch } from "../contract";
import { indexParts } from "./indexParts";

export interface SketchOptions {
  labels?: boolean;            // ask F13 to name the parts in the drawing
  language?: string;           // language of those names, e.g. "es"
}

const GARMENT = /\b(shirt|blouse|overshirt|camisa|hemd|chemise)\b/i;

/**
 * Turn a brief into a drawing request: the garment, colour and details, front view, laid flat.
 * "Light blue oxford shirt, button-down collar, chest pocket" ->
 * "a men's light blue oxford shirt with button-down collar and chest pocket, front view, laid flat".
 * Deterministic, so the same brief always hits the same cache entry.
 */
export function briefToRequest(brief: string): string {
  const chunks = brief
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/g, "")
    .split(/[,;]| with /i)
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  if (!chunks.length) return "";
  let head = chunks[0];
  if (!GARMENT.test(head)) head = `${head} shirt`.trim();
  const details = chunks.slice(1);
  const withPart = details.length
    ? ` with ${details.length > 1 ? `${details.slice(0, -1).join(", ")} and ${details.at(-1)}` : details[0]}`
    : "";
  return `a men's ${head}${withPart}, front view, laid flat`;
}

export async function generateSketch(brief: string, opts: SketchOptions = {}): Promise<Sketch> {
  const request = briefToRequest(brief);
  if (!request) throw new Error("Describe the shirt first.");
  let res: Response;
  try {
    res = await fetch("/api/draw", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ request, labels: opts.labels, language: opts.language }),
    });
  } catch {
    throw new Error("Can't reach the server. Is `npm run dev` running?");
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Drawing failed (${res.status}).`);
  const svg: string = j.svg;
  return { svg, parts: indexParts(svg) };
}
