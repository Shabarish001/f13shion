// Pure SVG for the pack's pattern pages (no React), from B's pieces, seams, marks and marker:
//   pieceArt   one piece at true scale: cut line, sewing line, notches cut into the seam allowance, grain line,
//              B's construction marks (pockets, buttons, buttonholes) and its label in the factory's language
//   tilePlan   all pieces (one copy each) packed on a paper canvas cut into printable tiles (A4 and Letter)
//   tileSvg    one tile, 1 unit = 1 cm with width/height in cm, so it prints at 100 %
//   mapSvg     the small assembly map of the tiles
//   markerSvg  the cutting marker on the fabric, pieces numbered (legend in the page)
// Every number is in cm, y down, like the contract.
import { cutLine, maxSa, notchSlit } from "../pattern/allowance";
import type { Piece, Seam, Spec } from "../contract";
import { computeLayout, copiesOf, type LayoutOptions, type Marker } from "../pattern/engine/layout";
import { marksSvg, pieceMarks } from "../pattern/marks";
import { svgAspect, svgDataUrl } from "../pattern/look";

const f = (v: number) => (Math.round(v * 100) / 100).toString();
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const FONT = `font-family="Helvetica, Arial, 'Noto Sans', 'Noto Sans SC', 'PingFang SC', sans-serif"`;
const pathOf = (p: Piece, dx = 0, dy = 0) => "M" + p.outline.map(([x, y]) => `${f(x + dx)},${f(y + dy)}`).join("L") + "Z";

/** Printable tile: fits inside A4 (186 × 269 mm) and Letter (192 × 251 mm) with the pack's page margins. */
export const TILE = { w: 17, h: 23 };

export interface PieceLabels {
  name: string; cut: string; size: string; sa: string; grain: string; note?: string;
  /** contract v2.5: a print on only part of this piece: the zone (piece cm) and its words ("flower print, bottom 50 %") */
  printZone?: { rect: [number, number, number, number]; label: string };
}

function inside(o: [number, number][], x: number, y: number) {
  let c = false;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
    const [xi, yi] = o[i], [xj, yj] = o[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Construction marks per piece id (B's): pocket placements, buttons, buttonholes. */
export function marksOf(pieces: Piece[], seams: Seam[], spec: Spec) {
  try { return pieceMarks(pieces, seams, spec.collar, spec.features?.closure, spec.cuff); } catch { return new Map(); }
}

/** Where pieceArt writes the name, in piece coordinates (a tile without it repeats the name). */
export function labelAt(p: Piece): [number, number] {
  const [x0, y0, x1, y1] = p.bbox;
  const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const fs = Math.max(0.6, Math.min(1.4, Math.min(w, h) / 10));
  return p.grain === "vertical" ? [cx - Math.min(w * 0.2, 4) + fs * 0.8, cy - fs] : [cx, cy - Math.min(h * 0.2, 2)];
}

/** A zoned print's area on the piece (contract v2.5): hatched, framed and labelled, so the factory knows where it goes. */
function zoneArt(l: PieceLabels, dx: number, dy: number): string {
  if (!l.printZone) return "";
  const [x0, y0, x1, y1] = l.printZone.rect;
  const id = `zh-${Math.round((x0 + dx) * 10)}-${Math.round((y0 + dy) * 10)}`;
  const fs = Math.max(0.7, Math.min(1.2, (x1 - x0) / 25));
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="1.2" height="1.2" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="1.2" stroke="#c2185b" stroke-width="0.08" opacity="0.5"/></pattern>` +
    `<rect x="${f(x0 + dx)}" y="${f(y0 + dy)}" width="${f(x1 - x0)}" height="${f(y1 - y0)}" fill="url(#${id})" stroke="#c2185b" stroke-width="0.08" stroke-dasharray="0.6 0.3"/>` +
    `<text x="${f(x0 + dx + 0.6)}" y="${f(y0 + dy + fs * 1.3)}" font-size="${f(fs)}" fill="#c2185b" ${FONT}>${esc(l.printZone.label)}</text>`;
}

/** One piece at true scale, offset by (dx, dy). */
export function pieceArt(p: Piece, marks: ReturnType<typeof marksOf>, l: PieceLabels, dx = 0, dy = 0): string {
  const d = pathOf(p, dx, dy);
  const [x0, y0, x1, y1] = p.bbox;
  const w = x1 - x0, h = y1 - y0;
  const cx = (x0 + x1) / 2 + dx, cy = (y0 + y1) / 2 + dy;
  const out: string[] = [
    // cut line = the sewing line offset by each edge's seam allowance (hems deeper), from B's allowance.ts
    `<path d="M${cutLine(p).map(([x, y]) => `${f(x + dx)},${f(y + dy)}`).join("L")}Z" fill="#fff" stroke="#111" stroke-width="0.1" stroke-linejoin="miter"/>`,
    `<path d="${d}" fill="#fbf7e6" stroke="#111" stroke-width="0.07" stroke-dasharray="0.5 0.3"/>`,
    marksSvg(marks.get(p.id) ?? [], dx, dy),
    ...p.graphics.map((g) => {
      const gw = g.widthCm, gh = gw / svgAspect(g.svg);
      const img = `<image href="${esc(svgDataUrl(g.svg))}" x="${f(g.x + dx - gw / 2)}" y="${f(g.y + dy - gh / 2)}" width="${f(gw)}" height="${f(gh)}" ` +
        `transform="rotate(${g.rotateDeg} ${f(g.x + dx)} ${f(g.y + dy)})"/>`;
      // contract v2.5: an engineered artwork is cut by the sewing line
      return g.clip ? `<clipPath id="clip-${esc(p.id)}-${esc(g.id)}"><path d="${d}"/></clipPath><g clip-path="url(#clip-${esc(p.id)}-${esc(g.id)})">${img}</g>` : img;
    }),
    zoneArt(l, dx, dy),
  ];
  // notches: a 1 cm cut across the cut line, square to the edge
  // the slit is B's (notchSlit: from the cut line in, at that edge's own allowance); drawn 0.4 cm past the cut line
  for (const n of p.notches) {
    const [[cx0, cy0], [ix, iy]] = notchSlit(p, n);
    const L = Math.hypot(cx0 - ix, cy0 - iy) || 1, ux = (cx0 - ix) / L, uy = (cy0 - iy) / L;
    out.push(`<line x1="${f(ix + dx)}" y1="${f(iy + dy)}" x2="${f(cx0 + dx + ux * 0.4)}" y2="${f(cy0 + dy + uy * 0.4)}" stroke="#111" stroke-width="0.14"/>`);
  }
  // grain line: long double arrow, labelled
  const vertical = p.grain === "vertical";
  const L = Math.max(4, (vertical ? h : w) * 0.6);
  const head = Math.min(1, L / 6);
  const fs = Math.max(0.6, Math.min(1.4, Math.min(w, h) / 10));
  if (vertical) {
    const gx = cx - Math.min(w * 0.2, 4);
    out.push(`<path d="M${f(gx)},${f(cy - L / 2)}V${f(cy + L / 2)}M${f(gx - head / 2)},${f(cy - L / 2 + head)}L${f(gx)},${f(cy - L / 2)}L${f(gx + head / 2)},${f(cy - L / 2 + head)}` +
      `M${f(gx - head / 2)},${f(cy + L / 2 - head)}L${f(gx)},${f(cy + L / 2)}L${f(gx + head / 2)},${f(cy + L / 2 - head)}" stroke="#111" stroke-width="0.09" fill="none"/>`);
    out.push(`<text x="${f(gx - 0.35)}" y="${f(cy + L / 2 - head * 2)}" font-size="${f(fs * 0.55)}" transform="rotate(-90 ${f(gx - 0.35)} ${f(cy + L / 2 - head * 2)})">${esc(l.grain)}</text>`);
  } else {
    const gy = cy + Math.min(h * 0.25, 3);
    out.push(`<path d="M${f(cx - L / 2)},${f(gy)}H${f(cx + L / 2)}M${f(cx - L / 2 + head)},${f(gy - head / 2)}L${f(cx - L / 2)},${f(gy)}L${f(cx - L / 2 + head)},${f(gy + head / 2)}` +
      `M${f(cx + L / 2 - head)},${f(gy - head / 2)}L${f(cx + L / 2)},${f(gy)}L${f(cx + L / 2 - head)},${f(gy + head / 2)}" stroke="#111" stroke-width="0.09" fill="none"/>`);
    out.push(`<text x="${f(cx - L / 2 + head * 1.5)}" y="${f(gy - 0.3)}" font-size="${f(fs * 0.55)}">${esc(l.grain)}</text>`);
  }
  // label, in the middle of the piece
  const tx = vertical ? cx - Math.min(w * 0.2, 4) + fs * 0.8 : cx;
  const anchor = vertical ? "start" : "middle";
  const ty = vertical ? cy - fs : cy - Math.min(h * 0.2, 2);
  out.push(`<text x="${f(tx)}" y="${f(ty)}" font-size="${f(fs)}" font-weight="700" text-anchor="${anchor}">${esc(l.name)}</text>`);
  out.push(`<text x="${f(tx)}" y="${f(ty + fs * 1.15)}" font-size="${f(fs * 0.75)}" font-weight="700" text-anchor="${anchor}">${esc(l.cut)} · ${esc(l.size)}</text>`);
  out.push(`<text x="${f(tx)}" y="${f(ty + fs * 2.05)}" font-size="${f(fs * 0.55)}" text-anchor="${anchor}">${esc(l.sa)}</text>`);
  if (l.note) out.push(`<text x="${f(tx)}" y="${f(ty + fs * 2.8)}" font-size="${f(fs * 0.5)}" font-style="italic" text-anchor="${anchor}">${esc(l.note)}</text>`);
  return `<g data-piece="${esc(p.id)}">${out.join("")}</g>`;
}

// ---------- the paper canvas, cut into tiles ----------

export interface TilePlan {
  cols: number; rows: number; width: number; height: number;
  at: Map<string, [number, number]>;          // piece id -> (dx, dy) on the canvas
  tiles: { c: number; r: number; ids: string[] }[];   // only the tiles a piece touches
}

const colName = (c: number) => String.fromCharCode(65 + c);
export const tileName = (c: number, r: number) => `${colName(c)}${r + 1}`;

/** Packs one copy of each piece on a canvas some tiles wide and keeps the tiles that hold paper. */
export function tilePlan(pieces: Piece[]): TilePlan {
  const one = pieces.map((p) => ({ ...p, pattern: `one:${p.id}`, cutInFabric: 1 }));
  const widest = Math.max(...pieces.map((p) => p.bbox[2] - p.bbox[0] + 2 * maxSa(p) + 2));
  let best: TilePlan | null = null;
  for (let cols = Math.max(1, Math.ceil(widest / TILE.w)); cols <= Math.max(6, Math.ceil(widest / TILE.w)); cols++) {
    const mk = computeLayout(one, cols * TILE.w - 1, {}, { allowFlip: false });
    const at = new Map<string, [number, number]>();
    for (const pl of mk.placements) at.set(pl.pieceId, [pl.dx + 0.5, pl.dy + 0.5]);
    const height = mk.lengthCm + 1;
    const rows = Math.ceil(height / TILE.h);
    const tiles: TilePlan["tiles"] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const tx0 = c * TILE.w, ty0 = r * TILE.h;
      const ids = pieces.filter((p) => {
        const [dx, dy] = at.get(p.id) ?? [0, 0];
        const sa = maxSa(p) + 0.5;
        return p.bbox[0] - sa + dx < tx0 + TILE.w && p.bbox[2] + sa + dx > tx0 && p.bbox[1] - sa + dy < ty0 + TILE.h && p.bbox[3] + sa + dy > ty0;
      }).map((p) => p.id);
      if (ids.length) tiles.push({ c, r, ids });
    }
    const plan = { cols, rows, width: cols * TILE.w, height: rows * TILE.h, at, tiles };
    if (!best || tiles.length < best.tiles.length) best = plan;
  }
  return best!;
}

/** One printable tile. `art` maps piece id -> its pieceArt at (0, 0); each is translated onto the canvas. */
export function tileSvg(plan: TilePlan, tile: TilePlan["tiles"][number], art: Map<string, string>, caption: string,
  pieces: Piece[] = [], stamp: (id: string) => string = () => ""): string {
  const { w, h } = TILE;
  const x0 = tile.c * w, y0 = tile.r * h;
  const name = tileName(tile.c, tile.r);
  const body = tile.ids.map((id) => {
    const [dx, dy] = plan.at.get(id)!;
    return `<g transform="translate(${f(dx)} ${f(dy)})">${art.get(id) ?? ""}</g>`;
  }).join("");
  // a piece whose label is on another page gets its name repeated here, inside the part of it on this page
  const stamps = tile.ids.map((id) => {
    const p = pieces.find((q) => q.id === id);
    const text = stamp(id);
    if (!p || !text) return "";
    const [dx, dy] = plan.at.get(id)!;
    const [lx, ly] = labelAt(p);
    if (lx + dx > x0 + 1 && lx + dx < x0 + w - 3 && ly + dy > y0 + 1 && ly + dy < y0 + h - 1) return "";
    // the middle of the visible part, nudged until it is inside the piece
    const vx0 = Math.max(x0 + 1, p.bbox[0] + dx), vx1 = Math.min(x0 + w - 1, p.bbox[2] + dx);
    const vy0 = Math.max(y0 + 1.5, p.bbox[1] + dy), vy1 = Math.min(y0 + h - 1.5, p.bbox[3] + dy);
    for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.3], [0.5, 0.7], [0.3, 0.5], [0.7, 0.5], [0.3, 0.3], [0.7, 0.7], [0.3, 0.7], [0.7, 0.3]]) {
      const px = vx0 + (vx1 - vx0) * fx, py = vy0 + (vy1 - vy0) * fy;
      if (inside(p.outline, px - dx, py - dy)) {
        return `<text x="${f(px)}" y="${f(py)}" font-size="0.6" fill="#555" text-anchor="middle">${esc(text)}</text>`;
      }
    }
    return "";
  }).join("");
  // the neighbours' names at each edge, to butt the pages together
  const nb = (dc: number, dr: number) => {
    const c = tile.c + dc, r = tile.r + dr;
    return plan.tiles.some((t) => t.c === c && t.r === r) ? tileName(c, r) : "";
  };
  const edge = [
    [x0 + w / 2, y0 + 0.7, nb(0, -1), 0], [x0 + w / 2, y0 + h - 0.35, nb(0, 1), 0],
    [x0 + 0.7, y0 + h / 2, nb(-1, 0), -90], [x0 + w - 0.7, y0 + h / 2, nb(1, 0), 90],
  ].filter(([, , n]) => n).map(([x, y, n, rot]) =>
    `<text x="${f(x as number)}" y="${f(y as number)}" font-size="0.55" fill="#555" text-anchor="middle" transform="rotate(${rot} ${f(x as number)} ${f(y as number)})">▸ ${esc(n as string)}</text>`).join("");
  const ticks = [[x0, y0], [x0 + w, y0], [x0, y0 + h], [x0 + w, y0 + h]].map(([x, y]) =>
    `<path d="M${f(x - 0.8)},${f(y)}H${f(x + 0.8)}M${f(x)},${f(y - 0.8)}V${f(y + 0.8)}" stroke="#111" stroke-width="0.04"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}cm" height="${h}cm" viewBox="${f(x0)} ${f(y0)} ${w} ${h}" ${FONT}>` +
    `<title>${esc(caption)} ${name}</title>` +
    `<text x="${f(x0 + w / 2)}" y="${f(y0 + h / 2 + 2.5)}" font-size="7" font-weight="700" fill="#000" fill-opacity="0.06" text-anchor="middle">${name}</text>` +
    body + stamps +
    `<rect x="${f(x0 + 0.02)}" y="${f(y0 + 0.02)}" width="${f(w - 0.04)}" height="${f(h - 0.04)}" fill="none" stroke="#888" stroke-width="0.03" stroke-dasharray="0.3 0.3"/>` +
    ticks + edge +
    `<text x="${f(x0 + 0.4)}" y="${f(y0 + 0.75)}" font-size="0.55" font-weight="700">${name}</text>` +
    `</svg>`;
}

/** The assembly map: the canvas scaled down, tiles drawn and named, pieces outlined. */
export function mapSvg(plan: TilePlan, pieces: Piece[], names: Map<string, string>): string {
  const pad = 1;
  const outlines = pieces.map((p) => {
    const [dx, dy] = plan.at.get(p.id) ?? [0, 0];
    const [x0, y0, x1, y1] = p.bbox;
    const fs = Math.max(1.4, Math.min(3.5, (x1 - x0) / 6));
    return `<path d="${pathOf(p, dx, dy)}" fill="#fbf7e6" stroke="#333" stroke-width="0.25"/>` +
      `<text x="${f((x0 + x1) / 2 + dx)}" y="${f((y0 + y1) / 2 + dy)}" font-size="${f(fs)}" text-anchor="middle">${esc(names.get(p.id) ?? p.name)}</text>`;
  }).join("");
  const grid = plan.tiles.map((t) =>
    `<rect x="${t.c * TILE.w}" y="${t.r * TILE.h}" width="${TILE.w}" height="${TILE.h}" fill="none" stroke="#2f5bd3" stroke-width="0.3"/>` +
    `<text x="${t.c * TILE.w + 1}" y="${t.r * TILE.h + 3.5}" font-size="3" font-weight="700" fill="#2f5bd3">${tileName(t.c, t.r)}</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${plan.width + 2 * pad} ${plan.height + 2 * pad}" ${FONT}>${outlines}${grid}</svg>`;
}

/** The test square: 10 × 10 cm, to check the printer scale. */
export const testSquareSvg = (label: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="11cm" height="11cm" viewBox="-0.5 -0.5 11 11" ${FONT}>` +
  `<rect x="0" y="0" width="10" height="10" fill="none" stroke="#111" stroke-width="0.05"/>` +
  Array.from({ length: 9 }, (_, i) => `<path d="M${i + 1},0v0.6M${i + 1},10v-0.6M0,${i + 1}h0.6M10,${i + 1}h-0.6" stroke="#111" stroke-width="0.03"/>`).join("") +
  `<text x="5" y="5.3" font-size="0.8" text-anchor="middle" font-weight="700">10 × 10 cm</text>` +
  `<text x="5" y="6.3" font-size="0.5" text-anchor="middle">${esc(label)}</text></svg>`;

/** A sample stretch of cut line, sewing line and notch, for the legend. */
export const legendSvg = (kind: "cut" | "sew" | "notch" | "grain" | "button" | "hole" | "place") => {
  const body = {
    cut: `<line x1="0.2" y1="1" x2="3.8" y2="1" stroke="#111" stroke-width="0.1"/>`,
    sew: `<line x1="0.2" y1="1" x2="3.8" y2="1" stroke="#111" stroke-width="0.07" stroke-dasharray="0.5 0.3"/>`,
    notch: `<line x1="0.2" y1="0.8" x2="3.8" y2="0.8" stroke="#111" stroke-width="0.1"/><line x1="2" y1="0.3" x2="2" y2="1.4" stroke="#111" stroke-width="0.14"/>`,
    grain: `<path d="M0.3,1H3.7M0.9,0.7L0.3,1L0.9,1.3M3.1,0.7L3.7,1L3.1,1.3" stroke="#111" stroke-width="0.09" fill="none"/>`,
    button: `<circle cx="2" cy="1" r="0.55" fill="none" stroke="#111" stroke-width="0.08"/>`,
    hole: `<line x1="1.25" y1="1" x2="2.75" y2="1" stroke="#111" stroke-width="0.12"/>`,
    place: `<rect x="0.6" y="0.4" width="2.8" height="1.2" fill="none" stroke="#111" stroke-width="0.08" stroke-dasharray="0.6 0.3"/>`,
  }[kind];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="4cm" height="2cm" viewBox="0 0 4 2">${body}</svg>`;
};

// ---------- the marker ----------

export function markerOf(pieces: Piece[], fabricWidthCm: number, moves: Record<string, [number, number]> = {}, opts?: LayoutOptions): Marker {
  return computeLayout(pieces, fabricWidthCm, moves, opts);
}

/** The marker drawn to fit the page: fabric, selvedges, 10 cm ticks, pieces numbered. */
export function markerSvg(mk: Marker, pieces: Piece[], number: Map<string, number>, words: { selvedge: string; length: string; width: string }): string {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const W = mk.fabricWidthCm, L = mk.lengthCm;
  // length runs left to right (as on the cutting table), width top to bottom: x = dy, y = dx
  const pad = 8;
  const body: string[] = [`<rect x="0" y="0" width="${L}" height="${W}" fill="#f4f4f4" stroke="#111" stroke-width="0.4"/>`];
  for (let x = 10; x < L; x += 10) body.push(`<path d="M${x},0v${x % 50 ? 1.5 : 3}M${x},${W}v${x % 50 ? -1.5 : -3}" stroke="#111" stroke-width="0.25"/>` +
    (x % 50 ? "" : `<text x="${x}" y="${W + 4.5}" font-size="3" text-anchor="middle">${x}</text>`));
  for (const pl of mk.placements) {
    const p = byId.get(pl.pieceId);
    if (!p) continue;
    const pts = p.outline.map(([x, y]) => `${f(y + pl.dy)},${f(x + pl.dx)}`).join("L");
    const [x0, y0, x1, y1] = p.bbox;
    const cx = (y0 + y1) / 2 + pl.dy, cy = (x0 + x1) / 2 + pl.dx;
    const fs = Math.max(3, Math.min(7, Math.min(x1 - x0, y1 - y0) / 3));
    const cut = cutLine(p).map(([x, y]) => `${f(y + pl.dy)},${f(x + pl.dx)}`).join("L");
    const pieceArtSvg = `<path d="M${cut}Z" fill="#e6e6e6" stroke="#999" stroke-width="0.15"/>` +
      `<path d="M${pts}Z" fill="#fbf7e6" stroke="#111" stroke-width="0.3"/>`;
    body.push((pl.rot === 180 ? `<g transform="rotate(180 ${f(cx)} ${f(cy)})">${pieceArtSvg}</g>` : pieceArtSvg) +
      `<text x="${f(cx)}" y="${f(cy + fs * 0.35)}" font-size="${f(fs)}" font-weight="700" text-anchor="middle">${number.get(p.id) ?? "?"}</text>`);
  }
  body.push(`<text x="0" y="-2" font-size="3.2">${esc(words.selvedge)}</text>`,
    `<text x="0" y="${W + 4.5}" font-size="3.2" text-anchor="start">0</text>`,
    `<text x="${L}" y="-2" font-size="3.2" text-anchor="end">${esc(words.length)} ${L} cm →</text>`,
    `<text x="${L + 2}" y="${W / 2}" font-size="3.2" transform="rotate(90 ${L + 2} ${W / 2})" text-anchor="middle">${esc(words.width)} ${W} cm</text>`,
    `<text x="0" y="${W + 9}" font-size="3.2">${esc(words.selvedge)}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-2} ${-pad} ${L + pad} ${W + pad + 4}" ${FONT}>${body.join("")}</svg>`;
}

/** Copies of a piece in one garment (B's rule: cutInFabric counts the whole pattern, shared by its pieces). */
export const copies = (p: Piece, pieces: Piece[]) => copiesOf(p, pieces);
