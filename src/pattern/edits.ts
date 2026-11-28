// Hand edits made in the 2D editor: moved outline points, seam changes (order, direction, unpicked, new joins)
// and pieces moved on the fabric. They live here, not in the shared store, and are applied on top of every
// engine run, so they survive size and measurement changes. The shared contract is unchanged: C and A only
// ever see the resulting pieces, seams and layout.
import { create } from "zustand";
import type { Piece, Seam, SeamSide } from "../contract";
import type { Pattern } from "./engine";
import { area, bbox, dist, nearest, polyLength, r1, r2, walk, type Pt } from "./engine/geometry";
import { isSide } from "./engine/seamCheck";

export type Vec = [number, number];
type Side = Omit<SeamSide, "lengthCm">;

/** Point moves on one piece, made on an outline of `n` points (dropped if a spec change alters the count). */
export interface PointEdit { n: number; d: Record<number, Vec> }
/** A seam added by hand: edge a sewn to edge b. */
export interface Join { id: string; order: number; a: Side; b: Side; na: number; nb: number }

export interface EditsData {
  points: Record<string, PointEdit>;
  seamOrder: Record<string, number>;
  flipped: string[];
  unpicked: string[];
  joins: Join[];
  moves: Record<string, Vec>;   // cutting layout: placement key -> position (dx, dy), cm
  symmetric: boolean;           // mirror point edits onto the other side of the shirt
}

export const NO_EDITS: EditsData = { points: {}, seamOrder: {}, flipped: [], unpicked: [], joins: [], moves: {}, symmetric: true };

/** True when anything would change the pattern or layout. */
export const hasEdits = (e: EditsData) => Object.keys(e.points).length > 0 || Object.keys(e.seamOrder).length > 0 ||
  e.flipped.length > 0 || e.unpicked.length > 0 || e.joins.length > 0 || Object.keys(e.moves).length > 0;

/** What the engine output depends on, for the regenerate key. */
export const editsKey = (e: EditsData) => JSON.stringify([e.points, e.seamOrder, e.flipped, e.unpicked, e.joins, e.moves]);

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
  if (!Object.keys(e.points).length && !Object.keys(e.seamOrder).length && !e.flipped.length && !e.unpicked.length && !e.joins.length) {
    return pattern;
  }
  const edited = new Set<string>();
  const pieces = pattern.pieces.map((p) => {
    const pe = e.points[p.id];
    if (!pe || pe.n !== p.outline.length) return p;
    const outline = p.outline.map(([x, y], i): [number, number] => {
      const d = pe.d[i];
      return d ? [r2(x + d[0]), r2(y + d[1])] : [x, y];
    });
    edited.add(p.id);
    const [x0, y0, x1, y1] = bbox(outline);
    return { ...p, outline, bbox: [r2(x0), r2(y0), r2(x1), r2(y1)] as Piece["bbox"], areaCm2: r1(area(outline)) };
  });
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const joins: Seam[] = e.joins
    .filter((j) => byId.get(j.a.piece)?.outline.length === j.na && byId.get(j.b.piece)?.outline.length === j.nb)
    .map((j) => ({ id: j.id, type: "seam", order: j.order, note: "Added in the 2D editor.",
      a: { ...j.a, lengthCm: sideLength(byId.get(j.a.piece)!, j.a) }, b: { ...j.b, lengthCm: sideLength(byId.get(j.b.piece)!, j.b) } }));
  const fix = (x: Seam["a"]): Seam["a"] => (isSide(x) && edited.has(x.piece) ? { ...x, lengthCm: sideLength(byId.get(x.piece)!, x) } : x);
  const seams = [...pattern.seams, ...joins].filter((s) => !e.unpicked.includes(s.id)).map((s) => {
    const out: Seam = { ...s, a: fix(s.a) };
    if (s.b) out.b = fix(s.b) as SeamSide;
    if (e.flipped.includes(s.id) && out.b) out.b = { ...out.b, start: out.b.end, end: out.b.start, dir: (-out.b.dir) as 1 | -1 };
    if (e.seamOrder[s.id] !== undefined) out.order = e.seamOrder[s.id];
    return out;
  });
  return { pieces, seams };
}

// ---- the edits store ----

export interface EditsActions {
  /** Drag point i of a piece by (dx, dy) cm. `single` moves only that point; otherwise neighbours follow smoothly. */
  dragPoint(pieces: Piece[], pieceId: string, i: number, dx: number, dy: number, single?: boolean): void;
  resetPiece(pieces: Piece[], pieceId: string): void;
  setSeamOrder(seamId: string, order: number): void;
  flipSeam(seamId: string): void;
  unpickSeam(seamId: string): void;
  resetSeams(): void;
  /** Sew edge a (points i to j on piece a) to edge b. Returns the new seam id. */
  addJoin(a: Piece, ai: number, aj: number, b: Piece, bi: number, bj: number): string;
  movePlacement(key: string, dx: number, dy: number): void;
  repack(): void;
  setSymmetric(on: boolean): void;
  resetAll(): void;
}

let joinSeq = 0;

export const usePatternEdits = create<EditsData & EditsActions>()((set, get) => ({
  ...NO_EDITS,

  dragPoint: (pieces, pieceId, i, dx, dy, single = false) => {
    const piece = pieces.find((p) => p.id === pieceId);
    if (!piece || !(i >= 0 && i < piece.outline.length) || (dx === 0 && dy === 0)) return;
    const points = { ...get().points };
    const add = (p: Piece, k: number, d: Vec) => {
      const prev = points[p.id]?.n === p.outline.length ? points[p.id] : { n: p.outline.length, d: {} };
      const old = prev.d[k] ?? [0, 0];
      points[p.id] = { n: prev.n, d: { ...prev.d, [k]: [r2(old[0] + d[0]), r2(old[1] + d[1])] } };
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
  repack: () => set({ moves: {} }),
  setSymmetric: (on) => set({ symmetric: on }),
  resetAll: () => set({ ...NO_EDITS, symmetric: get().symmetric }),
}));

/** Non-React access to the edits. */
export const edits = () => usePatternEdits.getState();
