// The one place the 3D gets a piece texture. B's src/pattern/texture.ts wins when it exists (found at build
// time with import.meta.glob, so nothing breaks if it is missing); otherwise the mock texture from
// mocks/texture.ts plus the piece's graphics. /dev/3d can force the mock (5 cm grid + piece name) to check
// stretching and orientation: setDebugTexture(true).
import * as THREE from "three";
import type { Piece, Spec } from "../contract";
import { mockPieceTexture } from "../../mocks/texture";

type PieceTextureFn = (pieceId: string, pxPerCm?: number) => HTMLCanvasElement | OffscreenCanvas | ImageBitmap | HTMLImageElement;
type OnChange = (cb: (pieceIds: string[]) => void) => () => void;
const real = import.meta.glob("../pattern/texture.ts", { eager: true }) as Record<string, { pieceTexture?: PieceTextureFn; onTextureChange?: OnChange }>;
const mod = Object.values(real)[0];
const pieceTexture: PieceTextureFn | undefined = mod?.pieceTexture;

export const PX_PER_CM = 10;
let debug = false;
/** Force the mock texture (grid + piece name). */
export function setDebugTexture(on: boolean) { debug = on; }
export const textureSource = () => (pieceTexture && !debug ? "src/pattern/texture.ts" : "mocks/texture.ts");

/** B's texture tells when a late F13 graphic finished loading; the mock draws its own and needs no hook. */
export function onTextureChange(cb: (pieceIds: string[]) => void): () => void {
  return mod?.onTextureChange?.(cb) ?? (() => {});
}

/** Canvas texture for a piece; `onUpdate` fires when late content (graphics) lands. */
export function makePieceTexture(piece: Piece, spec: Spec, onUpdate?: () => void): THREE.Texture {
  let tex: THREE.Texture;
  if (pieceTexture && !debug) {
    let src: ReturnType<PieceTextureFn>;
    try { src = pieceTexture(piece.id, PX_PER_CM); } catch (e) { console.warn(`[3d] pieceTexture(${piece.id})`, e); src = mockPieceTexture(piece, spec, PX_PER_CM); }
    tex = src instanceof HTMLCanvasElement ? new THREE.CanvasTexture(src) : new THREE.Texture(src as HTMLImageElement);
    tex.needsUpdate = true;
  } else {
    const canvas = mockPieceTexture(piece, spec, PX_PER_CM);
    tex = new THREE.CanvasTexture(canvas);
    drawGraphics(canvas, piece, () => { tex.needsUpdate = true; onUpdate?.(); });
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Mock path only: B's real texture draws the graphics itself. */
function drawGraphics(canvas: HTMLCanvasElement, piece: Piece, done: () => void) {
  const [x0, y0] = piece.bbox;
  const g = canvas.getContext("2d")!;
  for (const gr of piece.graphics ?? []) {
    const url = URL.createObjectURL(new Blob([gr.svg], { type: "image/svg+xml" }));
    const img = new Image();
    img.onload = () => {
      const w = gr.widthCm * PX_PER_CM;
      const h = img.naturalWidth > 0 ? (w * img.naturalHeight) / img.naturalWidth : w;
      g.save();
      g.translate((gr.x - x0) * PX_PER_CM, (gr.y - y0) * PX_PER_CM);
      g.rotate((gr.rotateDeg * Math.PI) / 180);
      g.drawImage(img, -w / 2, -h / 2, w, h);
      g.restore();
      URL.revokeObjectURL(url);
      done();
    };
    img.onerror = () => { URL.revokeObjectURL(url); console.warn(`[3d] graphic ${gr.id} on ${piece.id} did not load`); };
    img.src = url;
  }
}
