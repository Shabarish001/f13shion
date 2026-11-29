// Where the floating chat sits and whether it is open, kept in this browser (localStorage, guarded: a private window
// just doesn't keep it). The plan card reads `open`: it hides while the chat shows the plan.
export const isOpenOn = (s: FloatPos, screen: string) => s.open[screen] ?? DEFAULT_OPEN[screen] ?? true;
import { create } from "zustand";

const KEY = "f13.floatingChat";
/** `open` per screen: the sketch (and the start page) have the conversation docked already, so it starts folded there. */
/** `x`/`y`: where it was dragged on screens without a work area (start, sketch). `pos`: per work area (the 3D canvas,
 * the pattern canvas, the immersive 3D), so a drag in one layout does not throw it over a panel in another. */
export interface FloatPos { open: Record<string, boolean>; x: number; y: number; pos?: Record<string, { x: number; y: number }> }
export const DEFAULT_OPEN: Record<string, boolean> = { start: false, sketch: false, pattern: false, studio: false, "studio-immersive": true };
function load(): FloatPos | null {
  try { const j = JSON.parse(localStorage.getItem(KEY) ?? "null"); return j && typeof j.x === "number" && typeof j.open === "object" ? j : null; } catch { return null; }
}
export const useFloat = create<FloatPos>()(() => load() ?? { open: { ...DEFAULT_OPEN }, x: -1, y: -1 });
useFloat.subscribe((s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* not kept */ } });
