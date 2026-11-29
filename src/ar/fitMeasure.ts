// The fit report's numbers, read from draped cloth on a body: for each zone, how far the cloth stands off the body
// (the room, cm) and how much it is stretched across over its flat pattern (%). Nothing is estimated: a zone the
// garment does not cover has no number.
import type { Piece, Seam, Spec } from "../contract";
import type { Avatar } from "../three/avatar";
import { Cloth } from "../three/cloth";
import { physicsOf } from "../three/fabric";
import { bodyGap } from "../three/fitmap";
import { layoutGarment } from "../three/layout";
import type { FlatMesh } from "../three/mesh";
import { clothPins } from "../three/physics";
import type { PieceObject } from "../three/scene";
import { ZONES, type Zone, type ZoneKey } from "../pack/fit";

/** One piece of cloth where it hangs. */
export interface Draped { pattern: string; flat: FlatMesh; pos: ArrayLike<number> }

/** What hangs on the torso or the legs: sleeves, collars, pockets and the like say nothing about these zones. */
const NOT_BODY = /sleeve|cuff|collar|stand|neck|hood|pocket|patch|loop|button|placket|facing|flap|belt|tie|strap|lapel/;
const HALF_BAND = 4;       // cm above and below a zone's line
const MIN_POINTS = 30;     // fewer cloth points than this in a band: the garment does not cover the zone
const MIN_EDGES = 20;

const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];

/** Where each zone's line is on this body; the hem is where this garment ends. */
function lines(av: Avatar, bottom: number): Record<ZoneKey, number> {
  // the chest line: the widest torso section between waist and shoulders (as the 3D's chest pull reads it)
  let chest = av.waistY + 22, wide = 0;
  for (const s of av.torso.sections) if (s.y > av.waistY + 10 && s.y < av.neckPointY - 16 && s.a > wide) { wide = s.a; chest = s.y; }
  return { chest, waist: av.waistY, hip: av.hipY, hem: bottom + HALF_BAND };
}

export function measureZones(cloth: Draped[], av: Avatar): Zone[] {
  const pieces = cloth.filter((p) => !NOT_BODY.test(p.pattern));
  if (!pieces.length) return [];
  // the arms hang beside the torso: the room is to the body, not to a sleeve's arm
  const body: Avatar = { ...av, capsules: av.capsules.filter((c) => !/arm|hand/.test(c.name)) };
  let bottom = Infinity;
  for (const p of pieces) for (let i = 1; i < p.pos.length; i += 3) bottom = Math.min(bottom, p.pos[i]);
  const at = lines(av, bottom);
  const out: Zone[] = [];
  for (const key of ZONES) {
    const y = at[key];
    if (y < bottom - 1) continue;                       // the garment ends above this line
    const gaps: number[] = [], stretch: number[] = [];
    for (const { flat, pos } of pieces) {
      const f = flat.flat, T = flat.tris, rim = new Set(flat.boundary), seen = new Set<number>(), nv = f.length / 2;
      for (let v = 0; v < nv; v++)
        if (Math.abs(pos[3 * v + 1] - y) <= HALF_BAND) gaps.push(Math.max(0, bodyGap(body, pos[3 * v], pos[3 * v + 1], pos[3 * v + 2])));
      for (let i = 0; i < T.length; i += 3) for (let k = 0; k < 3; k++) {
        const a = T[i + k], b = T[i + ((k + 1) % 3)], id = a < b ? a * nv + b : b * nv + a;
        if (seen.has(id)) continue;
        seen.add(id);
        if (rim.has(a) || rim.has(b)) continue;       // seam edges are welded to the neighbour, not the cloth's own
        const rest = Math.hypot(f[2 * a] - f[2 * b], f[2 * a + 1] - f[2 * b + 1]);
        if (rest < 0.5 || Math.abs((pos[3 * a + 1] + pos[3 * b + 1]) / 2 - y) > HALF_BAND) continue;
        const dx = pos[3 * b] - pos[3 * a], dy = pos[3 * b + 1] - pos[3 * a + 1], dz = pos[3 * b + 2] - pos[3 * a + 2];
        const L = Math.hypot(dx, dy, dz);
        if (Math.abs(dy) <= 0.5 * L) stretch.push(L / rest - 1);   // across the body, not down it
      }
    }
    if (gaps.length < MIN_POINTS) continue;
    stretch.sort((a, b) => a - b);
    out.push({
      key,
      roomCm: Math.round((gaps.reduce((a, g) => a + g, 0) / gaps.length) * 10) / 10,   // the average room round this line
      stretchPct: stretch.length < MIN_EDGES ? null : Math.max(0, Math.round(quantile(stretch, 0.9) * 100)),  // where it pulls most
    });
  }
  return out;
}

/**
 * Drapes a pattern on a body without showing it (as src/three/check.ts does), in small slices so the page keeps
 * drawing. The same pattern on the same body always settles the same way.
 */
export async function drapeOn(av: Avatar, spec: Spec, pieces: Piece[], seams: Seam[]): Promise<Draped[]> {
  const lay = layoutGarment(pieces, seams, av, { cuff: spec.cuff });
  const objs = [...lay.laid.values()].filter((l) => l.piece.drape && !["collar", "hood"].includes(l.piece.pattern))
    .map((l) => ({ piece: l.piece, flat: l.flat, rest: l.rest }) as unknown as PieceObject);
  if (!objs.length) throw new Error("This garment has nothing to drape");
  const cloth = new Cloth(av, objs, seams, [], clothPins, physicsOf(spec.fabric));
  let slice = performance.now();
  for (let i = 0; cloth.status === "running" && i < 400; i++) {
    cloth.step();
    if (performance.now() - slice > 40) { await new Promise((r) => setTimeout(r, 0)); slice = performance.now(); }
  }
  if (cloth.status === "failed") throw new Error(`The cloth did not settle (${cloth.failure})`);
  return objs.map((o) => ({ pattern: o.piece.pattern, flat: o.flat, pos: cloth.positionsOf(o.piece.id)! }));
}
