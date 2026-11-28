// F13 graphics in 3D, sharp: each graphic of a piece (the bee, a logo) is drawn again on its own small mesh, a
// patch of the piece's triangles under it that shares the piece's positions and normals (so it follows the
// cloth), with the SVG rasterised at up to 48 px/cm for that zone only. B's piece texture (10 px/cm) still has
// the graphic underneath; the patch covers it exactly. Two looks:
// - "print": flat ink on the fabric (matte, same relief as the cloth);
// - "embroidery": raised satin stitches (a normal map from the graphic's shape plus diagonal thread ridges)
//   with the sheen of thread.
import * as THREE from "three";
import type { Graphic } from "../contract";
import { svgAspect, svgDataUrl } from "../pattern/texture";
import type { PieceObject } from "./scene";

export type GraphicMode = "print" | "embroidery";

const PX_PER_CM = 48, MAX_PX = 2048;

interface Raster { color: THREE.CanvasTexture; normal: THREE.CanvasTexture | null }
const rasters = new Map<string, Raster>();

/** The graphic's colour texture (and, for embroidery, its normal map); filled in when the SVG has loaded. */
function raster(gr: Graphic, mode: GraphicMode, onReady: () => void): Raster {
  const key = `${mode}|${gr.widthCm}|${gr.svg}`;
  let r = rasters.get(key);
  if (r) { rasters.delete(key); rasters.set(key, r); return r; }   // most recently used last
  // a bounded cache: the oldest raster goes (three.js uploads a texture again if it is still drawn)
  while (rasters.size >= 16) {
    const [k0, old] = rasters.entries().next().value as [string, Raster];
    rasters.delete(k0);
    old.color.dispose(); old.normal?.dispose();
  }
  const aspect = svgAspect(gr.svg);
  const W = Math.min(MAX_PX, Math.ceil(gr.widthCm * PX_PER_CM)), H = Math.max(1, Math.round(W / aspect));
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const color = new THREE.CanvasTexture(c);
  color.colorSpace = THREE.SRGBColorSpace;
  color.anisotropy = 8;
  let normal: THREE.CanvasTexture | null = null;
  const nc = mode === "embroidery" ? document.createElement("canvas") : null;
  if (nc) {
    nc.width = W; nc.height = H;
    normal = new THREE.CanvasTexture(nc);
    normal.colorSpace = THREE.NoColorSpace;
  }
  r = { color, normal };
  rasters.set(key, r);
  const img = new Image();
  img.onload = () => {
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0, W, H);
    if (nc && normal) stitchRelief(g, nc, W, H);
    color.needsUpdate = true;
    if (normal) normal.needsUpdate = true;
    onReady();
  };
  img.src = svgDataUrl(gr.svg);
  return r;
}

/** Embroidery: height from the graphic's coverage (raised, rounded at its edges) plus satin ridges at 45°. */
function stitchRelief(g: CanvasRenderingContext2D, nc: HTMLCanvasElement, W: number, H: number) {
  const src = g.getImageData(0, 0, W, H).data;
  const a = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) a[i] = src[4 * i + 3] / 255;
  // round the edges: a small blur of the coverage
  const blur = (f: Float32Array, r: number) => {
    const out = new Float32Array(W * H), tmp = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < W) { s += f[y * W + xx]; n++; } }
      tmp[y * W + x] = s / n;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < H) { s += tmp[yy * W + x]; n++; } }
      out[y * W + x] = s / n;
    }
    return out;
  };
  const base = blur(a, 3);
  const period = PX_PER_CM * 0.14;   // one thread every 1.4 mm
  const h = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, ridge = 0.5 + 0.5 * Math.cos(((x + y) / period) * Math.PI * 2);
    h[i] = base[i] * 3 + a[i] * ridge * 0.9;
  }
  const ng = nc.getContext("2d")!, out = ng.createImageData(W, H);
  const at = (x: number, y: number) => h[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * 1.5, dy = (at(x, y + 1) - at(x, y - 1)) * 1.5, l = Math.hypot(dx, dy, 1), k = 4 * (y * W + x);
    out.data[k] = ((-dx / l) * 0.5 + 0.5) * 255;
    out.data[k + 1] = ((dy / l) * 0.5 + 0.5) * 255;
    out.data[k + 2] = ((1 / l) * 0.5 + 0.5) * 255;
    out.data[k + 3] = 255;
  }
  ng.putImageData(out, 0, 0);
}

/** One mesh per graphic of a piece, sharing the piece's position and normal buffers. */
export function graphicMeshes(o: PieceObject, mode: GraphicMode, onReady: () => void): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  // the piece's own (oriented) triangles, so the patch faces outwards like the cloth under it
  const f = o.flat.flat, T = (o.mesh.geometry.index?.array ?? o.flat.tris) as ArrayLike<number>, nv = f.length / 2;
  for (const gr of o.piece.graphics) {
    const w = gr.widthCm, h = w / svgAspect(gr.svg), r = (gr.rotateDeg * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
    const uv = new Float32Array(nv * 2);
    for (let i = 0; i < nv; i++) {
      const dx = f[2 * i] - gr.x, dy = f[2 * i + 1] - gr.y;
      uv[2 * i] = (dx * cs + dy * sn) / w + 0.5;
      uv[2 * i + 1] = 1 - ((-dx * sn + dy * cs) / h + 0.5);   // pattern y runs down, texture v up
    }
    const idx: number[] = [];
    for (let t = 0; t < T.length; t += 3) {
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (let k = 0; k < 3; k++) { const v = T[t + k]; u0 = Math.min(u0, uv[2 * v]); u1 = Math.max(u1, uv[2 * v]); v0 = Math.min(v0, uv[2 * v + 1]); v1 = Math.max(v1, uv[2 * v + 1]); }
      if (u1 > 0 && u0 < 1 && v1 > 0 && v0 < 1) idx.push(T[t], T[t + 1], T[t + 2]);
    }
    if (!idx.length) continue;
    const src = o.mesh.geometry;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", src.getAttribute("position"));
    geo.setAttribute("normal", src.getAttribute("normal"));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const ras = raster(gr, mode, onReady);
    ras.color.wrapS = ras.color.wrapT = THREE.ClampToEdgeWrapping;
    const emb = mode === "embroidery";
    const mat = new THREE.MeshPhysicalMaterial({
      map: ras.color, transparent: true, alphaTest: 0.04, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      roughness: emb ? 0.38 : 0.85, metalness: 0,
      ...(emb && ras.normal ? { normalMap: ras.normal, normalScale: new THREE.Vector2(1.2, 1.2), sheen: 1, sheenRoughness: 0.35, sheenColor: new THREE.Color(0xffffff) } : {}),
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `graphic:${o.piece.id}:${gr.id}`;
    mesh.renderOrder = 2;
    mesh.raycast = () => {};
    mesh.castShadow = false; mesh.receiveShadow = true;
    out.push(mesh);
  }
  return out;
}

/** Frees a graphic mesh (its geometry's own uv and index; the shared buffers and cached textures stay). */
export function disposeGraphicMesh(m: THREE.Mesh) {
  m.geometry.deleteAttribute("position");
  m.geometry.deleteAttribute("normal");
  m.geometry.dispose();
  (m.material as THREE.Material).dispose();
  m.removeFromParent();
}
