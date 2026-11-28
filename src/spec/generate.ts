// STUB (Phase 0). The Spec subchat replaces this with the real call to POST /api/spec.
import type { Sketch, Spec } from "../contract";
import { initialState } from "../store";

export async function generateSpec(brief: string, _parts: Sketch["parts"]): Promise<Spec> {
  await new Promise((r) => setTimeout(r, 1000));
  return { ...initialState.spec, brief };
}
