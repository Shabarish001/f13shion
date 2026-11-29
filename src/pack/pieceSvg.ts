// True-scale SVG of one pattern piece, from B's geometry (cm, y down). 1 user unit = 1 cm and the root has
// width/height in cm, so it prints and cuts at 100 %. Sewing line solid, cut line = sewing line + seam allowance
// (drawn as a wide stroke behind it), notches, grainline and the piece's name. B can replace this with the
// engine's own export; the pack only needs a URL per piece.
import type { Piece } from "../contract";
import { cutLine, maxSa, notchSlit, saLabel } from "../pattern/allowance";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function pieceSvg(p: Piece, label = p.name): string {
  const pad = maxSa(p) + 1.5;
  const [x0, y0, x1, y1] = p.bbox;
  const vx = x0 - pad, vy = y0 - pad, vw = x1 - x0 + pad * 2, vh = y1 - y0 + pad * 2;
  const d = `M${p.outline.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join("L")}Z`;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const len = Math.min(p.grain === "vertical" ? y1 - y0 : x1 - x0, 30) * 0.6;
  const [gx0, gy0, gx1, gy1] = p.grain === "vertical" ? [cx, cy - len / 2, cx, cy + len / 2] : [cx - len / 2, cy, cx + len / 2, cy];
  const font = Math.max(0.8, Math.min(2, Math.min(x1 - x0, y1 - y0) / 8));
  const notches = p.notches.map((n) => {
    const [[ax, ay], [bx, by]] = notchSlit(p, n);
    return `<line x1="${ax.toFixed(2)}" y1="${ay.toFixed(2)}" x2="${bx.toFixed(2)}" y2="${by.toFixed(2)}" stroke="#111" stroke-width="0.14"/>`;
  }).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${vw.toFixed(2)}cm" height="${vh.toFixed(2)}cm" viewBox="${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}">
<title>${esc(label)}: true scale, 1 unit = 1 cm</title>
<path d="M${cutLine(p).map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join("L")}Z" fill="#fff" stroke="#111" stroke-width="0.08"/>
<path d="${d}" fill="none" stroke="#111" stroke-width="0.08" stroke-dasharray="0.6 0.3"/>
${notches}
<line x1="${gx0}" y1="${gy0}" x2="${gx1}" y2="${gy1}" stroke="#111" stroke-width="0.1" marker-end="url(#a)" marker-start="url(#a)"/>
<defs><marker id="a" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#111"/></marker></defs>
<text x="${cx}" y="${cy - len / 2 - font}" font-family="sans-serif" font-size="${font}" text-anchor="middle">${esc(label)} · cut ${p.cutInFabric}</text>
<text x="${cx}" y="${cy + len / 2 + font * 1.6}" font-family="sans-serif" font-size="${font * 0.7}" text-anchor="middle">SA ${esc(saLabel(p))} · ${esc(p.id)}</text>
</svg>`;
}

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
