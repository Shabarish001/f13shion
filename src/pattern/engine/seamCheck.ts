// Seam length checks: two edges sewn together should be the same length, except where the difference is
// deliberate (pleats, ease). Used by the engine checks and by the editor to warn after a hand edit.
import type { Seam, SeamSide } from "../../contract";

// Seams whose two sides differ on purpose, and by how much at most (cm). Every other seam: 1.5 cm.
export const SEAM_TOLERANCE: Record<string, number> = {
  yoke_back: 6.5,                                     // 3 cm box pleat at centre back
  cuff_left: 3.5, cuff_right: 3.5,                    // two 2.5 cm pleats at the cuff
  armhole_front_left: 3.5, armhole_front_right: 3.5,  // sleeve cap ease
  neck_front_left: 2, neck_front_right: 2, neck_back: 2,   // neckline eased onto the stand
};
export const DEFAULT_TOLERANCE = 1.5;

export const isSide = (x: Seam["a"] | undefined): x is SeamSide => !!x && "start" in x;

export interface SeamIssue { seamId: string; a: SeamSide; b: SeamSide; diffCm: number; maxCm: number }

/** Sewn seams whose two sides differ by more than they should. */
export function seamIssues(seams: Seam[]): SeamIssue[] {
  const out: SeamIssue[] = [];
  for (const s of seams) {
    if (s.type !== "seam" || !isSide(s.a) || !isSide(s.b)) continue;
    const diffCm = s.a.lengthCm - s.b.lengthCm;
    const maxCm = SEAM_TOLERANCE[s.id] ?? DEFAULT_TOLERANCE;
    if (Math.abs(diffCm) > maxCm + 1e-9) out.push({ seamId: s.id, a: s.a, b: s.b, diffCm, maxCm });
  }
  return out;
}
