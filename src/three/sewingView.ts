// "Show sewing" (CLO3D's sewing lines) and the topstitch thread style: a local view option shared by the 3D
// (src/three/stitch.ts) and the 2D pattern editor, plus one colour per seam so both draw a seam alike.
// No three.js here: the 2D editor imports it.
import { create } from "zustand";
import type { Seam } from "../contract";

export interface ThreadStyle {
  /** "auto": tone on tone (the fabric's colour, darker); or a hex colour. */
  color: string;
  widthMm: number;
  /** Stitch length (mm): 2.5-3 for shirts, 3.5-4 for denim. */
  stitchMm: number;
  /** A second row 6 mm further in (jeans, workwear). */
  double: boolean;
}

export const useSewing = create<{ show: boolean; thread: ThreadStyle; selectedId: string | null; hoveredId: string | null }>(() => ({
  show: false,
  thread: { color: "auto", widthMm: 0.9, stitchMm: 3, double: false },
  selectedId: null,
  hoveredId: null,
}));

/** The seams drawn as sewing lines, in order: their index gives the colour and the number. */
export function sewnSeams(seams: Seam[]): Seam[] {
  // buttoned fronts are not sewn (CLO3D shows no sewing line for a button closure)
  return seams.filter((s) => s.b && "start" in s.a && s.type === "seam");
}

/** Hue, saturation, lightness of seam i (golden-angle hues, saturated like CLO's sewing lines). */
export function seamHsl(i: number): [number, number, number] {
  return [(((i * 0.381966) % 1) + 0.02) % 1, 0.85, 0.5];
}

export function seamCss(i: number): string {
  const [h, s, l] = seamHsl(i);
  return `hsl(${Math.round(h * 360)} ${s * 100}% ${l * 100}%)`;
}

if (typeof window !== "undefined") (window as unknown as { __sewing?: typeof useSewing }).__sewing = useSewing;   // scripted checks
