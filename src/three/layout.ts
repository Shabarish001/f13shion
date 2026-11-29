// The no-physics drape of a whole garment, without the DOM (the view and src/three/check.ts both use it):
// place every piece (wrap.ts), fall back to the unsnapped map for a distorted piece, hide what cannot be draped
// cleanly, lay topstitched pieces on their host's accepted map, then relax: no edge is left stretched past
// MAX_STRETCH of its flat length (a spike), pulling its ends together and back out of the body.
import type { Piece, Seam } from "../contract";
import { type Avatar, pushOut } from "./avatar";
import { buildFlatMesh, type FlatMesh } from "./mesh";
import { isSide } from "./seams";
import { type Mapper, onHost, placePieces, SKIN_GAP, shownPieceIds } from "./wrap";

/** Pieces never hidden for a squeezed placement: the folded collar, a wide skirt's flared hem, and the yoke and collar
 *  stand (on a person's own shoulders and neck they sit a little off the dress form they are drafted to). */
const KEEP_SQUEEZED = /^(collar|collar_stand|yoke|hood|skirt_.*)$/;

export const MAX_STRETCH = 1.9;          // a no-physics edge never ends longer than this × its flat length

export interface LaidPiece { piece: Piece; flat: FlatMesh; rest: Float32Array; snapped: boolean }

export interface GarmentLayout {
  laid: Map<string, LaidPiece>;
  /** Pieces the 3D leaves out: no place on the mannequin yet, or impossible to drape cleanly. */
  hidden: string[];
  maps: Map<string, Mapper>;
  notes: string[];
}

/** The topstitch seam that lays this piece on a host, if any. */
export function topstitchHost(seams: Seam[], id: string): { placeOn: string; at: [number, number] } | null {
  for (const s of seams) if (s.type === "topstitch" && !isSide(s.a) && s.a.piece === id) return { placeOn: s.a.placeOn, at: s.a.at };
  return null;
}

export function layoutGarment(pieces: Piece[], seams: Seam[], av: Avatar, opts: { cuff?: string } = {},
  flatFor: (p: Piece) => FlatMesh = (p) => buildFlatMesh(p.outline, 2)): GarmentLayout {
  const shown = shownPieceIds(pieces, seams);
  const placement = placePieces(pieces, seams, av, opts);
  const hidden = [...placement.skipped];
  const notes = placement.skipped.map((id) => `piece "${id}" (${pieces.find((q) => q.id === id)?.pattern}) has no place on the mannequin yet: skipped`);
  const accepted = new Map<string, Mapper | null>(placement.maps);
  const laid = new Map<string, LaidPiece>();
  // hosts first, so a pocket sees whether its front was re-placed or hidden
  const order = [...pieces].sort((a, b) => Number(!!topstitchHost(seams, a.id)) - Number(!!topstitchHost(seams, b.id)));
  for (const p of order) {
    if (!shown.has(p.id)) continue;
    let map = placement.maps.get(p.id);
    if (!map) continue;
    const host = topstitchHost(seams, p.id);
    if (host) {
      const hm = accepted.get(host.placeOn);
      if (hm === null) map = undefined;
      else if (hm) map = onHost(hm, host.at, p.bbox, 0.2);
    }
    if (!map) { hidden.push(p.id); continue; }
    const flat = flatFor(p);
    const f = flat.flat, nv = f.length / 2;
    const rest = new Float32Array(nv * 3);
    const fill = (m: Mapper) => { for (let i = 0; i < nv; i++) { const v = m(f[2 * i], f[2 * i + 1]); rest[3 * i] = v.x; rest[3 * i + 1] = v.y; rest[3 * i + 2] = v.z; } };
    fill(map);
    let snapped = true;
    // trouser legs fold round the crotch: a few more squeezed edges there are normal
    // (and a sleeve laid on an arm held down squeezes under the arm: physics evens it out)
    const limit = /^leg_/.test(p.pattern) ? 0.055 : /^(sleeve|bodice|front|back)/.test(p.pattern) ? 0.08 : 0.02;
    const bad = KEEP_SQUEEZED.test(p.pattern) ? maxStretch(flat, rest) > MAX_STRETCH : distorted(flat, rest, limit);
    if (bad) {
      const alt = placement.plain.get(p.id);
      if (alt) { accepted.set(p.id, alt); fill(alt); snapped = false; }
      // the collar is folded on purpose (its leaf squeezed into a smaller angle) and a wide skirt's hem corners
      // are squeezed by its own flare: never hidden for that (relax() below still caps any stretch)
      // the yoke and the collar stand sit on the person's own shoulders and neck (fitted shapes), a little off the
      // dress form they are drafted to: kept too (relax() and the physics even them out)
      if (distorted(flat, rest, limit) && !KEEP_SQUEEZED.test(p.pattern)) {
        notes.push(`piece "${p.id}" (${p.pattern}) cannot be draped cleanly: hidden`);
        hidden.push(p.id);
        accepted.set(p.id, null);
        continue;
      }
      notes.push(`piece "${p.id}" placed without seam snapping (its seams do not match)`);
    }
    relax(flat, rest, av);
    laid.set(p.id, { piece: p, flat, rest, snapped });
  }
  return { laid, hidden, maps: placement.maps, notes };
}

/** True when a placed piece is torn or spiky: more than `limit` of its edges stretched past 2.2x or crushed under 0.3x. */
export function distorted(flat: FlatMesh, pos: Float32Array, limit = 0.02): boolean {
  const f = flat.flat, T = flat.tris;
  let bad = 0, n = 0;
  for (let i = 0; i < T.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = T[i + k], b = T[i + ((k + 1) % 3)];
      const L0 = Math.hypot(f[2 * a] - f[2 * b], f[2 * a + 1] - f[2 * b + 1]);
      if (L0 < 1e-6) continue;
      const L = Math.hypot(pos[3 * a] - pos[3 * b], pos[3 * a + 1] - pos[3 * b + 1], pos[3 * a + 2] - pos[3 * b + 2]);
      const r = L / L0;
      n++;
      if (!(r < 2.2 && r > 0.3)) bad++;
    }
  return n > 0 && bad / n > limit;
}

/** Longest edge of a placed piece relative to its flat length. */
export function maxStretch(flat: FlatMesh, pos: Float32Array): number {
  const f = flat.flat, T = flat.tris;
  let worst = 0;
  for (let i = 0; i < T.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = T[i + k], b = T[i + ((k + 1) % 3)];
      const L0 = Math.hypot(f[2 * a] - f[2 * b], f[2 * a + 1] - f[2 * b + 1]);
      if (L0 < 1e-6) continue;
      worst = Math.max(worst, Math.hypot(pos[3 * a] - pos[3 * b], pos[3 * a + 1] - pos[3 * b + 1], pos[3 * a + 2] - pos[3 * b + 2]) / L0);
    }
  return worst;
}

/** Pulls every overstretched edge back to MAX_STRETCH (and the moved points back out of the body). */
export function relax(flat: FlatMesh, pos: Float32Array, av: Avatar, rounds = 80) {
  const f = flat.flat, T = flat.tris;
  const seen = new Set<number>();
  const edges: number[] = [], rest: number[] = [];
  const nv = f.length / 2;
  for (let i = 0; i < T.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = T[i + k], b = T[i + ((k + 1) % 3)];
      const key = a < b ? a * nv + b : b * nv + a;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push(a, b); rest.push(Math.hypot(f[2 * a] - f[2 * b], f[2 * a + 1] - f[2 * b + 1]));
    }
  const p = { x: 0, y: 0, z: 0 };
  for (let it = 0; it < rounds; it++) {
    let moved = false;
    const touched = new Set<number>();
    for (let e = 0; e < rest.length; e++) {
      const a = 3 * edges[2 * e], b = 3 * edges[2 * e + 1], L0 = rest[e] * (MAX_STRETCH - 0.05);
      const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
      const d = Math.hypot(dx, dy, dz);
      if (d <= L0 || d < 1e-9) continue;
      const c = (0.5 * (d - L0)) / d;
      pos[a] += dx * c; pos[a + 1] += dy * c; pos[a + 2] += dz * c;
      pos[b] -= dx * c; pos[b + 1] -= dy * c; pos[b + 2] -= dz * c;
      touched.add(a); touched.add(b);
      moved = true;
    }
    // the push-out back out of the body can stretch an edge again (a crotch squeezed between the legs): the last
    // rounds only pull, so no spike is left
    if (it < rounds - 20) for (const k of touched) {
      p.x = pos[k]; p.y = pos[k + 1]; p.z = pos[k + 2];
      if (pushOut(av, p, SKIN_GAP)) { pos[k] = p.x; pos[k + 1] = p.y; pos[k + 2] = p.z; }
    }
    if (!moved) break;
  }
}
