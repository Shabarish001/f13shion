// Fit map: the cloth coloured by how tight (red) or loose (blue) each zone sits on the body, neutral where it
// fits. Tight: the cloth is stretched (each edge's length over its flat pattern length, averaged per vertex and
// smoothed) or pressed on the body (no room left between them). Loose: it stands well off the body (ease).
// From the positions on screen: the physics drape, or the wrap without physics.
import * as THREE from "three";
import { create } from "zustand";
import { type Avatar, sectionAt } from "./avatar";
import type { FlatMesh } from "./mesh";
import { usePhysics } from "./physics";

/**
 * Two maps, as in CLO3D: "fit" (how far the cloth stands off the body: red = pressed on it, yellow = snug,
 * green = room, blue = loose) and "strain" (how much the cloth is stretched over its pattern length, 0-20 %).
 * Painted once the cloth has settled (a moving cloth is grey: its strain says nothing yet).
 */
export type FitMode = "fit" | "strain";
export const useFitMode = create<{ mode: FitMode }>(() => ({ mode: "fit" }));
export const STRAIN_MAX = 0.2;
/** Fit scale stops: distance off the body (cm) → colour. */
export const FIT_STOPS: [number, string][] = [[0.5, "#d92b1f"], [1.5, "#f2c230"], [4, "#47b552"], [9, "#2f6bd0"]];
/** Strain scale stops: stretch (fraction) → colour. */
export const STRAIN_STOPS: [number, string][] = [[0, "#2f4fd0"], [0.05, "#3fb8c8"], [0.1, "#7cc443"], [0.15, "#f2c230"], [0.2, "#d92b1f"]];
const SETTLING = new THREE.Color(0xc9c6c0);

function ramp(stops: [number, string][], v: number, out: THREE.Color): THREE.Color {
  if (v <= stops[0][0]) return out.set(stops[0][1]);
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const t = (v - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
      return out.set(stops[i - 1][1]).lerp(new THREE.Color(stops[i][1]), t);
    }
  }
  return out.set(stops[stops.length - 1][1]);
}

export const FIT_TIGHT = 0.04;    // strain +4% (or more) is full red
export const FIT_CONTACT = 1.5;   // cm off the body: from here in, the cloth presses (full red at 0.5 cm, the cloth's margin)
export const FIT_LOOSE = 8;       // cm off the body: full blue (from 3 cm)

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

const BODY_PIECE = /^(front|back|yoke|bodice|skirt_|leg_|waistband)/;

/** Distance from p to the body's surface (cm; negative inside): the torso section or the nearest limb. */
export function bodyGap(av: Avatar, x: number, y: number, z: number, skipArms = false): number {
  let best = Infinity;
  const s = sectionAt(av.torso, y);
  if (s) best = (Math.sqrt((x / s.a) ** 2 + ((z - s.zc) / s.b) ** 2) - 1) * Math.sqrt(s.a * s.b);
  for (const c of av.capsules) {
    if (skipArms && /^(forearm|hand)_/.test(c.name)) continue;
    const bx = c.b[0] - c.a[0], by = c.b[1] - c.a[1], bz = c.b[2] - c.a[2];
    const t = Math.max(0, Math.min(1, ((x - c.a[0]) * bx + (y - c.a[1]) * by + (z - c.a[2]) * bz) / (bx * bx + by * by + bz * bz)));
    const d = Math.hypot(x - c.a[0] - bx * t, y - c.a[1] - by * t, z - c.a[2] - bz * t) - (c.ra + (c.rb - c.ra) * t);
    if (d < best) best = d;
  }
  return best;
}

/** Per-vertex readings of the last paint, for the hover readout. */
export interface FitValues { strain: Float32Array; gap: Float32Array }

/** Writes the fit or strain colours of a piece into its geometry's colour attribute (grey while settling). */
export function paintFit(geo: THREE.BufferGeometry, flat: FlatMesh, av: Avatar, pattern?: string) {
  const pos = geo.getAttribute("position").array as Float32Array;
  const nv = pos.length / 3;
  let col = geo.getAttribute("color") as THREE.BufferAttribute | undefined;
  if (!col || col.count !== nv) { col = new THREE.BufferAttribute(new Float32Array(nv * 3), 3); geo.setAttribute("color", col); }
  const A = col.array as Float32Array, c = new THREE.Color();
  const ph = usePhysics.getState();
  if (ph.on && ph.status === "running") {
    for (let i = 0; i < nv; i++) { A[3 * i] = SETTLING.r; A[3 * i + 1] = SETTLING.g; A[3 * i + 2] = SETTLING.b; }
    geo.userData.fit = null;
    col.needsUpdate = true;
    return;
  }
  const strain = smooth(flat, vertexStrain(flat, pos), 1);
  const skipArms = !!pattern && BODY_PIECE.test(pattern);
  let gap: Float32Array = new Float32Array(nv);
  for (let i = 0; i < nv; i++) gap[i] = bodyGap(av, pos[3 * i], pos[3 * i + 1], pos[3 * i + 2], skipArms);
  gap = smooth(flat, gap, 2);   // contact flickers from one vertex to the next
  geo.userData.fit = { strain, gap } satisfies FitValues;
  const strainMode = useFitMode.getState().mode === "strain";
  for (let i = 0; i < nv; i++) {
    if (strainMode) ramp(STRAIN_STOPS, Math.max(0, strain[i]), c);
    // resting on the body is not tight: red only where it touches AND is stretched (pressure), else snug yellow
    else ramp(FIT_STOPS, gap[i] < 1 && strain[i] < 0.02 ? Math.max(gap[i], 1.2) : gap[i], c);
    A[3 * i] = c.r; A[3 * i + 1] = c.g; A[3 * i + 2] = c.b;
  }
  col.needsUpdate = true;
}

/** The readings under a screen point: piece, strain and distance off the body, or null off the garment. */
export function fitReadout(view: { camera: THREE.Camera; renderer: THREE.WebGLRenderer; objects: Map<string, { piece: { id: string; name?: string }; mesh: THREE.Mesh }> },
  clientX: number, clientY: number): { piece: string; strain: number; gap: number } | null {
  const r = view.renderer.domElement.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), view.camera);
  const meshes = [...view.objects.values()].filter((o) => o.mesh.visible).map((o) => o.mesh);
  const hit = ray.intersectObjects(meshes, false)[0];
  const fit = hit?.object && (hit.object as THREE.Mesh).geometry.userData.fit as FitValues | null;
  if (!hit || !hit.face || !fit) return null;
  const { a, b, c } = hit.face;
  // nearest of the three vertices (the readings are smoothed already)
  const P = (hit.object as THREE.Mesh).geometry.getAttribute("position");
  let best = a, bd = Infinity;
  for (const v of [a, b, c]) { const d = hit.point.distanceToSquared(new THREE.Vector3().fromBufferAttribute(P, v)); if (d < bd) { bd = d; best = v; } }
  const o = [...view.objects.values()].find((x) => x.mesh === hit.object);
  return { piece: o?.piece.name ?? o?.piece.id ?? "", strain: fit.strain[best], gap: fit.gap[best] };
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
