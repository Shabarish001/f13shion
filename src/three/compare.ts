// Compare sizes: another size of the same design laid over the one on screen, as a see-through ghost with its
// outline, on the same body and in the same pose. The other size comes from B's engine (generatePattern, like
// set_size) or, for garments B does not draft yet, from the approximate pattern; it is laid out without physics.
import * as THREE from "three";
import { EXACT_DRAPE_GARMENTS } from "./drapeGarments";
import { type Measurements, type Piece, type Seam, type Spec } from "../contract";
import { generatePattern } from "../pattern/engine";
import type { Avatar } from "./avatar";
import { layoutGarment } from "./layout";
import { proxyPattern } from "./proxyPatterns";

export const GHOST_COLOR = 0xff6a1a;

export function patternFor(spec: Spec, m: Omit<Measurements, "size">): { pieces: Piece[]; seams: Seam[] } | null {
  try {
    if (EXACT_DRAPE_GARMENTS.includes(spec.garment ?? "shirt")) return generatePattern(spec, m);
    return proxyPattern(spec, m);
  } catch (e) {
    console.warn("[3d] compare: no pattern for that size", e);
    return null;
  }
}

/** The ghost of another size, as a group of see-through meshes and outlines (no physics). */
export function sizeGhost(spec: Spec, m: Omit<Measurements, "size">, av: Avatar): THREE.Group {
  const g = new THREE.Group();
  g.name = "size-ghost";
  const pat = patternFor(spec, m);
  if (!pat) return g;
  const lay = layoutGarment(pat.pieces, pat.seams, av, { cuff: spec.cuff });
  const fill = new THREE.MeshStandardMaterial({
    color: GHOST_COLOR, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, roughness: 0.9,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const line = new THREE.LineBasicMaterial({ color: GHOST_COLOR, transparent: true, opacity: 0.95 });
  for (const L of lay.laid.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(L.rest, 3));
    geo.setIndex(new THREE.BufferAttribute(L.flat.tris.slice(), 1));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, fill);
    mesh.renderOrder = 5;
    mesh.raycast = () => {};
    g.add(mesh);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", geo.getAttribute("position"));
    lg.setIndex(Array.from(L.flat.boundary));
    const loop = new THREE.LineLoop(lg, line);
    loop.renderOrder = 6;
    loop.raycast = () => {};
    g.add(loop);
  }
  return g;
}

export function disposeGhost(g: THREE.Group) {
  const mats = new Set<THREE.Material>();
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    if (m.material) mats.add(m.material as THREE.Material);
  });
  for (const m of mats) m.dispose();
  g.removeFromParent();
}
