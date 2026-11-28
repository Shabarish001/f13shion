// Fit map: the cloth coloured by how tight (red) or loose (blue) each zone sits on the body, neutral where it
// fits. Tight: the cloth is stretched (each edge's length over its flat pattern length, averaged per vertex and
// smoothed) or pressed on the body (no room left between them). Loose: it stands well off the body (ease).
// From the positions on screen: the physics drape, or the wrap without physics.
import * as THREE from "three";
import { type Avatar, sectionAt } from "./avatar";
import type { FlatMesh } from "./mesh";

export const FIT_TIGHT = 0.04;    // strain +4% (or more) is full red
export const FIT_CONTACT = 1.5;   // cm off the body: from here in, the cloth presses (full red at 0.5 cm, the cloth's margin)
export const FIT_LOOSE = 8;       // cm off the body: full blue (from 3 cm)
const NEUTRAL = new THREE.Color(0xdcd8d0), TIGHT = new THREE.Color(0xd93a26), LOOSE = new THREE.Color(0x2f6bd0);

const edgeCache = new WeakMap<FlatMesh, { e: Int32Array; rest: Float32Array }>();

function edgesOf(flat: FlatMesh) {
  let c = edgeCache.get(flat);
  if (c) return c;
  const f = flat.flat, T = flat.tris, nv = f.length / 2, seen = new Set<number>(), e: number[] = [], rest: number[] = [];
  for (let i = 0; i < T.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = T[i + k], b = T[i + ((k + 1) % 3)], key = a < b ? a * nv + b : b * nv + a;
      if (seen.has(key)) continue;
      seen.add(key);
      e.push(a, b);
      rest.push(Math.hypot(f[2 * a] - f[2 * b], f[2 * a + 1] - f[2 * b + 1]));
    }
  c = { e: Int32Array.from(e), rest: Float32Array.from(rest) };
  edgeCache.set(flat, c);
  return c;
}

/** Per-vertex strain (length / flat length - 1), smoothed. */
export function vertexStrain(flat: FlatMesh, pos: ArrayLike<number>): Float32Array {
  const { e, rest } = edgesOf(flat), nv = flat.flat.length / 2;
  const sum = new Float32Array(nv), cnt = new Float32Array(nv);
  for (let k = 0; k < rest.length; k++) {
    if (rest[k] < 1e-6) continue;
    const a = e[2 * k], b = e[2 * k + 1];
    const s = Math.hypot(pos[3 * a] - pos[3 * b], pos[3 * a + 1] - pos[3 * b + 1], pos[3 * a + 2] - pos[3 * b + 2]) / rest[k] - 1;
    sum[a] += s; sum[b] += s; cnt[a]++; cnt[b]++;
  }
  const v = new Float32Array(nv);
  for (let i = 0; i < nv; i++) v[i] = cnt[i] ? sum[i] / cnt[i] : 0;
  return smooth(flat, v, 2);
}

/** Averages each vertex with its neighbours, `passes` times. */
function smooth(flat: FlatMesh, v: Float32Array, passes: number): Float32Array {
  const { e, rest } = edgesOf(flat), nv = v.length;
  for (let pass = 0; pass < passes; pass++) {
    const acc = Float32Array.from(v), n = new Float32Array(nv).fill(1);
    for (let k = 0; k < rest.length; k++) { const a = e[2 * k], b = e[2 * k + 1]; acc[a] += v[b]; acc[b] += v[a]; n[a]++; n[b]++; }
    for (let i = 0; i < nv; i++) acc[i] /= n[i];
    v = acc;
  }
  return v;
}

/** Distance from p to the body's surface (cm; negative inside): the torso section or the nearest limb. */
export function bodyGap(av: Avatar, x: number, y: number, z: number): number {
  let best = Infinity;
  const s = sectionAt(av.torso, y);
  if (s) best = (Math.sqrt((x / s.a) ** 2 + ((z - s.zc) / s.b) ** 2) - 1) * Math.sqrt(s.a * s.b);
  for (const c of av.capsules) {
    const bx = c.b[0] - c.a[0], by = c.b[1] - c.a[1], bz = c.b[2] - c.a[2];
    const t = Math.max(0, Math.min(1, ((x - c.a[0]) * bx + (y - c.a[1]) * by + (z - c.a[2]) * bz) / (bx * bx + by * by + bz * bz)));
    const d = Math.hypot(x - c.a[0] - bx * t, y - c.a[1] - by * t, z - c.a[2] - bz * t) - (c.ra + (c.rb - c.ra) * t);
    if (d < best) best = d;
  }
  return best;
}

/** Writes the fit colours of a piece into its geometry's colour attribute. */
export function paintFit(geo: THREE.BufferGeometry, flat: FlatMesh, av: Avatar) {
  const pos = geo.getAttribute("position").array as Float32Array;
  const s = vertexStrain(flat, pos), nv = s.length;
  let col = geo.getAttribute("color") as THREE.BufferAttribute | undefined;
  if (!col || col.count !== nv) { col = new THREE.BufferAttribute(new Float32Array(nv * 3), 3); geo.setAttribute("color", col); }
  // fit per vertex: +1 tight … 0 fits … -1 loose, smoothed (contact flickers from one vertex to the next)
  let f: Float32Array = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    const gap = bodyGap(av, pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
    const tight = Math.min(1, Math.max(0, s[i] / FIT_TIGHT, (FIT_CONTACT - gap) / (FIT_CONTACT - 0.5)));
    const loose = Math.min(1, Math.max(0, (gap - 3) / (FIT_LOOSE - 3)));
    f[i] = tight >= loose ? tight : -loose;
  }
  f = smooth(flat, f, 3);
  const c = new THREE.Color(), A = col.array as Float32Array;
  for (let i = 0; i < nv; i++) {
    if (f[i] >= 0) c.copy(NEUTRAL).lerp(TIGHT, Math.min(1, f[i]));
    else c.copy(NEUTRAL).lerp(LOOSE, Math.min(1, -f[i]));
    A[3 * i] = c.r; A[3 * i + 1] = c.g; A[3 * i + 2] = c.b;
  }
  col.needsUpdate = true;
}

export function fitMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
}

/**
 * How hard the garment pulls across the chest, as the 90th percentile of the stretch of its horizontal edges in a
 * band round the chest line (front and back pieces), from the cloth on screen. Measured on shirts in node: with
 * room to spare it stays at 0.7-2.3 %; a chest 6-10 cm too small for the body gives 3.5-11 %. Over CHEST_PULL (2.5 %) the
 * panel suggests more ease. null when the garment has no torso pieces.
 */
export const CHEST_PULL = 0.025;
export function chestPull(objs: Iterable<{ piece: { pattern: string }; flat: FlatMesh; mesh: THREE.Mesh }>, av: Avatar): number | null {
  // the chest line: the widest torso section between waist and shoulders
  let chestY = 127, wide = 0;
  for (const s of av.torso.sections) if (s.y > av.waistY + 10 && s.y < av.neckPointY - 16 && s.a > wide) { wide = s.a; chestY = s.y; }
  const strains: number[] = [];
  for (const o of objs) {
    if (!o.mesh.visible || !/^(bodice_)?(front|back)$/.test(o.piece.pattern)) continue;
    const P = o.mesh.geometry.getAttribute("position").array as Float32Array;
    const { e, rest } = edgesOf(o.flat);
    const rim = new Set(o.flat.boundary);   // seam edges are welded to their neighbour: not the cloth's own stretch
    for (let k = 0; k < rest.length; k++) {
      if (rest[k] < 0.5 || rim.has(e[2 * k]) || rim.has(e[2 * k + 1])) continue;
      const a = 3 * e[2 * k], b = 3 * e[2 * k + 1];
      if (Math.abs((P[a + 1] + P[b + 1]) / 2 - chestY) > 8) continue;
      const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2], L = Math.hypot(dx, dy, dz);
      if (Math.abs(dy) > 0.5 * L) continue;   // across the body, not down it
      strains.push(L / rest[k] - 1);
    }
  }
  if (strains.length < 20) return null;
  strains.sort((x, y) => x - y);
  return strains[Math.floor(strains.length * 0.9)];
}
