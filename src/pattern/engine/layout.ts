// Cutting layout (marker): every piece, as many times as it is cut, packed on fabric of a given width.
// Port of shelf_pack() in patterns/shirt_pattern.py: skyline, bottom-left, pieces never rotated so the grain
// stays true. Unlike the Python, fold pieces are laid out opened, as a single-layer cut would need them.
import { maxSa } from "../allowance";
import type { Layout, Piece } from "../../contract";
import { bbox, type Poly } from "./geometry";

export interface Placement {
  key: string;          // `${pieceId}#${copy}`
  pieceId: string;
  copy: number;
  dx: number; dy: number;   // add to piece coordinates to get fabric coordinates (cm)
}

export interface Marker extends Layout { placements: Placement[] }

/** How many times each piece is cut: cutInFabric counts the whole pattern, shared by its pieces. */
export function copiesOf(piece: Piece, pieces: Piece[]): number {
  const n = pieces.filter((p) => p.pattern === piece.pattern).length || 1;
  return Math.max(1, Math.ceil(piece.cutInFabric / n));
}

export interface PackItem { key: string; pieceId: string; copy: number; poly: Poly; sa: number }

export function shelfPack(items: PackItem[], width: number, gap: number): { placements: Placement[]; height: number } {
  const size = (p: Poly) => { const [x0, y0, x1, y1] = bbox(p); return (x1 - x0) * (y1 - y0); };
  const sorted = items.slice().sort((a, b) => size(b.poly) - size(a.poly));
  let sky: [number, number, number][] = [[0, width, 0]];   // segments: x, width, height
  const placements: Placement[] = [];
  let top = 0;
  for (const it of sorted) {
    const [x0, y0, x1, y1] = bbox(it.poly, it.sa);
    const w = x1 - x0 + gap, h = y1 - y0 + gap;
    let best: [number, number] | null = null;
    for (let i = 0; i < sky.length; i++) {
      const sx = sky[i][0];
      if (sx + w > width + 1e-6) break;
      let y = 0, covered = 0, j = i;
      while (covered < w && j < sky.length) { y = Math.max(y, sky[j][2]); covered = sky[j][0] + sky[j][1] - sx; j++; }
      if (covered + 1e-6 < w) continue;
      if (!best || y + h < best[0] + h || (y + h === best[0] + h && sx < best[1])) best = [y, sx];
    }
    if (!best) best = [top, 0];   // wider than the fabric: start a new row (never happens for a shirt on 150 cm)
    const [y, sx] = best;
    placements.push({ key: it.key, pieceId: it.pieceId, copy: it.copy, dx: sx - x0, dy: y - y0 });
    top = Math.max(top, y + h - gap);
    const next: [number, number, number][] = [];
    for (const [a, b, c] of sky) {
      if (a + b <= sx || a >= sx + w) next.push([a, b, c]);
      else {
        if (a < sx) next.push([a, sx - a, c]);
        if (a + b > sx + w) next.push([sx + w, a + b - sx - w, c]);
      }
    }
    next.push([sx, w, y + h]);
    next.sort((p, q) => p[0] - q[0]);
    const merged: [number, number, number][] = [];
    for (const seg of next) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(last[2] - seg[2]) < 1e-6 && Math.abs(last[0] + last[1] - seg[0]) < 1e-6) last[1] += seg[1];
      else merged.push([...seg]);
    }
    sky = merged;
  }
  return { placements, height: top };
}

// ---- shape-aware packing: a skyline per narrow column instead of per box ----
// Each piece is described column by column (COL cm wide) by the top and bottom of its outline plus the seam allowance,
// so a tapered trouser leg or sleeve sits next to the next one by its real edge, not by its bounding box. A column is
// treated as filled between its top and bottom, so a cut-in shape (a hood's curve) is never overlapped.
const COL = 0.5;

interface Profile { x0: number; top: number[]; bot: number[] }   // x0: piece x of column 0; top/bot: piece y

const profiles = new WeakMap<Poly, Map<string, Profile>>();

/** Top and bottom of the outline in each column, grown by `pad` (seam allowance) in every direction. */
function profileOf(poly: Poly, pad: number): Profile {
  const key = pad.toFixed(3);
  const cached = profiles.get(poly)?.get(key);
  if (cached) return cached;
  const [bx0, , bx1] = bbox(poly);
  const n = Math.max(1, Math.ceil((bx1 - bx0) / COL));
  const lo = new Array<number>(n).fill(Infinity), hi = new Array<number>(n).fill(-Infinity);
  const k = poly.length;
  for (let i = 0; i < k; i++) {
    const [ax, ay] = poly[i], [cx, cy] = poly[(i + 1) % k];
    const c0 = Math.max(0, Math.floor((Math.min(ax, cx) - bx0) / COL)), c1 = Math.min(n - 1, Math.floor((Math.max(ax, cx) - bx0) / COL - 1e-9));
    for (let c = c0; c <= Math.max(c0, c1); c++) {
      // the part of this edge inside column c
      const sa = bx0 + c * COL, sb = sa + COL;
      const ys: number[] = [];
      if (Math.abs(cx - ax) < 1e-9) ys.push(ay, cy);
      else {
        const ta = Math.max(0, Math.min(1, (sa - ax) / (cx - ax))), tb = Math.max(0, Math.min(1, (sb - ax) / (cx - ax)));
        ys.push(ay + (cy - ay) * ta, ay + (cy - ay) * tb);
      }
      for (const y of ys) { lo[c] = Math.min(lo[c], y); hi[c] = Math.max(hi[c], y); }
    }
  }
  for (let c = 0; c < n; c++) if (!Number.isFinite(lo[c])) { lo[c] = lo[c - 1] ?? 0; hi[c] = hi[c - 1] ?? 0; }
  // grow by the seam allowance: down and up, and sideways (each column takes its neighbours within `pad`)
  const reach = Math.ceil(pad / COL), m = n + 2 * reach;
  const top = new Array<number>(m).fill(Infinity), bot = new Array<number>(m).fill(-Infinity);
  for (let c = 0; c < n; c++)
    for (let d = -reach; d <= reach; d++) {
      const j = c + reach + d;
      top[j] = Math.min(top[j], lo[c] - pad);
      bot[j] = Math.max(bot[j], hi[c] + pad);
    }
  const prof = { x0: bx0 - reach * COL, top, bot };
  if (!profiles.has(poly)) profiles.set(poly, new Map());
  profiles.get(poly)!.set(key, prof);
  return prof;
}

/** Bottom-left on a column skyline: each piece goes where its top edge first clears what is already laid, lowest
 *  first, then leftmost. `gap` keeps cut lines apart. */
function profilePack(items: PackItem[], width: number, gap: number): { placements: Placement[]; height: number } {
  const W = Math.floor(width / COL + 1e-9);
  const floor = new Array<number>(W).fill(0);
  const placements: Placement[] = [];
  let height = 0;
  for (const it of items) {
    const pr = profileOf(it.poly, it.sa + gap / 2);
    const n = pr.top.length;
    let best: [number, number] | null = null;   // [dy, column]
    for (let k = 0; k + n <= W; k++) {
      let dy = -Infinity;
      for (let c = 0; c < n; c++) dy = Math.max(dy, floor[k + c] - pr.top[c]);
      if (!best || dy < best[0] - 1e-6) best = [dy, k];
    }
    if (!best) best = [height - Math.min(...pr.top), 0];   // wider than the fabric: under everything
    const [dy, k] = best;
    for (let c = 0; c < n && k + c < W; c++) floor[k + c] = Math.max(floor[k + c], pr.bot[c] + dy);
    placements.push({ key: it.key, pieceId: it.pieceId, copy: it.copy, dx: k * COL - pr.x0, dy });
    height = Math.max(height, Math.max(...pr.bot) + dy - gap / 2);
  }
  return { placements, height };
}

/** The shortest of a few piece orders on the column skyline, never longer than the box shelf. */
function bestPack(items: PackItem[], width: number, gap: number): { placements: Placement[]; height: number } {
  const dims = (it: PackItem) => { const [x0, y0, x1, y1] = bbox(it.poly); return { w: x1 - x0, h: y1 - y0 }; };
  const orders: ((a: PackItem, b: PackItem) => number)[] = [
    (a, b) => dims(b).w * dims(b).h - dims(a).w * dims(a).h,
    (a, b) => dims(b).h - dims(a).h,
    (a, b) => dims(b).w - dims(a).w,
  ];
  let best = shelfPack(items, width, gap);
  for (const order of orders) {
    const r = profilePack(items.slice().sort(order), width, gap);
    if (r.height < best.height - 1e-6) best = r;
  }
  return best;
}

/** The marker for these pieces on fabric `fabricWidthCm` wide: metres needed, usage and where each copy goes.
 *  `moves` puts copies where the user dragged them (by placement key); the length then follows the lowest piece. */
export function computeLayout(pieces: Piece[], fabricWidthCm = 150, moves: Record<string, [number, number]> = {}): Marker {
  const items: PackItem[] = [];
  let used = 0;
  for (const p of pieces) {
    const n = copiesOf(p, pieces);
    for (let c = 0; c < n; c++) {
      items.push({ key: `${p.id}#${c}`, pieceId: p.id, copy: c, poly: p.outline, sa: maxSa(p) });
      used += p.areaCm2;
    }
  }
  const packed = bestPack(items, fabricWidthCm, 1);
  let height = packed.height;
  let placements = packed.placements;
  if (Object.keys(moves).length) {
    const byId = new Map(pieces.map((p) => [p.id, p]));
    placements = placements.map((pl) => (moves[pl.key] ? { ...pl, dx: moves[pl.key][0], dy: moves[pl.key][1] } : pl));
    height = Math.max(0, ...placements.map((pl) => { const p = byId.get(pl.pieceId)!; return p.bbox[3] + maxSa(p) + pl.dy; }));
  }
  const lengthCm = Math.ceil(height - 1e-9);
  return { fabricWidthCm, lengthCm, usage: lengthCm ? Math.round((used / (fabricWidthCm * lengthCm)) * 1000) / 1000 : 0, placements };
}

/** Copies that overlap another copy or hang off the fabric (compared by their shapes, seam allowance included). */
export function layoutProblems(marker: Marker, pieces: Piece[]): Set<string> {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const eps = 0.05;
  const boxes = marker.placements.map((pl) => {
    const p = byId.get(pl.pieceId)!;
    const sa = maxSa(p);
    const pr = profileOf(p.outline, Math.max(0, sa - eps));
    return { key: pl.key, pl, pr, x0: p.bbox[0] - sa + pl.dx, y0: p.bbox[1] - sa + pl.dy, x1: p.bbox[2] + sa + pl.dx, y1: p.bbox[3] + sa + pl.dy };
  });
  const bad = new Set<string>();
  for (const b of boxes) if (b.x0 < -eps || b.y0 < -eps || b.x1 > marker.fabricWidthCm + eps) bad.add(b.key);
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (!(a.x0 < b.x1 - eps && b.x0 < a.x1 - eps && a.y0 < b.y1 - eps && b.y0 < a.y1 - eps)) continue;
      // boxes overlap: compare the shapes column by column
      const ax = a.pr.x0 + a.pl.dx, bx = b.pr.x0 + b.pl.dx;
      let hit = false;
      for (let c = 0; c < a.pr.top.length && !hit; c++) {
        const x = ax + (c + 0.5) * COL, d = Math.floor((x - bx) / COL);
        if (d < 0 || d >= b.pr.top.length) continue;
        const at = a.pr.top[c] + a.pl.dy, ab = a.pr.bot[c] + a.pl.dy, bt = b.pr.top[d] + b.pl.dy, bb = b.pr.bot[d] + b.pl.dy;
        if (at < bb - eps && bt < ab - eps) hit = true;
      }
      if (hit) { bad.add(a.key); bad.add(b.key); }
    }
  return bad;
}
