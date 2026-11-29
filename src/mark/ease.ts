// Ease across the chest, on the garment only. set_measurement("chest") changes the BODY the pattern is drafted for,
// and the 3D shapes its person to that body (src/three/scene.ts), so garment and person grew together and the fit
// map didn't move: the 3D's "Add 2 cm ease" did nothing visible. Ease lives in spec.features.ease ("+2 cm"), which
// the pattern engine adds over the fit's own ease (engine/draft.ts easeOf); the measurements stay as they are.
// The pattern rebuilds, the 3D settles again on the same person, and the chest band of the fronts and backs flashes.
import type { Piece } from "../contract";
import { store } from "../store";
import { easeOf } from "../pattern/engine/draft";
import { useMark, FLASH_MS, type Dab } from "./markState";

/** The extra ease now (cm). */
export const easeNow = () => easeOf(store().spec.features?.ease);

const BODY = /^(bodice_)?(front|back|front_left|front_right)$|^(front|back)$/;

/** Dabs over the chest band of the fronts and backs (piece cm), for the flash. */
export function chestBand(pieces: Piece[]): Dab[] {
  const out: Dab[] = [];
  for (const p of pieces) {
    if (!BODY.test(p.pattern)) continue;
    const [x0, y0, x1, y1] = p.bbox;
    const h = y1 - y0;
    for (const fy of [0.24, 0.32, 0.4]) for (let x = x0 + 2; x <= x1 - 2; x += 3.5) out.push({ pieceId: p.id, x, y: y0 + h * fy, r: 4 });
  }
  return out;
}

/** The ease a chest pull asks for (cm, even, at least 2). Measured on the studio's hoodie and oxford in M: 2 cm moves
 *  a 3.6 % pull by under 0.1 %, 4 cm takes it to 2.7 %, 6 cm to 2.4 % (under CHEST_PULL, the note goes). */
export const easeFor = (pull: number) => Math.max(2, Math.min(12, Math.round(pull * 75) * 2));

/** Add (or take away) ease across the chest of the garment: one undo step, then the chest band flashes. */
export function addEase(cm: number): { from: number; to: number } {
  const s = store();
  const from = easeNow();
  const to = Math.max(-8, Math.min(20, Math.round((from + cm) * 10) / 10));
  const features = { ...s.spec.features };
  if (to === 0) delete features.ease; else features.ease = `${to > 0 ? "+" : ""}${to} cm`;
  s.setSpec({ ...s.spec, features });   // the store's history records it as one step; the pattern sync rebuilds
  const band = chestBand(store().pieces);
  if (band.length) useMark.setState({ flashDabs: band, flashUntil: performance.now() + FLASH_MS });
  useMark.setState({ last: { text: `Add ${cm} cm ease`, status: "done", note: `chest ease ${from > 0 ? "+" : ""}${from} → ${to > 0 ? "+" : ""}${to} cm on the pattern · body unchanged` } });
  return { from, to };
}

if (typeof window !== "undefined") (window as unknown as { __ease?: unknown }).__ease = { add: addEase, now: easeNow };
