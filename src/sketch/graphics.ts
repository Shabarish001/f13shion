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
  const inner = svg.replace(/<\?xml[^>]*>/, "").replace(/\bid="component-(\d+)"/g, `id="${gid}-$1"`).replace(/\bdata-component-id="[^"]*"/g, "");
  const vb = inner.match(/<svg\b[^>]*\bviewBox="([^"]+)"/)?.[1]
    ?? (() => { const wv = inner.match(/<svg\b[^>]*\bwidth="([\d.]+)/)?.[1], hv = inner.match(/<svg\b[^>]*\bheight="([\d.]+)/)?.[1]; return wv && hv ? `0 0 ${wv} ${hv}` : "0 0 1024 1024"; })();
  return inner.replace(/<svg\b[^>]*>/, `<svg data-graphic="${gid}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" viewBox="${vb}" preserveAspectRatio="xMidYMid meet" overflow="visible">`);
}

/** Where each graphic on these pieces lands on this drawing, as nested SVGs (empty when there are none). */
export function graphicsOverlay(sketch: Pick<Sketch, "svg" | "parts">, pieces: Piece[], view: "front" | "back"): string {
  const withGraphics = pieces.filter((p) => p.graphics?.length && (isSleeve(p) || isBack(p) === (view === "back")));
  if (!withGraphics.length) return "";
  const boxes = new Map(components(sketch.svg).map((c) => [c.id, c.bbox]));
  const boxOf = (part: PartName) => union((sketch.parts[part] ?? []).map((id) => boxes.get(id)).filter(Boolean) as Box[]);
  const available = Object.keys(sketch.parts) as PartName[];
  // Width of the garment's front in cm (both halves): what the body's drawn width stands for.
  const span = (pattern: (p: Piece) => boolean) => {
    const ps = pieces.filter(pattern);
    return ps.length ? Math.max(...ps.map((p) => Math.max(Math.abs(p.bbox[0]), Math.abs(p.bbox[2])))) * 2 : 0;
  };
  const out: string[] = [];
  for (const p of withGraphics) {
    const part = partForPiece(p, available);
    if (!part) continue;
    if (isSleeve(p)) {
      // Sleeves: the left sleeve is the viewer's right on the front view, its left on the back. The drawn sleeve
      // runs diagonally from the shoulder (top, inner side) to the cuff (bottom, outer side): follow that line.
      const all = union((sketch.parts.body ?? sketch.parts.bodice ?? []).map((id) => boxes.get(id)).filter(Boolean) as Box[]);
      const mid = all ? (all[0] + all[2]) / 2 : null;
      const bs = (sketch.parts[part] ?? []).map((id) => boxes.get(id)).filter(Boolean) as Box[];
      if (!bs.length) continue;
      const centre = mid ?? (Math.min(...bs.map((b) => b[0])) + Math.max(...bs.map((b) => b[2]))) / 2;
      const wantRight = (p.side === "left") === (view === "front");
      const b = union(bs.filter((x) => ((x[0] + x[2]) / 2 > centre) === wantRight)) ?? union(bs)!;
      const [x0, y0, x1, y1] = p.bbox;
      const length = Math.hypot(b[2] - b[0], b[3] - b[1]);
      for (const g of p.graphics) {
        const v = Math.min(1, Math.max(0, (g.y - y0) / (y1 - y0 || 1)));
        const inner = wantRight ? b[0] : b[2], outer = wantRight ? b[2] : b[0];
        // Start a little in from the shoulder seam and stop short of the cuff.
        const t = 0.1 + v * 0.8;
        const gx = inner + (outer - inner) * t, gy = b[1] + (b[3] - b[1]) * t;
        const w = (length * g.widthCm) / (y1 - y0 || 1);
        void x0; void x1;
        out.push(nested(g.svg, `graphic-${g.id}`, gx - w / 2, gy - w / 2, w, w));
      }
      continue;
    }
    const b = boxOf(part) ?? boxOf("body") ?? boxOf("bodice");
    if (!b) continue;
    const half = (span((q) => q.pattern === p.pattern) || (p.bbox[2] - p.bbox[0])) / 2;
    const cx = (b[0] + b[2]) / 2, hw = (b[2] - b[0]) / 2;
    const [, y0, , y1] = p.bbox;
    // +x is the wearer's left: viewer's right on the front, viewer's left on the back.
    const dir = view === "front" ? 1 : -1;
    for (const g of p.graphics) {
      const w = (hw * g.widthCm) / (half || 1);
      const gx = cx + dir * (g.x / (half || 1)) * hw;
      const gy = b[1] + (b[3] - b[1]) * ((g.y - y0) / (y1 - y0 || 1));
      out.push(nested(g.svg, `graphic-${g.id}`, gx - w / 2, gy - w / 2, w, w));
    }
  }
  return out.length ? `<g data-graphics="placed">${out.join("")}</g>` : "";
}

/** The drawing with its placed graphics on top. */
export function withGraphics(sketch: Pick<Sketch, "svg" | "parts">, pieces: Piece[], view: "front" | "back"): string {
  const overlay = graphicsOverlay(sketch, pieces, view);
  if (!overlay) return sketch.svg;
  const end = sketch.svg.lastIndexOf("</svg>");
  return end < 0 ? sketch.svg : `${sketch.svg.slice(0, end)}${overlay}${sketch.svg.slice(end)}`;
}
