// True-scale SVG exports for the factory pack (A, stage 9): one piece, or the whole cutting layout.
// Sizes are in cm (width="…cm"), so printing at 100% gives a 1:1 paper pattern. Graphics are embedded as images.
import type { Mark } from "./marks";
import type { Piece, Seam, Size } from "../contract";
import { store } from "../store";
import { generateEdited } from "./actions";
import { cutLine, grainArrow, maxSa, notchSlit, saLabel } from "./allowance";
import { edits } from "./edits";
import { dxfAama } from "./dxf";
import { copiesOf, computeLayout, hasNap } from "./engine/layout";
import { marksSvg, pieceMarks } from "./marks";
import { partOf, pieceLook, svgAspect, svgDataUrl } from "./texture";

const f = (v: number) => v.toFixed(2);
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const pathOf = (pc: Piece, dx = 0, dy = 0) => "M" + pc.outline.map(([x, y]) => `${f(x + dx)},${f(y + dy)}`).join(" L") + " Z";

/** The pattern at a size, with the current spec, extra pieces and hand edits. Graphics follow from the current pieces. */
function patternAt(size: Size): { pieces: Piece[]; seams: Seam[] } {
  const s = store();
  if (size === s.measurements.size) return { pieces: s.pieces, seams: s.seams };
  const m = s.grading[size];
  if (!m) throw new Error(`No measurements for size ${size}`);
  const { pieces, seams } = generateEdited(s.spec, m);
  const graphics = new Map(s.pieces.map((p) => [p.id, p.graphics]));
  return { pieces: pieces.map((p) => ({ ...p, graphics: graphics.get(p.id) ?? [] })), seams };
}
const piecesAt = (size: Size) => patternAt(size).pieces;

function pieceGroup(pc: Piece, size: string, dx: number, dy: number, withFill: string | null, marks: Mark[] = []): string {
  const d = pathOf(pc, dx, dy);
  const [x0, y0, x1, y1] = pc.bbox;
  const cx = (x0 + x1) / 2 + dx, cy = (y0 + y1) / 2 + dy;
  const cut = "M" + cutLine(pc).map(([x, y]) => `${f(x + dx)},${f(y + dy)}`).join("L") + "Z";
  const out = [
    // cut line (the sewing line offset by each edge's seam allowance), solid; sewing line dashed
    `<path d="${cut}" fill="#fff" stroke="#111" stroke-width="0.06" stroke-linejoin="miter"/>`,
    `<path d="${d}" fill="${withFill ?? "#fdf6d8"}" stroke="#111" stroke-width="0.06" stroke-dasharray="0.4 0.25"/>`,
  ];
  out.push(marksSvg(marks, dx, dy));
  for (const g of pc.graphics) {
    const w = g.widthCm, h = w / svgAspect(g.svg);
    out.push(`<image href="${esc(svgDataUrl(g.svg))}" x="${f(g.x + dx - w / 2)}" y="${f(g.y + dy - h / 2)}" width="${f(w)}" height="${f(h)}" ` +
      `transform="rotate(${g.rotateDeg} ${f(g.x + dx)} ${f(g.y + dy)})"/>`);
  }
  // grain line with arrow heads; notches as slits cut in from the cut line
  out.push(`<path d="${grainArrow(pc).map((l) => "M" + l.map(([x, y]) => `${f(x + dx)},${f(y + dy)}`).join("L")).join(" ")}" stroke="#111" stroke-width="0.08" fill="none"/>`);
  for (const n of pc.notches) {
    const [[ax, ay], [bx, by]] = notchSlit(pc, n);
    out.push(`<line x1="${f(ax + dx)}" y1="${f(ay + dy)}" x2="${f(bx + dx)}" y2="${f(by + dy)}" stroke="#111" stroke-width="0.1"/>`);
  }
  const fs = Math.max(0.7, Math.min(1.6, Math.min(y1 - y0, x1 - x0) / 9));
  const ty = cy + (pc.grain === "vertical" ? 1.5 * fs : -1.2 * fs);
  const tx = cx + (pc.grain === "vertical" ? 1.2 * fs : 0);
  const anchor = pc.grain === "vertical" ? "start" : "middle";
  out.push(`<text x="${f(tx)}" y="${f(ty)}" font-size="${f(fs)}" font-weight="700" text-anchor="${anchor}">${esc(pc.name.toUpperCase())} · ${esc(size)}</text>`);
  out.push(`<text x="${f(tx)}" y="${f(ty + fs * 1.1)}" font-size="${f(fs * 0.6)}" text-anchor="${anchor}">Cut ${pc.cutInFabric} · seam allowance ${saLabel(pc)} included outside the dashed line</text>`);
  return `<g class="piece" data-piece="${esc(pc.id)}">${out.join("")}</g>`;
}

const doc = (w: number, h: number, title: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${f(w)}cm" height="${f(h)}cm" viewBox="0 0 ${f(w)} ${f(h)}" font-family="Helvetica, Arial, sans-serif">` +
  `<title>${esc(title)}</title><rect width="100%" height="100%" fill="#fff"/>${body}</svg>`;

/** One piece at true scale (1 unit = 1 cm), with cut line, sewing line, grain, notches, label and graphics. */
export function exportPieceSvg(pieceId: string, size: Size = store().measurements.size): string {
  const { pieces, seams } = patternAt(size);
  const pc = pieces.find((p) => p.id === pieceId);
  if (!pc) throw new Error(`exportPieceSvg: no piece "${pieceId}" at size ${size}`);
  const marks = pieceMarks(pieces, seams, store().spec.collar, store().spec.features?.closure, store().spec.cuff).get(pieceId) ?? [];
  const m = 2 + maxSa(pc);   // margin, cm: room for the cut line
  const [x0, y0, x1, y1] = pc.bbox;
  const ruler = `<rect x="${m}" y="0.6" width="5" height="1" fill="none" stroke="#111" stroke-width="0.05"/><text x="${m + 5.4}" y="1.45" font-size="0.8">5 cm</text>`;
  return doc(x1 - x0 + 2 * m, y1 - y0 + 2 * m + 1, `${pc.name} · ${size}`, ruler + pieceGroup(pc, size, m - x0, m + 1 - y0, null, marks));
}

/** The cutting layout at true scale on fabric of the given width, coloured like the shirt. */
export function exportMarkerSvg(size: Size = store().measurements.size, fabricWidthCm = 150): string {
  const pieces = piecesAt(size);
  const spec = store().spec;
  // the user's own arrangement applies at the size it was made for; other sizes are packed automatically
  const mk = computeLayout(pieces, fabricWidthCm, size === store().measurements.size ? edits().moves : {}, { allowFlip: !hasNap(spec.fabric, spec.prints) });
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const head = 5;
  const body = [
    `<text x="0" y="2.6" font-size="2.2" font-weight="700">Cutting layout · size ${esc(size)} · fabric ${fabricWidthCm} cm × ${mk.lengthCm} cm · usage ${Math.round(mk.usage * 100)}%</text>`,
    `<rect x="0" y="${head}" width="${fabricWidthCm}" height="${mk.lengthCm}" fill="#f4f4f4" stroke="#111" stroke-width="0.3"/>`,
    ...mk.placements.map((pl) => {
      const pc = byId.get(pl.pieceId)!;
      const [x0, y0, x1, y1] = pc.bbox;
      const cx = (x0 + x1) / 2 + pl.dx, cy = (y0 + y1) / 2 + pl.dy + head;
      const shape = `<path d="${pathOf(pc, pl.dx, pl.dy + head)}" fill="${esc(pieceLook(pc, spec).color)}" fill-opacity="0.55" stroke="#333" stroke-width="0.12"/>`;
      return (pl.rot === 180 ? `<g transform="rotate(180 ${f(cx)} ${f(cy)})">${shape}</g>` : shape) +
        `<text x="${f(cx)}" y="${f(cy)}" font-size="${f(Math.min(2, (x1 - x0) / 6))}" text-anchor="middle">${esc(pc.name)}</text>`;
    }),
  ];
  return doc(fabricWidthCm, mk.lengthCm + head + 1, `Cutting layout ${size}`, body.join(""));
}

/** Per piece: name, part, cut count and copies, for the factory pack's cutting table. */
export function cuttingTable(size: Size = store().measurements.size) {
  const pieces = piecesAt(size);
  return pieces.map((p) => ({ id: p.id, name: p.name, part: partOf(p), cut: copiesOf(p, pieces), areaCm2: p.areaCm2, grain: p.grain }));
}

/** Every piece as an AAMA DXF (mm), at one size or at several (a row of blocks per size), for Gerber / Lectra / CLO. */
export function exportDxf(sizes: Size[] = [store().measurements.size]): string {
  const spec = store().spec;
  return dxfAama(sizes.map((size) => {
    const { pieces, seams } = patternAt(size);
    return { size, pieces, seams, marks: pieceMarks(pieces, seams, spec.collar, spec.features?.closure, spec.cuff) };
  }), { style: styleName(spec) });
}

/** A short style name that fits on the smallest piece: "Oxford shirt", "Silk dress", "Wool trousers". */
export function styleName(spec: { garment?: string; fabric?: string }): string {
  const fabric = (spec.fabric ?? "").trim().split(/\s+/)[0] ?? "";
  const garment = (spec.garment ?? "garment").replace(/-/g, " ");
  const name = fabric && !garment.includes(fabric.toLowerCase()) ? `${fabric} ${garment}` : garment;
  return (name.charAt(0).toUpperCase() + name.slice(1).toLowerCase()).slice(0, 24);
}
