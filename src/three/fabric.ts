// What the cloth looks like: a fine weave relief (a normal map drawn in a canvas, per spec.fabric), sheen and
// roughness per fabric, and a material whose inside face is a little darker than the outside.
import * as THREE from "three";

export type Weave = "oxford" | "poplin" | "linen" | "silk" | "satin" | "denim" | "knit" | "wool";

/** The weave a fabric description most likely has. Anything unknown reads as poplin (plain shirting). */
export function weaveOf(fabric: string | undefined): Weave {
  const f = (fabric ?? "").toLowerCase();
  if (/oxford|chambray/.test(f)) return "oxford";
  if (/linen|lino|leinen/.test(f)) return "linen";
  if (/satin|charmeuse|duchess/.test(f)) return "satin";           // the only shiny one
  if (/silk|seda|seide|chiffon|crepe|crêpe|georgette|viscose|rayon/.test(f)) return "silk";   // matte silk, crêpe
  if (/denim|twill|drill|chino/.test(f)) return "denim";
  if (/jersey|knit|punto|rib|fleece|sweat/.test(f)) return "knit";
  if (/wool|lana|tweed|flannel|cashmere/.test(f)) return "wool";
  return "poplin";
}

/** Material look per weave. tileCm: real size of one normal-map tile. */
/** spec: specular intensity (cloth scatters light: low, so it never reads as plastic; only satin keeps a gloss). */
const LOOK: Record<Weave, { tileCm: number; normal: number; roughness: number; sheen: number; sheenRoughness: number; spec: number }> = {
  oxford: { tileCm: 2.4, normal: 0.55, roughness: 0.9, sheen: 0.45, sheenRoughness: 0.75, spec: 0.25 },
  poplin: { tileCm: 1.6, normal: 0.3, roughness: 0.82, sheen: 0.45, sheenRoughness: 0.65, spec: 0.3 },
  linen: { tileCm: 3.2, normal: 0.75, roughness: 0.95, sheen: 0.3, sheenRoughness: 0.85, spec: 0.2 },
  silk: { tileCm: 1.2, normal: 0.35, roughness: 0.9, sheen: 0.3, sheenRoughness: 0.75, spec: 0.12 },
  satin: { tileCm: 1.2, normal: 0.12, roughness: 0.38, sheen: 1.0, sheenRoughness: 0.3, spec: 0.8 },
  denim: { tileCm: 2.0, normal: 0.7, roughness: 0.94, sheen: 0.25, sheenRoughness: 0.8, spec: 0.15 },
  knit: { tileCm: 1.8, normal: 0.6, roughness: 0.94, sheen: 0.4, sheenRoughness: 0.8, spec: 0.15 },
  wool: { tileCm: 2.6, normal: 0.65, roughness: 0.97, sheen: 0.6, sheenRoughness: 0.9, spec: 0.1 },
};
export const lookOf = (w: Weave) => LOOK[w];

/**
 * How each fabric moves in the cloth simulation. bend: pull back to the drape's shape (stiffness of the cloth);
 * compress: share of a squeezed edge pushed back (low = it folds and wrinkles easily); stretch: share of a
 * stretched edge pulled back each pass (low = elastic); maxStretch: hard strain limit; damp: velocity kept per
 * substep (low = it stops swinging sooner); weight: gravity factor (heavier cloth hangs straighter); cling: how
 * much the cloth below the hips falls in towards the legs, cm/s² (a low drape coefficient: silk hugs, denim stands).
 */
export interface FabricPhysics { bend: number; compress: number; stretch: number; maxStretch: number; damp: number; weight: number; cling: number }

const PHYSICS: Record<Weave, FabricPhysics> = {
  poplin: { bend: 0.14, compress: 0.25, stretch: 1, maxStretch: 1.3, damp: 0.992, weight: 1, cling: 0 },      // the default
  oxford: { bend: 0.2, compress: 0.3, stretch: 1, maxStretch: 1.25, damp: 0.99, weight: 1.1, cling: 0 },
  linen: { bend: 0.24, compress: 0.1, stretch: 1, maxStretch: 1.2, damp: 0.985, weight: 1.1, cling: 0 },      // creases
  silk: { bend: 0.04, compress: 0.15, stretch: 1, maxStretch: 1.25, damp: 0.995, weight: 0.8, cling: 0 },     // falls loose
  satin: { bend: 0.05, compress: 0.15, stretch: 1, maxStretch: 1.25, damp: 0.995, weight: 0.9, cling: 0 },
  denim: { bend: 0.6, compress: 0.55, stretch: 1, maxStretch: 1.15, damp: 0.98, weight: 1.6, cling: 0 },      // stiff, heavy
  knit: { bend: 0.1, compress: 0.3, stretch: 0.92, maxStretch: 1.4, damp: 0.99, weight: 1, cling: 60 },     // stretches, hugs
  wool: { bend: 0.45, compress: 0.45, stretch: 1, maxStretch: 1.2, damp: 0.98, weight: 1.4, cling: 0 },       // thick, stiff
};
/** Studio sliders (scenes/swatches.ts): per weave overrides of the preset, applied on the next drape. */
export const physicsTuning = new Map<Weave, Partial<FabricPhysics>>();
export const physicsOf = (fabric: string | undefined): FabricPhysics => {
  const w = weaveOf(fabric), t = physicsTuning.get(w);
  return t ? { ...PHYSICS[w], ...t } : PHYSICS[w];
};
export const presetPhysicsOf = (fabric: string | undefined): FabricPhysics => PHYSICS[weaveOf(fabric)];
export const DEFAULT_PHYSICS = PHYSICS.poplin;

const N = 256;
const normals = new Map<Weave, THREE.CanvasTexture>();

/** Tileable normal map for a weave (shared; clone it per piece to set its own repeat). */
export function weaveNormalMap(w: Weave): THREE.CanvasTexture {
  let t = normals.get(w);
  if (t) return t;
  const h = heightField(w);
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d")!;
  const img = g.createImageData(N, N);
  const at = (x: number, y: number) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2, dy = (at(x, y + 1) - at(x, y - 1)) * 2;
      const l = Math.hypot(dx, dy, 1);
      const k = 4 * (y * N + x);
      img.data[k] = ((-dx / l) * 0.5 + 0.5) * 255;
      img.data[k + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      img.data[k + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      img.data[k + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  normals.set(w, t);
  return t;
}

function heightField(w: Weave): Float32Array {
  const h = new Float32Array(N * N);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const TAU = Math.PI * 2;
  // per-row and per-column yarn thickness (slubs), seamless
  const rowW = Array.from({ length: N }, () => 0), colW = Array.from({ length: N }, () => 0);
  const slub = w === "linen" ? 0.9 : w === "wool" ? 0.5 : 0.15;
  for (let i = 0; i < N; i++) { rowW[i] = 1 + (rnd() - 0.5) * slub; colW[i] = 1 + (rnd() - 0.5) * slub; }
  const smooth = (a: number[]) => a.map((_, i) => (a[(i + N - 1) % N] + 2 * a[i] + a[(i + 1) % N]) / 4);
  const rw = smooth(smooth(rowW)), cw = smooth(smooth(colW));
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N;
      let z = 0;
      switch (w) {
        case "poplin": case "linen": case "wool": {
          const n = w === "poplin" ? 32 : w === "linen" ? 20 : 16;
          const warp = Math.sin(u * TAU * n) * cw[x], weft = Math.sin(v * TAU * n) * rw[y];
          const over = Math.sign(Math.sin(u * TAU * n / 2 + Math.PI / 4) * Math.sin(v * TAU * n / 2 + Math.PI / 4));
          z = 0.5 * (Math.abs(warp) + Math.abs(weft)) + 0.35 * over * warp * weft;
          if (w === "wool") z += 0.25 * (rnd() - 0.5);
          break;
        }
        case "oxford": {
          // basket weave: pairs of weft over single warp
          const n = 24;
          const cx = Math.floor(u * n), cy = Math.floor(v * n / 2);
          const fu = u * n - cx, fv = (v * n / 2) - cy;
          const over = (cx + cy) % 2 === 0;
          z = over ? Math.sin(fu * Math.PI) * 0.9 * cw[x] : Math.sin(fv * Math.PI) * 0.9 * rw[y];
          break;
        }
        case "silk": case "satin": {
          const n = 64;
          z = 0.3 * Math.abs(Math.sin(u * TAU * n)) + 0.2 * Math.abs(Math.sin(v * TAU * n)) + 0.4 * Math.sin(u * TAU * 2 + Math.sin(v * TAU) * 1.5);
          break;
        }
        case "denim": {
          const n = 24;
          z = Math.abs(Math.sin((u + v) * TAU * n)) * cw[x] * 0.9;
          break;
        }
        case "knit": {
          // columns of V stitches
          const n = 20, m = 26;
          const fu = (u * n) % 1, fv = (v * m) % 1;
          const vv = Math.abs(fu - 0.5) * 2;
          z = Math.sin(Math.min(1, Math.abs(fv - vv * 0.5) * 2) * Math.PI) * 0.8 + 0.2 * Math.sin(fu * Math.PI);
          break;
        }
      }
      h[y * N + x] = z;
    }
  return h;
}

/** Cloth material: sheen, high roughness, weave relief, inside face ~25 % darker. */
export function makeFabricMaterial(insideDark = true): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    side: THREE.DoubleSide, roughness: 0.85, metalness: 0, sheen: 0.6, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xffffff),
  });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>\n  if (!gl_FrontFacing) diffuseColor.rgb *= ${insideDark ? "0.74" : "1.0"};`,
    );
  };
  m.customProgramCacheKey = () => `f13-fabric-inside-${insideDark}`;
  return m;
}

/** Puts the weave of `fabric` on a piece's material, with the tile sized in real cm for that piece. */
export function applyWeave(m: THREE.MeshPhysicalMaterial, fabric: string | undefined, bbox: [number, number, number, number]) {
  const w = weaveOf(fabric);
  const look = LOOK[w];
  const t = weaveNormalMap(w).clone();
  t.needsUpdate = true;
  t.repeat.set((bbox[2] - bbox[0]) / look.tileCm, (bbox[3] - bbox[1]) / look.tileCm);
  m.normalMap?.dispose();
  m.normalMap = t;
  m.normalScale.set(look.normal, look.normal);
  m.roughness = look.roughness;
  m.sheen = look.sheen;
  m.sheenRoughness = look.sheenRoughness;
  m.specularIntensity = look.spec;
  m.needsUpdate = true;
}
