// STUB (Phase 0). The Sketch subchat replaces this with the real F13 call via POST /api/draw.
import type { Sketch } from "../contract";
import { initialState } from "../store";

export async function generateSketch(_brief: string, _opts?: { labels?: boolean; language?: string }): Promise<Sketch> {
  await new Promise((r) => setTimeout(r, 1000));
  return initialState.sketch!;
}
