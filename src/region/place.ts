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

/** Keep a graphic (centre x, y, width, height = width / aspect, rotation) inside its piece: SEAM_MARGIN off every
 *  seam and clear of a shirt's placket. Moves it the least it can; shrinks it only when it can't fit anywhere near. */
export function fit(p: Piece, g: { x: number; y: number; widthCm: number; aspect?: number; rotateDeg?: number }, margin = SEAM_MARGIN): Fitted {
  const poly = p.outline as Pt[];
  const aspect = g.aspect && g.aspect > 0 ? g.aspect : 1;
  const rad = ((g.rotateDeg ?? 0) * Math.PI) / 180;
  const band = placketBand(p);
  const ok = (cx: number, cy: number, w: number) => {
    const h = w / aspect;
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
  };
  const r1 = (v: number) => Math.round(v * 10) / 10;
  let w = Math.max(1, g.widthCm);
  let shrunk = false;
  for (let tries = 0; tries < 30; tries++) {
    if (ok(g.x, g.y, w)) return { x: r1(g.x), y: r1(g.y), widthCm: r1(w), moved: 0, shrunk };
    // the nearest spot that fits, in rings of 0.5 cm out to 3 cm; further than that, it shrinks instead (the user
    // put it there: it should stay about there)
    for (let r = 0.5; r <= (tries < 12 ? 3 : 12); r += 0.5) {
      const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.5));
      let found: Pt | null = null;
      for (let i = 0; i < n && !found; i++) {
        const a = (i / n) * 2 * Math.PI;
        const cx = g.x + r * Math.cos(a), cy = g.y + r * Math.sin(a);
        if (ok(cx, cy, w)) found = [cx, cy];
      }
      if (found) return { x: r1(found[0]), y: r1(found[1]), widthCm: r1(w), moved: r, shrunk };
    }
    w *= 0.9;
    shrunk = true;
    if (w < 1) break;
  }
  return { x: r1(g.x), y: r1(g.y), widthCm: r1(Math.max(1, w)), moved: 0, shrunk };
}

/** The horizontal centre of a piece's own area (a shirt front: between the placket and the side seam). */
export function areaCentreX(p: Piece): number {
  const [x0, , x1] = p.bbox;
  const band = placketBand(p);
  if (band) return p.side === "left" ? (band[1] + x1) / 2 : (x0 + band[0]) / 2;
  if (/^(front|back|bodice_front|bodice_back|yoke)$/.test(p.pattern) && x0 < 0 && x1 > 0) return 0;
  return (x0 + x1) / 2;
}
