// generateSpec: brief + sketch parts -> Spec, via POST /api/spec. Re-validates in the browser,
// so nothing invalid can reach the store (a bad answer throws; the pipeline shows it as store.error).
import type { Sketch, Spec } from "../contract";
import { SpecSchema } from "./schema";

export { describeSpec } from "./describe";

/** Where the brief and the drawing disagree (API response only). */
export interface SpecConflict { path: string; brief: string; sketch: string; message: string }
export interface SpecResponse { spec: Spec; model: string; ms: number; attempts: number; cached?: boolean; warning?: string; conflicts?: SpecConflict[] }

export async function requestSpec(brief: string, parts: Sketch["parts"]): Promise<SpecResponse> {
  let res: Response;
  try {
    res = await fetch("/api/spec", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brief, parts }),
    });
  } catch {
    throw new Error("Can't reach the design server. Check that it is running and try again.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Reading the design failed (${res.status}). Try again.`);
  const parsed = SpecSchema.safeParse(body.spec);
  if (!parsed.success) throw new Error("The design details came back incomplete, so the current design is kept.");
  return { ...body, spec: parsed.data };
}

export async function generateSpec(brief: string, parts: Sketch["parts"]): Promise<Spec> {
  const r = await requestSpec(brief, parts);
  if (r.warning) console.warn("[spec]", r.warning);
  return r.spec;
}
