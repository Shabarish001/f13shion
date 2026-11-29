// Graphics on the sketch. place_graphic ("put a bee on the chest") puts F13's motif on a pattern piece (B's
// addGraphic); without this the sketch never showed it. withGraphics draws every placed graphic onto the drawing,
// on the part that piece is (partLink), in the same spot: pieces measure x from the centre front (front_left runs
// to +x, the wearer's left, which is the viewer's right on the front view and the viewer's left on the back) and y
// down from the top. Front pieces show on the front view, back pieces on the back, sleeves on both.
// Pure string work (no DOM), so scripts and the factory pack can use it too.
import type { PartName, Piece, Sketch } from "../contract";
import { components } from "./indexParts";
import { partForPiece } from "./partLink";

type Box = [number, number, number, number];
const union = (bs: Box[]): Box | null => bs.length
  ? [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))]
  : null;

const isBack = (p: Pick<Piece, "pattern">) => /(^|_)back\b|yoke/.test(p.pattern);
const isSleeve = (p: Pick<Piece, "pattern">) => /sleeve|cuff/.test(p.pattern);

/** The view a piece's graphics show on. */
export function graphicView(p: Pick<Piece, "pattern">): "front" | "back" | "both" {
  return isSleeve(p) ? "both" : isBack(p) ? "back" : "front";
}

/** A graphic's own SVG made safe to nest: its ids renamed so they never look like the drawing's parts. */
function nested(svg: string, gid: string, x: number, y: number, w: number, h: number): string {
  const pref = (id: string) => (id.startsWith(`${gid}-`) ? id : `${gid}-${id}`);
  const inner = svg
    .replace(/<\?xml[^>]*>/, "")
    .replace(/\bid="([^"]+)"/g, (_m, id: string) => `id="${pref(id)}"`)
    .replace(/\burl\(#([^)]+)\)/g, (_m, id: string) => `url(#${pref(id)})`)
    .replace(/\b((?:xlink:)?href)="#([^"]+)"/g, (_m, attr: string, id: string) => `${attr}="#${pref(id)}"`)
    .replace(/\bdata-component-id="[^"]*"/g, "");
  const vb = inner.match(/<svg\b[^>]*\bviewBox="([^"]+)"/)?.[1]
    ?? (() => { const wv = inner.match(/<svg\b[^>]*\bwidth="([\d.]+)/)?.[1], hv = inner.match(/<svg\b[^>]*\bheight="([\d.]+)/)?.[1]; return wv && hv ? `0 0 ${wv} ${hv}` : "0 0 1024 1024"; })();
  return inner.replace(/<svg\b[^>]*>/, `<svg data-graphic="${gid}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" viewBox="${vb}" preserveAspectRatio="xMidYMid meet" overflow="visible">`);
}

/** Width / height of a graphic's SVG (1 when unknown): the pattern and the 3D size a graphic the same way. */
export function svgAspect(svg: string): number {
  const vb = svg.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (vb && +vb[1] > 0 && +vb[2] > 0) return +vb[1] / +vb[2];
  const w = svg.match(/<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i), h = svg.match(/<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i);
  return w && h && +w[1] > 0 && +h[1] > 0 ? +w[1] / +h[1] : 1;
}

/** A graphic's SVG cropped to what is drawn: F13 leaves wide empty margins, so "8 cm wide" would size the margins too.
 *  The viewBox (and width / height, for <img> and textures) become the drawn content's box plus 2%. */
export function cropToContent(svg: string): string {
  const bs = components(svg).map((c) => c.bbox).filter(Boolean) as Box[];
  const b = union(bs);
  if (!b || b[2] - b[0] <= 0 || b[3] - b[1] <= 0) return svg;
  const pad = Math.max(b[2] - b[0], b[3] - b[1]) * 0.02;
  const [x, y, w, h] = [b[0] - pad, b[1] - pad, b[2] - b[0] + 2 * pad, b[3] - b[1] + 2 * pad].map((v) => Math.round(v * 10) / 10);
  return svg.replace(/<svg\b[^>]*>/, (tag) => {
    let t = tag.replace(/\s(viewBox|width|height)="[^"]*"/g, "");
    t = t.replace(/^<svg/, `<svg viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}"`);
    return t;
  });
}

/** How one piece sits on one view of the drawing: piece cm <-> drawing units, both ways (the region tool and the
 *  graphic handles use the inverse). `dir` -1: the piece shows mirrored (the back view). */
export interface Frame {
  pieceId: string;
  kind: "body" | "sleeve";
  dir: 1 | -1;
  /** The drawn part this piece maps onto, in drawing units. */
  box: Box;
  /** drawing units per cm (horizontal) */
  unitsPerCm: number;
  toSvg(g: { x: number; y: number; widthCm: number }): { cx: number; cy: number; w: number };
  fromSvg(cx: number, cy: number, w?: number): { x: number; y: number; widthCm: number };
}

type Draw = Pick<Sketch, "svg" | "parts">;
const boxCache = new WeakMap<object, Map<string, Box>>();
function boxesOf(sketch: Draw): Map<string, Box> {
  let m = boxCache.get(sketch);
  if (!m) { m = new Map(components(sketch.svg).map((c) => [c.id, c.bbox as Box])); boxCache.set(sketch, m); }
  return m;
}

/** Shows on this view at all (front pieces on the front, back pieces and the yoke on the back, sleeves on both). */
export const showsOn = (p: Pick<Piece, "pattern">, view: "front" | "back") => isSleeve(p) || isBack(p) === (view === "back");

/** The frame of `piece` on this view of the drawing, or null when the drawing has no part for it. */
export function graphicFrame(sketch: Draw, pieces: Piece[], piece: Piece, view: "front" | "back"): Frame | null {
  if (!showsOn(piece, view)) return null;
  const boxes = boxesOf(sketch);
  const boxOf = (part: PartName) => union((sketch.parts[part] ?? []).map((id) => boxes.get(id)).filter(Boolean) as Box[]);
  const part = partForPiece(piece, Object.keys(sketch.parts) as PartName[]);
  if (!part) return null;
  const [x0, y0, x1, y1] = piece.bbox;
  const ph = y1 - y0 || 1;
  if (isSleeve(piece)) {
    // Sleeves: the left sleeve is the viewer's right on the front view, its left on the back. The drawn sleeve
    // runs diagonally from the shoulder (top, inner side) to the cuff (bottom, outer side): follow that line.
    const all = union((sketch.parts.body ?? sketch.parts.bodice ?? []).map((id) => boxes.get(id)).filter(Boolean) as Box[]);
    const bs = (sketch.parts[part] ?? []).map((id) => boxes.get(id)).filter(Boolean) as Box[];
    if (!bs.length) return null;
    const centre = all ? (all[0] + all[2]) / 2 : (Math.min(...bs.map((b) => b[0])) + Math.max(...bs.map((b) => b[2]))) / 2;
    const wantRight = (piece.side === "left") === (view === "front");
    const b = union(bs.filter((x) => ((x[0] + x[2]) / 2 > centre) === wantRight)) ?? union(bs)!;
    const length = Math.hypot(b[2] - b[0], b[3] - b[1]);
    const inner = wantRight ? b[0] : b[2], outer = wantRight ? b[2] : b[0];
    const upc = length / ph;
    // Start a little in from the shoulder seam and stop short of the cuff.
    const at = (t: number) => ({ cx: inner + (outer - inner) * t, cy: b[1] + (b[3] - b[1]) * t });
    return {
      pieceId: piece.id, kind: "sleeve", dir: view === "front" ? 1 : -1, box: b, unitsPerCm: upc,
      toSvg: (g) => ({ ...at(0.1 + Math.min(1, Math.max(0, (g.y - y0) / ph)) * 0.8), w: upc * g.widthCm }),
      fromSvg: (cx, cy, w = 0) => {
        const dx = outer - inner, dy = b[3] - b[1];
        const t = ((cx - inner) * dx + (cy - b[1]) * dy) / (dx * dx + dy * dy || 1);
        const v = Math.min(1, Math.max(0, (t - 0.1) / 0.8));
        return { x: (x0 + x1) / 2, y: y0 + v * ph, widthCm: w / (upc || 1) };
      },
    };
  }
  const b = boxOf(part) ?? boxOf("body") ?? boxOf("bodice");
  if (!b) return null;
  // Width of the garment in cm (both halves): what the part's drawn width stands for.
  const same = pieces.filter((q) => q.pattern === piece.pattern);
  const half = (same.length ? Math.max(...same.map((q) => Math.max(Math.abs(q.bbox[0]), Math.abs(q.bbox[2])))) : (x1 - x0) / 2) || 1;
  const cx0 = (b[0] + b[2]) / 2, hw = (b[2] - b[0]) / 2;
  // +x is the wearer's left: viewer's right on the front, viewer's left on the back.
  const dir = view === "front" ? 1 : -1;
  const upc = hw / half;
  return {
    pieceId: piece.id, kind: "body", dir, box: b, unitsPerCm: upc,
    toSvg: (g) => ({ cx: cx0 + dir * g.x * upc, cy: b[1] + (b[3] - b[1]) * ((g.y - y0) / ph), w: upc * g.widthCm }),
    fromSvg: (cx, cy, w = 0) => ({ x: (dir * (cx - cx0)) / upc, y: y0 + ((cy - b[1]) / (b[3] - b[1] || 1)) * ph, widthCm: w / upc }),
  };
}

/** A graphic's box on the drawing (centre, width, height, rotation as drawn), or null when this view can't show it. */
export function graphicBox(sketch: Draw, pieces: Piece[], pieceId: string, graphicId: string, view: "front" | "back") {
  const p = pieces.find((x) => x.id === pieceId);
  const g = p?.graphics.find((x) => x.id === graphicId);
  const f = p && g ? graphicFrame(sketch, pieces, p, view) : null;
  if (!f || !g) return null;
  const { cx, cy, w } = f.toSvg(g);
  return { cx, cy, w, h: w / svgAspect(g.svg), rot: f.dir * g.rotateDeg, frame: f, graphic: g, piece: p! };
}

/** Where each graphic on these pieces lands on this drawing, as nested SVGs (empty when there are none). */
export function graphicsOverlay(sketch: Draw, pieces: Piece[], view: "front" | "back"): string {
  const out: string[] = [];
  for (const p of pieces) {
    if (!p.graphics?.length) continue;
    const f = graphicFrame(sketch, pieces, p, view);
    if (!f) continue;
    for (const g of p.graphics) {
      const { cx, cy, w } = f.toSvg(g);
      const h = w / svgAspect(g.svg);
      const svg = nested(g.svg, `graphic-${g.id}`, cx - w / 2, cy - h / 2, w, h);
      const rot = f.dir * (g.rotateDeg || 0);
      const one = `<g data-graphic-id="${g.id}" data-piece-id="${p.id}"${rot ? ` transform="rotate(${rot.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})"` : ""}>${svg}</g>`;
      if (g.clip && p.outline.length >= 3 && f.kind === "body") {
        // v2.5: an engineered artwork is cut by the piece's outline, as drawn on this view
        const pts = p.outline.map(([x, y]) => { const q = f.toSvg({ x, y, widthCm: 0 }); return `${q.cx.toFixed(1)},${q.cy.toFixed(1)}`; }).join(" ");
        const cid = `graphic-clip-${g.id}-${view}`;
        out.push(`<clipPath id="${cid}"><polygon points="${pts}"/></clipPath><g clip-path="url(#${cid})">${one}</g>`);
      } else out.push(one);
    }
  }
  return out.length ? `<g data-graphics="placed">${out.join("")}</g>` : "";
}

/** The drawing with its placed graphics on top. */
export function withGraphics(sketch: Draw, pieces: Piece[], view: "front" | "back"): string {
  const overlay = graphicsOverlay(sketch, pieces, view);
  if (!overlay) return sketch.svg;
  const end = sketch.svg.lastIndexOf("</svg>");
  return end < 0 ? sketch.svg : `${sketch.svg.slice(0, end)}${overlay}${sketch.svg.slice(end)}`;
}
