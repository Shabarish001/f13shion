// UI state that belongs to the sketch panel only (not the shared contract): which view is shown, the back
// view's drawing, and the user's original image after an import. Shared between the panel, generate and import.
import { create } from "zustand";
import type { Garment, Sketch } from "../contract";
import type { View } from "./request";

export interface Original { url: string; name: string; kind: "image" | "svg" }

interface SketchUi {
  view: View;
  /** The back view, drawn on demand for the current front request. */
  back: { forRequest: string; sketch: Sketch } | null;
  backBusy: boolean;
  backError: string | null;
  /** The file the user imported, shown small next to the redraw. */
  original: Original | null;
  /** The garment the drawing shows (from the brief rewrite or the import), for part fallbacks. */
  garment: Garment | null;
  /** What Gemini read from the last imported file: lets an imported SVG be redrawn by F13 later. */
  importDescription: string | null;
  /** Progress label while a drawing or import runs. */
  stage: string | null;
  /** F13's photo of a drawing (a data URL that lines up with it), by the drawing's SVG, so undo finds it again. */
  photos: Record<string, string>;
}

export const useSketchUi = create<SketchUi>()(() => ({
  view: "front", back: null, backBusy: false, backError: null, original: null, garment: null, importDescription: null, stage: null,
  photos: {},
}));

export const sketchUi = () => useSketchUi.getState();
export const setSketchUi = (patch: Partial<SketchUi>) => useSketchUi.setState(patch);

/** Replace the imported original (revoking the old object URL). */
export function setOriginal(o: Original | null) {
  const prev = sketchUi().original;
  if (prev && prev.url !== o?.url && prev.url.startsWith("blob:")) URL.revokeObjectURL(prev.url);
  setSketchUi({ original: o });
}
