// Sewing and topstitching on the 3D garment, riding on the cloth (every point is fixed once in a triangle of the
// flat mesh, barycentric, so it follows the drape every frame at almost no cost):
//  - Sewing lines (CLO3D's signature, "Show sewing"): each seam's two matched sides drawn as coloured ribbons on
//    the cloth, one colour per seam, plus thin connectors between matched points every few cm (long while the
//    pieces are apart, as in the arrange-then-sew intro; nothing once sewn).
//  - Topstitch thread: real thread, only where a garment is topstitched: hems and other free edges (neckline,
//    front edges, collar edge, cuff edge), the overlapping front's placket edge, the yoke, cuff, collar stand,
//    neckband and waistband seams (on that piece's side) and pockets. Each stitch is an instanced dash with a
//    thread colour, width and stitch length, one or two rows. Side seams, armholes and underarms get none.
import * as THREE from "three";
import type { Seam, SeamSide } from "../contract";
import type { PieceObject } from "./scene";
import { isSide, sidePoint, walkSide } from "./seams";
import { seamHsl, sewnSeams, type ThreadStyle, useSewing } from "./sewingView";

export { useSewing };

const SEW_INSET = 0.3;     // cm: the sewing line sits just inside the edge it sews
const SEW_WIDTH = 0.35;    // cm: ribbon width
const SEW_LIFT = 0.12;     // cm off the cloth
const SEW_STEP = 1;        // cm between samples
const CONNECT_EVERY = 4;   // a connector every 4 samples
const ROW1 = 0.6;          // cm from the edge
const ROW2 = 1.2;
const THREAD_LIFT = 0.05;  // cm: the thread sits on the cloth
/** Pieces topstitched along their seams too (on their own side): the seam is pressed onto them. */
const TOPSTITCH_SEAMS = /^(yoke|cuff|collar_stand|neckband|waistband)$/;

/** Points fixed in the flat mesh of one piece: triangle vertices and barycentric weights. */
interface Anchors { obj: PieceObject; tri: Int32Array; bary: Float32Array; n: number }

interface SewTrack { seamId: string; anchors: Anchors; start: number; count: number; color: THREE.Color }

export class Stitches {
  /** Everything this layer draws (the scene adds and removes it as one). */
  readonly lines = new THREE.Group();
  private thread: THREE.InstancedMesh | null = null;
  private threadAnchors: Anchors[] = [];
  private threadPieces: PieceObject[] = [];
  private dashes = 0;
  private sewTracks: SewTrack[] = [];
  private sewAnchors: Anchors[] = [];
  private connectors: { a: number; b: number; seamId: string; color: THREE.Color }[] = [];
  private ribbon: THREE.Mesh | null = null;
  private connect: THREE.LineSegments | null = null;
  private sewPos = new Float32Array(0);
  private sewNrm = new Float32Array(0);
  private style: ThreadStyle;
  private off: () => void;

  constructor(objs: Iterable<PieceObject>, seams: Seam[] = []) {
    const list = [...objs];
    this.style = useSewing.getState().thread;
    this.lines.name = "stitches";
    this.buildThread(list, seams);
    this.buildSewing(list, seams);
    this.applyVisibility();
    this.off = useSewing.subscribe((s, p) => {
      if (s.thread !== p.thread) { this.style = s.thread; this.disposeThread(); this.buildThread(list, seams); }
      this.applyVisibility();
      this.update();
    });
    this.update();
  }

  private applyVisibility() {
    const { show, hoveredId, selectedId } = useSewing.getState();
    const activeId = hoveredId ?? selectedId;
    const vis = show || !!activeId;
    if (this.ribbon) this.ribbon.visible = vis;
    if (this.connect) this.connect.visible = vis;
    if (vis) this.applyHighlightColors(show, activeId);
  }

  private applyHighlightColors(show: boolean, activeId: string | null) {
    const white = new THREE.Color(0xffffff), col = new THREE.Color();
    if (this.ribbon) {
      const attr = this.ribbon.geometry.getAttribute("color") as THREE.BufferAttribute;
      const rc = attr.array as Float32Array;
      for (const t of this.sewTracks) {
        col.copy(t.color);
        if (t.seamId === activeId) col.lerp(white, 0.45);
        else if (activeId && show) col.multiplyScalar(0.55);
        for (let i = 0; i < t.count; i++) {
          const v = t.start + i;
          for (const k of [2 * v, 2 * v + 1]) { rc[3 * k] = col.r; rc[3 * k + 1] = col.g; rc[3 * k + 2] = col.b; }
        }
      }
      attr.needsUpdate = true;
    }
    if (this.connect) {
      const attr = this.connect.geometry.getAttribute("color") as THREE.BufferAttribute;
      const cc = attr.array as Float32Array;
      this.connectors.forEach((c, i) => {
        col.copy(c.color);
        if (c.seamId === activeId) col.lerp(white, 0.45);
        else if (activeId && show) col.multiplyScalar(0.55);
        for (const k of [2 * i, 2 * i + 1]) { cc[3 * k] = col.r; cc[3 * k + 1] = col.g; cc[3 * k + 2] = col.b; }
      });
      attr.needsUpdate = true;
    }
  }

  // ---------- topstitch thread ----------

  private buildThread(objs: PieceObject[], seams: Seam[]) {
    const L = Math.max(0.15, this.style.stitchMm / 10);
    const rows = this.style.double ? [ROW1, ROW2] : [ROW1];
    this.threadAnchors = []; this.threadPieces = [];
    let dashes = 0;
    for (const o of objs) {
      const runs = topstitchRuns(o, seams);
      if (!runs.length) continue;
      const pts: [number, number][] = [];
      for (const run of runs) for (const inset of rows) {
        const line = insetRun(o.piece.outline, run, inset);
        // a dash covers 75% of each stitch length; the gap is where the needle went in
        for (const [s, e] of dashesAlong(line, L, 0.75)) { pts.push(s, e); }
      }
      const a = anchor(o, pts, true);
      if (a.n < 2) continue;
      this.threadAnchors.push(a); this.threadPieces.push(o);
      dashes += a.n >> 1;
    }
    this.dashes = dashes;
    if (!dashes) return;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0, 0.5);       // the dash's base on the cloth, its thickness outwards
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0 });
    const mesh = new THREE.InstancedMesh(geo, mat, dashes);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.raycast = () => {};
    mesh.castShadow = false;
    mesh.name = "topstitch";
    // thread colour per piece
    let k = 0;
    const col = new THREE.Color();
    for (let i = 0; i < this.threadAnchors.length; i++) {
      threadColor(this.threadPieces[i], this.style.color, col);
      for (let d = 0; d < this.threadAnchors[i].n >> 1; d++) mesh.setColorAt(k++, col);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.thread = mesh;
    this.lines.add(mesh);
  }

  private disposeThread() {
    if (!this.thread) return;
    this.thread.removeFromParent();
    this.thread.geometry.dispose();
    (this.thread.material as THREE.Material).dispose();
    this.thread.dispose();
    this.thread = null;
  }

  // ---------- sewing lines ----------

  private buildSewing(objs: PieceObject[], seams: Seam[]) {
    const byId = new Map(objs.map((o) => [o.piece.id, o]));
    const color = new THREE.Color();
    let total = 0, n = 0;
    const sewn = sewnSeams(seams);
    sewn.forEach((s, si) => {
      const A = byId.get((s.a as SeamSide).piece), B = byId.get(s.b!.piece);
      if (!A || !B) return;
      seamColor(si, color);
      const wa = walkSide(A.piece.outline, s.a as SeamSide), wb = walkSide(B.piece.outline, s.b!);
      const m = Math.max(2, Math.round(Math.max(wa.total, wb.total) / SEW_STEP));
      const starts: number[] = [];
      for (const [o, side, w] of [[A, s.a as SeamSide, wa], [B, s.b!, wb]] as const) {
        const pts: [number, number][] = [];
        for (let i = 0; i <= m; i++) pts.push(towardsInside(o.piece.outline, sidePoint(o.piece.outline, w, i / m), SEW_INSET));
        const a = anchor(o, pts, false);
        starts.push(total);
        this.sewAnchors.push(a);
        this.sewTracks.push({ seamId: s.id, anchors: a, start: total, count: a.n, color: color.clone() });
        total += a.n;
        void side;
      }
      // connectors between matched points (both tracks have m + 1 points unless a point fell outside its piece)
      const [ta, tb] = this.sewTracks.slice(-2);
      if (ta.count === m + 1 && tb.count === m + 1) for (let i = 0; i <= m; i += CONNECT_EVERY) this.connectors.push({ a: starts[0] + i, b: starts[1] + i, seamId: s.id, color: ta.color });
      n++;
    });
    if (!total) return;
    this.sewPos = new Float32Array(total * 3);
    this.sewNrm = new Float32Array(total * 3);
    // ribbon: two vertices per sample, quads between consecutive samples of a track
    const rp = new Float32Array(total * 6), rc = new Float32Array(total * 6), idx: number[] = [];
    for (const t of this.sewTracks) {
      for (let i = 0; i < t.count; i++) {
        const v = t.start + i;
        for (const k of [2 * v, 2 * v + 1]) { rc[3 * k] = t.color.r; rc[3 * k + 1] = t.color.g; rc[3 * k + 2] = t.color.b; }
        if (i + 1 < t.count) { const a = 2 * v, b = 2 * (v + 1); idx.push(a, a + 1, b, b, a + 1, b + 1); }
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute("position", new THREE.BufferAttribute(rp, 3).setUsage(THREE.DynamicDrawUsage));
    rg.setAttribute("color", new THREE.BufferAttribute(rc, 3));
    rg.setIndex(idx);
    this.ribbon = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.ribbon.raycast = () => {};
    this.ribbon.renderOrder = 3;
    this.ribbon.name = "sewing-lines";
    this.lines.add(this.ribbon);
    // connectors
    const cp = new Float32Array(this.connectors.length * 6), cc = new Float32Array(this.connectors.length * 6);
    this.connectors.forEach((c, i) => {
      for (const k of [2 * i, 2 * i + 1]) { cc[3 * k] = c.color.r; cc[3 * k + 1] = c.color.g; cc[3 * k + 2] = c.color.b; }
    });
    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", new THREE.BufferAttribute(cp, 3).setUsage(THREE.DynamicDrawUsage));
    cg.setAttribute("color", new THREE.BufferAttribute(cc, 3));
    this.connect = new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 }));
    this.connect.raycast = () => {};
    this.connect.renderOrder = 3;
    this.connect.name = "sewing-connectors";
    this.lines.add(this.connect);
    void n;
  }

  /** Re-evaluates every stitch and sewing line on the current cloth (after positions and normals are final). */
  update() {
    this.updateThread();
    const { show, hoveredId, selectedId } = useSewing.getState();
    if (show || hoveredId || selectedId) this.updateSewing();
  }

  private updateThread() {
    const mesh = this.thread;
    if (!mesh) return;
    const w = this.style.widthMm / 10, h = w * 0.6;
    const p = new Float32Array(6), q = new Float32Array(6);
    const m = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), O = new THREE.Vector3();
    let k = 0;
    for (const a of this.threadAnchors) {
      const P = posOf(a.obj), N = nrmOf(a.obj);
      for (let d = 0; d + 1 < a.n; d += 2) {
        evalAt(a, d, P, N, p, 0); evalAt(a, d + 1, P, N, q, 0);
        // the dash: from p to q, lying on the cloth (normal from the two ends)
        Z.set(p[3] + q[3], p[4] + q[4], p[5] + q[5]).normalize();
        X.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        const len = X.length();
        if (len < 1e-6 || Z.lengthSq() < 1e-9) { m.makeScale(0, 0, 0); mesh.setMatrixAt(k++, m); continue; }
        X.divideScalar(len);
        Y.crossVectors(Z, X).normalize();
        Z.crossVectors(X, Y);
        O.set((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2).addScaledVector(Z, THREAD_LIFT);
        m.set(
          X.x * len, Y.x * w, Z.x * h, O.x,
          X.y * len, Y.y * w, Z.y * h, O.y,
          X.z * len, Y.z * w, Z.z * h, O.z,
          0, 0, 0, 1);
        mesh.setMatrixAt(k++, m);
      }
    }
    mesh.count = k;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  private updateSewing() {
    if (!this.ribbon) return;
    const { show, hoveredId, selectedId } = useSewing.getState();
    const activeId = hoveredId ?? selectedId;
    if (!show && !activeId) return;
    const S = this.sewPos, SN = this.sewNrm;
    const tmp = new Float32Array(6);
    for (const t of this.sewTracks) {
      if (!show && t.seamId !== activeId) continue;
      const a = t.anchors, P = posOf(a.obj), N = nrmOf(a.obj);
      for (let i = 0; i < a.n; i++) {
        evalAt(a, i, P, N, tmp, SEW_LIFT);
        S.set(tmp.subarray(0, 3), 3 * (t.start + i));
        SN.set(tmp.subarray(3, 6), 3 * (t.start + i));
      }
    }
    const R = (this.ribbon.geometry.getAttribute("position") as THREE.BufferAttribute).array as Float32Array;
    for (const t of this.sewTracks) {
      if (!show && t.seamId !== activeId) {
        R.fill(0, 6 * t.start, 6 * (t.start + t.count));
        continue;
      }
      const w = t.seamId === activeId ? SEW_WIDTH * 1.8 : SEW_WIDTH;
      for (let i = 0; i < t.count; i++) {
        const v = t.start + i, a = Math.max(t.start, v - 1), b = Math.min(t.start + t.count - 1, v + 1);
        const tx = S[3 * b] - S[3 * a], ty = S[3 * b + 1] - S[3 * a + 1], tz = S[3 * b + 2] - S[3 * a + 2];
        const nx = SN[3 * v], ny = SN[3 * v + 1], nz = SN[3 * v + 2];
        let sx = ny * tz - nz * ty, sy = nz * tx - nx * tz, sz = nx * ty - ny * tx;
        const l = Math.hypot(sx, sy, sz) || 1;
        sx *= w / 2 / l; sy *= w / 2 / l; sz *= w / 2 / l;
        R[6 * v] = S[3 * v] - sx; R[6 * v + 1] = S[3 * v + 1] - sy; R[6 * v + 2] = S[3 * v + 2] - sz;
        R[6 * v + 3] = S[3 * v] + sx; R[6 * v + 4] = S[3 * v + 1] + sy; R[6 * v + 5] = S[3 * v + 2] + sz;
      }
    }
    this.ribbon.geometry.getAttribute("position").needsUpdate = true;
    this.ribbon.geometry.computeBoundingSphere();
    if (this.connect) {
      const C = (this.connect.geometry.getAttribute("position") as THREE.BufferAttribute).array as Float32Array;
      this.connectors.forEach((c, i) => {
        if (!show && c.seamId !== activeId) { C.fill(0, 6 * i, 6 * i + 6); return; }
        C.set(S.subarray(3 * c.a, 3 * c.a + 3), 6 * i);
        C.set(S.subarray(3 * c.b, 3 * c.b + 3), 6 * i + 3);
      });
      this.connect.geometry.getAttribute("position").needsUpdate = true;
      this.connect.geometry.computeBoundingSphere();
    }
  }

  /** Every thread dash as two points (x, y, z each), on the cloth as it is now (the AR export bakes them). */
  dashSegments(): Float32Array {
    const out = new Float32Array(this.dashes * 6), tmp = new Float32Array(6);
    let k = 0;
    for (const a of this.threadAnchors) {
      const P = posOf(a.obj);
      for (let i = 0; i + 1 < a.n; i += 2) {
        evalAt(a, i, P, undefined, tmp, 0); out.set(tmp.subarray(0, 3), k); k += 3;
        evalAt(a, i + 1, P, undefined, tmp, 0); out.set(tmp.subarray(0, 3), k); k += 3;
      }
    }
    return out.subarray(0, k);
  }

  /** Stitch counts, for checks: dashes of thread and sewing-line samples. */
  stats() { return { dashes: this.dashes, sewingPoints: this.sewPos.length / 3, seams: this.sewTracks.length / 2, threadPieces: this.threadPieces.map((o) => o.piece.id) }; }

  dispose() {
    this.off();
    this.disposeThread();
    for (const o of [this.ribbon, this.connect]) {
      if (!o) continue;
      o.removeFromParent();
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    this.lines.removeFromParent();
  }
}

// ---------- which edges are topstitched ----------

/** Runs of outline edges to topstitch on this piece: [first edge, edge count] in outline order (wrapping). */
export function topstitchRuns(o: PieceObject, seams: Seam[]): [number, number][] {
  const outline = o.piece.outline, n = outline.length;
  if (n < 3) return [];
  // 0: free edge (hem, neckline, front edge...) 1: sewn, no topstitch 2: sewn and topstitched (on this piece)
  const kind = new Uint8Array(n);
  const mark = (side: SeamSide, v: number) => {
    const w = walkSide(outline, side);
    for (let j = 0; j + 1 < w.idx.length; j++) {
      const e = side.dir === 1 ? w.idx[j] : w.idx[j + 1];
      kind[e] = Math.max(kind[e], v);
    }
  };
  for (const s of seams) {
    if (!s.b || !isSide(s.a)) continue;
    for (const [side, other, isA] of [[s.a, s.b, true], [s.b, s.a, false]] as const) {
      if (side.piece !== o.piece.id) continue;
      // a buttoned front: the top front's edge is the placket (topstitched); the under front's is hidden
      if (s.type === "closure") { mark(side, isA ? 2 : 1); continue; }
      if (s.type === "topstitch") { mark(side, 2); continue; }
      mark(side, TOPSTITCH_SEAMS.test(o.piece.pattern) && other.piece !== o.piece.id ? 2 : 1);
    }
  }
  // a pocket (laid on its host) has no seam sides: all its edges are topstitched, as are free edges everywhere
  const keep = (e: number) => kind[e] !== 1;
  const runs: [number, number][] = [];
  // start right after an edge that is not kept, so runs don't split at index 0
  let s0 = -1;
  for (let e = 0; e < n; e++) if (!keep(e)) { s0 = e; break; }
  if (s0 < 0) return [[0, n]];
  let e = (s0 + 1) % n, cur: [number, number] | null = null;
  for (let c = 0; c < n; c++, e = (e + 1) % n) {
    if (keep(e)) { if (cur) cur[1]++; else cur = [e, 1]; }
    else if (cur) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  return runs;
}

/** The run's points moved `inset` cm inside the piece (along each point's inward bisector). */
function insetRun(outline: [number, number][], run: [number, number], inset: number): [number, number][] {
  const n = outline.length, out: [number, number][] = [];
  const side = insideSign(outline);
  const full = run[1] >= n;
  for (let k = 0; k <= Math.min(run[1], n); k++) {
    const i = (run[0] + k) % n;
    const [dx, dy] = full || (k > 0 && k < run[1]) ? bisector(outline, i) : endNormal(outline, i, k === 0 ? i : (i - 1 + n) % n);
    out.push([outline[i][0] + dx * inset * side, outline[i][1] + dy * inset * side]);
  }
  return out;
}

/** Dash endpoints along a polyline: one dash per `period` cm, covering `fill` of it. */
function dashesAlong(line: [number, number][], period: number, fill: number): [[number, number], [number, number]][] {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + dist(line[i - 1], line[i]));
  const total = cum[cum.length - 1];
  const at = (s: number): [number, number] => {
    let k = 0;
    while (k < cum.length - 2 && cum[k + 1] < s) k++;
    const seg = cum[k + 1] - cum[k], t = seg > 0 ? (s - cum[k]) / seg : 0;
    return [line[k][0] + (line[k + 1][0] - line[k][0]) * t, line[k][1] + (line[k + 1][1] - line[k][1]) * t];
  };
  const out: [[number, number], [number, number]][] = [];
  const m = Math.floor(total / period);
  const pad = (total - m * period) / 2;
  for (let j = 0; j < m; j++) { const s = pad + j * period; out.push([at(s), at(s + period * fill)]); }
  return out;
}

// ---------- anchoring points in the flat mesh ----------

/** Anchors flat points in the piece's mesh. pairs: keep points two by two (a dash needs both ends). */
function anchor(o: PieceObject, pts: [number, number][], pairs: boolean): Anchors {
  const f = o.flat.flat, T = o.flat.tris;
  const tri = new Int32Array(pts.length * 3), bary = new Float32Array(pts.length * 3);
  let k = 0;
  const put = (L: { t: number[]; w: number[] }) => { tri.set(L.t, 3 * k); bary.set(L.w, 3 * k); k++; };
  if (pairs) {
    for (let s = 0; s + 1 < pts.length; s += 2) {
      const A = locate(f, T, pts[s][0], pts[s][1]), B = locate(f, T, pts[s + 1][0], pts[s + 1][1]);
      if (A && B) { put(A); put(B); }       // a dash outside the piece (very narrow parts): skipped
    }
  } else for (const p of pts) { const A = locate(f, T, p[0], p[1]); if (A) put(A); }
  return { obj: o, tri: tri.slice(0, 3 * k), bary: bary.slice(0, 3 * k), n: k };
}

const posOf = (o: PieceObject) => (o.mesh.geometry.getAttribute("position") as THREE.BufferAttribute).array as Float32Array;
const nrmOf = (o: PieceObject) => (o.mesh.geometry.getAttribute("normal") as THREE.BufferAttribute | undefined)?.array as Float32Array | undefined;

/** Position (lifted along the normal) and normal of anchor i, into out[0..2] and out[3..5]. */
function evalAt(a: Anchors, i: number, P: Float32Array, N: Float32Array | undefined, out: Float32Array, lift: number) {
  const ia = 3 * a.tri[3 * i], ib = 3 * a.tri[3 * i + 1], ic = 3 * a.tri[3 * i + 2];
  const u = a.bary[3 * i], v = a.bary[3 * i + 1], w = a.bary[3 * i + 2];
  let nx = 0, ny = 0, nz = 1;
  if (N) {
    nx = N[ia] * u + N[ib] * v + N[ic] * w; ny = N[ia + 1] * u + N[ib + 1] * v + N[ic + 1] * w; nz = N[ia + 2] * u + N[ib + 2] * v + N[ic + 2] * w;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  }
  out[0] = P[ia] * u + P[ib] * v + P[ic] * w + nx * lift;
  out[1] = P[ia + 1] * u + P[ib + 1] * v + P[ic + 1] * w + ny * lift;
  out[2] = P[ia + 2] * u + P[ib + 2] * v + P[ic + 2] * w + nz * lift;
  out[3] = nx; out[4] = ny; out[5] = nz;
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

// ---------- colours ----------

/** One distinct colour per seam, the same as in the 2D editor (sewingView.ts). */
export function seamColor(i: number, out = new THREE.Color()): THREE.Color {
  return out.setHSL(...seamHsl(i));
}

/** Thread colour: tone on tone (the fabric's own colour, darker) or the style's colour. */
function threadColor(o: PieceObject, style: string, out: THREE.Color): THREE.Color {
  if (style !== "auto") return out.set(style);
  const img = o.material.map?.image as HTMLCanvasElement | undefined;
  out.set(0x3a3a3a);
  try {
    const g = img?.getContext?.("2d");
    if (img && g && img.width && img.height) {
      const d = g.getImageData(img.width >> 1, img.height >> 1, 1, 1).data;
      out.setRGB(d[0] / 255, d[1] / 255, d[2] / 255, THREE.SRGBColorSpace);
    } else out.copy(o.material.color);
  } catch { /* a tainted or missing canvas: dark grey */ }
  const hsl = { h: 0, s: 0, l: 0 };
  out.getHSL(hsl);
  return out.setHSL(hsl.h, hsl.s * 0.9, hsl.l > 0.5 ? hsl.l * 0.62 : Math.min(0.85, hsl.l * 0.55 + 0.04));
}

// ---------- geometry ----------

const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const norm = (x: number, y: number): [number, number] => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

/** +1 when the left normal of the outline points inside the piece, else -1. */
function insideSign(outline: [number, number][]): number {
  const n = outline.length;
  let li = 0, ll = 0;
  for (let i = 0; i < n; i++) { const L = dist(outline[i], outline[(i + 1) % n]); if (L > ll) { ll = L; li = i; } }
  const [ax, ay] = outline[li], [bx, by] = outline[(li + 1) % n];
  const [nx, ny] = norm(ay - by, bx - ax);
  return inside(outline, (ax + bx) / 2 + nx * 0.2, (ay + by) / 2 + ny * 0.2) ? 1 : -1;
}

/** Inward direction at outline point i along the bisector of its two edges (scaled so the inset stays parallel). */
function bisector(outline: [number, number][], i: number): [number, number] {
  const n = outline.length;
  const [ax, ay] = outline[(i - 1 + n) % n], [bx, by] = outline[i], [cx, cy] = outline[(i + 1) % n];
  const n1 = norm(ay - by, bx - ax), n2 = norm(by - cy, cx - bx);
  let nx = n1[0] + n2[0], ny = n1[1] + n2[1];
  const l = Math.hypot(nx, ny);
  if (l < 1e-6) { nx = n1[0]; ny = n1[1]; } else { nx /= l; ny /= l; }
  const cos = Math.max(0.35, nx * n1[0] + ny * n1[1]);
  return [nx / cos, ny / cos];
}

/** At the end of a run: the normal of the run's own edge e (e → e+1), so the row ends square. */
function endNormal(outline: [number, number][], i: number, e: number): [number, number] {
  const n = outline.length;
  void i;
  const [ax, ay] = outline[e], [bx, by] = outline[(e + 1) % n];
  return norm(ay - by, bx - ax);
}

/** A point on an edge moved `d` cm towards the inside of the piece (for sewing lines). */
function towardsInside(outline: [number, number][], p: [number, number], d: number): [number, number] {
  const n = outline.length;
  let best = Infinity, bi = 0;
  for (let i = 0; i < n; i++) {
    const a = outline[i], b = outline[(i + 1) % n];
    const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / L2));
    const dd = (a[0] + ex * t - p[0]) ** 2 + (a[1] + ey * t - p[1]) ** 2;
    if (dd < best) { best = dd; bi = i; }
  }
  const [nx, ny] = endNormal(outline, bi, bi), s = insideSign(outline);
  const q: [number, number] = [p[0] + nx * d * s, p[1] + ny * d * s];
  return inside(outline, q[0], q[1]) ? q : p;
}

function inside(poly: [number, number][], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
