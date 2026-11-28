// Finished edges: every edge of a piece that is not sewn to another (hems, plackets, cuff and collar edges, the
// pocket) gets the thickness of its turned-under hem, a narrow band folding back 0.3 cm under the edge, so it
// reads as a clean hem and not as a raw cut. The band shares the piece's material and follows the cloth.
import * as THREE from "three";
import type { Seam } from "../contract";
import type { PieceObject } from "./scene";
import { isSide, sidePoint, walkSide } from "./seams";

const THICK = 0.3;   // cm: the folded hem's depth under the edge

interface Band { obj: PieceObject; edges: Int32Array; mesh: THREE.Mesh; pos: Float32Array; nrm: Float32Array }

export class Hems {
  readonly group = new THREE.Group();
  private bands: Band[] = [];

  constructor(objs: Iterable<PieceObject>, seams: Seam[]) {
    this.group.name = "hems";
    for (const o of objs) {
      if (!o.mesh.visible) continue;
      const sewn = sewnPoints(o, seams);
      const f = o.flat.flat, B = o.flat.boundary, n = B.length;
      const free = (v: number) => !sewn.some(([x, y]) => (f[2 * v] - x) ** 2 + (f[2 * v + 1] - y) ** 2 < 0.35 * 0.35);
      const edges: number[] = [];
      for (let i = 0; i < n; i++) { const a = B[i], b = B[(i + 1) % n]; if (free(a) && free(b)) edges.push(a, b); }
      if (!edges.length) continue;
      const m = edges.length / 2;
      const pos = new Float32Array(m * 4 * 3), nrm = new Float32Array(m * 4 * 3), uv = new Float32Array(m * 4 * 2), idx: number[] = [];
      const suv = o.mesh.geometry.getAttribute("uv");
      for (let e = 0; e < m; e++) {
        const [a, b] = [edges[2 * e], edges[2 * e + 1]];
        for (const [k, v] of [[0, a], [1, b], [2, b], [3, a]] as const) { uv[2 * (4 * e + k)] = suv.getX(v); uv[2 * (4 * e + k) + 1] = suv.getY(v); }
        idx.push(4 * e, 4 * e + 1, 4 * e + 2, 4 * e, 4 * e + 2, 4 * e + 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      g.setIndex(idx);
      const mesh = new THREE.Mesh(g, o.material);
      mesh.name = `hem:${o.piece.id}`;
      mesh.raycast = () => {};
      mesh.castShadow = true;
      this.group.add(mesh);
      this.bands.push({ obj: o, edges: Int32Array.from(edges), mesh, pos, nrm });
    }
    this.update();
  }

  /** Re-places every band on the current cloth (after positions and normals are final). */
  update() {
    for (const s of this.bands) {
      const g = s.obj.mesh.geometry;
      const P = g.getAttribute("position").array as Float32Array, N = g.getAttribute("normal").array as Float32Array;
      const E = s.edges, out = s.pos, on = s.nrm;
      for (let e = 0; e < E.length / 2; e++) {
        const a = 3 * E[2 * e], b = 3 * E[2 * e + 1];
        // the band's own normal: across the edge, outwards (edge direction × surface normal)
        const ex = P[b] - P[a], ey = P[b + 1] - P[a + 1], ez = P[b + 2] - P[a + 2];
        const nx = (N[a] + N[b]) / 2, ny = (N[a + 1] + N[b + 1]) / 2, nz = (N[a + 2] + N[b + 2]) / 2;
        let cx = ey * nz - ez * ny, cy = ez * nx - ex * nz, cz = ex * ny - ey * nx;
        const cl = Math.hypot(cx, cy, cz) || 1; cx /= cl; cy /= cl; cz /= cl;
        const q = 12 * e;
        // where the cloth crumples (a hem pooled on the floor) its two normals disagree: no band there, or it
        // would stick out as a spike
        const agree = N[a] * N[b] + N[a + 1] * N[b + 1] + N[a + 2] * N[b + 2] > 0.85 ? 1 : 0;
        for (let d = 0; d < 3; d++) {
          out[q + d] = P[a + d]; out[q + 3 + d] = P[b + d];
          out[q + 6 + d] = P[b + d] - N[b + d] * THICK * agree; out[q + 9 + d] = P[a + d] - N[a + d] * THICK * agree;
        }
        for (let k = 0; k < 4; k++) { on[q + 3 * k] = cx; on[q + 3 * k + 1] = cy; on[q + 3 * k + 2] = cz; }
      }
      s.mesh.geometry.getAttribute("position").needsUpdate = true;
      s.mesh.geometry.getAttribute("normal").needsUpdate = true;
      s.mesh.geometry.computeBoundingSphere();
    }
  }

  setVisible(on: boolean) { this.group.visible = on; }

  dispose() {
    for (const s of this.bands) s.mesh.geometry.dispose();   // the material is the piece's
    this.group.removeFromParent();
  }
}

/** Points along every edge of this piece that is sewn to another piece (flat cm). */
function sewnPoints(o: PieceObject, seams: Seam[]): [number, number][] {
  const pts: [number, number][] = [];
  for (const s of seams) {
    if (s.type !== "seam" || !s.b || !isSide(s.a)) continue;
    for (const side of [s.a, s.b]) {
      if (!isSide(side) || side.piece !== o.piece.id) continue;
      const w = walkSide(o.piece.outline, side);
      const k = Math.max(8, Math.ceil(w.total / 0.25));
      for (let i = 0; i <= k; i++) pts.push(sidePoint(o.piece.outline, w, i / k));
    }
  }
  return pts;
}
