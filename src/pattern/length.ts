// "Make the trousers 10 cm shorter": an exact length change on the garment, not an F13 redraw. The edit router and
// Live both sent length requests to change_design, which redraws the sketch (10-30 s) and an image model doesn't hold
// "10 cm", so the pattern and 3D often didn't move while the voice said it was done. Changing the body measurement
// (inseam) doesn't work either: the 3D person's legs follow it, so garment and person shrink together (see
// src/mark/ease.ts). The length lives on the garment, in spec.features.lengthadjust ("-10 cm"), which the pattern
// engine adds to the leg, skirt or top hem (engine/garments.ts); the body stays as it is.
import { store } from "../store";
import { lengthAdjustOf } from "./engine/draft";
import { lengthChange, LENGTH_GARMENTS } from "./lengthText";
export { lengthChange, LENGTH_GARMENTS };

let note: string | null = null;
/** The last length change's note for the plan card and Live ("legs 10 cm shorter ..."), once. */
export const takeLengthNote = () => { const n = note; note = null; return n; };

/** True when `change` is an exact length change on a garment the engine adjusts: applied to the spec here. */
export function applyLengthChange(change: string): boolean {
  const { spec, setSpec } = store();
  const d = lengthChange(change);
  if (d == null || !LENGTH_GARMENTS.includes(spec.garment)) return false;
  const was = lengthAdjustOf(spec.features?.lengthadjust);
  const to = Math.max(-40, Math.min(40, Math.round((was + d) * 10) / 10));
  const features = { ...(spec.features ?? {}) };
  if (to === 0) delete features.lengthadjust; else features.lengthadjust = `${to > 0 ? "+" : ""}${to} cm`;
  const tallest = () => Math.max(0, ...store().pieces.map((p) => { const ys = p.outline.map((q) => q[1]); return Math.max(...ys) - Math.min(...ys); }));
  const before = tallest();
  setSpec({ ...spec, features });
  // what really changed on the pattern (shorts stop at a 4 cm leg, a top at the waist): say that, not the request
  const moved = Math.round((tallest() - before) * 10) / 10;
  const real = before > 0 && Math.abs(moved) > 0.05 && Math.abs(Math.abs(moved) - Math.abs(to - was)) > 0.6 ? moved : to - was;
  const what = spec.garment === "trousers" || spec.garment === "shorts" || spec.garment === "jumpsuit" ? "legs" : "hem";
  note = Math.abs(real) < 0.05
    ? `the ${what === "legs" ? "legs are" : "hem is"} already as ${d < 0 ? "short" : "long"} as this pattern allows; nothing changed`
    : `${what} ${Math.abs(real)} cm ${real < 0 ? "shorter" : "longer"} on the pattern and 3D${Math.abs(real) + 0.6 < Math.abs(d) ? ` (only ${Math.abs(real)} of the ${Math.abs(d)} cm asked: that's as ${d < 0 ? "short" : "long"} as it goes)` : ""}; the drawing stays as drawn`;
  return true;
}
