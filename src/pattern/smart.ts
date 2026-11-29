// Smart reshaping for the 2D editor. A piece outline is a dense polyline (a sampled armhole has 15 to 20 points),
// so dragging raw points is fiddly and easy to wreck. Here the outline is reduced to what a pattern maker works
// with: its corners and seam ends (key points) and the edges between them (spans).
//   - corner:  move one key point; its two edges stretch to follow, other corners stay put.
//   - bend:    pull the middle of an edge; the edge curves smoothly, its two ends stay put.
//   - edge:    move a whole edge (by default straight out, square to the edge), like adding length at a hem.
// Moves are offsets per outline point, the same format as edits.ts stores, so they survive regeneration.
// Guards: a move that makes the outline cross itself or turn inside out is refused.
// Seam follow: when an edge that is sewn to another piece changes length, the other piece's matching end is
// moved along its seam by the same amount, so the seam still matches (ease and pleats are kept as they were).
import type { Piece, Seam, SeamSide } from "../contract";
import { dist, nearest, signedArea, walk, type Pt } from "./engine/geometry";
import { isSide } from "./engine/seamCheck";
import { mirrorIndex, pairOf, type Vec } from "./edits";

export type Deltas = Map<number, Vec>;
/** Deltas for several pieces at once: piece id -> point index -> move (cm). */
export type DeltaSet = Map<string, Deltas>;

export interface Span {
  /** Index into `keys` of the span's start; the span runs forwards to the next key. */
  k: number;
  a: number; b: number;   // outline indices of its two ends
  idx: number[];          // outline indices from a to b, forwards
  s: number[];            // 0..1 arc position of each index along the span
  len: number;
  straight: boolean;
  mid: Pt;                // point halfway along: the bend handle
  normal: Vec;            // unit normal of the chord, pointing out of the piece
  smoothA: boolean;       // its start / end is not a corner (the outline runs on smoothly there: a seam end mid-curve)
  smoothB: boolean;
}
export interface Shape { keys: number[]; spans: Span[] }

const CORNER_DEG = 25;    // a turn sharper than this is a corner
const MERGE_CM = 0.6;     // key points closer than this along the outline are one
const STRAIGHT_CM = 0.15; // an edge that strays less than this from its chord is straight

function turnDeg(o: Pt[], i: number): number {
  const n = o.length, p = o[(i - 1 + n) % n], q = o[i], r = o[(i + 1) % n];
  const a1 = Math.atan2(q[1] - p[1], q[0] - p[0]), a2 = Math.atan2(r[1] - q[1], r[0] - q[0]);
  let d = Math.abs(a2 - a1) * 180 / Math.PI;
  if (d > 180) d = 360 - d;
  return d;
}

function cumulative(o: Pt[]): number[] {
  const cum = [0];
  for (let k = 1; k <= o.length; k++) cum.push(cum[k - 1] + dist(o[k - 1], o[k % o.length]));
  return cum;
}

/** Outline indices where this piece's sewn edges start or end. */
export function seamEnds(pieceId: string, seams: Seam[]): Set<number> {
  const out = new Set<number>();
  for (const s of seams) for (const x of [s.a, s.b]) if (isSide(x) && x.piece === pieceId) { out.add(x.start); out.add(x.end); }
  return out;
}

/** Key points (corners and seam ends) and the spans between them. Always at least 3 keys. */
export function analyse(o: Pt[], ends: Set<number> = new Set()): Shape {
  const n = o.length;
  const cum = cumulative(o), P = cum[n];
  const cand: { i: number; score: number }[] = [];
  for (let i = 0; i < n; i++) {
    const t = turnDeg(o, i);
    const score = t + (ends.has(i) ? 40 : 0);
    if (t >= CORNER_DEG || ends.has(i)) cand.push({ i, score });
  }
  // Keep the strongest candidates; drop any within MERGE_CM of a stronger one.
  cand.sort((x, y) => y.score - x.score);
  const kept: number[] = [];
  const arc = (i: number, j: number) => { const d = Math.abs(cum[i] - cum[j]); return Math.min(d, P - d); };
  for (const c of cand) if (kept.every((k) => arc(k, c.i) >= MERGE_CM)) kept.push(c.i);
  // A smooth outline (no corners): add points evenly round it so there is something to hold.
  while (kept.length < 3 && n >= 3) {
    let best = 0, bestD = -1;
    for (let i = 0; i < n; i++) { const d = Math.min(...kept.map((k) => arc(k, i)), Infinity); if (d > bestD) { bestD = d; best = i; } }
    if (kept.includes(best)) break;
    kept.push(best);
  }
  const keys = kept.sort((x, y) => x - y);
  const ccw = signedArea(o) > 0;
  const spans: Span[] = keys.map((a, k) => {
    const b = keys[(k + 1) % keys.length];
    const idx = walk(n, a, b, 1);
    const d: number[] = [0];
    for (let m = 1; m < idx.length; m++) d.push(d[m - 1] + dist(o[idx[m - 1]], o[idx[m]]));
    const len = d[d.length - 1] || 1e-9;
    const pa = o[a], pb = o[b];
    const cl = dist(pa, pb) || 1e-9;
    // distance of each point from the chord
    const dev = Math.max(0, ...idx.map((i) => Math.abs((pb[0] - pa[0]) * (pa[1] - o[i][1]) - (pa[0] - o[i][0]) * (pb[1] - pa[1])) / cl));
    // the halfway point
    const half = len / 2;
    let m = 1;
    while (m < d.length - 1 && d[m] < half) m++;
    const t = (half - d[m - 1]) / ((d[m] - d[m - 1]) || 1e-9);
    const p0 = o[idx[m - 1]], p1 = o[idx[m]];
    const mid: Pt = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
    // y points down, so a positive shoelace area walks clockwise on screen; the outward normal of a forward edge
    // is then (dy, -dx) for area > 0.
    const tx = (pb[0] - pa[0]) / cl, ty = (pb[1] - pa[1]) / cl;
    const normal: Vec = ccw ? [ty, -tx] : [-ty, tx];
    return { k, a, b, idx, s: d.map((x) => x / len), len, straight: dev < STRAIGHT_CM, mid, normal,
      smoothA: turnDeg(o, a) < CORNER_DEG, smoothB: turnDeg(o, b) < CORNER_DEG };
  });
  return { keys, spans };
}

// Weights: a straight edge stays straight (linear), a curved edge keeps its tangents at both ends (cosine).
const follow = (sp: Span, s: number) => (sp.straight ? s : 0.5 - 0.5 * Math.cos(Math.PI * s));

function add(out: Deltas, i: number, d: Vec, w: number) {
  if (w <= 1e-6) return;
  const o = out.get(i) ?? [0, 0];
  out.set(i, [o[0] + d[0] * w, o[1] + d[1] * w]);
}

/** Moves key point number k (an index into shape.keys) by d. */
export function moveCorner(shape: Shape, k: number, d: Vec): Deltas {
  const out: Deltas = new Map();
  const m = shape.spans.length;
  const after = shape.spans[k], before = shape.spans[(k - 1 + m) % m];
  out.set(after.a, [d[0], d[1]]);
  // span after: weight 1 at its start, 0 at its end; span before: 0 at its start, 1 at its end
  after.idx.forEach((i, j) => { if (j > 0 && j < after.idx.length - 1) add(out, i, d, 1 - follow(after, after.s[j])); });
  before.idx.forEach((i, j) => { if (j > 0 && j < before.idx.length - 1) add(out, i, d, follow(before, before.s[j])); });
  return out;
}

/** Bends span number k: its middle moves by d, its ends stay. The bump is a half sine along the arc; where the span
 *  ends mid-curve (not at a corner) it eases in as a sine squared, so the outline keeps its tangent there. */
export function bendSpan(shape: Shape, k: number, d: Vec): Deltas {
  const out: Deltas = new Map();
  const sp = shape.spans[k];
  const w = (u: number) => { const b = Math.sin(Math.PI * u); return (u < 0.5 ? sp.smoothA : sp.smoothB) ? b * b : b; };
  sp.idx.forEach((i, j) => { if (j > 0 && j < sp.idx.length - 1) add(out, i, d, w(sp.s[j])); });
  return out;
}

/** Points to add to span k so no segment on it is longer than `maxCm`: a bend then stays a smooth curve instead
 *  of folding at the few points a straight or sparse edge has. As insertPoints() targets (segment, fraction). */
export function densify(o: Pt[], sp: Span, maxCm = 1.2): { seg: number; t: number }[] {
  const out: { seg: number; t: number }[] = [];
  for (let m = 1; m < sp.idx.length; m++) {
    const i = sp.idx[m - 1], parts = Math.ceil(dist(o[i], o[sp.idx[m]]) / maxCm);
    // several on one segment: the one nearest its end first, each later one on what is left (t = q / (q + 1))
    for (let q = parts - 1; q >= 1; q--) out.push({ seg: i, t: q / (q + 1) });
  }
  return out;
}

/** Smooths span k: each inner point moves towards the average of its neighbours (a few relaxing passes); the ends
 *  stay. Irons out a lumpy edge after several bends. */
export function smoothSpan(o: Pt[], shape: Shape, k: number, passes = 6): Deltas {
  const sp = shape.spans[k];
  const pts = sp.idx.map((i) => [o[i][0], o[i][1]] as Pt);
  for (let p = 0; p < passes; p++) {
    const prev = pts.map((q) => [q[0], q[1]] as Pt);
    for (let j = 1; j < pts.length - 1; j++) {
      pts[j] = [prev[j][0] * 0.5 + (prev[j - 1][0] + prev[j + 1][0]) * 0.25, prev[j][1] * 0.5 + (prev[j - 1][1] + prev[j + 1][1]) * 0.25];
    }
  }
  const out: Deltas = new Map();
  sp.idx.forEach((i, j) => { if (j > 0 && j < sp.idx.length - 1) { const dx = pts[j][0] - o[i][0], dy = pts[j][1] - o[i][1]; if (Math.hypot(dx, dy) > 0.005) out.set(i, [dx, dy]); } });
  return out;
}

/** Moves the whole of span number k by d; the edges either side stretch to follow. */
export function moveSpan(shape: Shape, k: number, d: Vec): Deltas {
  const out: Deltas = new Map();
  const m = shape.spans.length;
  const sp = shape.spans[k], prev = shape.spans[(k - 1 + m) % m], next = shape.spans[(k + 1) % m];
  for (const i of sp.idx) out.set(i, [d[0], d[1]]);
  if (m > 2) {
    prev.idx.forEach((i, j) => { if (j > 0 && j < prev.idx.length - 1) add(out, i, d, follow(prev, prev.s[j])); });
    next.idx.forEach((i, j) => { if (j > 0 && j < next.idx.length - 1) add(out, i, d, 1 - follow(next, next.s[j])); });
  }
  return out;
}

export function applyDeltas(o: Pt[], d: Deltas | undefined): Pt[] {
  if (!d || !d.size) return o;
  return o.map(([x, y], i) => { const v = d.get(i); return v ? [x + v[0], y + v[1]] : [x, y]; });
}

/** Snaps a move to a step (cm). `axis` locks it to across or down, whichever is larger. */
export function snap(d: Vec, step: number, axis = false): Vec {
  let [x, y] = d;
  if (axis) { if (Math.abs(x) >= Math.abs(y)) y = 0; else x = 0; }
  if (step > 0) { x = Math.round(x / step) * step; y = Math.round(y / step) * step; }
  return [x + 0, y + 0];
}

function segCross(p1: Pt, p2: Pt, p3: Pt, p4: Pt): boolean {
  const d = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Why this outline can't be cut, or null if it can. `before` is the outline before the move. */
export function shapeProblem(o: Pt[], before: Pt[]): string | null {
  const a0 = signedArea(before), a1 = signedArea(o);
  if (Math.sign(a1) !== Math.sign(a0) || Math.abs(a1) < Math.abs(a0) * 0.3) return "That would fold the piece over on itself.";
  const n = o.length;
  for (let i = 0; i < n; i++) {
    const p1 = o[i], p2 = o[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;   // neighbours share a point
      if (segCross(p1, p2, o[j], o[(j + 1) % n])) return "That would make the edge cross itself.";
    }
  }
  return null;
}

/** The move on one piece, plus its mirror on the other side of the shirt (or about centre back). */
export function mirrorDeltas(pieces: Piece[], pieceId: string, d: Deltas, symmetric: boolean): DeltaSet {
  const out: DeltaSet = new Map();
  const piece = pieces.find((p) => p.id === pieceId);
  if (!piece) return out;
  const put = (id: string, k: number, v: Vec) => {
    const m = out.get(id) ?? new Map<number, Vec>();
    const o = m.get(k) ?? [0, 0];
    m.set(k, [o[0] + v[0], o[1] + v[1]]);
    out.set(id, m);
  };
  const pair = symmetric ? pairOf(piece, pieces) : null;
  // A move on a centre piece (moveSpan / bendSpan across its whole hem) may already move both halves symmetrically;
  // don't add each side's move onto its twin again (which would double everything off-centre and leave a V-cleft at CB).
  const selfSym = pair === piece && [...d.entries()].every(([k, v]) => {
    const j = mirrorIndex(piece, piece, k);
    if (j === null) return false;
    if (j === k) return Math.abs(v[0]) < 0.02;
    const w = d.get(j);
    return !!w && Math.abs(w[0] + v[0]) < 0.05 && Math.abs(w[1] - v[1]) < 0.05;
  });
  for (const [k, v] of d) {
    if (pair === piece) {
      const j = mirrorIndex(piece, piece, k);
      if (j === k) { put(piece.id, k, [0, v[1]]); continue; }   // on the centre line: stays on it
      put(piece.id, k, v);
      if (!selfSym && j !== null) put(piece.id, j, [-v[0], v[1]]);
    } else {
      put(piece.id, k, v);
      if (pair) { const j = mirrorIndex(piece, pair, k); if (j !== null) put(pair.id, j, [-v[0], v[1]]); }
    }
  }
  return out;
}

const sideLen = (o: Pt[], s: Pick<SeamSide, "start" | "end" | "dir">) => {
  const ix = walk(o.length, s.start, s.end, s.dir);
  let L = 0;
  for (let m = 1; m < ix.length; m++) L += dist(o[ix[m - 1]], o[ix[m]]);
  return L;
};

export interface SeamChange { seam: Seam; side: SeamSide; other: SeamSide; before: number; after: number; otherAfter: number }

/** Sewn seams whose length on the moved pieces changes, with the other side's length after any follow.
 *  Each seam is told from the side of a piece in `first` (the dragged piece and its mirror) when it has one. */
export function seamChanges(pieces: Piece[], seams: Seam[], moved: DeltaSet, first: Set<string> = new Set()): SeamChange[] {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const out: SeamChange[] = [];
  for (const s of seams) {
    if (s.type !== "seam" || !isSide(s.a) || !isSide(s.b)) continue;
    const pairs = first.has(s.b.piece) && !first.has(s.a.piece) ? [[s.b, s.a], [s.a, s.b]] as const : [[s.a, s.b], [s.b, s.a]] as const;
    for (const [side, other] of pairs) {
      const p = byId.get(side.piece), q = byId.get(other.piece);
      if (!p || !q || !moved.has(p.id)) continue;
      const before = sideLen(p.outline, side), after = sideLen(applyDeltas(p.outline, moved.get(p.id)), side);
      if (Math.abs(after - before) < 0.05) continue;
      const otherAfter = sideLen(applyDeltas(q.outline, moved.get(q.id)), other);
      out.push({ seam: s, side, other, before, after, otherAfter });
      break;
    }
  }
  return out;
}

/** Moves the other side of each sewn seam the primary move lengthened or shortened, so the seam still matches.
 *  The other piece's seam end slides along the seam by the change in length; its other corners stay put.
 *  Pieces already in `primary` (the dragged piece and its mirror) are never followed. */
export function followSeams(pieces: Piece[], seams: Seam[], primary: DeltaSet): DeltaSet {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const out: DeltaSet = new Map();
  const shapes = new Map<string, Shape>();
  const shapeOf = (p: Piece) => { let s = shapes.get(p.id); if (!s) { s = analyse(p.outline, seamEnds(p.id, seams)); shapes.set(p.id, s); } return s; };
  for (const s of seams) {
    if (s.type !== "seam" || !isSide(s.a) || !isSide(s.b)) continue;
    for (const [side, other] of [[s.a, s.b], [s.b, s.a]] as const) {
      const p = byId.get(side.piece), q = byId.get(other.piece);
      if (!p || !q || !primary.has(p.id) || primary.has(q.id)) continue;
      const pd = primary.get(p.id)!;
      const after = applyDeltas(p.outline, pd);
      const change = sideLen(after, side) - sideLen(p.outline, side);
      if (Math.abs(change) < 0.05) continue;
      // Which end moved: that end of the other side is the one to slide.
      const mv = (i: number) => { const v = pd.get(i); return v ? Math.hypot(v[0], v[1]) : 0; };
      const atStart = mv(side.start) >= mv(side.end);
      const e = atStart ? other.start : other.end;
      const ix = walk(q.outline.length, other.start, other.end, other.dir);
      if (ix.length < 2) continue;
      const inner = atStart ? ix[1] : ix[ix.length - 2];
      // Only slide a real corner, or a seam end no other seam shares; a split point mid-curve (the sleeve cap)
      // would just move the mismatch to the next seam.
      const shape = shapeOf(q);
      const shared = seams.some((t) => t !== s && t.type === "seam" && [t.a, t.b].some((x) => isSide(x) && x.piece === q.id && (x.start === e || x.end === e)));
      if (shared && turnDeg(q.outline, e) < CORNER_DEG) continue;
      const pe = q.outline[e], pi = q.outline[inner];
      const L = dist(pe, pi) || 1e-9;
      const v: Vec = [((pe[0] - pi[0]) / L) * change, ((pe[1] - pi[1]) / L) * change];
      let k = shape.keys.indexOf(e);
      if (k < 0) k = nearest(shape.keys.map((i) => q.outline[i]), pe);
      const d = moveCorner(shape, k, v);
      const m = out.get(q.id) ?? new Map<number, Vec>();
      for (const [i, w] of d) { const o = m.get(i) ?? [0, 0]; m.set(i, [o[0] + w[0], o[1] + w[1]]); }
      out.set(q.id, m);
      break;
    }
  }
  return out;
}

/** followSeams down the chain: a followed piece can change its other seams (the back follows the front's side seam,
 *  which changes the back armhole), so the pieces sewn to it follow in turn, up to `depth` pieces away. Returns only
 *  the followers' moves. */
/** The most a follower's seam end may slide (cm). A bigger change is a redesign, not a correction: the partner
 *  is left alone and the seam shows as mismatched, so nothing far away moves behind the designer's back. */
export const FOLLOW_MAX_CM = 2;

export function followChain(pieces: Piece[], seams: Seam[], primary: DeltaSet, depth = 3): DeltaSet {
  // Each pass compares both sides of every seam with their lengths before the move: where one side changed more
  // than the other (keeping any deliberate ease), the other piece's seam end slides by the difference. A follower
  // can take several such slides (a sleeve follows the front armhole, then the back armhole); the dragged piece and
  // its mirror never move.
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const all: DeltaSet = new Map([...primary].map(([id, m]) => [id, new Map(m)]));
  const out: DeltaSet = new Map();
  const shapes = new Map<string, Shape>();
  const shapeOf = (p: Piece) => { let s = shapes.get(p.id); if (!s) { s = analyse(p.outline, seamEnds(p.id, seams)); shapes.set(p.id, s); } return s; };
  const change = (p: Piece, side: SeamSide) => sideLen(applyDeltas(p.outline, all.get(p.id) ?? new Map()), side) - sideLen(p.outline, side);
  for (let pass = 0; pass < depth * 2; pass++) {
    let moved = false;
    for (const s of seams) {
      if (s.type !== "seam" || !isSide(s.a) || !isSide(s.b)) continue;
      const self = s.a.piece === s.b.piece;   // a sleeve's underarm: the dragged piece keeps its own seam matched too
      for (const [side, other] of [[s.a, s.b], [s.b, s.a]] as const) {
        const p = byId.get(side.piece), q = byId.get(other.piece);
        if (!p || !q || !all.has(p.id) || (!self && primary.has(q.id))) continue;
        const diff = change(p, side) - change(q, other);
        if (Math.abs(diff) < 0.05 || Math.abs(diff) > FOLLOW_MAX_CM + 0.05) continue;
        const pd = all.get(p.id)!;
        const mv = (i: number) => { const v = pd.get(i); return v ? Math.hypot(v[0], v[1]) : 0; };
        const ix = walk(q.outline.length, other.start, other.end, other.dir);
        if (ix.length < 2) continue;
        // slide the end facing the one that moved; if that end is a split point mid-curve another seam shares (the
        // sleeve cap's top), slide the seam's other end instead
        const slidable = (e: number) => !seams.some((t) => t !== s && t.type === "seam" && [t.a, t.b].some((x) => isSide(x) && x.piece === q.id && (x.start === e || x.end === e)))
          || turnDeg(q.outline, e) >= CORNER_DEG;
        const prefer = mv(side.start) >= mv(side.end);
        const atStart = slidable(prefer ? other.start : other.end) ? prefer : slidable(prefer ? other.end : other.start) ? !prefer : null;
        if (atStart === null) continue;
        const e = atStart ? other.start : other.end;
        if (self && mv(e) > 0.005 && primary.has(q.id)) continue;   // never undo the designer's own drag
        // slide along the seam, measured on the other piece as it is now
        const cur = applyDeltas(q.outline, all.get(q.id) ?? new Map());
        const pe = cur[e], pi = cur[atStart ? ix[1] : ix[ix.length - 2]];
        const L = dist(pe, pi) || 1e-9;
        const shape = shapeOf(q);
        let k = shape.keys.indexOf(e);
        if (k < 0) k = nearest(shape.keys.map((i) => q.outline[i]), q.outline[e]);
        const d = moveCorner(shape, k, [((pe[0] - pi[0]) / L) * diff, ((pe[1] - pi[1]) / L) * diff]);
        const m = all.get(q.id) ?? new Map<number, Vec>();
        for (const [i, w] of d) { const o = m.get(i) ?? [0, 0]; m.set(i, [o[0] + w[0], o[1] + w[1]]); }
        all.set(q.id, m);
        out.set(q.id, m);
        moved = true;
        break;
      }
    }
    if (!moved) break;
  }
  return out;
}

/** Everything one smart move changes: the dragged piece, its mirror, and (optionally) the seams that follow. */
export function fullMove(pieces: Piece[], seams: Seam[], pieceId: string, d: Deltas, symmetric: boolean, follow: boolean): DeltaSet {
  const primary = mirrorDeltas(pieces, pieceId, d, symmetric);
  if (!follow) return primary;
  const extra = followChain(pieces, seams, primary);
  for (const [id, m] of extra) primary.set(id, m);
  return primary;
}

/** The first piece in a move whose new outline can't be cut, with the reason. */
export function moveProblem(pieces: Piece[], set: DeltaSet): { pieceId: string; why: string } | null {
  for (const [id, d] of set) {
    const p = pieces.find((x) => x.id === id);
    if (!p) continue;
    const why = shapeProblem(applyDeltas(p.outline, d), p.outline);
    if (why) return { pieceId: id, why };
  }
  return null;
}
