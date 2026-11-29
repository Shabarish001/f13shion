// UI state that belongs to the sketch panel only (not the shared contract): which view is shown, the back
// view's drawing, and the user's original image after an import. Shared between the panel, generate and import.
import { create } from "zustand";
import type { Garment, Sketch } from "../contract";
import type { View } from "./request";

export interface Original { url: string; name: string; kind: "image" | "svg" }

/**
 * F13's photorealistic PNG for a drawing request (photo: true). It lines up with the SVG of the same F13
 * answer. `exact`: `svg` is the Sketch.svg made from that answer (photo asked for with the drawing); else
 * the photo was fetched later and `svg` is F13's own new drawing for it (F13 has no memory: it differs).
 * `png: null`: F13 gave no photo for this request, so the slider stays hidden.
 */
export interface Photo { png: string | null; svg: string; exact: boolean }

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
  /** The garment a new drawing was asked for, while F13 draws it: the stage shows its outline (Ghost.tsx). */
  drawingGarment: Garment | null;
  /** Photos by Sketch.request (kept out of the shared contract: ~1.5 MB each). */
  photos: Record<string, Photo>;
  /** The request whose photo is being fetched, and the last photo error. */
  photoBusy: string | null;
  photoError: string | null;
  /** What a click on a part does. Both select its pattern piece (pattern + 3D highlight it); "recolour" also
   *  opens the colour / print menu. */
  partClick: "select" | "recolour";
}

export const useSketchUi = create<SketchUi>()(() => ({
  view: "front", back: null, backBusy: false, backError: null, original: null, garment: null, importDescription: null, stage: null, drawingGarment: null,
  photos: {}, photoBusy: null, photoError: null, partClick: "recolour",
}));

export const sketchUi = () => useSketchUi.getState();
export const setSketchUi = (patch: Partial<SketchUi>) => useSketchUi.setState(patch);

/** Replace the imported original (revoking the old object URL). */
export function setOriginal(o: Original | null) {
  const prev = sketchUi().original;
  if (prev && prev.url !== o?.url && prev.url.startsWith("blob:")) URL.revokeObjectURL(prev.url);
  setSketchUi({ original: o });
}

/** Remember the photo for a request (only the last few: they are large). */
export function setPhoto(request: string, photo: Photo) {
  const keep = Object.entries(sketchUi().photos).filter(([k]) => k !== request).slice(-5);
  setSketchUi({ photos: Object.fromEntries([...keep, [request, photo]]) });
}
