// Topstitching for the eye: a fine dashed line 0.6 cm inside every piece edge (hems, plackets, cuffs, collar,
// seams, the pocket), riding on the cloth. Each stitch point is fixed once in a triangle of the flat mesh
// (barycentric), so it follows the drape every frame at almost no cost.
import * as THREE from "three";
import type { Seam } from "../contract";
import type { PieceObject } from "./scene";
import { isSide, sidePoint, walkSide } from "./seams";

const INSET = 0.6;      // cm from the edge
const DASH = 0.35;      // cm per stitch and per gap
const LIFT = 0.06;      // cm off the surface, along the normal

interface PieceStitches { obj: PieceObject; tri: Int32Array; bary: Float32Array; n: number }

export class Stitches {
  readonly lines: THREE.LineSegments;
  private parts: PieceStitches[] = [];
  private pos: Float32Array;

  constructor(objs: Iterable<PieceObject>, seams: Seam[] = []) {
    // the under piece of a buttoned closure hides its edge under the other front: no stitches there
    const hidden = new Map<string, [number, number][]>();
    for (const s of seams) {
      if (s.type !== "closure" || !s.b || !isSide(s.a)) continue;
      const under = [...objs].find((o) => o.piece.id === s.b!.piece);
      if (!under) continue;
      const w = walkSide(under.piece.outline, s.b);
      const pts: [number, number][] = [];
      for (let i = 0; i <= 40; i++) pts.push(sidePoint(under.piece.outline, w, i / 40));
      hidden.set(under.piece.id, pts);
    }
    let total = 0;
    for (const o of objs) {
      const p = stitchPoints(o, hidden.get(o.piece.id));
      if (p) { this.parts.push(p); total += p.n; }
    }
    this.pos = new Float32Array(total * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2, depthWrite: false }));
    this.lines.raycast = () => {};
    this.lines.renderOrder = 2;
    this.update();
  }

  /** Re-evaluates every stitch on the current cloth (after positions and normals are final). */
  update() {
    let k = 0;
    const out = this.pos;
    for (const s of this.parts) {
      const P = (s.obj.mesh.geometry.getAttribute("position") as THREE.BufferAttribute).array as Float32Array;
      const Nn = (s.obj.mesh.geometry.getAttribute("normal") as THREE.BufferAttribute | undefined)?.array as Float32Array | undefined;
      for (let i = 0; i < s.n; i++) {
        const a = 3 * s.tri[3 * i], b = 3 * s.tri[3 * i + 1], c = 3 * s.tri[3 * i + 2];
        const u = s.bary[3 * i], v = s.bary[3 * i + 1], w = s.bary[3 * i + 2];
        for (let d = 0; d < 3; d++) {
          const nrm = Nn ? Nn[a + d] * u + Nn[b + d] * v + Nn[c + d] * w : 0;
          out[k + d] = P[a + d] * u + P[b + d] * v + P[c + d] * w + nrm * LIFT;
        }
        k += 3;
      }
    }
    const attr = this.lines.geometry.getAttribute("position") as THREE.BufferAttribute;
    attr.needsUpdate = true;
    this.lines.geometry.computeBoundingSphere();
  }

  dispose() {
    this.lines.removeFromParent();
    this.lines.geometry.dispose();
    (this.lines.material as THREE.Material).dispose();
  }
}

function stitchPoints(o: PieceObject, hiddenEdge?: [number, number][]): PieceStitches | null {
  const outline = o.piece.outline;
  const n = outline.length;
  if (n < 3) return null;
  // inset polyline: each outline point moved INSET towards the inside, along the bisector of its two edges
  const inward = (i: number): [number, number] => {
    const [ax, ay] = outline[(i - 1 + n) % n], [bx, by] = outline[i], [cx, cy] = outline[(i + 1) % n];
    const n1 = norm(ay - by, bx - ax), n2 = norm(by - cy, cx - bx);   // left normals of the two edges
    let nx = n1[0] + n2[0], ny = n1[1] + n2[1];
    const l = Math.hypot(nx, ny);
    if (l < 1e-6) { nx = n1[0]; ny = n1[1]; } else { nx /= l; ny /= l; }
    const cos = Math.max(0.35, nx * n1[0] + ny * n1[1]);
    return [nx / cos, ny / cos];
  };
  // which side is inside: test with the longest edge's midpoint
  let side = 1;
  {
    let li = 0, ll = 0;
    for (let i = 0; i < n; i++) { const L = dist(outline[i], outline[(i + 1) % n]); if (L > ll) { ll = L; li = i; } }
    const [ax, ay] = outline[li], [bx, by] = outline[(li + 1) % n];
    const [nx, ny] = norm(ay - by, bx - ax);
    side = inside(outline, (ax + bx) / 2 + nx * 0.2, (ay + by) / 2 + ny * 0.2) ? 1 : -1;
  }
  const inset: [number, number][] = outline.map((p, i) => { const [dx, dy] = inward(i); return [p[0] + dx * INSET * side, p[1] + dy * INSET * side]; });
  // dash samples along the closed inset polyline
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = inset[i], b = inset[(i + 1) % n];
    const L = dist(a, b);
    const m = Math.max(1, Math.round(L / DASH));
    for (let j = 0; j < m; j++) pts.push([a[0] + ((b[0] - a[0]) * j) / m, a[1] + ((b[1] - a[1]) * j) / m]);
  }
  if (pts.length % 2) pts.pop();
  // place each sample in a flat triangle
  const f = o.flat.flat, T = o.flat.tris;
  const tri = new Int32Array(pts.length * 3), bary = new Float32Array(pts.length * 3);
  let k = 0;
  const keep: number[] = [];
  for (let s = 0; s < pts.length; s += 2) {
    if (hiddenEdge && hiddenEdge.some((h) => Math.hypot(h[0] - pts[s][0], h[1] - pts[s][1]) < 1.6)) continue;
    const A = locate(f, T, pts[s][0], pts[s][1]), B = locate(f, T, pts[s + 1][0], pts[s + 1][1]);
    if (!A || !B) continue;            // a dash outside the piece (very narrow parts): skip it
    for (const L of [A, B]) { tri.set(L.t, 3 * k); bary.set(L.w, 3 * k); k++; }
    keep.push(s);
  }
  return { obj: o, tri: tri.slice(0, 3 * k), bary: bary.slice(0, 3 * k), n: k };
}

function locate(f: Float64Array, T: Uint32Array, x: number, y: number): { t: number[]; w: number[] } | null {
  for (let i = 0; i < T.length; i += 3) {
    const p = T[i], q = T[i + 1], r = T[i + 2];
    const ax = f[2 * p], ay = f[2 * p + 1], bx = f[2 * q], by = f[2 * q + 1], cx = f[2 * r], cy = f[2 * r + 1];
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-12) continue;
    const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
    if (u < -1e-6) continue;
    const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
    if (v < -1e-6 || u + v > 1 + 1e-6) continue;
    return { t: [p, q, r], w: [u, v, 1 - u - v] };
  }
  return null;
}

const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const norm = (x: number, y: number): [number, number] => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
function inside(poly: [number, number][], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
