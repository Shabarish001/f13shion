// Piece textures for C's 3D drape and B's 2D view: part colour, print (in real cm) and placed F13 graphics.
// The canvas covers exactly the piece bbox: u = (x - x0) / (x1 - x0), v = (y - y0) / (y1 - y0), y down.
// Canvases are cached; an F13 graphic loads asynchronously, so subscribe with onTextureChange() to redraw then.
import type { Graphic, PartName, Piece, Print, Spec } from "../contract";
import { store } from "../store";

// Sketch parts each pattern piece shows, most specific first: a yoke takes spec.colors.yoke when the design
// gives it one (contract v2), else the body colour. Binding strips are cut from the body fabric.
const PARTS_OF_PATTERN: Record<string, PartName[]> = {
  front: ["body"], back: ["body"], yoke: ["yoke", "body"], loop: ["body"], neck_binding: ["body"], armhole_binding: ["body"],
  sleeve: ["sleeve", "body"], patch: ["sleeve", "body"], cuff: ["cuff", "sleeve", "body"],
  collar: ["collar", "body"], collar_stand: ["collar", "body"], pocket: ["pocket", "body"], pocket_flap: ["pocket", "body"],
  sleeve_placket: ["placket", "sleeve", "body"],
  // other garments (engine/garments.ts): a dress's bodice and skirt, trouser legs, bands, hood, facings
  bodice_front: ["bodice", "body"], bodice_back: ["bodice", "body"], skirt_front: ["skirt", "body"], skirt_back: ["skirt", "body"],
  leg_front: ["leg", "body"], leg_back: ["leg", "body"], waistband: ["waistband", "belt", "body"], neckband: ["collar", "body"],
  hood: ["hood", "body"], facing: ["lapel", "body"],
  fly_facing: ["leg", "body"], fly_shield: ["leg", "body"], pocket_facing: ["leg", "body"], pocket_bag: ["lining", "pocket", "body"],
  tie: ["belt", "waistband", "body"],
};
const FALLBACK = "#f5f5f2";

const partsOf = (piece: Pick<Piece, "pattern">): PartName[] => PARTS_OF_PATTERN[piece.pattern] ?? ["body"];
export const partOf = (piece: Pick<Piece, "pattern">): PartName => partsOf(piece)[0];

/** Piece ids that show a sketch part: recolouring the sleeve in the sketch recolours these. */
export const partToPieces = (part: PartName, pieces: Piece[] = store().pieces): string[] =>
  pieces.filter((p) => partsOf(p).includes(part)).map((p) => p.id);

export function pieceLook(piece: Piece, spec: Spec): { color: string; print?: Print } {
  // The whole garment is cut from one fabric: a piece takes the look of its most specific part that the design gives
  // a colour or a print, so a striped body stripes the sleeves, pocket, cuffs and collar too, while a contrast part
  // (a white collar, a plain cuff colour) stays plain in its own colour.
  const parts = partsOf(piece);
  const own = parts.find((part) => spec.colors?.[part] || spec.prints?.[part]);
  if (!own) return { color: FALLBACK };
  const color = spec.colors?.[own] ?? parts.slice(parts.indexOf(own) + 1).map((part) => spec.colors?.[part]).find(Boolean) ?? FALLBACK;
  return { color, print: spec.prints?.[own] };
}

// ---- F13 graphics as images ----

/** Width / height of an SVG, from its viewBox or width and height attributes (1 when unknown). */
export function svgAspect(svg: string): number {
  const vb = svg.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (vb && +vb[1] > 0 && +vb[2] > 0) return +vb[1] / +vb[2];
  const w = svg.match(/<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i), h = svg.match(/<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i);
  return w && h && +w[1] > 0 && +h[1] > 0 ? +w[1] / +h[1] : 1;
}

/** As an image URL: an SVG loaded through <img> or <image> can't run scripts, so F13 output is safe to show. */
export function svgDataUrl(svg: string): string {
  const withNs = /xmlns=/.test(svg) ? svg : svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(withNs);
}

const images = new Map<string, HTMLImageElement>();
const listeners = new Set<(pieceIds: string[]) => void>();
const waiting = new Map<string, Set<string>>();   // svg -> piece ids whose texture lacks it

function image(svg: string, pieceId: string): HTMLImageElement | null {
  let img = images.get(svg);
  if (!img) {
    img = new Image();
    img.onload = () => {
      const ids = [...(waiting.get(svg) ?? [])];
      waiting.delete(svg);
      for (const id of ids) for (const k of cache.keys()) if (k.startsWith(id + "@")) cache.delete(k);
      if (ids.length) listeners.forEach((cb) => cb(ids));
    };
    img.src = svgDataUrl(svg);
    images.set(svg, img);
  }
  if (img.complete && img.naturalWidth > 0) return img;
  if (!waiting.has(svg)) waiting.set(svg, new Set());
  waiting.get(svg)!.add(pieceId);
  return null;
}

/** Called with the piece ids whose texture changed after an F13 graphic finished loading. Returns unsubscribe. */
export function onTextureChange(cb: (pieceIds: string[]) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// ---- drawing ----

function drawPrint(g: CanvasRenderingContext2D, print: Print, piece: Piece, px: number) {
  const [x0, y0, x1, y1] = piece.bbox;
  const w = Math.max(print.widthCm, 0.2);
  const cols = print.colors.length ? print.colors : ["#ffffff", "#333333"];
  const along = piece.grain === "vertical";   // stripes follow the fabric's warp
  const toX = (x: number) => (x - x0) * px, toY = (y: number) => (y - y0) * px;
  if (print.type === "stripes" || print.type === "check") {
    const bands = (vertical: boolean, alpha: number) => {
      g.globalAlpha = alpha;
      const [lo, hi] = vertical ? [x0, x1] : [y0, y1];
      for (let k = Math.floor(lo / w); k * w < hi; k++) {
        g.fillStyle = cols[((k % cols.length) + cols.length) % cols.length];
        if (vertical) g.fillRect(toX(k * w), 0, w * px + 0.5, (y1 - y0) * px);
        else g.fillRect(0, toY(k * w), (x1 - x0) * px, w * px + 0.5);
      }
      g.globalAlpha = 1;
    };
    bands(along, 1);
    if (print.type === "check") bands(!along, 0.5);
  } else if (print.type === "dots") {
    g.fillStyle = cols[0];
    g.fillRect(0, 0, (x1 - x0) * px, (y1 - y0) * px);
    g.fillStyle = cols[1] ?? "#333333";
    const step = w * 2;
    for (let y = Math.floor(y0 / step) * step; y <= y1 + step; y += step)
      for (let x = Math.floor(x0 / step) * step; x <= x1 + step; x += step) {
        const off = Math.round(y / step) % 2 ? step / 2 : 0;   // staggered rows
        g.beginPath(); g.arc(toX(x + off), toY(y), (w / 2) * px, 0, Math.PI * 2); g.fill();
      }
  }
}

function drawGraphic(g: CanvasRenderingContext2D, gr: Graphic, piece: Piece, px: number) {
  const img = image(gr.svg, piece.id);
  if (!img) return;
  const w = gr.widthCm * px, h = w / svgAspect(gr.svg);
  g.save();
  g.translate((gr.x - piece.bbox[0]) * px, (gr.y - piece.bbox[1]) * px);
  g.rotate((gr.rotateDeg * Math.PI) / 180);
  g.drawImage(img, -w / 2, -h / 2, w, h);
  g.restore();
}

const cache = new Map<string, { key: string; canvas: HTMLCanvasElement }>();

/** Draws onto a new canvas; no caching. For the cached version C uses, call pieceTexture(). */
export function drawPieceTexture(piece: Piece, spec: Spec, pxPerCm = 10): HTMLCanvasElement {
  const [x0, y0, x1, y1] = piece.bbox;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil((x1 - x0) * pxPerCm));
  c.height = Math.max(1, Math.ceil((y1 - y0) * pxPerCm));
  const g = c.getContext("2d")!;
  const { color, print } = pieceLook(piece, spec);
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  if (print) drawPrint(g, print, piece, pxPerCm);
  for (const gr of piece.graphics) drawGraphic(g, gr, piece, pxPerCm);
  return c;
}

/** The contract's texture call: the current look of a piece, cached until its colour, print, shape or graphics change. */
export function pieceTexture(pieceId: string, pxPerCm = 10): HTMLCanvasElement {
  const s = store();
  const piece = s.pieces.find((p) => p.id === pieceId);
  if (!piece) throw new Error(`pieceTexture: no piece "${pieceId}"`);
  const look = pieceLook(piece, s.spec);
  const key = JSON.stringify([piece.bbox, piece.grain, look, piece.graphics.map((g) => [g.id, g.x, g.y, g.widthCm, g.rotateDeg])]);
  const ck = `${pieceId}@${pxPerCm}`;
  const hit = cache.get(ck);
  if (hit && hit.key === key) return hit.canvas;
  const canvas = drawPieceTexture(piece, s.spec, pxPerCm);
  cache.set(ck, { key, canvas });
  return canvas;
}
