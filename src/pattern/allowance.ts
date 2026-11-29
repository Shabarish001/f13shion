// Seam allowance as real geometry, plus the marks a cutter reads on the cut line: notches as slits and the grainline.
//   edgeSa(p)      the allowance of every outline segment (segment i runs from outline[i] to outline[i + 1])
//   cutLine(p)     the cut line: the outline offset outward edge by edge (mitred corners, bevelled when too sharp)
//   notchSlit(p,n) a 0.6 cm slit cut in from the cut line, square to the edge, at notch n
//   grainArrow(p)  the grainline through the piece, with an arrowhead at each end
//   withHems(...)  engine default: a free edge facing down on a body piece is a hem, with a deeper allowance
// Pure; shared by the 2D editor, the SVG/DXF exports and the cutting layout.
import type { Piece, Seam } from "../contract";
import { signedArea, walk, type Pt } from "./engine/geometry";
import { isSide } from "./engine/seamCheck";

export const NOTCH_CM = 0.6;
const MITRE_LIMIT = 3;   // a corner sharper than this (x the allowance) is bevelled

/** Seam allowance of each outline segment (cm). */
export const edgeSa = (p: Piece): number[] =>
  p.edgeSaCm && p.edgeSaCm.length === p.outline.length ? p.edgeSaCm : p.outline.map(() => p.seamAllowanceCm);

/** The widest allowance on the piece: the margin to keep round it on a board or a marker. */
export const maxSa = (p: Piece) => Math.max(p.seamAllowanceCm, ...(p.edgeSaCm ?? []));

/** "1 cm", or "1 cm, 3 cm at the hem" when some edges differ. */
export function saLabel(p: Piece): string {
  const other = [...new Set((p.edgeSaCm ?? []).filter((v) => Math.abs(v - p.seamAllowanceCm) > 0.01))].sort((a, b) => b - a);
  const cm = (v: number) => `${Math.round(v * 10) / 10} cm`;
  return other.length ? `${cm(p.seamAllowanceCm)}, ${other.map(cm).join(" / ")} on ${other.some((v) => v > p.seamAllowanceCm) ? "the hem" : "some edges"}` : cm(p.seamAllowanceCm);
}

/** Outward unit normal of segment i (outline[i] -> outline[i + 1]). */
function segNormal(o: Pt[], i: number, sign: number): Pt {
  const a = o[i], b = o[(i + 1) % o.length];
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
  return [(sign * dy) / L, (-sign * dx) / L];
}

/** Outward unit normal at outline point i (the mean of the two segments meeting there). */
export function pointNormal(o: Pt[], i: number): Pt {
  const sign = Math.sign(signedArea(o)) || 1, n = o.length;
  const a = segNormal(o, (i - 1 + n) % n, sign), b = segNormal(o, i, sign);
  const x = a[0] + b[0], y = a[1] + b[1], L = Math.hypot(x, y) || 1;
  return [x / L, y / L];
}

/** The cut line: each segment pushed out by its own allowance; neighbours meet at their mitre. */
export function cutLine(p: Piece): Pt[] {
  const o0 = p.outline as Pt[], sa0 = edgeSa(p);
  if (o0.length < 3) return o0.slice();
  const hasDup = o0.some((pt, i) => Math.hypot(o0[(i + 1) % o0.length][0] - pt[0], o0[(i + 1) % o0.length][1] - pt[1]) < 1e-6);
  let o = o0, sa = sa0;
  if (hasDup) {
    const fO: Pt[] = [], fSa: number[] = [];
    for (let i = 0; i < o0.length; i++) {
      const next = o0[(i + 1) % o0.length];
      if (Math.hypot(next[0] - o0[i][0], next[1] - o0[i][1]) >= 1e-6) { fO.push(o0[i]); fSa.push(sa0[i]); }
    }
    if (fO.length < 3) return o0.slice();
    o = fO; sa = fSa;
  }
  const n = o.length;
  const sign = Math.sign(signedArea(o)) || 1;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i - 1 + n) % n;   // segment before point i
    const n0 = segNormal(o, j, sign), n1 = segNormal(o, i, sign);
    const s0 = sa[j], s1 = sa[i], v = o[i];
    // the two offset lines: through v + n0*s0 along segment j, and v + n1*s1 along segment i
    const d0: Pt = [o[i][0] - o[j][0], o[i][1] - o[j][1]], d1: Pt = [o[(i + 1) % n][0] - v[0], o[(i + 1) % n][1] - v[1]];
    const p0: Pt = [v[0] + n0[0] * s0, v[1] + n0[1] * s0], p1: Pt = [v[0] + n1[0] * s1, v[1] + n1[1] * s1];
    const cross = d0[0] * d1[1] - d0[1] * d1[0];
    if (Math.abs(cross) < 1e-9 * (Math.hypot(...d0) * Math.hypot(...d1) + 1e-12)) {   // straight on: no corner
      if (s0 === s1) out.push(p0); else out.push(p0, p1);   // a step where the allowance changes
      continue;
    }
    const t = ((p1[0] - p0[0]) * d1[1] - (p1[1] - p0[1]) * d1[0]) / cross;
    const m: Pt = [p0[0] + d0[0] * t, p0[1] + d0[1] * t];
    if (Math.hypot(m[0] - v[0], m[1] - v[1]) > MITRE_LIMIT * Math.max(s0, s1, 0.1)) out.push(p0, p1);   // bevel
    else out.push(m);
  }
  return out;
}

/** A notch as a slit: from the cut line straight in, NOTCH_CM deep (never past the sewing line). */
export function notchSlit(p: Piece, notch: Pt): [Pt, Pt] {
  const o = p.outline as Pt[];
  let k = 0, best = Infinity;
  o.forEach(([x, y], i) => { const d = (x - notch[0]) ** 2 + (y - notch[1]) ** 2; if (d < best) { best = d; k = i; } });
  const sa = edgeSa(p), s = Math.max(sa[k], sa[(k - 1 + o.length) % o.length]);
  const [nx, ny] = pointNormal(o, k);
  const depth = Math.min(NOTCH_CM, s);
  return [[notch[0] + nx * s, notch[1] + ny * s], [notch[0] + nx * (s - depth), notch[1] + ny * (s - depth)]];
}

/** The grainline: a line through the middle of the piece along the grain (60% of its extent), arrow at both ends.
 *  Returns the shaft and the two arrowheads as polylines. */
export function grainArrow(p: Piece): Pt[][] {
  const [x0, y0, x1, y1] = p.bbox, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const vertical = p.grain === "vertical";
  const half = (vertical ? y1 - y0 : x1 - x0) * 0.3, h = Math.min(1.2, half * 0.25);
  const a: Pt = vertical ? [cx, cy - half] : [cx - half, cy], b: Pt = vertical ? [cx, cy + half] : [cx + half, cy];
  const head = (tip: Pt, dir: 1 | -1): Pt[] => vertical
    ? [[tip[0] - h * 0.5, tip[1] + dir * h], tip, [tip[0] + h * 0.5, tip[1] + dir * h]]
    : [[tip[0] + dir * h, tip[1] - h * 0.5], tip, [tip[0] + dir * h, tip[1] + h * 0.5]];
  return [[a, b], head(a, 1), head(b, -1)];
}

/** Which outline segments a seam covers on a piece (segment i = outline[i] -> outline[i + 1]). */
export function seamSegments(n: number, side: { start: number; end: number; dir: 1 | -1 }): number[] {
  const ix = walk(n, side.start, side.end, side.dir);
  return ix.slice(1).map((k, m) => (side.dir === 1 ? ix[m] : k));
}

// Body pieces whose free bottom edge is a hem (not a facing, pocket or collar).
const HEMMED = /^(front|back|bodice_front|bodice_back|skirt_front|skirt_back|leg_front|leg_back|sleeve)$/;

/** Engine default: free edges (no seam, closure or placement on them) facing down on a body piece get `hemCm`. */
export function withHems(pieces: Piece[], seams: Seam[], hemCm: (p: Piece) => number): Piece[] {
  return pieces.map((p) => {
    if (!HEMMED.test(p.pattern)) return p;
    const n = p.outline.length, used = new Set<number>();
    for (const s of seams) for (const x of [s.a, s.b]) if (isSide(x) && x.piece === p.id) for (const k of seamSegments(n, x)) used.add(k);
    const sign = Math.sign(signedArea(p.outline as Pt[])) || 1;
    const hem = hemCm(p);
    let any = false;
    const sa = p.outline.map((_, i) => {
      if (used.has(i)) return p.seamAllowanceCm;
      const [, ny] = segNormal(p.outline as Pt[], i, sign);
      if (ny > 0.6) { any = true; return hem; }
      return p.seamAllowanceCm;
    });
    return any && hem !== p.seamAllowanceCm ? { ...p, edgeSaCm: sa } : p;
  });
}
