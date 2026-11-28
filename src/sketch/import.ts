// STUB (v2). The Sketch subchat replaces this: an SVG file is indexed as-is; an image (photo, scan, hand
// drawing) goes to POST /api/import, where Gemini vision describes it and F13 redraws it as a clean vector.
import type { Sketch } from "../contract";
import { initialState } from "../store";

export interface ImportResult { sketch: Sketch; brief: string }

export async function importSketch(_file: File): Promise<ImportResult> {
  await new Promise((r) => setTimeout(r, 1000));
  return { sketch: { ...initialState.sketch!, source: "import" }, brief: initialState.spec.brief };
}
