// Hand edits made in the 2D editor: moved outline points, seam changes (order, direction, unpicked, new joins)
// and pieces moved on the fabric. They live here, not in the shared store, and are applied on top of every
// engine run, so they survive size and measurement changes. The shared contract is unchanged: C and A only
// ever see the resulting pieces, seams and layout.
import { create } from "zustand";
import type { Piece, Seam, SeamSide } from "../contract";
import type { Pattern } from "./engine";
import { area, bbox, dist, nearest, polyLength, r1, r2, walk, type Pt } from "./engine/geometry";
import { isSide } from "./engine/seamCheck";
import { followChain } from "./smart";   // used inside actions only, so the import cycle with smart.ts is safe

export type Vec = [number, number];
type Side = Omit<SeamSide, "lengthCm">;

/** Point moves on one piece, made on an outline of `n` points (dropped if a spec change alters the count). */
export interface PointEdit { n: number; d: Record<number, Vec> }
/** Points added to or taken off one piece's outline, in order. `n` is the engine outline's point count (dropped if a
 *  spec change alters it). Indices in each op are on the outline as it is at that op (after the earlier ops). */
export type TopoOp = { ins: number; t: number } | { del: number };
export interface TopoEdit { n: number; ops: TopoOp[] }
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
  topo: Record<string, TopoEdit>;   // points added / deleted, by piece (applied before point moves)
  symmetric: boolean;           // mirror point edits onto the other side of the shirt
  followSeams: boolean;         // smart moves: the other side of a sewn seam follows, so it still matches. Off by
                                // default: a designer expects an edit to stay on the piece they drag (pattern review)
}

export const NO_EDITS: EditsData = { points: {}, seamOrder: {}, flipped: [], unpicked: [], joins: [], moves: {}, sa: {}, topo: {}, symmetric: true, followSeams: false };

/** True when anything would change the pattern or layout. */
export const hasEdits = (e: EditsData) => Object.keys(e.points).length > 0 || Object.keys(e.seamOrder).length > 0 ||
  e.flipped.length > 0 || e.unpicked.length > 0 || e.joins.length > 0 || Object.keys(e.moves).length > 0 || Object.keys(e.sa ?? {}).length > 0 || Object.keys(e.topo ?? {}).length > 0;

/** What the engine output depends on, for the regenerate key. */
export const editsKey = (e: EditsData) => JSON.stringify([e.points, e.seamOrder, e.flipped, e.unpicked, e.joins, e.moves, e.sa ?? {}, e.topo ?? {}]);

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

/** The outline after added / deleted points, with where each original point went (null: deleted) and each original
 *  segment's allowance carried over (a split segment gives both halves its allowance). */
export function applyTopo(outline: Pt[], sa: number[] | undefined, ops: TopoOp[]): { outline: Pt[]; map: (number | null)[]; sa?: number[] } {
  let o = outline.slice(), s = sa?.slice();
  let map: (number | null)[] = outline.map((_, i) => i);
  for (const op of ops) {
    const n = o.length;
    if ("ins" in op) {
      const i = op.ins, a = o[i], b = o[(i + 1) % n];
      if (!(i >= 0 && i < n)) continue;
      o = [...o.slice(0, i + 1), [a[0] + (b[0] - a[0]) * op.t, a[1] + (b[1] - a[1]) * op.t], ...o.slice(i + 1)];
      if (s) s = [...s.slice(0, i + 1), s[i], ...s.slice(i + 1)];
      map = map.map((k) => (k !== null && k > i ? k + 1 : k));
    } else {
      const i = op.del;
      if (!(i >= 0 && i < n) || n <= 3) continue;
      o = [...o.slice(0, i), ...o.slice(i + 1)];
      if (s) s = [...s.slice(0, i), ...s.slice(i + 1)];   // segments i-1 and i merge into i-1 (keeps i-1's allowance)
      map = map.map((k) => (k === i ? null : k !== null && k > i ? k - 1 : k));
    }
  }
  return { outline: o, map, sa: s };
}

/** Applies the hand edits to an engine result. With no edits it returns the input unchanged (same objects). */
export function applyEdits(pattern: Pattern, e: EditsData): Pattern {
  const sa = e.sa ?? {}, topo = e.topo ?? {};
  if (!Object.keys(e.points).length && !Object.keys(e.seamOrder).length && !e.flipped.length && !e.unpicked.length && !e.joins.length && !Object.keys(sa).length && !Object.keys(topo).length) {
    return pattern;
  }
  const edited = new Set<string>();
  // Added / deleted points first: they renumber the outline, so the engine's seams are moved onto the new numbers.
  const maps = new Map<string, (number | null)[]>();
  const base = pattern.pieces.map((p) => {
    const te = topo[p.id];
    if (!te || te.n !== p.outline.length || !te.ops.length) return p;
    const r = applyTopo(p.outline, p.edgeSaCm, te.ops);
    const ends = pattern.seams.flatMap((x) => [x.a, x.b]).filter((x): x is SeamSide => isSide(x) && x.piece === p.id);
    if (ends.some((x) => r.map[x.start] === null || r.map[x.end] === null)) return p;   // never cut a seam's end away
    maps.set(p.id, r.map);
    edited.add(p.id);
    const [x0, y0, x1, y1] = bbox(r.outline);
    return { ...p, outline: r.outline, ...(r.sa ? { edgeSaCm: r.sa } : {}), bbox: [r2(x0), r2(y0), r2(x1), r2(y1)] as Piece["bbox"], areaCm2: r1(area(r.outline)) };
  });
  const remap = (x: Seam["a"]): Seam["a"] => {
    const m = isSide(x) ? maps.get(x.piece) : undefined;
    return m && isSide(x) ? { ...x, start: m[x.start]!, end: m[x.end]! } : x;
  };
  const baseSeams = maps.size ? pattern.seams.map((x) => ({ ...x, a: remap(x.a), ...(x.b ? { b: remap(x.b) as SeamSide } : {}) })) : pattern.seams;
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

type Snapshot = Omit<EditsData, "symmetric" | "followSeams">;
const snapshot = (e: EditsData): Snapshot =>
  ({ points: e.points, seamOrder: e.seamOrder, flipped: e.flipped, unpicked: e.unpicked, joins: e.joins, moves: e.moves, sa: e.sa ?? {}, topo: e.topo ?? {} });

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
   *  Point moves, allowances and joins on those pieces are renumbered to match. */
  insertPoints(pieces: Piece[], at: { pieceId: string; seg: number; t: number }[]): void;
  /** Folds the last undo step into the one before it (a bend that first added points undoes in one go). */
  squashLast(): void;
  /** Deletes point i of a piece (not a seam's end); its neighbours join with a straight segment. */
  deletePoints(pieces: Piece[], at: { pieceId: string; i: number }[]): void;
  /** Seam allowance (cm) on outline segments, several pieces in one undo step: [piece, its point count, segments]. */
  setSa(cm: number, targets: { pieceId: string; n: number; segs: number[] }[]): void;
  repack(): void;
  setSymmetric(on: boolean): void;
  resetAll(): void;
}

let joinSeq = 0;

/** Renumbers one piece's point moves, allowances and joins after a point is added or deleted (n -> m points).
 *  `pt` maps an old point index to its new one (null: gone), `seg` an old segment to the new segments it becomes. */
function renumber(st: Pick<EditsData, "points" | "sa" | "joins">, id: string, n: number, m: number,
  pt: (k: number) => number | null, seg: (k: number) => number[]) {
  const pe = st.points[id];
  if (pe && pe.n === n) {
    const d: Record<number, Vec> = {};
    for (const [k, v] of Object.entries(pe.d)) { const j = pt(+k); if (j !== null) d[j] = v; }
    st.points[id] = { n: m, d };
  }
  const se = st.sa[id];
  if (se && se.n === n) {
    const d: Record<number, number> = {};
    for (const [k, v] of Object.entries(se.d)) for (const j of seg(+k)) d[j] = v;
    st.sa[id] = { n: m, d };
  }
  st.joins = st.joins.map((j) => {
    const fix = (x: Side, nn: number) => (x.piece === id && nn === n ? { ...x, start: pt(x.start) ?? x.start, end: pt(x.end) ?? x.end } : x);
    return { ...j, a: fix(j.a, j.na), b: fix(j.b, j.nb), na: j.a.piece === id && j.na === n ? m : j.na, nb: j.b.piece === id && j.nb === n ? m : j.nb };
  });
}

export const usePatternEdits = create<EditsData & EditsActions>()((rawSet, get) => {
  // Every change to the edit data goes through here, so it can be undone.
  const set = (patch: Partial<EditsData>) =>
    rawSet({ ...patch, past: [...get().past.slice(-79), snapshot(get())], future: [] });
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
    rawSet({ ...future[future.length - 1], future: future.slice(0, -1), past: [...past, snapshot(get())] });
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
    const deltas = falloff(piece.outline, i, dx, dy, single ? 0 : 2.5);
    const pair = get().symmetric ? pairOf(piece, pieces) : null;
    if (pair === piece) {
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
  insertPoints: (pieces, at) => {
    const st = { points: { ...get().points }, sa: { ...(get().sa ?? {}) }, topo: { ...(get().topo ?? {}) }, joins: get().joins.slice() };
    const counts = new Map(pieces.map((p) => [p.id, p.outline.length]));
    // insert from the highest segment down on each piece, so earlier inserts don't move later ones
    for (const a of [...at].sort((x, y) => y.seg - x.seg)) {
      const n = counts.get(a.pieceId);
      if (n === undefined || !(a.seg >= 0 && a.seg < n) || !(a.t > 0.001 && a.t < 0.999)) continue;
      renumber(st, a.pieceId, n, n + 1, (k) => (k > a.seg ? k + 1 : k), (k) => (k > a.seg ? [k + 1] : k === a.seg ? [k, k + 1] : [k]));
      const te = st.topo[a.pieceId];
      st.topo[a.pieceId] = { n: te ? te.n : n, ops: [...(te?.ops ?? []), { ins: a.seg, t: Math.round(a.t * 1e4) / 1e4 }] };
      counts.set(a.pieceId, n + 1);
    }
    set(st);
  },
  deletePoints: (pieces, at) => {
    const st = { points: { ...get().points }, sa: { ...(get().sa ?? {}) }, topo: { ...(get().topo ?? {}) }, joins: get().joins.slice() };
    const counts = new Map(pieces.map((p) => [p.id, p.outline.length]));
    for (const a of [...at].sort((x, y) => y.i - x.i)) {
      const n = counts.get(a.pieceId);
      if (n === undefined || n <= 4 || !(a.i >= 0 && a.i < n)) continue;
      if (st.joins.some((j) => [j.a, j.b].some((x) => x.piece === a.pieceId && (x.start === a.i || x.end === a.i)))) continue;
      renumber(st, a.pieceId, n, n - 1, (k) => (k === a.i ? null : k > a.i ? k - 1 : k), (k) => (k === a.i ? [] : k > a.i ? [k - 1] : [k]));
      const te = st.topo[a.pieceId];
      st.topo[a.pieceId] = { n: te ? te.n : n, ops: [...(te?.ops ?? []), { del: a.i }] };
      counts.set(a.pieceId, n - 1);
    }
    set(st);
  },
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
