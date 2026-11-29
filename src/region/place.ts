// Pure geometry for the region tool and the graphic commands (no DOM, no store): the check script runs it.
//   targetFor: a box drawn on the sketch -> the piece under it, and the box in that piece's cm.
//   fit: keep a graphic inside its piece, off the seams and off a shirt's button placket, shrinking it if it must.
//   DEFAULT_WIDTH: the size a graphic gets by placement (chest ~9 cm, back ~25 cm, sleeve ~6 cm).
import type { PartName, Piece, Sketch } from "../contract";
import { graphicFrame } from "../sketch/graphics";
import { components } from "../sketch/indexParts";
import { pieceForPart, sideAt } from "../sketch/partLink";
import type { Rect, Target } from "./state";

type Box = [number, number, number, number];
type Draw = Pick<Sketch, "svg" | "parts">;

/** Default graphic width (cm) by the piece's pattern: a chest logo, a back print, a sleeve badge. */
export function defaultWidth(pattern: string): number {
  if (/^(front|bodice_front)$/.test(pattern)) return 9;
  if (/^(back|bodice_back)$/.test(pattern)) return 25;
  if (/sleeve/.test(pattern)) return 6;
  if (/pocket/.test(pattern)) return 5;
  if (/leg_|skirt_/.test(pattern)) return 8;
  return 6;
}

/** Keep this far (cm) from the sewing line: off the seams. */
export const SEAM_MARGIN = 1.5;

const area = (b: Box) => (b[2] - b[0]) * (b[3] - b[1]);
const inside = (b: Box, x: number, y: number) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];

/** Words for where a box sits on the garment: "left chest", "back", "right sleeve". */
export function whereOf(piece: Piece, y: number): string {
  const side = piece.side === "center" ? "" : `${piece.side} `;
  const [, y0, , y1] = piece.bbox;
  const v = (y - y0) / (y1 - y0 || 1);
  switch (piece.pattern) {
    case "front": case "bodice_front": return piece.side === "center" ? (v < 0.45 ? "chest" : "front") : `${side}${v < 0.45 ? "chest" : "front"}`;
    case "back": case "bodice_back": return v < 0.45 ? "upper back" : "lower back";
    case "yoke": return "back yoke";
    case "sleeve": return `${side}sleeve`;
    case "cuff": return `${side}cuff`;
    case "pocket": return "pocket";
    case "collar": case "collar_stand": return "collar";
    default: return `${side}${piece.name.toLowerCase()}`;
  }
}

/** The piece under a box drawn on one view of the drawing, and the box in that piece's cm. */
export function targetFor(sketch: Draw, pieces: Piece[], view: "front" | "back", rect: Rect): Target | null {
  const cx = (rect.x0 + rect.x1) / 2, cy = (rect.y0 + rect.y1) / 2;
  const boxes = new Map(components(sketch.svg).map((c) => [c.id, c.bbox as Box]));
  // The smallest drawn part that holds the box's centre (a pocket wins over the body under it); else the nearest.
  let best: { part: PartName; a: number } | null = null;
  let nearest: { part: PartName; d: number } | null = null;
  for (const [part, ids] of Object.entries(sketch.parts) as [PartName, string[]][]) {
    for (const id of ids ?? []) {
      const b = boxes.get(id);
      if (!b) continue;
      if (inside(b, cx, cy) && (!best || area(b) < best.a)) best = { part, a: area(b) };
      const d = Math.hypot(Math.max(b[0] - cx, 0, cx - b[2]), Math.max(b[1] - cy, 0, cy - b[3]));
      if (!nearest || d < nearest.d) nearest = { part, d };
    }
  }
  const part = best?.part ?? nearest?.part;
  if (!part) return null;
  const bodyIds = sketch.parts.body ?? sketch.parts.bodice ?? Object.values(sketch.parts).flat();
  const bb = (bodyIds ?? []).map((id) => boxes.get(id!)).filter(Boolean) as Box[];
  const x0 = Math.min(...bb.map((b) => b[0])), x1 = Math.max(...bb.map((b) => b[2]));
  const side = bb.length ? sideAt(cx, (x0 + x1) / 2, x1 - x0, view) : "center";
  const tryPiece = (id: string | null) => {
    const p = id ? pieces.find((q) => q.id === id) : null;
    const f = p ? graphicFrame(sketch, pieces, p, view) : null;
    return p && f ? { p, f } : null;
  };
  const hit = tryPiece(pieceForPart(part, pieces, { side, view }))
    ?? tryPiece(pieceForPart("body", pieces, { side, view }))
    ?? tryPiece(pieceForPart("bodice", pieces, { side, view }));
  if (!hit) return null;
  const { p, f } = hit;
  const w = Math.abs(rect.x1 - rect.x0), h = Math.abs(rect.y1 - rect.y0);
  const c = f.fromSvg(cx, cy, w);
  const top = f.fromSvg(cx, Math.min(rect.y0, rect.y1)), bot = f.fromSvg(cx, Math.max(rect.y0, rect.y1));
  const heightCm = f.kind === "sleeve" ? (c.widthCm * h) / (w || 1) : Math.abs(bot.y - top.y);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return {
    view, rect, part, pieceId: p.id, x: r1(c.x), y: r1(c.y), widthCm: r1(c.widthCm), heightCm: r1(heightCm), where: whereOf(p, c.y),
  };
}

// ---------- keeping a graphic on its piece ----------
type Pt = [number, number];
function inPoly(pt: Pt, poly: Pt[]): boolean {
  let on = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi || 1e-9) + xi) on = !on;
  }
  return on;
}
function distToPoly(pt: Pt, poly: Pt[]): number {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((pt[0] - ax) * dx + (pt[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
    d = Math.min(d, Math.hypot(pt[0] - ax - t * dx, pt[1] - ay - t * dy));
  }
  return d;
}

/** The band a shirt's button placket takes on a left / right front (x range in piece cm), or null. */
function placketBand(p: Piece): [number, number] | null {
  if (p.pattern !== "front" || p.side === "center") return null;
  const [x0, , x1] = p.bbox;
  return p.side === "left" ? [x0, x0 + 3.5 + 0.5] : [x1 - 3.5 - 0.5, x1];
}

export interface Fitted { x: number; y: number; widthCm: number; moved: number; shrunk: boolean }

/** Can a graphic (centre, width, height = width / aspect, rotation) sit here: inside the piece, `margin` off every seam,
 *  clear of a shirt's placket. */
export function fitsAt(p: Piece, cx: number, cy: number, w: number, aspect = 1, rotateDeg = 0, margin = SEAM_MARGIN): boolean {
  const poly = p.outline as Pt[];
  const rad = (rotateDeg * Math.PI) / 180;
  const band = placketBand(p);
  const h = w / (aspect > 0 ? aspect : 1);
  // the rotated box's own outline points (corners and edge midpoints)
  const pts: Pt[] = [];
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]]) {
    const lx = (u * w) / 2, ly = (v * h) / 2;
    pts.push([cx + lx * Math.cos(rad) - ly * Math.sin(rad), cy + lx * Math.sin(rad) + ly * Math.cos(rad)]);
  }
  if (poly.length >= 3 && !pts.every((q) => inPoly(q, poly) && distToPoly(q, poly) >= margin)) return false;
  if (poly.length < 3) {
    const [x0, y0, x1, y1] = p.bbox;
    if (!pts.every((q) => q[0] >= x0 + margin && q[0] <= x1 - margin && q[1] >= y0 + margin && q[1] <= y1 - margin)) return false;
  }
  if (band && pts.some((q) => q[0] > band[0] && q[0] < band[1])) return false;
  return true;
}

/** The spot nearest (x, y) where a graphic of width w fits on the piece, or null when it fits nowhere at that size.
 *  Rings of 0.5 cm out to 3 cm first (the usual case: a nudge off a seam), then a 1 cm grid over the whole piece,
 *  then rings round the best grid spot to land on the closest place, not on the grid. */
function nearestFit(p: Piece, x: number, y: number, w: number, aspect: number, rot: number, margin: number): Pt | null {
  const ok = (cx: number, cy: number) => fitsAt(p, cx, cy, w, aspect, rot, margin);
  if (ok(x, y)) return [x, y];
  const rings = (ax: number, ay: number, rMax: number, step: number): Pt | null => {
    for (let r = step; r <= rMax + 1e-9; r += step) {
      const n = Math.max(8, Math.round((2 * Math.PI * r) / step));
      let best: Pt | null = null, bd = Infinity;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI, cx = ax + r * Math.cos(a), cy = ay + r * Math.sin(a);
        if (!ok(cx, cy)) continue;
        const d = Math.hypot(cx - x, cy - y);
        if (d < bd) { bd = d; best = [cx, cy]; }
      }
      if (best) return best;
    }
    return null;
  };
  const near = rings(x, y, 3, 0.5);
  if (near) return near;
  const [x0, y0, x1, y1] = p.bbox;
  let best: Pt | null = null, bd = Infinity;
  for (let gy = y0; gy <= y1; gy += 1) for (let gx = x0; gx <= x1; gx += 1) {
    const d = Math.hypot(gx - x, gy - y);
    if (d < bd && ok(gx, gy)) { bd = d; best = [gx, gy]; }
  }
  if (!best) return null;
  // pull the grid spot back towards the wanted one as far as it still fits
  let [bx, by] = best;
  for (let t = 0.5; t > 0.01; t /= 2) {
    const cx = bx + (x - bx) * t, cy = by + (y - by) * t;
    if (ok(cx, cy)) { bx = cx; by = cy; }
  }
  return [bx, by];
}

/** Keep a graphic (centre x, y, width, height = width / aspect, rotation) inside its piece: SEAM_MARGIN off every
 *  seam and clear of a shirt's placket. It keeps its size and moves to the nearest spot where it fits (a drag past
 *  the hem stops at the hem); it shrinks only when it fits nowhere on the piece at that size, and says so. */
export function fit(p: Piece, g: { x: number; y: number; widthCm: number; aspect?: number; rotateDeg?: number }, margin = SEAM_MARGIN): Fitted {
  const aspect = g.aspect && g.aspect > 0 ? g.aspect : 1;
  const rot = g.rotateDeg ?? 0;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  let w = Math.max(1, g.widthCm);
  let shrunk = false;
  for (let tries = 0; tries < 40 && w >= 1; tries++) {
    const at = nearestFit(p, g.x, g.y, w, aspect, rot, margin);
    if (at) return { x: r1(at[0]), y: r1(at[1]), widthCm: r1(w), moved: r1(Math.hypot(at[0] - g.x, at[1] - g.y)), shrunk };
    w *= 0.92;
    shrunk = true;
  }
  return { x: r1(g.x), y: r1(g.y), widthCm: r1(Math.max(1, w)), moved: 0, shrunk };
}

/** The x range of a piece's outline at height y (piece cm), or null above or below it. */
export function spanAt(p: Piece, y: number): [number, number] | null {
  const poly = p.outline as Pt[];
  const xs: number[] = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i];
    if ((ay > y) !== (by > y)) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay || 1e-9));
  }
  return xs.length >= 2 ? [Math.min(...xs), Math.max(...xs)] : null;
}

/** The horizontal centre of a piece's own area (a shirt front: between the placket and the side seam). */
export function areaCentreX(p: Piece): number {
  const [x0, , x1] = p.bbox;
  const band = placketBand(p);
  if (band) return p.side === "left" ? (band[1] + x1) / 2 : (x0 + band[0]) / 2;
  if (/^(front|back|bodice_front|bodice_back|yoke)$/.test(p.pattern) && x0 < 0 && x1 > 0) return 0;
  return (x0 + x1) / 2;
}
