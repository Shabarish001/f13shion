// Piece textures for C's 3D drape and B's 2D view: part colour, print (in real cm) and placed F13 graphics.
// The canvas covers exactly the piece bbox: u = (x - x0) / (x1 - x0), v = (y - y0) / (y1 - y0), y down.
// Canvases are cached; an F13 graphic loads asynchronously, so subscribe with onTextureChange() to redraw then.
import type { Graphic, PartName, Piece, Print, Spec } from "../contract";
import { store } from "../store";

export { FALLBACK, partOf, partsOf, pieceLook, printedParts, svgAspect, svgDataUrl } from "./look";
import { partsOf, pieceLook, svgAspect, svgDataUrl, zoneRect } from "./look";

/** Piece ids that show a sketch part: recolouring the sleeve in the sketch recolours these. */
export const partToPieces = (part: PartName, pieces: Piece[] = store().pieces): string[] =>
  pieces.filter((p) => partsOf(p).includes(part)).map((p) => p.id);

// ---- F13 graphics as images ----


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
  } else if (print.type === "f13") {
    // F13's repeat tile at its real size, laid from the piece's own origin so left and right pieces meet at the
    // centre front. The tile loads asynchronously: until then the piece shows its colour, then redraws.
    const img = print.svg ? image(print.svg, piece.id) : null;
    if (!img) return;
    const tw = w * px, th = tw / svgAspect(print.svg!);
    for (let ty = Math.floor(y0 / (th / px)) * (th / px); ty < y1; ty += th / px)
      for (let tx = Math.floor(x0 / w) * w; tx < x1; tx += w) g.drawImage(img, toX(tx), toY(ty), tw + 0.5, th + 0.5);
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

/** A print, restricted to its zone (contract v2.5): clipped to the band / side, faded with an alpha ramp. */
function drawZoned(g: CanvasRenderingContext2D, print: Print, piece: Piece, px: number) {
  if (!print.zone) { drawPrint(g, print, piece, px); return; }
  const r = zoneRect(piece, print.zone);
  if (!r) return;
  const [x0, y0] = piece.bbox;
  const W = g.canvas.width, H = g.canvas.height;
  const layer = document.createElement("canvas");
  layer.width = W; layer.height = H;
  const l = layer.getContext("2d")!;
  drawPrint(l, print, piece, px);
  l.globalCompositeOperation = "destination-in";
  const rx = (r[0] - x0) * px, ry = (r[1] - y0) * px, rw = (r[2] - r[0]) * px, rh = (r[3] - r[1]) * px;
  if (print.zone.fade) {
    const grad = l.createLinearGradient(0, ry, 0, ry + rh);
    const up = print.zone.fade === "up";
    grad.addColorStop(0, `rgba(0,0,0,${up ? 0 : 1})`);
    grad.addColorStop(0.5, "rgba(0,0,0,0.9)");
    grad.addColorStop(1, `rgba(0,0,0,${up ? 1 : 0})`);
    l.fillStyle = grad;
  } else l.fillStyle = "#000";
  l.fillRect(rx, ry, rw, rh);
  g.drawImage(layer, 0, 0);
}

function drawGraphic(g: CanvasRenderingContext2D, gr: Graphic, piece: Piece, px: number) {
  const img = image(gr.svg, piece.id);
  if (!img) return;
  const w = gr.widthCm * px, h = w / svgAspect(gr.svg);
  g.save();
  if (gr.clip && piece.outline.length >= 3) {
    // v2.5: an engineered artwork is cut by the piece's own outline
    g.beginPath();
    piece.outline.forEach(([x, y], i) => (i ? g.lineTo : g.moveTo).call(g, (x - piece.bbox[0]) * px, (y - piece.bbox[1]) * px));
    g.closePath();
    g.clip();
  }
  g.translate((gr.x - piece.bbox[0]) * px, (gr.y - piece.bbox[1]) * px);
  g.rotate((gr.rotateDeg * Math.PI) / 180);
  g.drawImage(img, -w / 2, -h / 2, w, h);
  g.restore();
}

const cache = new Map<string, { key: string; canvas: HTMLCanvasElement }>();

/** A short fingerprint of a long string (FNV-1a over every char, plus its length). */
const prints = new Map<string, string>();   // tile -> fingerprint (a design has one or two tiles)
export function fingerprint(s: string): string {
  const hit = prints.get(s);
  if (hit) return hit;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  const fp = `${s.length}:${(h >>> 0).toString(36)}`;
  if (prints.size > 8) prints.clear();
  prints.set(s, fp);
  return fp;
}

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
  if (print) drawZoned(g, print, piece, pxPerCm);
  for (const gr of piece.graphics) drawGraphic(g, gr, piece, pxPerCm);
  return c;
}

/** The contract's texture call: the current look of a piece, cached until its colour, print, shape or graphics change. */
export function pieceTexture(pieceId: string, pxPerCm = 10): HTMLCanvasElement {
  const s = store();
  const piece = s.pieces.find((p) => p.id === pieceId);
  if (!piece) throw new Error(`pieceTexture: no piece "${pieceId}"`);
  const look = pieceLook(piece, s.spec);
  // an F13 tile is ~0.4 MB of SVG: the key holds its fingerprint, not the tile
  const lookKey = look.print?.svg ? { ...look, print: { ...look.print, svg: fingerprint(look.print.svg) } } : look;
  const key = JSON.stringify([piece.bbox, piece.grain, lookKey, piece.graphics.map((g) => [g.id, g.x, g.y, g.widthCm, g.rotateDeg, g.clip ? 1 : 0])]);
  const ck = `${pieceId}@${pxPerCm}`;
  const hit = cache.get(ck);
  if (hit && hit.key === key) return hit.canvas;
  const canvas = drawPieceTexture(piece, s.spec, pxPerCm);
  cache.set(ck, { key, canvas });
  return canvas;
}
