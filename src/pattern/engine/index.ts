// Person B's pattern engine: spec + measurements in, the contract's pieces and seams out (cm, y down).
// Pure and synchronous (about 1 ms), so it can run on every edit. Reference: patterns/*.py.
import type { Measurements, Piece, Seam, Spec } from "../../contract";
import { build, type Extras } from "./build";
import { draft, draftOptions } from "./draft";

export type { Extras } from "./build";
export { draftOptions } from "./draft";

export interface Pattern { pieces: Piece[]; seams: Seam[] }

export function generatePattern(spec: Partial<Spec>, measurements: Omit<Measurements, "size"> & { size?: string },
  extras?: Extras): Pattern {
  return build(draft(measurements, draftOptions(spec)), extras);
}
