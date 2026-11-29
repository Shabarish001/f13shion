// Fit check of every garment on its person (/dev/3d?demo=fitcheck, run by `node src/three/fitcheck-run.mjs` or in the browser): each
// garment is draped with physics until it rests, then measured slice by slice (1 cm):
//  - skin through the cloth: points of the body's skin inside the height the garment covers (torso, or legs for
//    trousers) that lie outside the cloth's own outline at that height (more than 0.4 cm out);
//  - gaps: the cloth's girth against the body's at the chest, waist and hip lines (ease), and the largest ease.
// The result goes to document.body.dataset.fit (JSON) for the node script, which prints it and fails on a threshold.
import * as THREE from "three";
import { currentCloth, runFrames } from "./physics";
import type { ShirtView } from "./scene";

export interface FitRow {
  name: string; body: string; status: string;
  /** body girths (cm) at the chest, waist and hip lines */
  bodyG: [number, number, number];
  /** the garment's girths there (null where it does not reach) */
  clothG: [number | null, number | null, number | null];
  hem: number | null;
  /** skin points checked and how many stand out through the cloth */
  checked: number; through: number;
  /** where most of them are (cm height) */
  worstY: number | null;
}

const hull = (pts: [number, number][]): [number, number][] => {
  const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return P;
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], hi: [number, number][] = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of [...P].reverse()) { while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
};
const perimeter = (h: [number, number][]) => h.reduce((s, p, i) => s + Math.hypot(p[0] - h[(i + 1) % h.length][0], p[1] - h[(i + 1) % h.length][1]), 0);
/** How far a point is outside a convex polygon (counter-clockwise), 0 inside. */
const outside = (h: [number, number][], x: number, z: number) => {
  let worst = -Infinity;
  for (let i = 0; i < h.length; i++) {
    const [ax, az] = h[i], [bx, bz] = h[(i + 1) % h.length], ex = bx - ax, ez = bz - az, l = Math.hypot(ex, ez) || 1;
    worst = Math.max(worst, ((x - ax) * ez - (z - az) * ex) / l);   // > 0 to the right of the edge = outside
  }
  return Math.max(0, worst);
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fitcheck(view: ShirtView, garments: [string, () => void][]): Promise<FitRow[]> {
  const rows: FitRow[] = [];
  for (const [name, apply] of garments) {
    const before = currentCloth();
    apply();
    for (let k = 0; k < 400; k++) {   // up to 2 min: the new pattern, the person, the new cloth
      await wait(300);
      view.finishMorph();
      const c = currentCloth();
      if (view.personReady && c && c !== before) break;
    }
    const c = currentCloth();
    for (let k = 0; k < 40 && c && c.status === "running"; k++) runFrames(view, 100);
    view.finishFrame?.();
    const sc = view.personObject?.userData.sculpt as { chestY: number; waistY: number; hipY: number } | undefined;
    // the garment's body pieces (no sleeves, collars, pockets or hoods), and the trouser legs apart
    const pieces = [...view.objects.values()].filter((o) => o.mesh.visible && !/sleeve|cuff|collar|pocket|hood|placket|band|binding|lapel|facing/.test(o.piece.pattern));
    const legs = pieces.filter((o) => /^leg_/.test(o.piece.pattern));
    const slice = (y: number, set = pieces, side = 0) => {
      const pts: [number, number][] = [];
      for (const o of set) {
        const P = o.mesh.geometry.getAttribute("position");
        for (let i = 0; i < P.count; i++) if (Math.abs(P.getY(i) - y) < 1.2 && (!side || Math.sign(P.getX(i)) === side)) pts.push([P.getX(i), P.getZ(i)]);
      }
      return pts.length > 8 ? hull(pts) : null;
    };
    let y0 = Infinity, y1 = -Infinity;
    for (const o of pieces) { const P = o.mesh.geometry.getAttribute("position"); for (let i = 0; i < P.count; i++) { y0 = Math.min(y0, P.getY(i)); y1 = Math.max(y1, P.getY(i)); } }
    // the body's skin points, and its girth at a height
    const skin: THREE.Vector3[] = [];
    view.personObject?.traverse((o) => {
      const m = o as THREE.Mesh;
      // the skin and the base trousers worn under a top (they must not show through it either)
      if (!m.isMesh || !(/_skin$/.test((m.material as THREE.Material).name) || m.name === "base_trousers")) return;
      const P = m.geometry.getAttribute("position");
      for (let i = 0; i < P.count; i += 2) skin.push(new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i)));
    });
    const shoulder = view.avatar.arms[0]?.joint[1] ?? 141;
    // skin through the cloth: inside the covered height (2 cm in from the hem and below the shoulders), torso skin
    // (|x| under the cloth's own half width) or, for legs, each leg against its own trouser leg
    let checked = 0, through = 0;
    const byY = new Map<number, number>();
    // (3 cm in from the hem; on legs above the shoe, which covers the foot)
    const top = Math.min(y1 - 3, shoulder - 6), bottom = Math.max(y0 + 3, legs.length ? 12 : 0);
    for (let y = Math.ceil(bottom); y <= top; y += 1) {
      const sets: [THREE.Vector3[], [number, number][] | null][] = [];
      const inSlice = skin.filter((p) => Math.abs(p.y - y) < 0.5);
      if (legs.length && y < (sc?.hipY ?? 85) - 4) {
        for (const side of [1, -1]) sets.push([inSlice.filter((p) => Math.sign(p.x) === side && Math.abs(p.x) < 22), slice(y, legs, side)]);
      } else {
        const h = slice(y);
        const half = h ? Math.max(...h.map((p) => Math.abs(p[0]))) * 0.85 : 0;
        sets.push([inSlice.filter((p) => Math.abs(p.x) < half), h]);   // (the arms hang outside the garment's body)
      }
      for (const [pts, h] of sets) {
        if (!h || h.length < 3 || !pts.length) continue;
        // only where the cloth goes all the way round (a curved hem or a seam line cuts a partial slice)
        const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cz = pts.reduce((a, p) => a + p.z, 0) / pts.length;
        if (outside(h, cx, cz) > 0) continue;
        for (const p of pts) {
          checked++;
          if (outside(h, p.x, p.z) > 0.4) { through++; byY.set(y, (byY.get(y) ?? 0) + 1); }
        }
      }
    }
    let worstY: number | null = null, most = 0;
    for (const [y, n] of byY) if (n > most) { most = n; worstY = y; }
    const girth = (y: number | undefined) => { if (y === undefined || y < y0 + 1 || y > y1 - 1) return null; const h = slice(y); return h ? Math.round(perimeter(h)) : null; };
    rows.push({
      name, body: view.body, status: c?.status ?? "none",
      bodyG: [Math.round(view.personMeasure?.chest ?? 0), Math.round(view.personMeasure?.waist ?? 0), Math.round(view.personMeasure?.hip ?? 0)],
      clothG: [girth(sc ? sc.chestY - 8 : undefined), girth(sc?.waistY), girth(sc?.hipY)],
      hem: (() => { const h = slice(y0 + 3); return h ? Math.round(perimeter(h)) : null; })(),
      checked, through, worstY,
    });
    document.body.dataset.fit = JSON.stringify(rows);
  }
  document.body.dataset.fitDone = "1";
  return rows;
}
