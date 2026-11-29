// Places every pattern piece on the mannequin without physics: a table by piece id says where it goes and
// how it bends. Each entry gives a map (x, y) in piece cm → 3D point. Body pieces wrap an elliptic garment
// tube whose girth comes from the pattern itself, and fold over the shoulders along a meridian from the
// shoulder seam. Sleeves and cuffs roll into tubes round the arms. Pieces sewn to a piece placed earlier are
// then "snapped" to it: the seam gap is measured along the seam and spread into the piece with a falloff, so
// seams close. Last, every point is pushed out of the mannequin by the fabric gap.
import * as THREE from "three";
import type { Piece, Seam, SeamSide } from "../contract";
import { type Avatar, pullIn, pushOut } from "./avatar";
import { isSide, seamMatches, sidePoint, walkSide } from "./seams";

export type Mapper = (x: number, y: number) => THREE.Vector3;

export const SKIN_GAP = 0.8;       // cm between the mannequin and the fabric
const MAX_GAP = 7;                 // cm: no point of the no-physics drape stands further off the body
const POCKET_LIFT = 0.2;

type Kind = "front" | "back" | "yoke" | "sleeve" | "cuff" | "stand" | "collar" | "skirt" | "waistband" | "leg" | "hood";
interface Entry { kind: Kind; snapR?: number; lift?: number; /** cm off the body (default SKIN_GAP) */ gap?: number; /** cm a point may stand off the body (default MAX_GAP) */ maxGap?: number }

/**
 * Where each piece goes, by its function (Piece.pattern, names from docs/handoffs/b-and-c-v2.md) and side,
 * so pieces B adds later place themselves. null = known but not draped (yet): skipped with a console note.
 * Topstitched pieces (pocket, flap, patch, loop) ride on their host instead, whatever their name.
 */
export const WRAP_TABLE: Record<string, Entry | null> = {
  front: { kind: "front" },
  bodice_front: { kind: "front" },
  back: { kind: "back", snapR: 5 },
  bodice_back: { kind: "back", snapR: 5 },
  yoke: { kind: "yoke", snapR: 5 },
  sleeve: { kind: "sleeve", snapR: 9 },
  cuff: { kind: "cuff", snapR: 30 },
  collar_stand: { kind: "stand", snapR: 30 },
  neckband: { kind: "stand", snapR: 30 },
  collar: { kind: "collar", snapR: 14 },
  hood: { kind: "hood", maxGap: 60 },                // a hood up, over the head (the body shapes have no head: no pull back in)
  skirt_front: { kind: "skirt", snapR: 80, maxGap: 60 },   // a full skirt stands well off the legs
  skirt_back: { kind: "skirt", snapR: 80, maxGap: 60 },
  waistband: { kind: "waistband" },
  leg_front: { kind: "leg", snapR: 6 },
  leg_back: { kind: "leg", snapR: 6 },
  pocket: null,          // topstitched on a front
  facing: null,          // inside the garment: never visible
};
const LIFT_LEFT_FRONT = 0.35;   // buttoned left over right
const ORDER: Kind[] = ["front", "back", "yoke", "sleeve", "cuff", "stand", "collar", "hood", "skirt", "waistband", "leg"];

function entryFor(p: Piece): Entry | null {
  const e = WRAP_TABLE[p.pattern];
  if (!e) return null;
  return e.kind === "front" && p.side === "left" ? { ...e, lift: LIFT_LEFT_FRONT } : e;
}
const armOf = (p: Piece): 1 | -1 => (p.side === "right" ? -1 : 1);

// ---------- garment frame from the pattern ----------

interface ShoulderLine { x0: number; y0: number; slope: number }

interface Frame {
  quarter: number;          // front half girth (centre front to side seam), cm
  arc: EllipseArc;          // garment tube cross-section
  front: ShoulderLine;      // shoulder seam on the front pieces
  yokeLine: ShoulderLine;   // shoulder seam on the yoke (and back, same frame)
  back: { cx: number; half: number } | null;
  ridgeZ: number;           // z of the shoulder seam on top of the shoulders
  ridgeY0: number;          // height of the shoulder seam at the neck point
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

class EllipseArc {
  a: number; b: number;
  private th: Float64Array; private s: Float64Array;
  constructor(a: number, b: number) {
    this.a = a; this.b = b;
    const N = 512;
    this.th = new Float64Array(N + 1); this.s = new Float64Array(N + 1);
    let acc = 0;
    for (let i = 0; i <= N; i++) {
      const t = (i / N) * Math.PI;
      if (i > 0) {
        const tm = t - Math.PI / N / 2;
        acc += Math.hypot(a * Math.cos(tm), b * Math.sin(tm)) * (Math.PI / N);
      }
      this.th[i] = t; this.s[i] = acc;
    }
  }
  /** Angle from the centre line for arc length |u|. */
  theta(u: number): number {
    const s = Math.abs(u), S = this.s, N = S.length - 1;
    if (s >= S[N]) return Math.PI;
    let lo = 0, hi = N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] < s) lo = m; else hi = m; }
    const t = (s - S[lo]) / (S[hi] - S[lo] || 1);
    return this.th[lo] + (this.th[hi] - this.th[lo]) * t;
  }
  /** Point (x, depth) for arc u from the centre line; depth > 0 on the near side. */
  at(u: number): [number, number] {
    const t = this.theta(u);
    return [Math.sign(u) * this.a * Math.sin(t), this.b * Math.cos(t)];
  }
}

function ellipseForGirth(girth: number, ratio: number): EllipseArc {
  const h = ((1 - ratio) / (1 + ratio)) ** 2;
  const k = Math.PI * (1 + ratio) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
  const a = girth / k;
  return new EllipseArc(a, a * ratio);
}

function shoulderLine(outline: [number, number][], side: SeamSide): ShoulderLine {
  let p = outline[side.start], q = outline[side.end];
  if (Math.abs(p[0]) > Math.abs(q[0])) [p, q] = [q, p];       // p: neck end
  const ax = Math.abs(p[0]), bx = Math.abs(q[0]);
  return { x0: ax, y0: p[1], slope: bx - ax > 1e-6 ? (q[1] - p[1]) / (bx - ax) : 0 };
}

const lineY = (l: ShoulderLine, ax: number) => l.y0 + l.slope * (Math.max(ax, l.x0) - l.x0);

function buildFrame(pieces: Map<string, Piece>, seams: Seam[], av: Avatar): Frame {
  const all = [...pieces.values()];
  const fl = pieces.get("front_left") ?? all.find((p) => /^(bodice_)?front$/.test(p.pattern) && p.side !== "right") ?? all.find((p) => /^(bodice_)?front$/.test(p.pattern));
  const yoke = pieces.get("yoke");
  const back = pieces.get("back") ?? all.find((p) => /^(bodice_)?back$/.test(p.pattern));
  const quarter = fl ? Math.max(...fl.outline.filter(([, y]) => y < fl.bbox[3] - 6).map(([x]) => Math.abs(x))) : 29;
  let front: ShoulderLine = { x0: 7.2, y0: 2.5, slope: 0.285 };
  let yokeLine: ShoulderLine = { x0: 7.2, y0: 0, slope: 0.285 };
  if (fl && yoke) {
    const s = seams.find((s) => s.b && isSide(s.a) &&
      ((s.a.piece === fl.id && s.b.piece === yoke.id) || (s.a.piece === yoke.id && s.b.piece === fl.id)));
    if (s && isSide(s.a) && s.b) {
      const [fs, ys] = s.a.piece === fl.id ? [s.a, s.b] : [s.b, s.a];
      front = shoulderLine(fl.outline, fs);
      yokeLine = shoulderLine(yoke.outline, ys);
    }
  } else if (fl && back) {
    // no yoke: the shoulder seam joins front and back directly; the back's own shoulder line is its frame
    const s = seams.find((s) => s.b && isSide(s.a) &&
      ((s.a.piece === fl.id && s.b.piece === back.id) || (s.a.piece === back.id && s.b.piece === fl.id)) && /shoulder/.test(s.id));
    if (s && isSide(s.a) && s.b) {
      const [fs, bs] = s.a.piece === fl.id ? [s.a, s.b] : [s.b, s.a];
      front = shoulderLine(fl.outline, fs);
      yokeLine = shoulderLine(back.outline, bs);
    } else front = { x0: 7.2, y0: fl.bbox[1], slope: 0.285 };
  } else if (fl) {
    front = { x0: 7.2, y0: fl.bbox[1], slope: 0.285 };
  }
  return {
    quarter,
    arc: ellipseForGirth(quarter * 4, 0.72),
    front, yokeLine,
    // a back cut in two halves (centre back seam, B's dresses) spans both: the frame is their union
    back: back ? (() => {
      const backs = all.filter((p) => p.pattern === back.pattern);
      const x0 = Math.min(...backs.map((p) => p.bbox[0])), x1 = Math.max(...backs.map((p) => p.bbox[2]));
      return { cx: (x0 + x1) / 2, half: (x1 - x0) / 2 };
    })() : null,
    ridgeZ: -1.5,
    ridgeY0: av.neckPointY,
  };
}

// ---------- the meridian over the shoulder ----------

/**
 * Distance d down from the shoulder seam (at z0) → position on the meridian: a sloping top, a rounded
 * corner, then straight down at depth z1. Returns z, the drop below the seam, and the lengths.
 */
function meridian(d: number, z0: number, z1: number, beta: number, rho0: number) {
  const sg = z1 >= z0 ? 1 : -1;
  const D = Math.abs(z1 - z0);
  const sb = Math.sin(beta), cb = Math.cos(beta);
  const rho = Math.max(0.01, Math.min(rho0, D / (1 - sb + 1e-6)));
  const Lt = Math.max(0, (D - rho + rho * sb) / cb);
  const Lc = rho * (Math.PI / 2 - beta);
  let out: number, drop: number;
  if (d <= Lt) { out = d * cb; drop = d * sb; }
  else if (d <= Lt + Lc) {
    const phi = beta + (d - Lt) / rho;
    out = D - rho + rho * Math.sin(phi);
    drop = Lt * sb + rho * cb - rho * Math.cos(phi);
  } else { out = D; drop = Lt * sb + rho * cb + (d - Lt - Lc); }
  return { z: z0 + sg * out, drop, Lt, Lc };
}

// ---------- analytic maps per kind ----------

function torsoMap(fr: Frame, which: "front" | "back" | "yoke", piece: Piece, lift: number): Mapper {
  const beta = which === "front" ? 0.45 : 0.22;
  const rho0 = 6;
  const line = which === "front" ? fr.front : fr.yokeLine;
  const comp = which === "back" && fr.back ? fr.quarter / fr.back.half : 1;
  const cx = which === "back" && fr.back ? fr.back.cx : 0;
  void piece;
  return (x, y) => {
    const u = (x - cx) * comp;
    const ax = Math.abs(which === "front" ? x : u);
    const d = y - lineY(line, ax);
    const [xe, ze0] = fr.arc.at(u);
    const ze = which === "front" ? ze0 : -ze0;
    const m = meridian(d, fr.ridgeZ, ze, beta, rho0);
    const w = smooth(m.Lt * 0.4, m.Lt + m.Lc + 8, d);
    const X = u + (xe - u) * w;
    const ridgeY = fr.ridgeY0 - fr.front.slope * (Math.max(Math.abs(u), fr.front.x0) - fr.front.x0);
    const p = new THREE.Vector3(X, ridgeY - m.drop, m.z);
    if (lift) {
      const r = Math.hypot(p.x, p.z) || 1;
      p.x += (p.x / r) * lift; p.z += (p.z / r) * lift;
    }
    return p;
  };
}

/** Horizontal slice of a polygon: [minX, maxX] of its crossings with the line y. */
function sliceX(poly: [number, number][], y: number): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    if ((ay - y) * (by - y) > 0 || ay === by) continue;
    const x = ax + ((y - ay) / (by - ay)) * (bx - ax);
    lo = Math.min(lo, x); hi = Math.max(hi, x);
  }
  return lo <= hi ? [lo, hi] : null;
}

interface SleeveFrame {
  t: (y: number) => number;        // axis position for pattern y
  theta: (x: number, y: number) => number;
  radius: (y: number) => number;
  frontSign: number;
  tEnd: number;                    // axis position of the hem
  k: number;
}

function sleeveFrame(p: Piece, seams: Seam[], av: Avatar, arm: 1 | -1, cuffHeight: number): SleeveFrame {
  const poly = p.outline;
  const y0 = p.bbox[1], y1 = p.bbox[3];
  // The underarm lines: from the sleeve's own underarm seam when it has one (hand-dragged points in between
  // cannot blow the tube up), else the widest slice under the lowest-left point.
  const self = seams.find((s) => s.b && isSide(s.a) && s.a.piece === p.id && s.b.piece === p.id && !isDart(s));
  let yU: number, sl: (y: number) => [number, number];
  if (self && self.b && isSide(self.a)) {
    const line = (side: SeamSide) => {
      let a = poly[side.start], b = poly[side.end];
      if (a[1] > b[1]) [a, b] = [b, a];   // a: top (underarm), b: hem
      return { a, b };
    };
    let L = line(self.a), R = line(self.b);
    if (L.a[0] + L.b[0] > R.a[0] + R.b[0]) [L, R] = [R, L];
    yU = (L.a[1] + R.a[1]) / 2;
    const at = (l: { a: [number, number]; b: [number, number] }, y: number) => {
      const t = Math.max(0, Math.min(1, (y - l.a[1]) / Math.max(1e-6, l.b[1] - l.a[1])));
      return l.a[0] + (l.b[0] - l.a[0]) * t;
    };
    sl = (y) => { const l = at(L, y), r = at(R, y); return r - l > 2 ? [l, r] : [p.bbox[0], p.bbox[2]]; };
  } else {
    let iMin = 0;
    poly.forEach((q, i) => { if (q[0] < poly[iMin][0]) iMin = i; });
    yU = poly[iMin][1];
    sl = (y) => sliceX(poly, Math.min(Math.max(y, yU + 1e-3), y1 - 1e-3)) ?? [p.bbox[0], p.bbox[2]];
  }
  const a = av.arms.find((q) => q.side === arm)!;
  const k = Math.min(1, (a.length + 5) / (y1 - y0 + cuffHeight));
  // Which half of the sleeve faces forward: the side sewn to a front piece.
  let frontSign = 1;
  const [l0, r0] = sl(yU);
  const xcU = (l0 + r0) / 2;
  for (const s of seams) {
    if (!s.b || !isSide(s.a)) continue;
    const pair = s.a.piece === p.id ? [s.a, s.b] : s.b.piece === p.id ? [s.b, s.a] : null;
    if (!pair || !/front/.test(pair[1].piece)) continue;
    const mid = poly[pair[0].start][0] + poly[pair[0].end][0];
    frontSign = mid / 2 > xcU ? 1 : -1;
    break;
  }
  return {
    k,
    t: (y) => (y - y0) * k,
    // clamped to the underarm line: a point dragged past it folds onto the seam instead of wrapping around
    theta: (x, y) => { const [l, r] = sl(y); return Math.max(-Math.PI, Math.min(Math.PI, (2 * Math.PI * (x - (l + r) / 2)) / Math.max(1, r - l))); },
    radius: (y) => { const [l, r] = sl(y); return (r - l) / (2 * Math.PI); },
    frontSign,
    tEnd: (y1 - y0) * k,
  };
}

function tubePoint(av: Avatar, arm: 1 | -1, t: number, theta: number, r0: number, frontSign: number): THREE.Vector3 {
  const a = av.arms.find((q) => q.side === arm)!;
  const ra = a.radius(Math.min(t, a.length));
  const r = Math.max(ra + SKIN_GAP * 0.5, Math.min(ra + 14, r0));   // never a balloon, never inside the arm
  const sag = Math.max(0, r - a.radius(Math.min(t, a.length)) - SKIN_GAP);
  const c = new THREE.Vector3(...a.joint).addScaledVector(new THREE.Vector3(...a.dir), t).addScaledVector(new THREE.Vector3(...a.up), -sag);
  const fwd = new THREE.Vector3(...a.fwd).multiplyScalar(frontSign);
  return c.addScaledVector(new THREE.Vector3(...a.up), r * Math.cos(theta)).addScaledVector(fwd, r * Math.sin(theta));
}

/** Pattern y of the bottom (max y) and top (min y) edge at x, by vertical slicing. */
function sliceY(poly: [number, number][], x: number): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    if ((ax - x) * (bx - x) > 0 || ax === bx) continue;
    const y = ay + ((x - ax) / (bx - ax)) * (by - ay);
    lo = Math.min(lo, y); hi = Math.max(hi, y);
  }
  return lo <= hi ? [lo, hi] : null;
}

function neckRing(av: Avatar, piece: Piece, kind: "stand" | "collar", standHeight: number, seams: Seam[], pieces: Map<string, Piece>): Mapper {
  const [x0, , x1] = piece.bbox;
  const half = (x1 - x0) / 2, cx = (x0 + x1) / 2;
  const R = av.neckRadius + SKIN_GAP + 0.1;
  const [nx, ny, nz] = av.neckCenter;
  const ycb = ny + 0.6, drop = 3.2;
  const span = kind === "stand" ? Math.PI : Math.PI * 0.93;
  // The sewn edge (collar to stand, or stand to neckline) as y over x, flat beyond its ends: heights and the fold
  // are measured from it, so the collar points (past the seam's ends) hang free instead of sitting on the seam.
  const edge: [number, number][] = [];
  for (const sm of seams) {
    if (!sm.b || !isSide(sm.a)) continue;
    for (const [own, other] of [[sm.a, sm.b], [sm.b, sm.a]] as const) {
      if (own.piece !== piece.id) continue;
      const op = pieces.get(other.piece);
      const wanted = kind === "collar" ? op?.pattern === "collar_stand" : op && op.pattern !== "collar";
      if (!wanted) continue;
      const w = walkSide(piece.outline, own);
      for (let i = 0; i <= 24; i++) edge.push(sidePoint(piece.outline, w, i / 24));
    }
  }
  edge.sort((p, q) => p[0] - q[0]);
  // Collar: the angle round the neck of each seam point is the angle of the stand point it is sewn to.
  const ang: [number, number][] = [];
  if (kind === "collar") {
    for (const sm of seams) {
      if (!sm.b || !isSide(sm.a)) continue;
      const [own, other] = sm.a.piece === piece.id ? [sm.a, sm.b] : sm.b.piece === piece.id ? [sm.b, sm.a] : [null, null];
      const st = other && pieces.get(other.piece);
      if (!own || !other || !st || st.pattern !== "collar_stand") continue;
      const wo = walkSide(piece.outline, own), wt = walkSide(st.outline, other);
      const sh = (st.bbox[2] - st.bbox[0]) / 2, sc = (st.bbox[0] + st.bbox[2]) / 2;
      for (let i = 0; i <= 32; i++) {
        const xo = sidePoint(piece.outline, wo, i / 32)[0], xs = sidePoint(st.outline, wt, i / 32)[0];
        ang.push([xo, ((xs - sc) / sh) * Math.PI]);
      }
    }
    ang.sort((p, q) => p[0] - q[0]);
  }
  const angleOf = (x: number): number => {
    if (ang.length < 2) return ((x - cx) / half) * span;
    const n = ang.length;
    const lin = (a: [number, number], b: [number, number]) => a[1] + ((b[1] - a[1]) * (x - a[0])) / Math.max(1e-6, b[0] - a[0]);
    if (x <= ang[0][0]) return lin(ang[0], ang[Math.min(n - 1, 3)]);          // past the seam: keep its slope
    if (x >= ang[n - 1][0]) return lin(ang[Math.max(0, n - 4)], ang[n - 1]);
    let i = 0;
    while (i < n - 2 && ang[i + 1][0] < x) i++;
    return lin(ang[i], ang[i + 1]);
  };
  const seamY = (x: number): number => {
    if (edge.length < 2) return (sliceY(piece.outline, Math.max(x0 + 1e-3, Math.min(x1 - 1e-3, x))) ?? [0, piece.bbox[3]])[1];
    if (x <= edge[0][0]) return edge[0][1];
    if (x >= edge[edge.length - 1][0]) return edge[edge.length - 1][1];
    let i = 0;
    while (i < edge.length - 2 && edge[i + 1][0] < x) i++;
    const t = (x - edge[i][0]) / Math.max(1e-6, edge[i + 1][0] - edge[i][0]);
    return edge[i][1] + (edge[i + 1][1] - edge[i][1]) * t;
  };
  // the collar points (past the ends of the seam to the stand) turn down onto the chest instead of carrying on
  // round the neck: past the end, the flat x becomes distance down the front
  const xa = ang.length >= 2 ? ang[0][0] : -Infinity, xb = ang.length >= 2 ? ang[ang.length - 1][0] : Infinity;
  return (x0_, y) => {
    const over = kind === "collar" ? Math.max(0, xa - x0_, x0_ - xb) : 0;
    const x = over > 0 ? Math.max(xa, Math.min(xb, x0_)) : x0_;
    const s = seamY(x) - y + over * 0.85;   // distance up from the sewn edge, in the flat (points: further down)
    const alpha = Math.max(-Math.PI * 1.08, Math.min(Math.PI * 1.08, angleOf(x)));
    const ynl = ycb - (drop * (1 - Math.cos(alpha))) / 2;
    const out = new THREE.Vector3(Math.sin(alpha), 0, -Math.cos(alpha));   // away from the neck
    let r: number, Y: number;
    if (kind === "stand") { r = R; Y = ynl + Math.max(0, s); }
    else {
      // rises 0.8 cm off the stand, then folds over and falls outward: steep at the back, rolling open at the
      // front so the points lie on the chest
      const sf = 0.8;
      if (s <= sf) { r = R + 0.35 + Math.max(0, s) * 0.5; Y = ynl + standHeight + Math.max(0, s); }
      else {
        const e = s - sf, front = smooth(1.3, 2.9, Math.abs(alpha));
        const beta = ((10 + 12 * front) * Math.PI) / 180;    // leaf angle from vertical: it falls down the chest
        r = R + 0.75 + e * Math.sin(beta);
        Y = ynl + standHeight + sf - e * Math.cos(beta);
        // the points: past the seam's ends they carry on down the chest (a collar point lies on the shirt front,
        // not out on the shoulder), and towards the centre front
        // (and the whole leaf at the front falls steeper, so the points read from the front)
        const f2 = front * front;
        Y -= (over * 0.9 + e * 0.55) * f2; r -= over * 0.35 * f2;
        // the folded leaf lies on a wider circle (covers less angle), and at the front the points open sideways
        const a2 = alpha * (1 - 0.35 * (1 - (R + 0.75) / r)) - Math.sign(alpha) * front * e * 0.06;
        // the leaf lies over the fronts: away from the body by the fronts' own gap and more, growing from the fold
        const pt = new THREE.Vector3(nx + Math.sin(a2) * r, Y, nz - Math.cos(a2) * r);
        pushOut(av, pt, SKIN_GAP + 1.9 * smooth(0.2, 2.2, e));
        return pt;
      }
    }
    return new THREE.Vector3(nx + out.x * r, Y, nz + out.z * r);
  };
}

// ---------- skirts, waistbands and trouser legs (approximate patterns, task 9) ----------

/**
 * A hood up, over the head (Boris). Each half runs from its face edge (x = 0) round to the centre back seam (|x| = D)
 * and from the crown (top, y = bbox top) down to the neck. Its upper 60 % lies round an ellipsoid on the head and its
 * hair (av.head), 1.2 cm off it and tilted 20 degrees forward so the top edge frames the forehead; the face stays
 * open (the face edge is 54 degrees round from the front). The lower part narrows from below the ears down to the
 * neckline. Rigid: it keeps this shape (physics.ts), so it never falls through the head.
 */
function hoodMap(av: Avatar, p: Piece): Mapper {
  const [x0, y0, x1, y1] = p.bbox;
  const D = Math.max(Math.abs(x0), Math.abs(x1)) || 1, H = y1 - y0 || 1;
  const s = p.side === "right" ? -1 : 1;
  const [nx, ny, nz] = av.neckCenter;
  const head = av.head ?? { c: [nx, ny + 21, nz - 0.5] as [number, number, number], r: [9, 11, 10.5] as [number, number, number] };
  const R = head.r.map((r) => r + 1.2);
  const tilt = 0.35, ct = Math.cos(tilt), st = Math.sin(tilt);
  const FACE = 0.95, V = 0.6, PSI = 1.85;
  const nr = av.neckRadius + SKIN_GAP + 2.4;
  const onHead = (psi: number, th: number) => {
    const dx = s * Math.sin(psi) * Math.sin(th), dy = Math.cos(psi), dz = Math.sin(psi) * Math.cos(th);
    return new THREE.Vector3(head.c[0] + dx * R[0], head.c[1] + (dy * ct - dz * st) * R[1], head.c[2] + (dy * st + dz * ct) * R[2]);
  };
  return (x, y) => {
    const u = Math.min(1, Math.abs(x) / D), v = Math.max(0, Math.min(1, (y - y0) / H));
    const t = v <= V ? 0 : (v - V) / (1 - V), e = t * t * (3 - 2 * t);
    // below the ears the face edges come together, to meet at the centre front of the neckline
    const face = FACE + (0.12 - FACE) * e, th = face + u * (Math.PI - face);
    if (v <= V) return onHead((v / V) * PSI, th);
    // (the back neckline sits lower and wider than the front: the hood's neck edge follows it)
    const rr = nr + 2 * u;
    const ring = new THREE.Vector3(nx + s * Math.sin(th) * rr, ny - 0.5 - 3 * u, nz + Math.cos(th) * rr);
    return onHead(PSI, th).lerp(ring, e);
  };
}

/** Lowest y where the piece still has its full width (the hem's corners), so a curved hem keeps its girth. */
function sideHemY(p: Piece, cx = (p.bbox[0] + p.bbox[2]) / 2): number {
  const maxX = Math.max(...p.outline.map(([x]) => Math.abs(x - cx)));
  const side = p.outline.filter(([x]) => Math.abs(x - cx) > maxX * 0.75);
  return side.length ? Math.max(...side.map(([, y]) => y)) : p.bbox[3];
}

/** A skirt panel hangs from the waist: x round the body (front or back half), y down, girth from the panel. */
function skirtMap(av: Avatar, p: Piece, twins: Piece[] = [p], yTop = av.waistY): Mapper {
  const back = /back/.test(p.pattern);
  const y0 = p.bbox[1];
  const yw = yTop;
  const ySide = sideHemY(p, (Math.min(...twins.map((q) => q.bbox[0])) + Math.max(...twins.map((q) => q.bbox[2]))) / 2);
  return (x, y) => {
    // a panel cut in halves (centre back seam) is placed as the whole panel it is half of
    const yy = Math.min(ySide - 1e-3, Math.max(y0 + 1e-3, y));
    let l = Infinity, r = -Infinity;
    for (const q of twins) { const s = sliceX(q.outline, yy); if (s) { l = Math.min(l, s[0]); r = Math.max(r, s[1]); } }
    if (!(r > l)) { l = p.bbox[0]; r = p.bbox[2]; }
    const half = Math.max(1, (r - l) / 2), cx = (l + r) / 2;
    const u = Math.max(-1, Math.min(1, (x - cx) / half));
    const th = back ? Math.PI - u * (Math.PI / 2) : u * (Math.PI / 2);
    const rad = (4 * half) / (2 * Math.PI);
    return new THREE.Vector3(rad * 1.1 * Math.sin(th), yw - (y - y0) * 0.98, rad * 0.9 * Math.cos(th));
  };
}

/** A waistband: a ring at the waist, centre front in the middle of the strip, centre back at its ends. */
function waistbandMap(av: Avatar, p: Piece): Mapper {
  const [x0, y0, x1, y1] = p.bbox;
  const half = (x1 - x0) / 2, cx = (x0 + x1) / 2, rad = (x1 - x0) / (2 * Math.PI);
  return (x, y) => {
    const th = ((x - cx) / half) * Math.PI;      // centre front in the middle of the strip, centre back at its ends
    return new THREE.Vector3(rad * 1.1 * Math.sin(th), av.waistY + (y1 - y0) - (y - y0), rad * 0.9 * Math.cos(th));
  };
}

/** A trouser leg (front or back half): round the hips above the crotch, a tube round the leg below it. */
function legMap(av: Avatar, p: Piece, yTop = av.waistY): Mapper {
  // the right leg is the left leg's mirror image (its piece is mirrored in x): map it as a left leg, mirror back
  if (p.side === "right") {
    const left = legMap(av, { ...p, side: "left", outline: p.outline.map(([x, y]) => [-x, y] as [number, number]), bbox: [-p.bbox[2], p.bbox[1], -p.bbox[0], p.bbox[3]] }, yTop);
    return (x, y) => { const v = left(-x, y); v.x = -v.x; return v; };
  }
  const s = 1 as 1 | -1, back = /back/.test(p.pattern);
  const leg = av.legs.find((q) => q.side === s)!;
  // crotch: the outline point furthest inside (towards the other leg)
  let rise = p.bbox[1] + 26;
  { let best = Infinity; for (const [x, y] of p.outline) { if (s * x < best && y > p.bbox[1] + 10 && y < p.bbox[3] - 3) { best = s * x; rise = y; } } }   // not the hem's inner corner
  const y0 = p.bbox[1], y1 = p.bbox[3] - 0.5;   // a trouser hem is straight
  const yw = yTop;
  // a leg longer than waist to floor (B's trousers break over the shoe) is laid a little shorter; the physics
  // lets it down onto the floor
  const kY = Math.min(1, (yw - 1.5) / Math.max(1, y1 - y0));
  const H = new THREE.Vector3(...leg.hip), K = new THREE.Vector3(...leg.knee), A = new THREE.Vector3(...leg.ankle);
  const axisAt = (Y: number) => {        // point on the leg axis at height Y
    if (Y >= K.y) return H.clone().lerp(K, Math.max(0, Math.min(1, (H.y - Y) / (H.y - K.y))));
    return K.clone().lerp(A, Math.max(0, Math.min(1, (K.y - Y) / (K.y - A.y))));
  };
  return (x, y) => {
    const [l, r] = sliceX(p.outline, Math.min(y1 - 1e-3, Math.max(y0 + 1e-3, y))) ?? [p.bbox[0], p.bbox[2]];
    const W = Math.max(1, r - l);
    const u = Math.max(0, Math.min(1, s > 0 ? (x - l) / W : (r - x) / W));   // 0 inside (centre / inseam), 1 side
    const Y = yw - (y - y0) * kY;
    // round the hips
    const thH = s * (back ? Math.PI - u * (Math.PI / 2) : u * (Math.PI / 2));
    // round the hips the girth is the hip line's (the crotch extension below it is not girth)
    const [hl, hr] = sliceX(p.outline, Math.min(y, rise - 8)) ?? [l, r];
    const uH = Math.max(0, Math.min(1, s > 0 ? (x - hl) / Math.max(1, hr - hl) : (hr - x) / Math.max(1, hr - hl)));
    const thH2 = s * (back ? Math.PI - uH * (Math.PI / 2) : uH * (Math.PI / 2));
    const rH = (4 * Math.max(1, hr - hl)) / (2 * Math.PI);
    void thH;
    const hipP = new THREE.Vector3(rH * 1.1 * Math.sin(thH2), Y, rH * 0.9 * Math.cos(thH2));
    // round the leg
    const rL = (W / Math.PI) * 0.8;   // a little narrower than the flat girth: never into the gap between the thighs
    const ph = -Math.PI / 2 + u * Math.PI;
    const c = axisAt(Y);
    const legP = c.clone().add(new THREE.Vector3(s * rL * Math.sin(ph), 0, (back ? -1 : 1) * rL * Math.cos(ph)));
    // the crotch extension (inside the hip line) goes between the legs: it follows the leg tube
    const ext = s > 0 ? hl - x : x - hr;
    const w = Math.max(smooth(rise - 4, rise + 6, y), Math.max(0, Math.min(1, ext / 4)) * smooth(rise - 12, rise - 4, y));
    return hipP.lerp(legP, w);
  };
}

// ---------- snapping to already placed pieces ----------

interface SnapPoint { x: number; y: number; d: THREE.Vector3 }

function snapped(base: Mapper, pts: SnapPoint[], R: number): Mapper {
  if (!pts.length) return base;
  return (x, y) => {
    const p = base(x, y);
    let sw = 0, dmin = Infinity;
    const acc = new THREE.Vector3();
    for (const q of pts) {
      const d2 = (q.x - x) ** 2 + (q.y - y) ** 2;
      dmin = Math.min(dmin, d2);
      const w = 1 / (d2 * d2 + 0.01);
      sw += w; acc.addScaledVector(q.d, w);
    }
    const fall = Math.exp(-dmin / (R * R));
    return p.addScaledVector(acc, fall / sw);
  };
}

function snapPoints(piece: Piece, base: Mapper, seams: Seam[], placed: Map<string, Mapper>, pieces: Map<string, Piece>, dartsOnly = false): SnapPoint[] {
  const out: SnapPoint[] = [];
  for (const s of seams) {
    if (s.type !== "seam" || !s.b || !isSide(s.a)) continue;
    if (isDart(s)) {
      if (s.a.piece !== piece.id) continue;
      const wa = walkSide(piece.outline, s.a), wb = walkSide(piece.outline, s.b);
      if (!seamMatches(wa.total, wb.total)) continue;
      const n = Math.max(4, Math.ceil(Math.max(wa.total, wb.total) / 1.5));
      const mine: SnapPoint[] = [];
      for (let i = 0; i <= n; i++) {
        const f = i / n;
        const [ax, ay] = sidePoint(piece.outline, wa, f);
        const [bx, by] = sidePoint(piece.outline, wb, f);
        const pa = base(ax, ay), pb = base(bx, by);
        const mid = pa.clone().add(pb).multiplyScalar(0.5);
        mine.push({ x: ax, y: ay, d: mid.clone().sub(pa) });
        mine.push({ x: bx, y: by, d: mid.sub(pb) });
      }
      const gaps = mine.map((q) => q.d.length()).sort((a, b) => a - b);
      if (gaps[gaps.length >> 1] > 15) continue;
      out.push(...mine);
      continue;
    }
    if (dartsOnly) continue;
    let own: SeamSide, other: SeamSide;
    if (s.a.piece === piece.id && s.b.piece !== piece.id) { own = s.a; other = s.b; }
    else if (s.b.piece === piece.id && s.a.piece !== piece.id) { own = s.b; other = s.a; }
    else continue;
    const om = placed.get(other.piece), op = pieces.get(other.piece);
    if (!om || !op) continue;
    const wo = walkSide(piece.outline, own), wt = walkSide(op.outline, other);
    // A seam whose sides differ far beyond normal ease (a hand edit, an unpicked join) is not pulled shut:
    // the piece keeps its own place instead of being dragged into a spike.
    if (!seamMatches(wo.total, wt.total)) {
      console.info(`[3d] seam ${s.id}: sides ${wo.total.toFixed(1)} / ${wt.total.toFixed(1)} cm do not match, not snapped`);
      continue;
    }
    const n = Math.max(4, Math.ceil(wo.total / 1.5));
    const mine: SnapPoint[] = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const [x, y] = sidePoint(piece.outline, wo, f);
      const [tx, ty] = sidePoint(op.outline, wt, f);
      mine.push({ x, y, d: om(tx, ty).sub(base(x, y)) });
    }
    const gaps = mine.map((q) => q.d.length()).sort((a, b) => a - b);
    if (gaps[gaps.length >> 1] > 15) {
      console.info(`[3d] seam ${s.id}: ${gaps[gaps.length >> 1].toFixed(0)} cm apart before sewing, not snapped`);
      continue;
    }
    out.push(...mine);
  }
  return out;
}

/** Mean height of the already placed side this piece is sewn to (a skirt's bodice waist line), or null. */
function partnerY(piece: Piece, seams: Seam[], placed: Map<string, Mapper>, pieces: Map<string, Piece>): number | null {
  let sum = 0, n = 0;
  for (const s of seams) {
    if (s.type !== "seam" || !s.b || !isSide(s.a)) continue;
    const other = s.a.piece === piece.id ? s.b : s.b.piece === piece.id ? s.a : null;
    if (!other || other.piece === piece.id) continue;
    const om = placed.get(other.piece), op = pieces.get(other.piece);
    if (!om || !op || /^(skirt|leg)_/.test(op.pattern)) continue;
    const w = walkSide(op.outline, other);
    for (let i = 0; i <= 8; i++) { const [x, y] = sidePoint(op.outline, w, i / 8); sum += om(x, y).y; n++; }
  }
  return n ? sum / n : null;
}

function withPushOut(av: Avatar, m: Mapper, gap = SKIN_GAP, maxGap = MAX_GAP): Mapper {
  // never further than MAX_GAP off the body (spikes lie down), never inside it
  return (x, y) => { const p = m(x, y); pullIn(av, p, maxGap); pushOut(av, p, gap); return p; };
}

/** True when `s` is a dart self-seam (two edges on the same piece meeting at an apex). */
export function isDart(s: Seam): boolean {
  return s.type === "seam" && !!s.b && isSide(s.a) && s.a.piece === s.b.piece && (s.a.end === s.b.end || s.a.start === s.b.start);
}

/** Outline vertex indices of dart apexes on `pieceId`, skipped by `hasNeedle`. */
export function dartVertices(pieceId: string, seams: Seam[]): Set<number> {
  const out = new Set<number>();
  for (const s of seams) {
    if (!isDart(s) || !isSide(s.a) || !s.b || s.a.piece !== pieceId) continue;
    out.add(s.a.end === s.b.end ? s.a.end : s.a.start);
  }
  return out;
}

/** A needle in an outline: a corner sharper than 25° between two edges longer than 6 cm (no drafted piece has one). */
export function hasNeedle(outline: [number, number][], skip?: Set<number>): boolean {
  const k = outline.length;
  for (let i = 0; i < k; i++) {
    if (skip?.has(i)) continue;
    const a = outline[(i - 1 + k) % k], b = outline[i], c = outline[(i + 1) % k];
    const l1 = Math.hypot(a[0] - b[0], a[1] - b[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    if (l1 < 6 || l2 < 6) continue;
    const cos = ((a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1])) / (l1 * l2);
    if (cos > Math.cos((25 * Math.PI) / 180)) return true;
  }
  return false;
}

// ---------- the plan ----------

export interface Placement {
  maps: Map<string, Mapper>;
  /** The same pieces placed without seam snapping, for a piece that comes out distorted. */
  plain: Map<string, Mapper>;
  skipped: string[];
}

/** Builds the (x, y) → 3D map of every drape piece, in sewing-friendly order. */
export function placePieces(pieceList: Piece[], seams: Seam[], av: Avatar, opts: { cuff?: string } = {}): Placement {
  const pieces = new Map(pieceList.map((p) => [p.id, p]));
  const fr = buildFrame(pieces, seams, av);
  const maps = new Map<string, Mapper>();
  const plain = new Map<string, Mapper>();
  const skipped: string[] = [];
  const cuffH = pieceList.find((p) => p.pattern === "cuff")?.bbox ?? [0, 0, 0, 0];
  const cuffHeight = Math.min(cuffH[3] - cuffH[1], cuffH[2] - cuffH[0]);
  const sleeveFrames = new Map<number, SleeveFrame>();
  const standH = (() => { const s = pieces.get("collar_stand"); return s ? (s.bbox[3] - s.bbox[1]) * 0.85 : 3; })();

  const withEntry = pieceList.map((p) => ({ p, e: entryFor(p) }));
  withEntry.sort((a, b) => (a.e ? ORDER.indexOf(a.e.kind) : 99) - (b.e ? ORDER.indexOf(b.e.kind) : 99));

  const topstitched = new Set(seams.filter((s) => s.type === "topstitch" && !isSide(s.a)).map((s) => s.a.piece));
  for (const { p, e } of withEntry) {
    if (!p.drape || topstitched.has(p.id)) continue;
    if (!e) { skipped.push(p.id); continue; }
    if (hasNeedle(p.outline, dartVertices(p.id, seams))) {
      console.warn(`[3d] piece "${p.id}" has a needle-sharp point (a hand edit?): hidden rather than drawn as a spike`);
      skipped.push(p.id);
      continue;
    }
    let base: Mapper;
    switch (e.kind) {
      case "front": case "back": case "yoke":
        base = torsoMap(fr, e.kind, p, e.lift ?? 0); break;
      case "sleeve": {
        const arm = armOf(p);
        const sf = sleeveFrame(p, seams, av, arm, cuffHeight || 6);
        sleeveFrames.set(arm, sf);
        base = (x, y) => tubePoint(av, arm, sf.t(y), sf.theta(x, y), sf.radius(y), sf.frontSign);
        break;
      }
      case "cuff": {
        const arm = armOf(p);
        const sf = sleeveFrames.get(arm);
        const [x0, y0, x1, y1] = p.bbox;
        const r = (x1 - x0) / (2 * Math.PI);
        const t0 = sf ? sf.tEnd : av.arms.find((a) => a.side === arm)!.length - 6;
        const k = sf?.k ?? 1;
        // angle and orientation from the seam to the sleeve, when there is one
        const seam = seams.find((s) => s.b && isSide(s.a) && (s.a.piece === p.id || s.b.piece === p.id));
        let xa = x0, xb = x1, ths = -Math.PI, the = Math.PI, edgeY = y0;
        if (seam && seam.b && isSide(seam.a)) {
          const [own, other] = seam.a.piece === p.id ? [seam.a, seam.b] : [seam.b, seam.a];
          const a = p.outline[own.start], b = p.outline[own.end];
          xa = a[0]; xb = b[0]; edgeY = (a[1] + b[1]) / 2;
          const sp = pieces.get(other.piece);
          if (sf && sp) {
            const ps = sp.outline[other.start], pe = sp.outline[other.end];
            const mx = (ps[0] + pe[0]) / 2;
            ths = Math.sign(ps[0] - mx) * Math.PI; the = Math.sign(pe[0] - mx) * Math.PI;
          }
        }
        // A double-height cuff (French) folds back on itself at half height, the turned-back half outside.
        const H = y1 - y0, folded = opts.cuff ? opts.cuff === "french" : H > 10;
        base = (x, y) => {
          const f = Math.abs(xb - xa) > 1e-6 ? (x - xa) / (xb - xa) : 0;
          let u = Math.abs(y - edgeY), rr = r;
          if (folded && u > H / 2) { u = H - u; rr = r + 0.45; }
          return tubePoint(av, arm, t0 + u * k, ths + f * (the - ths), rr, sf?.frontSign ?? 1);
        };
        break;
      }
      case "stand": base = neckRing(av, p, "stand", standH, seams, pieces); break;
      // a dress skirt hangs from its bodice's waist line (wherever the bodice ended up), not from the body's
      // waist: otherwise the waist seams start ~15 cm apart, are not snapped and the midriff shows
      case "skirt": base = skirtMap(av, p, pieceList.filter((q) => q.pattern === p.pattern), partnerY(p, seams, maps, pieces) ?? av.waistY); break;
      case "waistband": base = waistbandMap(av, p); break;
      case "leg": base = legMap(av, p); break;
      case "hood": base = hoodMap(av, p); break;   // up, over the head (Boris)
      case "collar": base = neckRing(av, p, "collar", standH, seams, pieces); break;
    }
    const hasDart = seams.some((s) => isDart(s) && isSide(s.a) && s.a.piece === p.id);
    const pts = e.snapR || hasDart ? snapPoints(p, base, seams, maps, pieces, !e.snapR) : [];
    maps.set(p.id, withPushOut(av, snapped(base, pts, e.snapR ?? 4), e.gap, e.maxGap));
    plain.set(p.id, withPushOut(av, base, e.gap, e.maxGap));
  }

  // A right trouser leg is the mirror image of its left twin: use the left leg's final placement, mirrored, so
  // both legs are the same even where the push-out between the thighs would otherwise depend on order.
  for (const p of pieceList) {
    if (p.side !== "right" || !/^leg_/.test(p.pattern)) continue;
    const twin = pieceList.find((q) => q.pattern === p.pattern && q.side === "left");
    const lm = twin && maps.get(twin.id), lp = twin && plain.get(twin.id);
    if (!lm || !lp) continue;
    const mirror = (m: Mapper): Mapper => (x, y) => { const v = m(-x, y); v.x = -v.x; return v; };
    maps.set(p.id, mirror(lm));
    plain.set(p.id, mirror(lp));
  }

  // Topstitched pieces (the pocket): on the host's surface, lifted along its normal.
  for (const s of seams) {
    if (s.type !== "topstitch" || isSide(s.a)) continue;
    const { piece: id, placeOn, at } = s.a;
    const host = maps.get(placeOn), p = pieces.get(id);
    if (!host || !p || maps.has(id)) continue;
    maps.set(id, onHost(host, at, p.bbox, POCKET_LIFT));
  }
  for (const p of pieceList) if (p.drape && !maps.has(p.id) && !skipped.includes(p.id)) skipped.push(p.id);
  for (const [id, m] of maps) if (!plain.has(id)) plain.set(id, m);
  return { maps, plain, skipped };
}

/** A piece laid on its host: local (x, y) → host (at + (x, y) - bbox origin), lifted along the host normal. */
export function onHost(host: Mapper, at: [number, number], bbox: Piece["bbox"], lift: number): Mapper {
  return (x, y) => {
    const hx = at[0] + x - bbox[0], hy = at[1] + y - bbox[1];
    const p = host(hx, hy);
    const e = 0.5;
    const du = host(hx + e, hy).sub(host(hx - e, hy));
    const dv = host(hx, hy + e).sub(host(hx, hy - e));
    const n = du.cross(dv).normalize();
    if (n.x * p.x + n.z * p.z < 0) n.negate();     // outward, away from the body axis
    return p.addScaledVector(n, lift);
  };
}

/** Pieces drawn in 3D: drape pieces plus pattern-only pieces topstitched on a drape host (the pocket). */
export function shownPieceIds(pieces: Piece[], seams: Seam[]): Set<string> {
  const ids = new Set(pieces.filter((p) => p.drape).map((p) => p.id));
  for (const s of seams) if (s.type === "topstitch" && !isSide(s.a) && ids.has(s.a.placeOn)) ids.add(s.a.piece);
  return ids;
}
