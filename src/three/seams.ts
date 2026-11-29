// Seam sides as arc-length walks over a piece outline. A side walks the outline from `start` to `end`,
// stepping `dir` and wrapping; a.start meets b.start, a.end meets b.end. Used by the wrap (to snap a piece onto
// the piece it is sewn to) and by the cloth (seam constraints).
import type { Piece, Seam, SeamSide } from "../contract";
import { outlineAt } from "./mesh";

export interface Walk {
  idx: number[];       // outline indices visited, start..end
  cum: number[];       // arc length at each visited index
  total: number;
}

export function isSide(s: Seam["a"]): s is SeamSide {
  return (s as SeamSide).start !== undefined;
}

export function walkSide(outline: [number, number][], side: SeamSide): Walk {
  const n = outline.length;
  const idx = [side.start];
  const cum = [0];
  let i = side.start, total = 0;
  for (let guard = 0; guard < n && i !== side.end; guard++) {
    const j = (((i + side.dir) % n) + n) % n;
    total += Math.hypot(outline[j][0] - outline[i][0], outline[j][1] - outline[i][1]);
    idx.push(j); cum.push(total);
    i = j;
  }
  return { idx, cum, total };
}

/** Flat point at arc fraction f (0..1) along the side. */
export function sidePoint(outline: [number, number][], w: Walk, f: number): [number, number] {
  const s = Math.max(0, Math.min(1, f)) * w.total;
  let k = 0;
  while (k < w.cum.length - 2 && w.cum[k + 1] < s) k++;
  const seg = w.cum[k + 1] - w.cum[k];
  const t = seg > 0 ? (s - w.cum[k]) / seg : 0;
  const a = outline[w.idx[k]], b = outline[w.idx[k + 1] ?? w.idx[k]];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Arc fraction of outline parameter p (i + t on edge i→i+1) on this side, or null if p is not on it. */
export function sideFraction(outline: [number, number][], w: Walk, side: SeamSide, p: number): number | null {
  const n = outline.length;
  const eps = 1e-6;
  if (w.total <= 0) return null;
  for (let j = 0; j + 1 < w.idx.length; j++) {
    const i0 = w.idx[j];
    const e = side.dir === 1 ? i0 : (((i0 - 1) % n) + n) % n;   // outline edge e: e → e+1
    const len = w.cum[j + 1] - w.cum[j];
    for (const q of [p, p + n, p - n]) {
      if (q < e - eps || q > e + 1 + eps) continue;
      const t = Math.max(0, Math.min(1, q - e));
      const along = side.dir === 1 ? t : 1 - t;
      return (w.cum[j] + along * len) / w.total;
    }
  }
  return null;
}

/** Two sides close enough in length to be sewn shut (deliberate ease is far below this; a hand edit may not be). */
export function seamMatches(la: number, lb: number): boolean {
  return Math.abs(la - lb) <= Math.max(7, 0.25 * Math.max(la, lb));
}

export interface SideRef { seam: Seam; side: SeamSide; other: SeamSide; isA: boolean }

/** Every sewn seam side (type "seam" or "closure") that belongs to this piece. */
export function sidesOf(pieceId: string, seams: Seam[]): SideRef[] {
  const out: SideRef[] = [];
  for (const s of seams) {
    if (!s.b || !isSide(s.a)) continue;
    if (s.a.piece === pieceId) out.push({ seam: s, side: s.a, other: s.b, isA: true });
    if (s.b.piece === pieceId) out.push({ seam: s, side: s.b, other: s.a, isA: false });
  }
  return out;
}

export function pieceMap(pieces: Piece[]): Map<string, Piece> {
  return new Map(pieces.map((p) => [p.id, p]));
}

/** Closest sewn seam to flat point `(fx, fy)` on `piece` within `maxCm`, or null. */
export function pickSeamAt(piece: Piece, seams: Seam[], fx: number, fy: number, maxCm = 1.8): Seam | null {
  let bestD2 = maxCm * maxCm;
  let best: Seam | null = null;
  for (const s of seams) {
    if (s.type !== "seam" || !s.b || !isSide(s.a)) continue;
    for (const side of [s.a, s.b]) {
      if (side.piece !== piece.id) continue;
      const w = walkSide(piece.outline, side);
      for (let j = 0; j + 1 < w.idx.length; j++) {
        const a = piece.outline[w.idx[j]], b = piece.outline[w.idx[j + 1]];
        const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
        const t = L2 > 0 ? Math.max(0, Math.min(1, ((fx - a[0]) * dx + (fy - a[1]) * dy) / L2)) : 0;
        const d2 = (a[0] + dx * t - fx) ** 2 + (a[1] + dy * t - fy) ** 2;
        if (d2 < bestD2) { bestD2 = d2; best = s; }
      }
    }
  }
  return best;
}

export { outlineAt };
