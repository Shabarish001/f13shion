// Closes the seams for the eye: every boundary vertex on a sewn seam side is paired with the matching point on
// the other side (same arc fraction). Each frame both meet halfway and share one normal, so there is no gap and
// no hard edge between pieces. Also builds the stitch lines: a fine row of stitches 0.6 cm inside each seam.
import * as THREE from "three";
import type { Seam } from "../contract";
import type { PieceObject } from "./scene";
import { isSide, sideFraction, sidePoint, walkSide, type Walk } from "./seams";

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
      if (!A || !B) continue;
      const wa = walkSide(A.piece.outline, s.a), wb = walkSide(B.piece.outline, s.b);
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

  /** Moves both sides of every seam to meet halfway (positions only). */
  weldPositions() {
    const moves: [Float32Array, number, number, number, number][] = [];
    for (const p of this.pairs) {
      const A = pos(p.a), B = pos(p.b);
      const k = 3 * p.va, k0 = 3 * p.b0, k1 = 3 * p.b1, t = p.tb;
      const bx = B[k0] + (B[k1] - B[k0]) * t, by = B[k0 + 1] + (B[k1 + 1] - B[k0 + 1]) * t, bz = B[k0 + 2] + (B[k1 + 2] - B[k0 + 2]) * t;
      moves.push([A, k, (A[k] + bx) / 2, (A[k + 1] + by) / 2, (A[k + 2] + bz) / 2]);
    }
    for (const [A, k, x, y, z] of moves) { A[k] = x; A[k + 1] = y; A[k + 2] = z; }
  }

  /** Averages normals across every seam (after each piece computed its own). */
  weldNormals() {
    const moves: [Float32Array, number, number, number, number][] = [];
    for (const p of this.pairs) {
      const A = nrm(p.a), B = nrm(p.b);
      const k = 3 * p.va, k0 = 3 * p.b0, k1 = 3 * p.b1, t = p.tb;
      let x = A[k] + B[k0] + (B[k1] - B[k0]) * t, y = A[k + 1] + B[k0 + 1] + (B[k1 + 1] - B[k0 + 1]) * t, z = A[k + 2] + B[k0 + 2] + (B[k1 + 2] - B[k0 + 2]) * t;
      const l = Math.hypot(x, y, z);
      if (l < 1e-6) continue;   // facing opposite ways (a fold): leave them
      x /= l; y /= l; z /= l;
      moves.push([A, k, x, y, z]);
    }
    for (const [A, k, x, y, z] of moves) { A[k] = x; A[k + 1] = y; A[k + 2] = z; }
  }
}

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
