// Cloth drape with position-based dynamics (Verlet + constraint projection) on typed arrays.
// Particles: the vertices of the task-1 meshes, starting from the wrapped (no-physics) positions so the
// simulation begins near its final shape. Constraints: edge distance at the flat (pattern) length, weak bending
// towards the wrapped shape, seams (both sides sampled by arc length at the same count and pulled together
// gradually to 0; softer where a seam has ease on purpose), collisions with the mannequin (+0.5 cm), gravity
// 981 cm/s² and damping. It stops once the motion drops under a threshold.
// Mismatched seams (two sides differing by more than their deliberate ease, e.g. after a hand edit) must not
// break the drape: edges are strain-limited (never past maxStretch of their flat length), and such a seam is
// sewn softly, so the longer side gathers instead of tearing the shorter one; it is reported in `eased`.
// If an edge still overstretches, the seams around it are softened further, per seam, and the drape goes on;
// no piece is ever dropped. Only a NaN (or overstretch that softening can't fix) throws the drape away and
// reports failure (the view then shows the task-1 shirt).
import type { Seam, SeamSide } from "../contract";
import { type Avatar, makeCollider, skirtAvatar } from "./avatar";
import type { PieceObject } from "./scene";
import { isSide, seamMatches, walkSide, type Walk } from "./seams";
import { DEFAULT_TOLERANCE, SEAM_TOLERANCE } from "../pattern/engine/seamCheck";
import { DEFAULT_PHYSICS, type FabricPhysics } from "./fabric";

const GRAVITY = -981;           // cm/s²
const FLOOR = 0.4;              // cm: the floor's height (with a little room for the cloth)
const MARGIN = 0.5;             // cm off the mannequin
const SUBSTEPS = 6;
const H = 1 / 60 / SUBSTEPS;    // fixed time step per substep (s)
const GRAB_SPEED = 60;          // cm/s: how fast a pulled point follows the pointer
const GRAB_R = 3.5;             // cm: the patch of cloth a pull pinches
const BEND_STIFF = 0.85;          // interfaced parts keep their shape
const STIFF_PATTERNS = new Set(["collar", "collar_stand", "cuff"]);
const SEAM_CLOSE_S = 0.5;       // seconds to pull seams shut
const SETTLE_SPEED = 0.6;       // cm/s: mean particle speed below this for SETTLE_FRAMES (and the tail below), settled
const SETTLE_TAIL = 10;         // cm/s: at most SETTLE_TAIL_SHARE of the particles may still move faster than this
const SETTLE_TAIL_SHARE = 0.03; // (a few points pinched under the arms buzz without anything visibly moving)
const SETTLE_FRAMES = 12;
const MAX_TIME = 6;             // s of simulated time before stopping anyway
const EASED_K = 0.35;           // stiffness of a seam whose sides differ by more than their ease
const OVERSTRETCH = 2.5;        // an edge past this × its length: soften the seams around it
const MAX_RELAX = 3;            // softening rounds before giving up
const MIN_SEAM_K = 0.15;        // a softened seam still holds its piece
const FELL_CM = 25;             // cm a piece may drop more than the pieces it is sewn to
const FELL_ALL_CM = 45;         // cm any piece may drop at all
const CONTACT_STEP = 20 * H;   // cm per substep: a sewn particle touching the body moves at most 20 cm/s
const FAR_K = 0.2;              // a seam whose sides are far apart (> 7 cm or 25%): held, not closed

export type ClothStatus = "running" | "settled" | "failed";

/** Two points, each a weighted sum of up to 3 particles (an edge point or a point inside a triangle). */
interface SeamLink { i: number[]; w: number[]; d0: number; target: number; k: number; fixed: boolean; seam: number }

/** A seam sewn softly because its sides don't match. */
export interface EasedSeam { id: string; diffCm: number; reason: "mismatch" | "overstretch" }

interface Attached { obj: PieceObject; host: PieceObject; tri: Int32Array; bary: Float32Array; lift: number; buf: Float32Array }

export class Cloth {
  readonly n: number;
  pos: Float32Array;
  prev: Float32Array;
  private edges: Int32Array;
  private edgeRest: Float32Array;
  private bends: Int32Array;
  private bendRest: Float32Array;
  private bendK: Float32Array;
  private seams: SeamLink[] = [];
  private seamIds: string[] = [];
  /** Pieces sewn to each piece (seams, closures, wrap ties). */
  private partners = new Map<string, Set<string>>();
  /** Seams sewn softly (mismatched lengths, or softened after an overstretch). */
  eased: EasedSeam[] = [];
  private relaxed = 0;
  private offsets = new Map<string, number>();
  private attached: Attached[] = [];
  t = 0;
  maxV = 0;
  meanV = 0;
  /** Share of particles moving faster than SETTLE_TAIL in the last frame. */
  fastShare = 0;
  /** Stopped by the MAX_TIME cap while still moving (not settled on its own). */
  capped = false;
  private calm = 0;
  status: ClothStatus = "running";
  private collider: (P: Float32Array, k: number) => number;
  /** Skirt panels collide with one envelope round both legs (skirtAvatar), so they fall loose from the hips. */
  private skirtCollider: (P: Float32Array, k: number) => number;
  /** The body of a top (fronts, back, yoke, bodice) hangs inside the arms: it does not meet the forearms or hands
   *  (with the arms down they would push its sides out into a box); the sleeves and cuffs do. */
  private bodyCollider: (P: Float32Array, k: number) => number;
  /** Which shapes each particle meets: 0 all, 1 the skirt envelope, 2 all but the forearms and hands. */
  private skirt: Uint8Array;
  /** Mean height of each piece when the body last changed pose (the fall check measures from there). */
  private baseY = new Map<string, number>();
  failure = "";
  stepMs = 0;
  /** Settled or failed: time it took (simulated s). */
  settledAt = 0;

  /** Particles held in place (a waistband gripping the waist), and where. */
  private pinned: Int32Array = new Int32Array(0);
  private pinnedAt: Float32Array = new Float32Array(0);
  /** Inverse mass per particle: 0 for a pinned one. */
  private w: Float32Array = new Float32Array(0);

  constructor(private av: Avatar, private objs: PieceObject[], seams: Seam[], attachedObjs: { obj: PieceObject; host: PieceObject; at: [number, number]; bboxMin: [number, number]; lift: number }[], pin: (o: PieceObject) => boolean | ((x: number, y: number) => boolean) = () => false, private phys: FabricPhysics = DEFAULT_PHYSICS) {
    this.collider = makeCollider(withoutSeat(av), MARGIN);
    this.skirtCollider = makeCollider(skirtAvatar(av), MARGIN);   // a skirt falls outside the hands resting at the hips
    this.bodyCollider = makeCollider(withoutForearms(withoutSeat(av)), MARGIN);
    let n = 0;
    for (const o of objs) { this.offsets.set(o.piece.id, n); n += o.rest.length / 3; }
    this.n = n;
    this.skirt = new Uint8Array(n);
    for (const o of objs) {
      // (trouser legs, waistbands and skirts hang inside the arms too: with the arms down the hands rest at the hips)
      const kind = /^skirt_/.test(o.piece.pattern) ? 1 : /^(front|back|yoke|bodice|leg_|waistband)/.test(o.piece.pattern) ? 2 : 0;
      if (kind) this.skirt.fill(kind, this.offsets.get(o.piece.id)!, this.offsets.get(o.piece.id)! + o.rest.length / 3);
    }
    this.pos = new Float32Array(n * 3);
    this.prev = new Float32Array(n * 3);
    for (const o of objs) { const off = this.offsets.get(o.piece.id)! * 3; this.pos.set(o.rest, off); this.prev.set(o.rest, off); }

    // edges and bending pairs
    const edges: number[] = [], rest: number[] = [], bends: number[] = [], bendRest: number[] = [], bendK: number[] = [];
    for (const o of objs) {
      const off = this.offsets.get(o.piece.id)!;
      const f = o.flat.flat, T = o.flat.tris;
      // (a sleeve is laid out as a wide tube round the shoulder: little shape memory, so its cap falls onto the
      // shoulder instead of standing out like a pad)
      const kb = STIFF_PATTERNS.has(o.piece.pattern) ? BEND_STIFF : /^sleeve/.test(o.piece.pattern) ? this.phys.bend * 0.25 : this.phys.bend;
      // a trouser leg longer than waist to floor (laid shorter by the wrap) rests at that length: otherwise the
      // extra length buckles all along the leg in small zigzag folds
      // (only below the knee-high line, so the seat and crotch keep their own lengths)
      const bb = o.piece.bbox, hgt = Math.max(1, bb[3] - bb[1]), yLow = bb[1] + 0.4 * hgt;
      const extra = /^leg_/.test(o.piece.pattern) ? Math.max(0, hgt - (av.waistY - 2.5)) : 0;
      const kY = extra > 0 ? Math.max(0.6, (0.6 * hgt - extra) / (0.6 * hgt)) : 1;
      const seen = new Map<string, number>();     // edge -> opposite vertex of the first triangle
      for (let i = 0; i < T.length; i += 3) {
        const tri = [T[i], T[i + 1], T[i + 2]];
        for (let k = 0; k < 3; k++) {
          const a = tri[k], b = tri[(k + 1) % 3], c = tri[(k + 2) % 3];
          const key = a < b ? `${a},${b}` : `${b},${a}`;
          const other = seen.get(key);
          if (other === undefined) {
            seen.set(key, c);
            edges.push(off + a, off + b);
            const ky = f[2 * a + 1] > yLow && f[2 * b + 1] > yLow ? kY : 1;
            rest.push(Math.hypot(f[2 * a] - f[2 * b], (f[2 * a + 1] - f[2 * b + 1]) * ky));
          } else {
            bends.push(off + c, off + other);
            // the wrapped shape is the bending target, but never longer than the flat cloth allows: a wrap that
            // stretches a piece (a short pullover stand round the neck) would otherwise fight the edges and jitter
            bendRest.push(Math.min(dist(this.pos, off + c, off + other), Math.hypot(f[2 * c] - f[2 * other], f[2 * c + 1] - f[2 * other + 1])));
            bendK.push(kb);
          }
        }
      }
    }
    this.edges = Int32Array.from(edges); this.edgeRest = Float32Array.from(rest);
    this.bends = Int32Array.from(bends); this.bendRest = Float32Array.from(bendRest); this.bendK = Float32Array.from(bendK);

    // seams
    const byId = new Map(objs.map((o) => [o.piece.id, o]));
    for (const s of seams) {
      if (!s.b || !isSide(s.a) || (s.type !== "seam" && s.type !== "closure")) continue;
      const A = byId.get(s.a.piece), B = byId.get(s.b.piece);
      if (!A || !B) continue;
      if (A !== B) for (const [x, y] of [[A, B], [B, A]]) { if (!this.partners.has(x.piece.id)) this.partners.set(x.piece.id, new Set()); this.partners.get(x.piece.id)!.add(y.piece.id); }
      const wa = walkSide(A.piece.outline, s.a), wb = walkSide(B.piece.outline, s.b);
      // Far apart (a hand edit): the wrap and the weld leave it open, but the cloth still sews it, very softly
      // (FAR_K): a seam left open here lets its piece fall (a sleeve hanging off the shoulder). Listed as eased.
      const far = s.type === "seam" && !seamMatches(wa.total, wb.total);
      const count = Math.max(2, Math.round(Math.max(wa.total, wb.total) / 1.2));
      const si = this.seamIds.push(s.id) - 1;
      if (s.type === "closure" && Math.abs(wa.total - wb.total) > DEFAULT_TOLERANCE + 0.5) {
        // fronts of different lengths (a hand edit): the same-flat-point overlap would drag one front down the
        // other; button them softly along their length instead, edge to edge at the overlap distance
        this.eased.push({ id: s.id, diffCm: Math.round(Math.abs(wa.total - wb.total) * 10) / 10, reason: "mismatch" });
        for (let i = 0; i <= count; i++) {
          const pa = this.boundaryAt(A, s.a, wa, i / count), pb = this.boundaryAt(B, s.b, wb, i / count);
          if (!pa || !pb) continue;
          const link: SeamLink = { i: [pa[0], pa[1], pb[0], pb[1]], w: [1 - pa[2], pa[2], -(1 - pb[2]), -pb[2]], d0: 0, target: 3.5, k: EASED_K, fixed: true, seam: si };
          link.d0 = this.linkLen(link);
          this.seams.push(link);
        }
        continue;
      }
      if (s.type === "closure") {
        // Buttoned: each front edge lies on the other front at the same flat point (both fronts share the
        // centre-front frame), lifted by the overlap. Falls back to keeping today's distance.
        for (const [P, side, w, Q] of [[A, s.a, wa, B], [B, s.b, wb, A]] as const) {
          for (let i = 0; i <= count; i++) {
            const pa = this.boundaryAt(P, side, w, i / count);
            if (!pa) continue;
            const off = this.offsets.get(P.piece.id)!;
            const f = P.flat.flat;
            const x = f[2 * (pa[0] - off)] * (1 - pa[2]) + f[2 * (pa[1] - off)] * pa[2];
            const y = f[2 * (pa[0] - off) + 1] * (1 - pa[2]) + f[2 * (pa[1] - off) + 1] * pa[2];
            const inQ = this.triangleAt(Q, x, y);
            const link: SeamLink = inQ
              ? { i: [pa[0], pa[1], ...inQ.i], w: [1 - pa[2], pa[2], ...inQ.w.map((v) => -v)], d0: 0, target: 0.6, k: 0.8, fixed: true, seam: si }
              : { i: [pa[0], pa[1]], w: [1 - pa[2], pa[2]], d0: 0, target: 0, k: 0, fixed: true, seam: si };
            if (!inQ) continue;
            link.d0 = this.linkLen(link);
            this.seams.push(link);
          }
        }
        continue;
      }
      const diff = Math.abs(wa.total - wb.total);
      const ease = diff > 1.5;
      const mismatch = diff > (SEAM_TOLERANCE[s.id] ?? DEFAULT_TOLERANCE) + 0.5;
      if (mismatch) this.eased.push({ id: s.id, diffCm: Math.round(diff * 10) / 10, reason: "mismatch" });
      for (let i = 0; i <= count; i++) {
        const f = i / count;
        const pa = this.boundaryAt(A, s.a, wa, f), pb = this.boundaryAt(B, s.b, wb, f);
        if (!pa || !pb) continue;
        const link: SeamLink = { i: [pa[0], pa[1], pb[0], pb[1]], w: [1 - pa[2], pa[2], -(1 - pb[2]), -pb[2]], d0: 0, target: 0, k: far ? FAR_K : mismatch ? EASED_K : ease ? 0.9 : 1, fixed: false, seam: si };
        link.d0 = this.linkLen(link);
        this.seams.push(link);
      }
    }

    this.tieWraps(objs, seams);

    // pinned pieces
    const pins: number[] = [];
    for (const o of objs) {
      const pv = pin(o);
      if (!pv) continue;
      const off = this.offsets.get(o.piece.id)!, f = o.flat.flat;
      for (let v = 0; v < o.rest.length / 3; v++) if (pv === true || pv(f[2 * v], f[2 * v + 1])) pins.push(off + v);
    }
    this.pinned = Int32Array.from(pins);
    this.w = new Float32Array(this.n).fill(1);
    for (const i of pins) this.w[i] = 0;
    this.pinnedAt = new Float32Array(pins.length * 3);
    pins.forEach((i, k) => { this.pinnedAt.set(this.pos.subarray(3 * i, 3 * i + 3), 3 * k); });

    // topstitched pieces (pocket): ride on their host, not simulated
    for (const a of attachedObjs) this.attach(a);
  }

  /**
   * A wrap front (a wrap dress or skirt): the two fronts overlap across the centre front with no closure seam
   * between them; in the garment a tie holds them at the waist. Without it the fronts swing apart and the bodice
   * slides off the shoulders (the dress fell 17 cm on the woman). The outer (left) front is held on the under
   * front at the same flat point (both share the centre-front frame) over the waist band of the overlap: the
   * bottom of a bodice front, the top of a skirt front.
   */
  private tieWraps(objs: PieceObject[], seams: Seam[]) {
    const closed = new Set<string>();
    for (const s of seams) if (s.type === "closure" && s.b && isSide(s.a)) { closed.add(s.a.piece); closed.add(s.b.piece); }
    for (const L of objs) {
      if (L.piece.side !== "left" || !/front/.test(L.piece.pattern) || closed.has(L.piece.id)) continue;
      const R = objs.find((o) => o.piece.pattern === L.piece.pattern && o.piece.side === "right");
      if (!R || closed.has(R.piece.id)) continue;
      const lo = Math.max(L.piece.bbox[0], R.piece.bbox[0]), hi = Math.min(L.piece.bbox[2], R.piece.bbox[2]);
      if (hi - lo < 4) continue;
      const [, y0, , y1] = L.piece.bbox, hgt = y1 - y0;
      const skirt = /^skirt_/.test(L.piece.pattern);
      const inBand = (y: number) => (skirt ? y < y0 + Math.min(18, 0.3 * hgt) : y > y1 - Math.min(14, 0.35 * hgt));
      const offL = this.offsets.get(L.piece.id)!, f = L.flat.flat;
      const si = this.seamIds.push(`${L.piece.pattern}_wrap_tie`) - 1;
      for (let v = 0; v < f.length / 2; v++) {
        const x = f[2 * v], y = f[2 * v + 1];
        if (x < lo + 0.5 || x > hi - 0.5 || !inBand(y)) continue;
        const inR = this.triangleAt(R, x, y);
        if (!inR) continue;
        const link: SeamLink = { i: [offL + v, ...inR.i], w: [1, ...inR.w.map((q) => -q)], d0: 0, target: 0.4, k: 0.6, fixed: true, seam: si };
        link.d0 = this.linkLen(link);
        this.seams.push(link);
      }
    }
  }

  private boundaryAt(o: PieceObject, side: SeamSide, w: Walk, f: number): [number, number, number] | null {
    const n = o.piece.outline.length;
    const s = Math.max(0, Math.min(1, f)) * w.total;
    let j = 0;
    while (j < w.cum.length - 2 && w.cum[j + 1] < s) j++;
    const seg = w.cum[j + 1] - w.cum[j];
    const t = seg > 0 ? (s - w.cum[j]) / seg : 0;
    let p = side.dir === 1 ? w.idx[j] + t : w.idx[j] - t;
    p = ((p % n) + n) % n;
    // bracket p between consecutive boundary vertices
    const bp = o.flat.boundaryParam, nb = o.flat.nBoundary, off = this.offsets.get(o.piece.id)!;
    for (let i = 0; i < nb; i++) {
      const lo = bp[i];
      let hi = i + 1 < nb ? bp[i + 1] : n;
      if (hi < lo) hi += n;
      if (p >= lo - 1e-9 && p <= hi + 1e-9) {
        const u = hi > lo ? (p - lo) / (hi - lo) : 0;
        return [off + o.flat.boundary[i], off + o.flat.boundary[(i + 1) % nb], u];
      }
    }
    return null;
  }

  private linkLen(l: SeamLink): number {
    const P = this.pos;
    let x = 0, y = 0, z = 0;
    for (let j = 0; j < l.i.length; j++) { const k = 3 * l.i[j], w = l.w[j]; x += P[k] * w; y += P[k + 1] * w; z += P[k + 2] * w; }
    return Math.hypot(x, y, z);
  }

  /** Particles and barycentric weights of the flat point (x, y) inside piece o, or null if outside. */
  private triangleAt(o: PieceObject, x: number, y: number): { i: number[]; w: number[] } | null {
    const f = o.flat.flat, T = o.flat.tris, off = this.offsets.get(o.piece.id)!;
    for (let t = 0; t < T.length; t += 3) {
      const [p, q, r] = [T[t], T[t + 1], T[t + 2]];
      const w = baryOf(x, y, f[2 * p], f[2 * p + 1], f[2 * q], f[2 * q + 1], f[2 * r], f[2 * r + 1]);
      if (w[0] >= -1e-6 && w[1] >= -1e-6 && w[2] >= -1e-6) return { i: [off + p, off + q, off + r], w };
    }
    return null;
  }

  private attach(a: { obj: PieceObject; host: PieceObject; at: [number, number]; bboxMin: [number, number]; lift: number }) {
    const f = a.obj.flat.flat, hf = a.host.flat.flat, HT = a.host.flat.tris;
    const nv = f.length / 2;
    const tri = new Int32Array(nv * 3), bary = new Float32Array(nv * 3);
    for (let v = 0; v < nv; v++) {
      const x = a.at[0] + f[2 * v] - a.bboxMin[0], y = a.at[1] + f[2 * v + 1] - a.bboxMin[1];
      let best = -Infinity, bt = 0, bw = [1, 0, 0];
      for (let i = 0; i < HT.length; i += 3) {
        const [p, q, r] = [HT[i], HT[i + 1], HT[i + 2]];
        const w = baryOf(x, y, hf[2 * p], hf[2 * p + 1], hf[2 * q], hf[2 * q + 1], hf[2 * r], hf[2 * r + 1]);
        const m = Math.min(w[0], w[1], w[2]);
        if (m > best) { best = m; bt = i; bw = w; }
        if (m >= 0) break;
      }
      tri.set([HT[bt], HT[bt + 1], HT[bt + 2]], v * 3);
      bary.set(bw, v * 3);
    }
    this.attached.push({ obj: a.obj, host: a.host, tri, bary, lift: a.lift, buf: new Float32Array(nv * 3) });
  }

  /** Advances one frame. Returns the status. */
  step(): ClothStatus {
    if (this.status !== "running") return this.status;
    const t0 = performance.now();
    const P = this.pos, Q = this.prev, n = this.n;
    let maxV = 0;
    for (let s = 0; s < SUBSTEPS; s++) {
      this.t += H;
      const close = Math.min(1, this.t / SEAM_CLOSE_S);
      // integrate
      // the last slow swing dies out: from 2.5 s of cloth time the damping grows (to 6 % a substep by 4 s), so the
      // drape comes to rest before the time cap instead of still creeping (never while a hand pulls the cloth)
      const late = this.grab ? 0 : Math.max(0, Math.min(1, (this.t - 2.5) / 1.5));
      const g = GRAVITY * this.phys.weight * H * H, DAMP = this.phys.damp * (1 - 0.06 * late * late);
      for (let i = 0; i < n; i++) {
        const k = 3 * i;
        const x = P[k], y = P[k + 1], z = P[k + 2];
        P[k] += (x - Q[k]) * DAMP;
        P[k + 1] += (y - Q[k + 1]) * DAMP + g;
        P[k + 2] += (z - Q[k + 2]) * DAMP;
        Q[k] = x; Q[k + 1] = y; Q[k + 2] = z;
      }
      this.cling();
      this.pull(true);
      this.solveSeams(close);
      this.solveEdges();
      this.solveBends();
      this.solveSeams(close);
      this.solveEdges();
      this.limitStrain();
      if (this.grab) { this.limitStrain(); this.limitStrain(); }   // carry the pull further along the cloth
      this.collide();
      // collisions push the neck and shoulders out: keep those edges in limit too (a few passes, so a heavy
      // skirt hanging from the shoulders spreads its pull instead of stretching the neckline's edges)
      this.limitStrain(); this.limitStrain(); this.limitStrain();
      // the strain limit can pull a point back into the body; the body has the last word (else the point is
      // pushed out again next substep and jitters at 50-100 cm/s against the neck and shoulders forever)
      this.collide(true);
      this.holdPins();
      this.pull(false);
    }
    let sumV = 0, fast = 0;
    for (let i = 0; i < n; i++) {
      const k = 3 * i;
      const v = Math.hypot(P[k] - Q[k], P[k + 1] - Q[k + 1], P[k + 2] - Q[k + 2]) / H;
      if (v > maxV) maxV = v;
      if (v > SETTLE_TAIL) fast++;
      else sumV += v;
    }
    // the mean of the cloth that is not buzzing: the few points pinched under the arms or at the collar seam (at most
    // SETTLE_TAIL_SHARE of them) say nothing about whether the drape still moves, and kept it from ever settling
    this.meanV = sumV / Math.max(1, n - fast);
    this.maxV = maxV;
    this.fastShare = fast / n;
    let bad = this.check();
    // pulled too hard: the hand gives way instead of the cloth tearing
    if (bad.startsWith("edge") && this.grab) { this.yieldGrab(); bad = ""; }
    // overstretch: soften the seams pulling on it (per seam), up to MAX_RELAX rounds, before giving up
    if (bad.startsWith("edge") && this.relaxed < MAX_RELAX && this.relaxAround()) { this.relaxed++; bad = ""; }
    if (bad) { this.status = "failed"; this.failure = bad; this.settledAt = this.t; }
    // settled: the cloth as a whole is still (mean speed) and no more than 3% of it still moves faster than
    // SETTLE_TAIL (a handful of points can buzz against the body without anything visibly moving)
    else if (!this.grab && this.t > SEAM_CLOSE_S && this.meanV < SETTLE_SPEED && this.fastShare <= this.tailShare()) { if (++this.calm >= SETTLE_FRAMES) { this.status = "settled"; this.settledAt = this.t; this.capped = false; } }
    else this.calm = 0;
    // out of time: stopped, and says so (the panel shows "time-capped", not "settled")
    if (this.status === "running" && !this.grab && this.t > MAX_TIME) { this.status = "settled"; this.settledAt = this.t; this.capped = true; }
    this.stepMs = performance.now() - t0;
    return this.status;
  }

  private solveEdges() {
    const P = this.pos, E = this.edges, R = this.edgeRest, W = this.w;
    for (let e = 0, m = R.length; e < m; e++) {
      const a = 3 * E[2 * e], b = 3 * E[2 * e + 1];
      const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < 1e-9) continue;
      // fabric resists stretching, but buckles under compression (that is how seam ease becomes gathers)
      const wa = W[a / 3], wb = W[b / 3], ws = wa + wb;
      if (ws === 0) continue;
      // fabric resists stretching, but buckles under compression (that is how seam ease becomes gathers)
      const c = ((d > R[e] ? this.phys.stretch : this.phys.compress) * (d - R[e])) / d / ws;
      P[a] += dx * c * wa; P[a + 1] += dy * c * wa; P[a + 2] += dz * c * wa;
      P[b] -= dx * c * wb; P[b + 1] -= dy * c * wb; P[b + 2] -= dz * c * wb;
    }
  }

  /** Strain limiting: no edge ends a substep longer than maxStretch (per fabric) × its flat length. */
  private limitStrain() {
    const P = this.pos, E = this.edges, R = this.edgeRest, W = this.w;
    for (let e = 0, m = R.length; e < m; e++) {
      const a = 3 * E[2 * e], b = 3 * E[2 * e + 1];
      const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz), max = this.phys.maxStretch * R[e];
      if (d <= max || d < 1e-9) continue;
      const wa = W[a / 3], wb = W[b / 3], ws = wa + wb;
      if (ws === 0) continue;
      const c = (d - max) / d / ws;       // a pinned end (weight 0) stays, the free end does the moving
      P[a] += dx * c * wa; P[a + 1] += dy * c * wa; P[a + 2] += dz * c * wa;
      P[b] -= dx * c * wb; P[b + 1] -= dy * c * wb; P[b + 2] -= dz * c * wb;
    }
  }

  /** Softens every seam with a link on an overstretched edge's particles. False if there is none to soften. */
  private relaxAround(): boolean {
    const P = this.pos, E = this.edges, R = this.edgeRest;
    const hot = new Set<number>();
    for (let e = 0; e < R.length; e++) if (dist(P, E[2 * e], E[2 * e + 1]) > OVERSTRETCH * R[e]) { hot.add(E[2 * e]); hot.add(E[2 * e + 1]); }
    const seams = new Set<number>();
    for (const l of this.seams) if (l.i.some((i) => hot.has(i))) seams.add(l.seam);
    if (!seams.size) return false;
    // softer, never off: a seam that lets go would drop its piece (a sleeve hanging off the shoulder)
    for (const l of this.seams) if (seams.has(l.seam)) l.k = Math.max(MIN_SEAM_K, l.k * 0.3);
    for (const si of seams) {
      const id = this.seamIds[si];
      if (!this.eased.some((x) => x.id === id)) this.eased.push({ id, diffCm: 0, reason: "overstretch" });
    }
    // let the stretched edges come back: limit them now, and take the velocity out of their particles
    this.limitStrain();
    for (const i of hot) { const k = 3 * i; this.prev[k] = P[k]; this.prev[k + 1] = P[k + 1]; this.prev[k + 2] = P[k + 2]; }
    return true;
  }

  private solveBends() {
    const P = this.pos, E = this.bends, R = this.bendRest, K = this.bendK;
    for (let e = 0, m = R.length; e < m; e++) {
      const a = 3 * E[2 * e], b = 3 * E[2 * e + 1];
      const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < 1e-9) continue;
      const c = (0.5 * K[e] * (d - R[e])) / d;
      P[a] += dx * c; P[a + 1] += dy * c; P[a + 2] += dz * c;
      P[b] -= dx * c; P[b + 1] -= dy * c; P[b + 2] -= dz * c;
    }
  }

  private solveSeams(close: number) {
    const P = this.pos;
    for (const l of this.seams) {
      const I = l.i, W = l.w;
      let cx = 0, cy = 0, cz = 0, w2 = 0;
      for (let j = 0; j < I.length; j++) { const k = 3 * I[j], w = W[j]; cx += P[k] * w; cy += P[k + 1] * w; cz += P[k + 2] * w; w2 += w * w; }
      const d = Math.sqrt(cx * cx + cy * cy + cz * cz);
      const target = l.fixed ? l.target : l.d0 * (1 - close);
      if (d < 1e-9 || d <= target) continue;
      const s = (l.k * (d - target)) / d / w2;
      for (let j = 0; j < I.length; j++) {
        const k = 3 * I[j], w = W[j] * s;
        P[k] -= cx * w; P[k + 1] -= cy * w; P[k + 2] -= cz * w;
      }
    }
  }

  /**
   * A point held by the mouse. It is pinned (weight 0) to an anchor that walks towards the pointer's target at
   * GRAB_SPEED, so the constraints drag the cloth around it instead of tearing one edge; if an edge still
   * overstretches, the anchor gives way towards its neighbours.
   */
  private grab: {
    i: number; x: number; y: number; z: number; ax: number; ay: number; az: number;
    /** The pinched patch: particles within GRAB_R cm of i on the flat piece, their start positions and weights. */
    patch: Int32Array; start: Float32Array; w: Float32Array; x0: number; y0: number; z0: number; nb: number[];
  } | null = null;

  /** Particle index of vertex `v` of a simulated piece, or -1. */
  particleOf(pieceId: string, v: number): number {
    const off = this.offsets.get(pieceId);
    return off === undefined ? -1 : off + v;
  }

  /** Holds particle i towards (x, y, z) until release(); wakes the cloth so it moves. */
  setGrab(i: number, x: number, y: number, z: number) {
    if (this.grab?.i !== i) {
      this.dropGrab();
      const P = this.pos, k = 3 * i;
      // a fingertip's worth of cloth, not one point: the pull spreads over the patch's rim
      const patch: number[] = [i];
      for (const o of this.objs) {
        const off = this.offsets.get(o.piece.id)!, nv = o.rest.length / 3;
        if (i < off || i >= off + nv) continue;
        const f = o.flat.flat, v = i - off;
        for (let u = 0; u < nv; u++) if (u !== v && (f[2 * u] - f[2 * v]) ** 2 + (f[2 * u + 1] - f[2 * v + 1]) ** 2 < GRAB_R * GRAB_R) patch.push(off + u);
      }
      const inPatch = new Set(patch), E = this.edges, nb: number[] = [];
      for (let e = 0; e < E.length; e += 2) {
        if (inPatch.has(E[e]) && !inPatch.has(E[e + 1])) nb.push(E[e + 1]);
        else if (inPatch.has(E[e + 1]) && !inPatch.has(E[e])) nb.push(E[e]);
      }
      const start = new Float32Array(patch.length * 3), w = new Float32Array(patch.length);
      patch.forEach((j, n) => { start.set(P.subarray(3 * j, 3 * j + 3), 3 * n); w[n] = this.w[j]; this.w[j] = 0; });
      this.grab = { i, x, y, z, ax: P[k], ay: P[k + 1], az: P[k + 2], x0: P[k], y0: P[k + 1], z0: P[k + 2], patch: Int32Array.from(patch), start, w, nb };
    } else { this.grab.x = x; this.grab.y = y; this.grab.z = z; }
    this.wake();
  }
  release() { this.dropGrab(); this.wake(); }
  private dropGrab() {
    const g = this.grab;
    if (g) g.patch.forEach((j, n) => { this.w[j] = g.w[n]; });
    this.grab = null;
  }

  /** Share of buzzing points that still lets the cloth settle: SETTLE_TAIL_SHARE, growing to 6 % from 2.5 s to 4 s of
   *  cloth time (by then the rest of the drape is still, and a few points pinched at the bust or under the arms buzz on
   *  without anything visibly moving; they kept a dress from settling before the cap). */
  private tailShare() {
    return SETTLE_TAIL_SHARE + 0.03 * Math.max(0, Math.min(1, (this.t - 2.5) / 1.5));
  }

  /** The body moved (a new pose): collide with its new shapes from now on, and let the cloth follow. */
  setAvatar(av: Avatar) {
    this.av = av;
    for (const o of this.objs) {
      const off = this.offsets.get(o.piece.id)!, nv = o.rest.length / 3;
      let y = 0;
      for (let v = 0; v < nv; v++) y += this.pos[3 * (off + v) + 1];
      this.baseY.set(o.piece.id, y / nv);
    }
    this.collider = makeCollider(withoutSeat(av), MARGIN);
    this.skirtCollider = makeCollider(skirtAvatar(av), MARGIN);   // a skirt falls outside the hands resting at the hips
    this.bodyCollider = makeCollider(withoutForearms(withoutSeat(av)), MARGIN);
    this.wake();
  }

  /** A new fabric: the same cloth moves on with the new physics (no new drop from the wrap). */
  setPhysics(phys: FabricPhysics) {
    this.phys = phys;
    for (let i = 0; i < this.bendK.length; i++) if (this.bendK[i] !== Math.fround(BEND_STIFF)) this.bendK[i] = phys.bend;
    this.wake();
  }

  /**
   * Starts piece `id` from positions it already had (an unchanged piece of a 2D edit keeps its drape instead of
   * being dropped again from the wrap). Seam targets are measured again from there.
   */
  seed(id: string, pos: Float32Array): boolean {
    const off = this.offsets.get(id), o = this.objs.find((x) => x.piece.id === id);
    if (off === undefined || !o || pos.length !== o.rest.length) return false;
    this.pos.set(pos, off * 3); this.prev.set(pos, off * 3);
    for (const l of this.seams) l.d0 = this.linkLen(l);
    return true;
  }

  /** Starts a settled cloth moving again (seams already sewn). */
  wake() {
    if (this.status === "failed") return;
    this.status = "running";
    this.calm = 0;
    this.t = Math.max(SEAM_CLOSE_S + 0.01, Math.min(this.t, MAX_TIME - 4));
  }

  /**
   * Below the hips the cloth falls in towards the nearer leg, by the fabric's cling (cm/s², eased in over the
   * first 15 cm under the hip line): silk hugs the legs, denim stands away. The collisions stop it at the body.
   */
  private cling() {
    const a = this.phys.cling * H * H;
    // a skirt in a fluid fabric (silk, crêpe, satin: low bend) falls in on the legs as a whole, towards the body's axis,
    // until the skirt envelope (the legs' own shape) stops it: a straight skirt does not stand round like a hoop
    const sa = (this.phys.cling > 0 ? this.phys.cling : this.phys.bend < 0.1 ? 60 : 0) * H * H;
    if ((a <= 0 && sa <= 0) || !this.av.legs.length) return;
    const P = this.pos, hipY = this.av.hipY;
    const cz = this.av.legs.reduce((z, l) => z + l.knee[2], 0) / this.av.legs.length;
    for (let i = 0, n = this.n; i < n; i++) {
      const k = 3 * i, y = P[k + 1];
      if (y >= hipY || this.w[i] === 0) continue;
      if (this.skirt[i] === 1) {
        if (sa <= 0) continue;
        const dx = -P[k], dz = cz - P[k + 2], d = Math.hypot(dx, dz);
        if (d < 1e-3) continue;
        const s = (sa * Math.min(1, (hipY - y) / 15)) / d;
        P[k] += dx * s; P[k + 2] += dz * s;
        continue;
      }
      if (a <= 0) continue;
      const leg = this.av.legs.find((l) => l.side === (P[k] >= 0 ? 1 : -1)) ?? this.av.legs[0];
      const [u, v] = y > leg.knee[1] ? [leg.hip, leg.knee] : [leg.knee, leg.ankle];
      const t = Math.max(0, Math.min(1, (y - u[1]) / (v[1] - u[1] || 1)));
      const dx = u[0] + (v[0] - u[0]) * t - P[k], dz = u[2] + (v[2] - u[2]) * t - P[k + 2], d = Math.hypot(dx, dz);
      if (d < 1e-3) continue;
      const s = (a * Math.min(1, (hipY - y) / 15)) / d;
      P[k] += dx * s; P[k + 2] += dz * s;
    }
  }

  /** Moves the anchor a step towards the target and holds the grabbed particle on it. */
  private pull(advance: boolean) {
    const g = this.grab;
    if (!g) return;
    if (advance) {
      const dx = g.x - g.ax, dy = g.y - g.ay, dz = g.z - g.az, d = Math.hypot(dx, dy, dz);
      const s = d > 1e-9 ? Math.min(1, (GRAB_SPEED * H) / d) : 0;
      g.ax += dx * s; g.ay += dy * s; g.az += dz * s;
    }
    // the patch moves with the anchor, as one piece
    const P = this.pos, Q = this.prev, dx = g.ax - g.x0, dy = g.ay - g.y0, dz = g.az - g.z0, S = g.start;
    for (let n = 0; n < g.patch.length; n++) {
      const k = 3 * g.patch[n];
      P[k] = Q[k] = S[3 * n] + dx; P[k + 1] = Q[k + 1] = S[3 * n + 1] + dy; P[k + 2] = Q[k + 2] = S[3 * n + 2] + dz;
    }
  }

  /** An edge overstretched while pulling: the anchor gives way halfway to its neighbours' middle. */
  private yieldGrab() {
    const g = this.grab!, P = this.pos;
    if (!g.nb.length) return;
    let x = 0, y = 0, z = 0;
    for (const j of g.nb) { x += P[3 * j]; y += P[3 * j + 1]; z += P[3 * j + 2]; }
    const n = g.nb.length;
    g.ax += (x / n - g.ax) * 0.5; g.ay += (y / n - g.ay) * 0.5; g.az += (z / n - g.az) * 0.5;
    g.x = g.ax; g.y = g.ay; g.z = g.az;
  }

  private holdPins() {
    const P = this.pos, Q = this.prev, I = this.pinned, A = this.pinnedAt;
    for (let k = 0; k < I.length; k++) {
      const i = 3 * I[k];
      P[i] = Q[i] = A[3 * k]; P[i + 1] = Q[i + 1] = A[3 * k + 1]; P[i + 2] = Q[i + 2] = A[3 * k + 2];
    }
  }

  private collide(last = false) {
    const P = this.pos, Q = this.prev, S = this.skirt;
    for (let i = 0; i < this.n; i++) {
      const k = 3 * i;
      // the floor: a long hem rests on it
      if (P[k + 1] < FLOOR) { P[k + 1] = FLOOR; Q[k] += (P[k] - Q[k]) * 0.8; Q[k + 2] += (P[k + 2] - Q[k + 2]) * 0.8; Q[k + 1] = P[k + 1]; }
      const x0 = P[k], y0 = P[k + 1], z0 = P[k + 2];
      const hit = (S[i] === 1 ? this.skirtCollider : S[i] === 2 ? this.bodyCollider : this.collider)(P, k);
      // the last pass leaves a point pinched between two body parts (cloth between the thighs) where the
      // constraints put it: pushing it out of one thigh into the other made it flip 2 cm every substep
      if (hit === 2 && last) { P[k] = x0; P[k + 1] = y0; P[k + 2] = z0; continue; }
      if (hit) {
        // friction: a particle in contact loses most of its velocity
        Q[k] += (P[k] - Q[k]) * 0.6; Q[k + 1] += (P[k + 1] - Q[k + 1]) * 0.6; Q[k + 2] += (P[k + 2] - Q[k + 2]) * 0.6;
        // once sewn, a point on the body moves at most CONTACT_STEP per substep: squeezed between the body and
        // its constraints (a trouser crotch, a neckline on the shoulders) it otherwise flips back and forth
        // 1-3 cm every substep, forever (the trousers' max speed stayed at 1,600 cm/s)
        if (last && this.t > SEAM_CLOSE_S && !this.grab) {
          const vx = P[k] - Q[k], vy = P[k + 1] - Q[k + 1], vz = P[k + 2] - Q[k + 2], v2 = vx * vx + vy * vy + vz * vz;
          if (v2 > CONTACT_STEP * CONTACT_STEP) { const s = CONTACT_STEP / Math.sqrt(v2); P[k] = Q[k] + vx * s; P[k + 1] = Q[k + 1] + vy * s; P[k + 2] = Q[k + 2] + vz * s; }
        }
      }
    }
  }

  /** Why the drape must be thrown away, or "". */
  private check(): string {
    const P = this.pos;
    for (let i = 0; i < P.length; i++) if (!Number.isFinite(P[i])) return "NaN in the cloth";
    // a piece that slid or fell far from where it hung (a sleeve dropping off) is a failed drape
    const drop = new Map<string, number>();
    for (const o of this.objs) {
      const off = this.offsets.get(o.piece.id)!, nv = o.rest.length / 3;
      let y = 0, y0 = 0;
      for (let v = 0; v < nv; v++) { y += P[3 * (off + v) + 1]; y0 += o.rest[3 * v + 1]; }
      const base = this.baseY.get(o.piece.id);   // after a pose change: measured from where it hung then
      if (base !== undefined) y0 = base * nv;
      drop.set(o.piece.id, (y0 - y) / nv);
    }
    // a piece fell off when it dropped far more than the pieces it is sewn to (a sleeve sliding off the arm): a
    // garment that settles lower as a whole (a heavy skirt pulling its bodice down) is not a failed drape
    for (const [id, d] of drop) {
      const ps = this.partners.get(id);
      const ref = ps && ps.size ? Math.min(...[...ps].map((q) => drop.get(q) ?? d)) : 0;
      if (d - ref > FELL_CM) return `piece ${id} fell ${(d - ref).toFixed(0)} cm off the pieces it is sewn to`;
      if (d > FELL_ALL_CM) return `piece ${id} fell ${d.toFixed(0)} cm (the garment slid off the body)`;
    }
    const E = this.edges, R = this.edgeRest;
    for (let e = 0; e < R.length; e++) {
      if (dist(P, E[2 * e], E[2 * e + 1]) > OVERSTRETCH * R[e] + 0.5) return `edge stretched past ${OVERSTRETCH}× its length (${R[e].toFixed(2)} cm)`;
    }
    return "";
  }

  /** The simulated positions of one piece (a view into the particle array), or null if it isn't simulated. */
  positionsOf(id: string): Float32Array | null {
    const off = this.offsets.get(id);
    const o = this.objs.find((x) => x.piece.id === id);
    return off === undefined || !o ? null : this.pos.subarray(off * 3, off * 3 + o.rest.length);
  }

  /** The most stretched edge: its strain and piece. */
  worstEdge(): { strain: number; piece: string } {
    let m = 0, at = -1;
    for (let e = 0; e < this.edgeRest.length; e++) {
      const r = this.edgeRest[e];
      const k = r > 1e-6 ? dist(this.pos, this.edges[2 * e], this.edges[2 * e + 1]) / r : 0;
      if (k > m) { m = k; at = this.edges[2 * e]; }
    }
    let piece = "";
    for (const [id, off] of this.offsets) if (at >= off && at < off + (this.objs.find((o) => o.piece.id === id)!.rest.length / 3)) piece = id;
    return { strain: m, piece };
  }

  /** Largest edge length over its flat (rest) length. */
  maxStrain(): number {
    let m = 0;
    for (let e = 0; e < this.edgeRest.length; e++) {
      const r = this.edgeRest[e];
      if (r > 1e-6) m = Math.max(m, dist(this.pos, this.edges[2 * e], this.edges[2 * e + 1]) / r);
    }
    return m;
  }

  /** Copies the simulated positions into each piece's array (and places topstitched pieces on their host). */
  write(out: (o: PieceObject, pos: Float32Array) => void) {
    for (const o of this.objs) {
      const off = this.offsets.get(o.piece.id)! * 3;
      out(o, this.pos.subarray(off, off + o.rest.length));
    }
    for (const a of this.attached) {
      const hoff = this.offsets.get(a.host.piece.id)! * 3;
      const H3 = this.pos.subarray(hoff);
      const nv = a.obj.rest.length / 3;
      const buf = a.buf;
      for (let v = 0; v < nv; v++) {
        const [p, q, r] = [a.tri[3 * v], a.tri[3 * v + 1], a.tri[3 * v + 2]];
        const [u, w, z] = [a.bary[3 * v], a.bary[3 * v + 1], a.bary[3 * v + 2]];
        // normal of the host triangle, outward from the body axis
        const ax = H3[3 * q] - H3[3 * p], ay = H3[3 * q + 1] - H3[3 * p + 1], az = H3[3 * q + 2] - H3[3 * p + 2];
        const bx = H3[3 * r] - H3[3 * p], by = H3[3 * r + 1] - H3[3 * p + 1], bz = H3[3 * r + 2] - H3[3 * p + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        const px = H3[3 * p] * u + H3[3 * q] * w + H3[3 * r] * z;
        const py = H3[3 * p + 1] * u + H3[3 * q + 1] * w + H3[3 * r + 1] * z;
        const pz = H3[3 * p + 2] * u + H3[3 * q + 2] * w + H3[3 * r + 2] * z;
        if (nx * px + nz * pz < 0) { nx = -nx; ny = -ny; nz = -nz; }
        buf[3 * v] = px + nx * a.lift; buf[3 * v + 1] = py + ny * a.lift; buf[3 * v + 2] = pz + nz * a.lift;
      }
      out(a.obj, buf);
    }
  }
}

function dist(P: Float32Array, i: number, j: number) {
  return Math.hypot(P[3 * i] - P[3 * j], P[3 * i + 1] - P[3 * j + 1], P[3 * i + 2] - P[3 * j + 2]);
}

function baryOf(x: number, y: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): [number, number, number] {
  const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (Math.abs(d) < 1e-12) return [-1, -1, -1];
  const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
  const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
  return [u, v, 1 - u - v];
}

/** The shapes without the forearms and hands (what the body of a top meets). */
function withoutForearms(av: Avatar): Avatar {
  return { ...av, capsules: av.capsules.filter((c) => !/^(forearm|hand)_/.test(c.name)) };
}

/** The shapes without the seat ones (those only hold a skirt off the buttocks; trouser legs wrap the seat themselves). */
function withoutSeat(av: Avatar): Avatar {
  return { ...av, capsules: av.capsules.filter((c) => !/^seat_/.test(c.name)) };
}
