// Closes the seams for the eye: every boundary vertex on a sewn seam side is paired with the matching point on
// the other side (same arc fraction). Each frame both meet halfway and share one normal, so there is no gap and
// no hard edge between pieces. Also builds the stitch lines: a fine row of stitches 0.6 cm inside each seam.
import * as THREE from "three";
import type { Seam } from "../contract";
import type { PieceObject } from "./scene";
import { isSide, seamMatches, sideFraction, sidePoint, walkSide, type Walk } from "./seams";

interface Pair {
  a: PieceObject; va: number;            // the vertex we move
  b: PieceObject; b0: number; b1: number; tb: number;   // the partner point, between two of b's boundary vertices
}

export class SeamWeld {
  private pairs: Pair[] = [];

  constructor(objs: Map<string, PieceObject>, seams: Seam[]) {
    for (const s of seams) {
      if (s.type !== "seam" || !s.b || !isSide(s.a)) continue;
      const A = objs.get(s.a.piece), B = objs.get(s.b.piece);
      if (!A || !B || !A.mesh.visible || !B.mesh.visible) continue;
      const wa = walkSide(A.piece.outline, s.a), wb = walkSide(B.piece.outline, s.b);
      if (!seamMatches(wa.total, wb.total)) continue;   // does not match: leave it open
      this.pairSide(A, s.a, wa, B, s.b, wb);
      this.pairSide(B, s.b, wb, A, s.a, wa);
    }
  }

  private pairSide(A: PieceObject, sa: Parameters<typeof sideFraction>[2], wa: Walk, B: PieceObject, sb: typeof sa, wb: Walk) {
    const fa = A.flat;
    for (let i = 0; i < fa.nBoundary; i++) {
      const f = sideFraction(A.piece.outline, wa, sa, fa.boundaryParam[i]);
      if (f === null) continue;
      const [x, y] = sidePoint(B.piece.outline, wb, f);
      const near = nearestBoundaryEdge(B, x, y);
      if (near) this.pairs.push({ a: A, va: fa.boundary[i], b: B, ...near });
    }
  }

  /** Moves both sides of every seam to meet halfway (positions only). Corners average all their seams. */
  weldPositions() { this.apply(pos, false); }

  /** Averages normals across every seam (after each piece computed its own). */
  weldNormals() { this.apply(nrm, true); }

  private apply(get: (o: PieceObject) => Float32Array, normalize: boolean) {
    // sum of targets per (array, vertex), then one write each: independent of seam order
    const acc = new Map<Float32Array, Map<number, [number, number, number, number]>>();
    for (const p of this.pairs) {
      const A = get(p.a), B = get(p.b);
      const k = 3 * p.va, k0 = 3 * p.b0, k1 = 3 * p.b1, t = p.tb;
      let x = B[k0] + (B[k1] - B[k0]) * t, y = B[k0 + 1] + (B[k1 + 1] - B[k0 + 1]) * t, z = B[k0 + 2] + (B[k1 + 2] - B[k0 + 2]) * t;
      // only close small gaps: two edges far apart are not this seam's to pull (a torn or unmatched seam)
      const P = pos(p.a), Q = pos(p.b);
      const gx = P[k] - (Q[k0] + (Q[k1] - Q[k0]) * t), gy = P[k + 1] - (Q[k0 + 1] + (Q[k1 + 1] - Q[k0 + 1]) * t), gz = P[k + 2] - (Q[k0 + 2] + (Q[k1 + 2] - Q[k0 + 2]) * t);
      if (gx * gx + gy * gy + gz * gz > WELD_MAX * WELD_MAX) continue;
      if (normalize) {
        x += A[k]; y += A[k + 1]; z += A[k + 2];
        const l = Math.hypot(x, y, z);
        if (l < 1e-6) continue;   // facing opposite ways (a fold): leave it
        x /= l; y /= l; z /= l;
      } else { x = (A[k] + x) / 2; y = (A[k + 1] + y) / 2; z = (A[k + 2] + z) / 2; }
      let m = acc.get(A);
      if (!m) acc.set(A, (m = new Map()));
      const e = m.get(k);
      if (e) { e[0] += x; e[1] += y; e[2] += z; e[3]++; } else m.set(k, [x, y, z, 1]);
    }
    for (const [A, m] of acc)
      for (const [k, [x, y, z, n]] of m) {
        if (normalize) { const l = Math.hypot(x, y, z) || 1; A[k] = x / l; A[k + 1] = y / l; A[k + 2] = z / l; }
        else { A[k] = x / n; A[k + 1] = y / n; A[k + 2] = z / n; }
      }
  }
}

const WELD_MAX = 3;   // cm

const pos = (o: PieceObject) => (o.mesh.geometry.getAttribute("position") as THREE.BufferAttribute).array as Float32Array;
const nrm = (o: PieceObject) => (o.mesh.geometry.getAttribute("normal") as THREE.BufferAttribute).array as Float32Array;

function nearestBoundaryEdge(o: PieceObject, x: number, y: number): { b0: number; b1: number; tb: number } | null {
  const f = o.flat.flat, nb = o.flat.nBoundary, B = o.flat.boundary;
  let best = Infinity, out: { b0: number; b1: number; tb: number } | null = null;
  for (let i = 0; i < nb; i++) {
    const p = B[i], q = B[(i + 1) % nb];
    const ax = f[2 * p], ay = f[2 * p + 1], dx = f[2 * q] - ax, dy = f[2 * q + 1] - ay;
    const L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
    const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
    if (d < best) { best = d; out = { b0: p, b1: q, tb: t }; }
  }
  return best < 0.5 ? out : null;
}
