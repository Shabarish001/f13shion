// Measuring helpers for the 2D editor and the inspector: the signed difference between the two sides of a seam
// (the ease one side carries), a sleeve's cap ease split back / front, and lengths along an outline for the ruler.
// Pure functions over the contract's pieces and seams.
import type { Seam, SeamSide } from "../contract";
import { polyLength, walk, type Pt } from "./engine/geometry";
import { isSide } from "./engine/seamCheck";

const r1 = (x: number) => Math.round(x * 10) / 10;
const sgn = (x: number) => (x >= 0 ? "+" : "−") + Math.abs(r1(x)).toFixed(1);

/** The two sewn sides of a seam and b − a (cm), or null for a topstitched / one-sided seam. */
export function seamPair(seam: Seam): { a: SeamSide; b: SeamSide; diff: number } | null {
  if (!isSide(seam.a) || !isSide(seam.b)) return null;
  return { a: seam.a, b: seam.b, diff: seam.b.lengthCm - seam.a.lengthCm };
}

/** "Sleeve (left) +0.5 cm ease" (the longer side, eased in), or "lengths match" within 0.05 cm. */
export function easeText(seam: Seam, nameOf: (pieceId: string) => string): string | null {
  const p = seamPair(seam);
  if (!p) return null;
  if (Math.abs(p.diff) < 0.05) return "lengths match";
  const longer = p.diff > 0 ? p.b : p.a;
  const same = p.a.piece === p.b.piece;
  return `${same ? "one side" : nameOf(longer.piece)} ${sgn(Math.abs(p.diff))} cm ease`;
}

/** The ease seen from one piece: its side minus the other side (cm). Null unless the piece is on exactly one side. */
export function easeFor(seam: Seam, pieceId: string): number | null {
  const p = seamPair(seam);
  if (!p || p.a.piece === p.b.piece) return null;
  if (p.a.piece === pieceId) return -p.diff;
  if (p.b.piece === pieceId) return p.diff;
  return null;
}

/** A sleeve's cap ease: how much longer its cap is than the armhole it's sewn into, in all and split into the back
 *  (yoke + back) and the front. Null for a piece with no armhole seams. */
export function capEase(pieceId: string, seams: Seam[]): { total: number; back: number; front: number } | null {
  if (!/^sleeve/.test(pieceId)) return null;   // only a sleeve has a cap; the bodice sees the same seams from outside
  let back = 0, front = 0, n = 0;
  for (const s of seams) {
    if (!/^armhole_/.test(s.id)) continue;
    const e = easeFor(s, pieceId);
    if (e === null) continue;
    n++;
    if (/front/.test(s.id)) front += e; else back += e;
  }
  return n ? { total: back + front, back, front } : null;
}

export const capEaseText = (c: { total: number; back: number; front: number }) =>
  `cap ${sgn(c.total)} cm ease (back ${sgn(c.back)}, front ${sgn(c.front)})`;

/** Length along the outline from point i to point j, the shorter way round (cm). */
export function alongOutline(outline: Pt[], i: number, j: number): number {
  if (i === j) return 0;
  return Math.min(polyLength(outline, walk(outline.length, i, j, 1)), polyLength(outline, walk(outline.length, i, j, -1)));
}
