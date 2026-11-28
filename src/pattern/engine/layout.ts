// Cutting layout (marker): every piece, as many times as it is cut, packed on fabric of a given width.
// Port of shelf_pack() in patterns/shirt_pattern.py: skyline, bottom-left, pieces never rotated so the grain
// stays true. Unlike the Python, fold pieces are laid out opened, as a single-layer cut would need them.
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

/** The marker for these pieces on fabric `fabricWidthCm` wide: metres needed, usage and where each copy goes.
 *  `moves` puts copies where the user dragged them (by placement key); the length then follows the lowest piece. */
export function computeLayout(pieces: Piece[], fabricWidthCm = 150, moves: Record<string, [number, number]> = {}): Marker {
  const items: PackItem[] = [];
  let used = 0;
  for (const p of pieces) {
    const n = copiesOf(p, pieces);
    for (let c = 0; c < n; c++) {
      items.push({ key: `${p.id}#${c}`, pieceId: p.id, copy: c, poly: p.outline, sa: p.seamAllowanceCm });
      used += p.areaCm2;
    }
  }
  const packed = shelfPack(items, fabricWidthCm, 1);
  let height = packed.height;
  let placements = packed.placements;
  if (Object.keys(moves).length) {
    const byId = new Map(pieces.map((p) => [p.id, p]));
    placements = placements.map((pl) => (moves[pl.key] ? { ...pl, dx: moves[pl.key][0], dy: moves[pl.key][1] } : pl));
    height = Math.max(0, ...placements.map((pl) => { const p = byId.get(pl.pieceId)!; return p.bbox[3] + p.seamAllowanceCm + pl.dy; }));
  }
  const lengthCm = Math.ceil(height - 1e-9);
  return { fabricWidthCm, lengthCm, usage: lengthCm ? Math.round((used / (fabricWidthCm * lengthCm)) * 1000) / 1000 : 0, placements };
}

/** Copies that overlap another copy or hang off the fabric (compared by their boxes, seam allowance included). */
export function layoutProblems(marker: Marker, pieces: Piece[]): Set<string> {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const boxes = marker.placements.map((pl) => {
    const p = byId.get(pl.pieceId)!;
    const sa = p.seamAllowanceCm;
    return { key: pl.key, x0: p.bbox[0] - sa + pl.dx, y0: p.bbox[1] - sa + pl.dy, x1: p.bbox[2] + sa + pl.dx, y1: p.bbox[3] + sa + pl.dy };
  });
  const bad = new Set<string>();
  const eps = 0.05;
  for (const b of boxes) if (b.x0 < -eps || b.y0 < -eps || b.x1 > marker.fabricWidthCm + eps) bad.add(b.key);
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.x0 < b.x1 - eps && b.x0 < a.x1 - eps && a.y0 < b.y1 - eps && b.y0 < a.y1 - eps) { bad.add(a.key); bad.add(b.key); }
    }
  return bad;
}
