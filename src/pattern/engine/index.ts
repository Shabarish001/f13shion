// Person B's pattern engine: spec + measurements in, the contract's pieces and seams out (cm, y down).
// Pure and synchronous (about 1 ms), so it can run on every edit. Reference: patterns/*.py.
// The shirt has its own engine (draft.ts, build.ts, golden-tested against the Python); every other garment is
// drafted in garments.ts from bodice, skirt and trouser blocks.
import type { Measurements, Piece, Seam, Spec } from "../../contract";
import { build, type Extras } from "./build";
import { draft, draftOptions } from "./draft";
import { buildGarment } from "./garments";
import { withHems } from "../allowance";

export type { Extras } from "./build";
export { draftOptions } from "./draft";
export { bodyOf, chartOf, DRAFTED, garmentOptions, OPTIONAL_MEASUREMENTS, WOMEN_GRADING } from "./garments";

export interface Pattern { pieces: Piece[]; seams: Seam[] }

export function generatePattern(spec: Partial<Spec>, measurements: Omit<Measurements, "size"> & { size?: string },
  extras?: Extras): Pattern {
  if (spec.garment && spec.garment !== "shirt") {
    // Hems: skirts and trouser legs 3 cm, jackets and coats 4 cm, a blouse 1.5 cm, other tops 2 cm. A shirt keeps its
    // narrow 1 cm hem (and its uncuffed sleeves already carry their hem in their length).
    const g = spec.garment;
    const { pieces, seams } = buildGarment(spec, measurements, { darts: !!extras?.darts });
    const hem = (p: Piece) => /^(skirt|leg)_/.test(p.pattern) ? 3 : g === "jacket" || g === "coat" ? 4 : g === "blouse" ? 1.5 : 2;
    return { pieces: withHems(pieces, seams, hem), seams };
  }
  return build(draft(measurements, draftOptions(spec)), extras);
}
