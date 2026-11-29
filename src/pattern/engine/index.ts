// Person B's pattern engine: spec + measurements in, the contract's pieces and seams out (cm, y down).
// Pure and synchronous (about 1 ms), so it can run on every edit. Reference: patterns/*.py.
// The shirt has its own engine (draft.ts, build.ts, golden-tested against the Python); every other garment is
// drafted in garments.ts from bodice, skirt and trouser blocks.
import type { Measurements, Piece, Seam, Spec } from "../../contract";
import { build, type Extras } from "./build";
import { draft, draftOptions } from "./draft";
import { buildGarment } from "./garments";

export type { Extras } from "./build";
export { draftOptions } from "./draft";
export { bodyOf, chartOf, DRAFTED, garmentOptions, OPTIONAL_MEASUREMENTS, WOMEN_GRADING } from "./garments";

export interface Pattern { pieces: Piece[]; seams: Seam[] }

export function generatePattern(spec: Partial<Spec>, measurements: Omit<Measurements, "size"> & { size?: string },
  extras?: Extras): Pattern {
  if (spec.garment && spec.garment !== "shirt") return buildGarment(spec, measurements);
  return build(draft(measurements, draftOptions(spec)), extras);
}
