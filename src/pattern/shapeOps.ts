// Changes to a piece's outline that renumber its points: add a point, delete a point, cut a dart. Pure functions over
// the contract's pieces and seams. Each returns the new pattern and, for every piece it touched, where each old point
// went (null: removed), so seams, hand moves and allowances can be moved onto the new numbering.
// A dart cut into a sewn edge splits that seam in two around the dart, and splits the partner edge at the same
// proportion (adding a point there), so both halves are sewn edge to edge; the dart's legs become a seam of their own.
import type { Piece, Seam, SeamSide } from "../contract";
import { area, bbox, dist, polyLength, signedArea, walk, type Pt } from "./engine/geometry";
import { isSide } from "./engine/seamCheck";

export interface DartSpec { seg: number; t: number; len: number; w: number }
export type ShapeOp = { piece: string; n: number } & ({ ins: { seg: number; t: number } } | { del: number } | { dart: DartSpec });
export interface Pat { pieces: Piece[]; seams: Seam[] }
export interface OpResult extends Pat { maps: Map<string, (number | null)[]> }

const r2 = (x: number) => Math.round(x * 100) / 100;
const r1 = (x: number) => Math.round(x * 10) / 10;
const sideLen = (p: Piece, s: Pick<SeamSide, "start" | "end" | "dir">) => r2(polyLength(p.outline, walk(p.outline.length, s.start, s.end, s.dir)));

function withOutline(p: Piece, outline: Pt[], sa?: number[]): Piece {
  const [x0, y0, x1, y1] = bbox(outline);
  const out: Piece = { ...p, outline: outline as Piece["outline"], bbox: [r2(x0), r2(y0), r2(x1), r2(y1)], areaCm2: r1(area(outline)) };
  if (sa) out.edgeSaCm = sa; else delete out.edgeSaCm;
  return out;
}

/** Seams with one piece's indices moved by `map`; lengths re-measured on the new outline. */
function remapSeams(seams: Seam[], piece: Piece, map: (number | null)[]): Seam[] | null {
  let bad = false;
  const fix = (x: Seam["a"]): Seam["a"] => {
    if (!isSide(x) || x.piece !== piece.id) return x;
    const a = map[x.start], b = map[x.end];
    if (a == null || b == null) { bad = true; return x; }
    const s = { ...x, start: a, end: b };
    return { ...s, lengthCm: sideLen(piece, s) };
  };
  const out = seams.map((s) => ({ ...s, a: fix(s.a), ...(s.b ? { b: fix(s.b) as SeamSide } : {}) }));
  return bad ? null : out;
}

/** A point on segment seg (seg -> seg + 1) at fraction t. */
export function insertVertex(pat: Pat, pieceId: string, seg: number, t: number): OpResult | null {
  const p = pat.pieces.find((x) => x.id === pieceId);
  if (!p) return null;
  const o = p.outline as Pt[], n = o.length;
  if (!(seg >= 0 && seg < n) || !(t > 1e-3 && t < 1 - 1e-3)) return null;
  const a = o[seg], b = o[(seg + 1) % n];
  const outline: Pt[] = [...o.slice(0, seg + 1), [r2(a[0] + (b[0] - a[0]) * t), r2(a[1] + (b[1] - a[1]) * t)], ...o.slice(seg + 1)];
  const sa = p.edgeSaCm && p.edgeSaCm.length === n ? [...p.edgeSaCm.slice(0, seg + 1), p.edgeSaCm[seg], ...p.edgeSaCm.slice(seg + 1)] : undefined;
  const map = o.map((_, k) => (k > seg ? k + 1 : k));
  const np = withOutline(p, outline, sa);
  const seams = remapSeams(pat.seams, np, map);
  if (!seams) return null;
  return { pieces: pat.pieces.map((x) => (x.id === pieceId ? np : x)), seams, maps: new Map([[pieceId, map]]) };
}

/** Deletes point i (never a seam's end); its neighbours join with a straight segment. */
export function deleteVertex(pat: Pat, pieceId: string, i: number): OpResult | null {
  const p = pat.pieces.find((x) => x.id === pieceId);
  if (!p) return null;
  const o = p.outline as Pt[], n = o.length;
  if (!(i >= 0 && i < n) || n <= 4) return null;
  if (pat.seams.some((s) => [s.a, s.b].some((x) => isSide(x) && x.piece === pieceId && (x.start === i || x.end === i)))) return null;
  const outline = [...o.slice(0, i), ...o.slice(i + 1)];
  const sa = p.edgeSaCm && p.edgeSaCm.length === n ? [...p.edgeSaCm.slice(0, i), ...p.edgeSaCm.slice(i + 1)] : undefined;
  const map = o.map((_, k) => (k === i ? null : k > i ? k - 1 : k));
  const np = withOutline(p, outline, sa);
  const seams = remapSeams(pat.seams, np, map);
  if (!seams) return null;
  return { pieces: pat.pieces.map((x) => (x.id === pieceId ? np : x)), seams, maps: new Map([[pieceId, map]]) };
}

/** Arc length from point 0 to point i, and the point at arc length s (segment + fraction), on a closed outline. */
function cum(o: Pt[]): number[] { const c = [0]; for (let k = 1; k <= o.length; k++) c.push(c[k - 1] + dist(o[k - 1], o[k % o.length])); return c; }
function atArc(o: Pt[], c: number[], s: number): { seg: number; t: number } {
  const P = c[o.length];
  if (!(P > 1e-9)) return { seg: 0, t: 0 };
  s = ((s % P) + P) % P;
  let k = 0;
  while (k < o.length - 1 && c[k + 1] < s) k++;
  const L = c[k + 1] - c[k] || 1e-9;
  return { seg: k, t: (s - c[k]) / L };
}

/** Compose two maps: old -> mid -> new. */
const compose = (m1: (number | null)[], m2: (number | null)[]) => m1.map((k) => (k == null ? null : m2[k] ?? null));

/** Cuts a dart `w` wide and `len` deep into the edge at segment seg, fraction t, square to the edge. */
export function cutDart(pat: Pat, pieceId: string, d: DartSpec): OpResult | null {
  const p0 = pat.pieces.find((x) => x.id === pieceId);
  if (!p0 || d.w <= 0.2 || d.len <= 1) return null;
  const o0 = p0.outline as Pt[], n0 = o0.length;
  if (!(d.seg >= 0 && d.seg < n0) || !(d.t >= 0 && d.t <= 1)) return null;
  const c0 = cum(o0), P = c0[n0], sM = c0[d.seg] + (c0[d.seg + 1] - c0[d.seg]) * d.t;
  const a = o0[d.seg], b = o0[(d.seg + 1) % n0];
  const M: Pt = [a[0] + (b[0] - a[0]) * d.t, a[1] + (b[1] - a[1]) * d.t];
  const L = dist(a, b) || 1e-9, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
  const sign = Math.sign(signedArea(o0)) || 1;
  const apex: Pt = [r2(M[0] - sign * uy * d.len), r2(M[1] + sign * ux * d.len)];   // inward: minus the outward normal

  const maps = new Map<string, (number | null)[]>();
  let cur: Pat = pat;
  const take = (r: OpResult) => { for (const [id, m] of r.maps) maps.set(id, maps.has(id) ? compose(maps.get(id)!, m) : m); cur = r; };
  /** The index of a point at arc s on the piece, adding one if none is there. Arcs measured on the original outline
   *  stay valid: only points after s are renumbered. */
  const pointAt = (s: number): number | null => {
    const o = cur.pieces.find((x) => x.id === pieceId)!.outline as Pt[];
    const { seg, t } = atArc(o, cum(o), s);
    if (t < 0.02) return seg;
    if (t > 0.98) return (seg + 1) % o.length;
    const r = insertVertex(cur, pieceId, seg, t);
    if (!r) return null;
    take(r);
    return seg + 1;
  };
  // the leg further round first, so adding the nearer one only shifts it by one (when it comes after)
  const sFar = sM + d.w / 2, sNear = sM - d.w / 2;
  let far = pointAt(sFar >= P ? sFar - P : sFar);
  if (far === null) return null;
  const near = pointAt(sNear < 0 ? sNear + P : sNear);
  if (near === null) return null;
  if (maps.has(pieceId)) {   // the near leg was added before the far one: the far one moved up
    const o = cur.pieces.find((x) => x.id === pieceId)!.outline as Pt[];
    const want = (() => { const c = cum(o); let best = far!, bd = Infinity; for (let k = 0; k < o.length; k++) { const dd = Math.abs(c[k] - (sFar >= P ? sFar - P : sFar)); if (dd < bd) { bd = dd; best = k; } } return best; })();
    far = want;
  }
  let p = cur.pieces.find((x) => x.id === pieceId)!;
  const n1 = p.outline.length;
  const between = walk(n1, near, far, 1).slice(1, -1);
  if (near === far || between.length > n1 / 2) return null;
  const ends = new Set(cur.seams.flatMap((s) => [s.a, s.b]).filter((x): x is SeamSide => isSide(x) && x.piece === pieceId).flatMap((x) => [x.start, x.end]));
  if (between.some((k) => ends.has(k))) return null;   // a seam starts or ends inside the dart

  // the new outline: ... near leg, apex, far leg ... with the points between the legs dropped
  const o1 = p.outline as Pt[], drop = new Set(between);
  const outline: Pt[] = [], m2: (number | null)[] = o1.map(() => null), sa: number[] = [];
  const hasSa = !!p.edgeSaCm && p.edgeSaCm.length === n1;
  for (let k = 0; k < n1; k++) {
    if (drop.has(k)) continue;
    m2[k] = outline.length; outline.push(o1[k]); if (hasSa) sa.push(p.edgeSaCm![k]);
    if (k === near) { outline.push(apex); if (hasSa) sa.push(p.edgeSaCm![k]); }
  }
  p = withOutline(p, outline, hasSa ? sa : undefined);
  const leg1 = m2[near]!, ap = leg1 + 1, leg2 = m2[far]!;
  const seams1 = remapSeams(cur.seams, p, m2);
  if (!seams1) return null;
  take({ pieces: cur.pieces.map((x) => (x.id === pieceId ? p : x)), seams: seams1, maps: new Map([[pieceId, m2]]) });

  // a seam along the dart's edge is split round it, its partner edge at the same proportion
  const crossing = cur.seams.find((s) => [s.a, s.b].some((x) => isSide(x) && x.piece === pieceId && walk(p.outline.length, x.start, x.end, x.dir).includes(ap)));
  if (crossing) {
    if (crossing.type !== "seam") return null;   // not through a closure or a topstitched edge
    const mine = [crossing.a, crossing.b].find((x): x is SeamSide => isSide(x) && x.piece === pieceId)!;
    const other = (mine === crossing.a ? crossing.b : crossing.a) as SeamSide | undefined;
    if (!isSide(other) || other.piece === pieceId) return null;
    const w = walk(p.outline.length, mine.start, mine.end, mine.dir);
    const [l1, l2] = w.indexOf(leg1) < w.indexOf(leg2) ? [leg1, leg2] : [leg2, leg1];
    const la = sideLen(p, { ...mine, end: l1 }), lb = sideLen(p, { ...mine, start: l2 });
    // the partner's split point: same share of its length from its start
    const q = cur.pieces.find((x) => x.id === other.piece)!;
    const qi = walk(q.outline.length, other.start, other.end, other.dir);
    const target = (la / (la + lb || 1)) * polyLength(q.outline, qi);
    let acc = 0, split: number | null = null;
    for (let m = 1; m < qi.length && split === null; m++) {
      const dd = dist(q.outline[qi[m - 1]], q.outline[qi[m]]);
      if (acc + dd < target && m < qi.length - 1) { acc += dd; continue; }
      const t = Math.min(1, (target - acc) / (dd || 1e-9));
      if (t < 0.05) split = qi[m - 1];
      else if (t > 0.95) split = qi[m];
      else {
        const seg = other.dir === 1 ? qi[m - 1] : qi[m];
        const r = insertVertex(cur, q.id, seg, other.dir === 1 ? t : 1 - t);
        if (!r) return null;
        take(r);
        split = seg + 1;
      }
    }
    if (split === null) return null;
    // re-read the seam: the partner's points may have been renumbered
    const s = cur.seams.find((x) => x.id === crossing.id)!;
    const m3 = [s.a, s.b].find((x): x is SeamSide => isSide(x) && x.piece === pieceId)!;
    const o3 = (m3 === s.a ? s.b : s.a) as SeamSide;
    const q2 = cur.pieces.find((x) => x.id === o3.piece)!;
    const part = (id: string, mx: SeamSide, ox: SeamSide): Seam => {
      const A = { ...mx, lengthCm: sideLen(p, mx) }, B = { ...ox, lengthCm: sideLen(q2, ox) };
      return { ...s, id, a: m3 === s.a ? A : B, b: m3 === s.a ? B : A };
    };
    const parts = [part(s.id, { ...m3, end: l1 }, { ...o3, end: split }), part(`${s.id}_2`, { ...m3, start: l2 }, { ...o3, start: split })];
    const i = cur.seams.indexOf(s);
    cur = { pieces: cur.pieces, seams: [...cur.seams.slice(0, i), ...parts, ...cur.seams.slice(i + 1)] };
  }
  return { pieces: cur.pieces, seams: [...cur.seams, dartSeam(p, leg1, ap, leg2, cur.seams)], maps };
}

function dartSeam(p: Piece, leg1: number, apex: number, leg2: number, existing: Seam[]): Seam {
  let k = 1;
  while (existing.some((s) => s.id === `dart_${p.id}_${k}`)) k++;
  const a = { piece: p.id, start: leg1, end: apex, dir: 1 as const }, b = { piece: p.id, start: leg2, end: apex, dir: -1 as const };
  return { id: `dart_${p.id}_${k}`, type: "seam", order: 3, a: { ...a, lengthCm: sideLen(p, a) }, b: { ...b, lengthCm: sideLen(p, b) },
    note: "Dart: fold on its centre line, sew from the edge to the point, tie off." };
}

/** One op on a pattern, or null when it no longer fits (the piece changed shape count, or the op is refused). */
export function applyOp(pat: Pat, op: ShapeOp): OpResult | null {
  const p = pat.pieces.find((x) => x.id === op.piece);
  if (!p || p.outline.length !== op.n) return null;
  if ("ins" in op) return insertVertex(pat, op.piece, op.ins.seg, op.ins.t);
  if ("del" in op) return deleteVertex(pat, op.piece, op.del);
  return cutDart(pat, op.piece, op.dart);
}
