// Hand edits made in the 2D editor: moved outline points, seam changes (order, direction, unpicked, new joins)
// and pieces moved on the fabric. They live here, not in the shared store, and are applied on top of every
// engine run, so they survive size and measurement changes. The shared contract is unchanged: C and A only
// ever see the resulting pieces, seams and layout.
import { create } from "zustand";
import type { Piece, Seam, SeamSide } from "../contract";
import type { Pattern } from "./engine";
import { area, bbox, dist, nearest, polyLength, r1, r2, walk, type Pt } from "./engine/geometry";
import { isSide } from "./engine/seamCheck";
import { followChain } from "./smart";
import { applyOp, type ShapeOp } from "./shapeOps";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;   // used inside actions only, so the import cycle with smart.ts is safe

export type Vec = [number, number];
type Side = Omit<SeamSide, "lengthCm">;

/** Point moves on one piece, made on an outline of `n` points (dropped if a spec change alters the count). */
export interface PointEdit { n: number; d: Record<number, Vec> }
/** Seam allowance per outline segment on one piece, set by hand (dropped if a spec change alters the point count). */
export interface SaEdit { n: number; d: Record<number, number> }
/** A seam added by hand: edge a sewn to edge b. */
export interface Join { id: string; order: number; a: Side; b: Side; na: number; nb: number }

export interface EditsData {
  points: Record<string, PointEdit>;
  seamOrder: Record<string, number>;
  flipped: string[];
  unpicked: string[];
  joins: Join[];
  moves: Record<string, Vec>;   // cutting layout: placement key -> position (dx, dy), cm
  sa: Record<string, SaEdit>;   // seam allowance per edge, by piece
  shape: ShapeOp[];             // points added / deleted and darts cut, in order (applied before point moves)
  symmetric: boolean;           // mirror point edits onto the other side of the shirt
  followSeams: boolean;         // smart moves: the other side of a sewn seam follows, so it still matches. Off by
                                // default: a designer expects an edit to stay on the piece they drag (pattern review)
}

export const NO_EDITS: EditsData = { points: {}, seamOrder: {}, flipped: [], unpicked: [], joins: [], moves: {}, sa: {}, shape: [], symmetric: true, followSeams: false };

/** True when anything would change the pattern or layout. */
export const hasEdits = (e: EditsData) => Object.keys(e.points).length > 0 || Object.keys(e.seamOrder).length > 0 ||
  e.flipped.length > 0 || e.unpicked.length > 0 || e.joins.length > 0 || Object.keys(e.moves).length > 0 || Object.keys(e.sa ?? {}).length > 0 || (e.shape ?? []).length > 0;

/** What the engine output depends on, for the regenerate key. */
export const editsKey = (e: EditsData) => JSON.stringify([e.points, e.seamOrder, e.flipped, e.unpicked, e.joins, e.moves, e.sa ?? {}, e.shape ?? []]);

// ---- pure geometry helpers ----

/** Deltas for dragging point i by (dx, dy): neighbours follow with a falloff along the outline (sigma cm). */
export function falloff(outline: Pt[], i: number, dx: number, dy: number, sigmaCm: number): Map<number, Vec> {
  const out = new Map<number, Vec>();
  if (sigmaCm <= 0) { out.set(i, [dx, dy]); return out; }
  const n = outline.length;
  const cum = [0];
  for (let k = 1; k <= n; k++) cum.push(cum[k - 1] + dist(outline[k - 1], outline[k % n]));
  const P = cum[n];
  for (let k = 0; k < n; k++) {
    let s = Math.abs(cum[k] - cum[i]);
    s = Math.min(s, P - s);
    if (s > 3 * sigmaCm) continue;
    const w = Math.exp(-(s * s) / (2 * sigmaCm * sigmaCm));
    if (w > 0.01) out.set(k, [dx * w, dy * w]);
  }
  return out;
}

/** The other side's piece for symmetric edits: left <-> right, or the piece itself for centre pieces. */
export function pairOf(piece: Piece, pieces: Piece[]): Piece | null {
  if (piece.side === "center") return piece;
  const other = piece.id.replace(/_(left|right)$/, (_, s) => (s === "left" ? "_right" : "_left"));
  return other !== piece.id ? pieces.find((p) => p.id === other) ?? null : null;
}

/** Index on `to` of the mirror image of point k on `from` (mirrored left-right across their boxes), if one is close. */
export function mirrorIndex(from: Piece, to: Piece, k: number): number | null {
  const [fx0, fy0] = from.bbox, [, ty0, tx1] = to.bbox;
  const p = from.outline[k];
  const target: Pt = [tx1 - (p[0] - fx0), p[1] - fy0 + ty0];
  const j = nearest(to.outline, target);
  return dist(to.outline[j], target) < 0.6 ? j : null;
}

/** The shorter way round the outline from point i to point j, as a seam side without its length. */
export function sideBetween(piece: Piece, i: number, j: number): Side {
  const n = piece.outline.length;
  const f = walk(n, i, j, 1), r = walk(n, i, j, -1);
  const dir = polyLength(piece.outline, f) <= polyLength(piece.outline, r) ? 1 : -1;
  return { piece: piece.id, start: i, end: j, dir };
}

const sideLength = (p: Piece, s: Side) => r2(polyLength(p.outline, walk(p.outline.length, s.start, s.end, s.dir)));

/** Applies the hand edits to an engine result. With no edits it returns the input unchanged (same objects). */
export function applyEdits(pattern: Pattern, e: EditsData): Pattern {
  const sa = e.sa ?? {}, shape = e.shape ?? [];
  if (!Object.keys(e.points).length && !Object.keys(e.seamOrder).length && !e.flipped.length && !e.unpicked.length && !e.joins.length && !Object.keys(sa).length && !shape.length) {
    return pattern;
  }
  const edited = new Set<string>();
  // Added / deleted points and darts first: they renumber outlines and split seams; an op that no longer fits (the
  // spec changed the piece) is skipped.
  let shaped: Pattern = pattern;
  for (const op of shape) { const r = applyOp(shaped, op); if (r) { shaped = { pieces: r.pieces, seams: r.seams }; for (const id of r.maps.keys()) edited.add(id); } }
  const base = shaped.pieces, baseSeams = shaped.seams;
  const pieces = base.map((p0) => {
    const se = sa[p0.id];
    const p = se && se.n === p0.outline.length
      ? { ...p0, edgeSaCm: p0.outline.map((_, i) => se.d[i] ?? p0.edgeSaCm?.[i] ?? p0.seamAllowanceCm) }
      : p0;
    const pe = e.points[p.id];
    if (!pe || pe.n !== p.outline.length) return p;
    const outline = p.outline.map(([x, y], i): [number, number] => {
      const d = pe.d[i];
      return d ? [r2(x + d[0]), r2(y + d[1])] : [x, y];
    });
    edited.add(p.id);
    const [x0, y0, x1, y1] = bbox(outline);
    // Notches ride with the outline point they sit on.
    const notches = p.notches.map(([x, y]): [number, number] => {
      const k = nearest(p.outline, [x, y]);
      const d = dist(p.outline[k], [x, y]) < 1.5 ? pe.d[k] : undefined;
      return d ? [r2(x + d[0]), r2(y + d[1])] : [x, y];
    });
    return { ...p, outline, notches, bbox: [r2(x0), r2(y0), r2(x1), r2(y1)] as Piece["bbox"], areaCm2: r1(area(outline)) };
  });
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const joins: Seam[] = e.joins
    .filter((j) => byId.get(j.a.piece)?.outline.length === j.na && byId.get(j.b.piece)?.outline.length === j.nb)
    .map((j) => ({ id: j.id, type: "seam", order: j.order, note: "Added in the 2D editor.",
      a: { ...j.a, lengthCm: sideLength(byId.get(j.a.piece)!, j.a) }, b: { ...j.b, lengthCm: sideLength(byId.get(j.b.piece)!, j.b) } }));
  const fix = (x: Seam["a"]): Seam["a"] => (isSide(x) && edited.has(x.piece) ? { ...x, lengthCm: sideLength(byId.get(x.piece)!, x) } : x);
  const seams = [...baseSeams, ...joins].filter((s) => !e.unpicked.includes(s.id)).map((s) => {
    const out: Seam = { ...s, a: fix(s.a) };
    if (s.b) out.b = fix(s.b) as SeamSide;
    if (e.flipped.includes(s.id) && out.b) out.b = { ...out.b, start: out.b.end, end: out.b.start, dir: (-out.b.dir) as 1 | -1 };
    if (e.seamOrder[s.id] !== undefined) out.order = e.seamOrder[s.id];
    return out;
  });
  return { pieces, seams };
}

// ---- the edits store ----

let undoSeq = 0;
/** Shared monotonic sequence number so UI undo can revert whichever store changed last. */
export const nextUndoSeq = () => ++undoSeq;

type Snapshot = Omit<EditsData, "symmetric" | "followSeams"> & { seq?: number };
const snapshot = (e: EditsData, seq?: number): Snapshot =>
  ({ points: e.points, seamOrder: e.seamOrder, flipped: e.flipped, unpicked: e.unpicked, joins: e.joins, moves: e.moves, sa: e.sa ?? {}, shape: e.shape ?? [], ...(seq !== undefined ? { seq } : {}) });

export interface EditsActions {
  /** Undo and redo history of every hand edit (most recent last). */
  past: Snapshot[];
  future: Snapshot[];
  undo(): void;
  redo(): void;
  /** A smart move from smart.ts: point offsets for one or more pieces, already mirrored and followed. */
  applyMove(pieces: Piece[], move: Map<string, Map<number, Vec>>): void;
  setFollowSeams(on: boolean): void;
  /** Drag point i of a piece by (dx, dy) cm. `single` moves only that point; otherwise neighbours follow smoothly.
   *  With `seams` and "Keep seams matched" on, the other side of every seam the drag lengthens or shortens follows. */
  dragPoint(pieces: Piece[], pieceId: string, i: number, dx: number, dy: number, single?: boolean, seams?: Seam[]): void;
  resetPiece(pieces: Piece[], pieceId: string): void;
  setSeamOrder(seamId: string, order: number): void;
  flipSeam(seamId: string): void;
  unpickSeam(seamId: string): void;
  resetSeams(): void;
  /** Sew edge a (points i to j on piece a) to edge b. Returns the new seam id. */
  addJoin(a: Piece, ai: number, aj: number, b: Piece, bi: number, bj: number): string;
  movePlacement(key: string, dx: number, dy: number): void;
  /** Adds a point on segment `seg` (from point seg to seg + 1) at fraction t, on each piece given, in one undo step.
   *  `pat` is the pattern as shown. Point moves, allowances and joins on those pieces are renumbered. Returns how many. */
  insertPoints(pat: Pattern, at: { pieceId: string; seg: number; t: number }[]): number;
  /** Folds the last undo step into the one before it (a bend that first added points undoes in one go). */
  squashLast(): void;
  /** Deletes points (never a seam's end); neighbours join with a straight segment. */
  deletePoints(pat: Pattern, at: { pieceId: string; i: number }[]): number;
  /** Cuts darts: at segment seg, fraction t, `len` cm deep, `w` cm wide. A sewn edge is split round it. */
  addDarts(pat: Pattern, at: { pieceId: string; seg: number; t: number; len: number; w: number }[]): number;
  /** Seam allowance (cm) on outline segments, several pieces in one undo step: [piece, its point count, segments]. */
  setSa(cm: number, targets: { pieceId: string; n: number; segs: number[] }[]): void;
  repack(): void;
  setSymmetric(on: boolean): void;
  resetAll(): void;
}

let joinSeq = 0;

/** Renumbers one piece's point moves, allowances and joins after its outline changed (n -> m points). `map` gives
 *  each old point's new index (null: gone); a segment goes to the new segments between its two ends' new indices. */
function renumberMap(st: Pick<EditsData, "points" | "sa" | "joins">, id: string, n: number, m: number, map: (number | null)[]) {
  const segs = (k: number): number[] => {
    const a = map[k];
    if (a == null) return [];
    let j = 1, b: number | null = null;
    while (j <= n && (b = map[(k + j) % n]) == null) j++;
    if (b == null) return [];
    const out: number[] = [];
    for (let x = a; x !== b; x = (x + 1) % m) out.push(x);
    return out;
  };
  const pe = st.points[id];
  if (pe && pe.n === n) {
    const d: Record<number, Vec> = {};
    for (const [k, v] of Object.entries(pe.d)) { const j = map[+k]; if (j != null) d[j] = v; }
    st.points[id] = { n: m, d };
  }
  const se = st.sa[id];
  if (se && se.n === n) {
    const d: Record<number, number> = {};
    for (const [k, v] of Object.entries(se.d)) for (const j of segs(+k)) d[j] = v;
    st.sa[id] = { n: m, d };
  }
  st.joins = st.joins.map((j) => {
    const fix = (x: Side, nn: number) => (x.piece === id && nn === n ? { ...x, start: map[x.start] ?? x.start, end: map[x.end] ?? x.end } : x);
    return { ...j, a: fix(j.a, j.na), b: fix(j.b, j.nb), na: j.a.piece === id && j.na === n ? m : j.na, nb: j.b.piece === id && j.nb === n ? m : j.nb };
  });
}

export const usePatternEdits = create<EditsData & EditsActions>()((rawSet, get) => {
  // Every change to the edit data goes through here, so it can be undone.
  const set = (patch: Partial<EditsData>) =>
    rawSet({ ...patch, past: [...get().past.slice(-79), snapshot(get(), nextUndoSeq())], future: [] });
  /** Applies outline ops one after another to the pattern as shown (each op's point count taken as it is then),
   *  renumbers the point moves, allowances and joins they touch, and records them. One undo step. */
  const shapeEdit = (ops: DistributiveOmit<ShapeOp, "n">[], pat: Pattern) => {
    const st = { points: { ...get().points }, sa: { ...(get().sa ?? {}) }, joins: get().joins.slice() };
    const done: ShapeOp[] = [];
    let cur: Pattern = pat;
    for (const o of ops) {
      const p = cur.pieces.find((x) => x.id === o.piece);
      if (!p) continue;
      const op = { ...o, n: p.outline.length } as ShapeOp;
      const r = applyOp(cur, op);
      if (!r) continue;
      for (const [id, map] of r.maps) {
        const before = cur.pieces.find((x) => x.id === id)!.outline.length, after = r.pieces.find((x) => x.id === id)!.outline.length;
        renumberMap(st, id, before, after, map);
      }
      cur = { pieces: r.pieces, seams: r.seams };
      done.push(op);
    }
    if (done.length) set({ ...st, shape: [...(get().shape ?? []), ...done] });
    return done.length;
  };
  return {
  ...NO_EDITS,
  past: [],
  future: [],

  undo: () => {
    const { past, future } = get();
    if (!past.length) return;
    rawSet({ ...past[past.length - 1], past: past.slice(0, -1), future: [...future, snapshot(get())] });
  },
  redo: () => {
    const { past, future } = get();
    if (!future.length) return;
    rawSet({ ...future[future.length - 1], future: future.slice(0, -1), past: [...past, snapshot(get(), nextUndoSeq())] });
  },

  applyMove: (pieces, move) => {
    const points = { ...get().points };
    let any = false;
    for (const [id, d] of move) {
      const p = pieces.find((x) => x.id === id);
      if (!p) continue;
      const prev = points[id]?.n === p.outline.length ? points[id] : { n: p.outline.length, d: {} };
      const nd = { ...prev.d };
      for (const [k, v] of d) {
        if (!(k >= 0 && k < p.outline.length) || (Math.abs(v[0]) < 0.005 && Math.abs(v[1]) < 0.005)) continue;
        const old = nd[k] ?? [0, 0];
        nd[k] = [r2(old[0] + v[0]), r2(old[1] + v[1])];
        any = true;
      }
      points[id] = { n: prev.n, d: nd };
    }
    if (any) set({ points });
  },
  setFollowSeams: (on) => rawSet({ followSeams: on }),

  dragPoint: (pieces, pieceId, i, dx, dy, single = false, seams) => {
    const piece = pieces.find((p) => p.id === pieceId);
    if (!piece || !(i >= 0 && i < piece.outline.length) || (dx === 0 && dy === 0)) return;
    const points = { ...get().points };
    const primary = new Map<string, Map<number, Vec>>();   // this drag's moves, for the seams to follow
    const add = (p: Piece, k: number, d: Vec) => {
      const prev = points[p.id]?.n === p.outline.length ? points[p.id] : { n: p.outline.length, d: {} };
      const old = prev.d[k] ?? [0, 0];
      points[p.id] = { n: prev.n, d: { ...prev.d, [k]: [r2(old[0] + d[0]), r2(old[1] + d[1])] } };
      const m = primary.get(p.id) ?? new Map<number, Vec>();
      const o = m.get(k) ?? [0, 0];
      m.set(k, [o[0] + d[0], o[1] + d[1]]);
      primary.set(p.id, m);
    };
    const pair = get().symmetric ? pairOf(piece, pieces) : null;
    const onCentre = pair === piece && mirrorIndex(piece, piece, i) === i;
    const deltas = falloff(piece.outline, i, onCentre ? 0 : dx, dy, single ? 0 : 2.5);
    if (pair === piece) {
      if (onCentre) {
        // Dragging on the centre line: falloff already reaches both sides evenly, so apply once without doubling.
        for (const [k, d] of deltas) add(piece, k, mirrorIndex(piece, piece, k) === k ? [0, d[1]] : d);
      } else {
        // A centre piece mirrors onto itself: each point gets its own move plus the mirror of its twin's move.
        const total = new Map<number, Vec>();
        const put = (k: number, d: Vec) => { const o = total.get(k) ?? [0, 0]; total.set(k, [o[0] + d[0], o[1] + d[1]]); };
        for (const [k, d] of deltas) {
          const j = mirrorIndex(piece, piece, k);
          if (j === k) { put(k, [0, d[1]]); continue; }   // on the centre line: stays on it
          put(k, d);
          if (j !== null) put(j, [-d[0], d[1]]);
        }
        for (const [k, d] of total) add(piece, k, d);
      }
    } else {
      for (const [k, d] of deltas) {
        add(piece, k, d);
        if (pair) { const j = mirrorIndex(piece, pair, k); if (j !== null) add(pair, j, [-d[0], d[1]]); }
      }
    }
    if (seams && get().followSeams) {
      for (const [id, m] of followChain(pieces, seams, primary)) {
        const q = pieces.find((p) => p.id === id);
        if (q) for (const [k, d] of m) add(q, k, d);
      }
    }
    set({ points });
  },

  resetPiece: (pieces, pieceId) => {
    const points = { ...get().points };
    delete points[pieceId];
    const piece = pieces.find((p) => p.id === pieceId);
    const pair = piece && get().symmetric ? pairOf(piece, pieces) : null;
    if (pair) delete points[pair.id];
    set({ points });
  },

  setSeamOrder: (seamId, order) => set({ seamOrder: { ...get().seamOrder, [seamId]: Math.max(1, Math.min(20, Math.round(order))) } }),

  flipSeam: (seamId) => {
    const f = get().flipped;
    set({ flipped: f.includes(seamId) ? f.filter((x) => x !== seamId) : [...f, seamId] });
  },

  unpickSeam: (seamId) => {
    if (get().joins.some((j) => j.id === seamId)) set({ joins: get().joins.filter((j) => j.id !== seamId) });
    else if (!get().unpicked.includes(seamId)) set({ unpicked: [...get().unpicked, seamId] });
  },

  resetSeams: () => set({ seamOrder: {}, flipped: [], unpicked: [], joins: [] }),

  addJoin: (a, ai, aj, b, bi, bj) => {
    const id = `join_${++joinSeq}`;
    const join: Join = { id, order: 6, a: sideBetween(a, ai, aj), b: sideBetween(b, bi, bj), na: a.outline.length, nb: b.outline.length };
    set({ joins: [...get().joins, join] });
    return id;
  },

  movePlacement: (key, dx, dy) => set({ moves: { ...get().moves, [key]: [r2(dx), r2(dy)] } }),
  squashLast: () => { const p = get().past; if (p.length >= 2) rawSet({ past: p.slice(0, -1) }); },
  // highest segment / point first on each piece, so earlier ops don't renumber later ones (the sort keeps the order of
  // several inserts on one segment)
  insertPoints: (pat, at) => shapeEdit([...at].sort((x, y) => y.seg - x.seg).map((a) => ({ piece: a.pieceId, ins: { seg: a.seg, t: Math.round(a.t * 1e4) / 1e4 } })), pat),
  deletePoints: (pat, at) => shapeEdit([...at].sort((x, y) => y.i - x.i).map((a) => ({ piece: a.pieceId, del: a.i })), pat),
  addDarts: (pat, at) => shapeEdit([...at].sort((x, y) => y.seg - x.seg).map((a) => ({ piece: a.pieceId, dart: { seg: a.seg, t: Math.round(a.t * 1e4) / 1e4, len: a.len, w: a.w } })), pat),
  setSa: (cm, targets) => {
    const sa = { ...(get().sa ?? {}) };
    const v = Math.round(Math.max(0, Math.min(10, cm)) * 10) / 10;
    for (const t of targets) {
      const prev = sa[t.pieceId]?.n === t.n ? sa[t.pieceId] : { n: t.n, d: {} };
      const d = { ...prev.d };
      for (const k of t.segs) d[k] = v;
      sa[t.pieceId] = { n: t.n, d };
    }
    if (targets.length) set({ sa });
  },
  repack: () => set({ moves: {} }),
  setSymmetric: (on) => rawSet({ symmetric: on }),
  resetAll: () => { if (hasEdits(get())) set({ ...snapshot(NO_EDITS) }); },
  };
});

/** Non-React access to the edits. */
export const edits = () => usePatternEdits.getState();
