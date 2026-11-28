// Construction marks drawn on pieces for the 2D view and the factory export: where pockets, flaps, patches and
// the loop are placed, buttons and buttonholes on the plackets, and the buttonholes on a button-down collar.
// Derived from pieces + seams, so they follow sizes and hand edits; the shared contract stays unchanged.
import type { Piece, Seam, Spec } from "../contract";
import { dist } from "./engine/geometry";

export type Mark =
  | { kind: "place"; d: string; label: string }          // outline of a piece sewn on top, in this piece's coordinates
  | { kind: "button"; x: number; y: number }
  | { kind: "hole"; x: number; y: number; vertical: boolean };

const BUTTON_SPACING = 9.5, HOLE_CM = 1.5;

function placket(p: Piece, side: "min" | "max"): { x: number; top: number; bottom: number } | null {
  const xs = p.outline.map(([x]) => x);
  const x = side === "min" ? Math.min(...xs) : Math.max(...xs);
  const ys = p.outline.filter(([px]) => Math.abs(px - x) < 0.01).map(([, y]) => y);
  return ys.length >= 2 ? { x, top: Math.min(...ys), bottom: Math.max(...ys) } : null;
}

/** Marks per piece id. Buttons come from the closure seam itself: only a seam whose note says "Buttoned" gets them,
 *  so a pullover (no closure seam) and a zipped front ("Zipped" / "Zip:") get none, for every garment.
 *  Every button the garment needs is a "button" mark, so buttonCount() is the bill of materials figure: front
 *  closure (both columns when double-breasted), collar stand, cuffs (`cuff`: barrel-1 one, barrel-2 two, french
 *  none), sleeve plackets and a button-down collar's two points.
 *  `_closure` (spec.features.closure) is kept for callers; the seam already carries the answer. */
export function pieceMarks(pieces: Piece[], seams: Seam[], collar: Spec["collar"], _closure?: string, cuff?: Spec["cuff"]): Map<string, Mark[]> {
  const out = new Map<string, Mark[]>();
  const push = (id: string, m: Mark) => out.set(id, [...(out.get(id) ?? []), m]);
  const byId = new Map(pieces.map((p) => [p.id, p]));
  let buttoned = false;

  // Placement outlines: every topstitched piece, drawn where it goes on its base piece.
  for (const s of seams) {
    if (!("placeOn" in s.a)) continue;
    const placed = byId.get(s.a.piece), base = byId.get(s.a.placeOn);
    if (!placed || !base) continue;
    const ox = s.a.at[0] - placed.bbox[0], oy = s.a.at[1] - placed.bbox[1];
    const d = "M" + placed.outline.map(([x, y]) => `${(x + ox).toFixed(2)},${(y + oy).toFixed(2)}`).join("L") + "Z";
    push(base.id, { kind: "place", d, label: placed.name });
  }

  // Buttoned closures (any garment: the closure seam's note says "Buttoned"): buttonholes on the left piece (it laps
  // over), buttons on the right, 1.75 cm in from the straight front edge, from the top of the edge (or a jacket's
  // break point) down.
  for (const s of seams) {
    if (s.type !== "closure" || !/^Buttoned/.test(s.note ?? "") || !s.b || !("start" in s.a)) continue;
    buttoned = true;
    // the note gives the overlap ("centre fronts (7 cm in from these edges)"): 5 cm or more is double-breasted
    const ext = Number(/\(([\d.]+) cm in/.exec(s.note ?? "")?.[1] ?? 0);
    const lapel = byId.has("facing_left");   // jacket or coat: buttons from the break point, a few rows only
    for (const [side, kind] of [[s.a, "hole"], [s.b, "button"]] as const) {
      const p = byId.get(side.piece);
      if (!p) continue;
      const n = p.outline.length;
      const pts: [number, number][] = [];
      for (let i = side.start; ; i = (i + side.dir + n) % n) { pts.push(p.outline[i]); if (i === side.end || pts.length > n) break; }
      const xs = pts.map(([x]) => x), ys = pts.map(([, y]) => y);
      const edgeX = side.piece.endsWith("_left") ? Math.min(...xs) : Math.max(...xs);
      const inward = side.piece.endsWith("_left") ? 1 : -1;
      const pl = placket(p, inward > 0 ? "min" : "max");
      const top = Math.min(...ys), bottom = Math.max(...ys);
      const edge = pl && Math.abs(pl.x - edgeX) < 0.05 ? pl.x : edgeX;
      const x = edge + inward * 1.75;
      const rows: number[] = [];
      if (lapel) {
        const k = Math.max(2, Math.min(5, Math.round((bottom - top) / 15)));
        for (let i = 0; i < k; i++) rows.push(top + 1.5 + i * 10);
      } else for (let y = top + 1.5; y <= bottom - 6; y += BUTTON_SPACING) rows.push(y);
      for (const y of rows) {
        if (kind === "hole") { push(p.id, { kind, x, y, vertical: !lapel }); continue; }
        push(p.id, { kind, x, y });
        // double-breasted: a second column of buttons, mirrored about the centre front
        if (ext >= 5) push(p.id, { kind, x: 2 * (edge + inward * ext) - x, y });
      }
    }
  }

  // Collar stand of a buttoned front: a buttonhole at the left end, its button at the right end.
  const stand = byId.get("collar_stand");
  if (stand && buttoned) {
    const [x0, y0, x1, y1] = stand.bbox, ym = (y0 + y1) / 2 + 0.3;
    push(stand.id, { kind: "hole", x: x1 - 1.5, y: ym, vertical: false });
    push(stand.id, { kind: "button", x: x0 + 1.5, y: ym });
  }

  // Cuffs with a sleeve opening (a placket): buttons at the underlap end. Closed band cuffs have none; french cuffs
  // take cufflinks. The sleeve plackets close with one small button each.
  const opening = pieces.some((p) => p.pattern === "sleeve_placket");
  const perCuff = !opening || cuff === "french" || cuff === "none" ? 0 : cuff === "barrel-2" ? 2 : 1;
  for (const p of pieces) {
    const [x0, y0, x1, y1] = p.bbox;
    if (p.pattern === "cuff" && perCuff) {
      const xb = p.side === "right" ? x1 - 1.6 : x0 + 1.6;
      for (let i = 1; i <= perCuff; i++) push(p.id, { kind: "button", x: xb, y: y0 + ((y1 - y0) * i) / (perCuff + 1) });
    }
    if (p.pattern === "sleeve_placket") push(p.id, { kind: "button", x: (x0 + x1) / 2, y: y0 + (y1 - y0) * 0.55 });
    // a waistband closes with one button over its 3 cm overlap: the hole in the overlap, the button under it
    if (p.pattern === "waistband") {
      push(p.id, { kind: "hole", x: x1 - 1.5, y: (y0 + y1) / 2, vertical: false });
      push(p.id, { kind: "button", x: x0 + 1.5, y: (y0 + y1) / 2 });
    }
  }

  // Button-down collar: a buttonhole near each point, on the line from the tip to the collar's end.
  const c = byId.get("collar");
  if (c && collar === "button-down") {
    for (const sign of [-1, 1]) {
      const sidePts = c.outline.filter(([x]) => x * sign > 0);
      if (!sidePts.length) continue;
      const tip = sidePts.reduce((a, b) => (b[1] < a[1] ? b : a));
      const low = sidePts.filter(([, y]) => y > c.bbox[3] - 1.5);
      if (!low.length) continue;
      const end = low.reduce((a, b) => (b[0] * sign > a[0] * sign ? b : a));
      const L = dist(tip, end) || 1;
      push("collar", { kind: "hole", x: tip[0] + ((end[0] - tip[0]) * 1.6) / L, y: tip[1] + ((end[1] - tip[1]) * 1.6) / L, vertical: false });
    }
    // their buttons, on the fronts under the points: 9 cm below the neck point, 40% of the way to the front edge
    for (const p of pieces) {
      if (p.pattern !== "front" && p.pattern !== "bodice_front") continue;
      const [x0, , x1] = p.bbox;
      const halves = p.side === "center" ? ([[x0, 0], [0, x1]] as const) : ([[x0, x1]] as const);
      for (const [a, b] of halves) {
        const pts = p.outline.filter(([x]) => x >= a - 1e-6 && x <= b + 1e-6);
        if (!pts.length) continue;
        const hnp = pts.reduce((m, q) => (q[1] < m[1] ? q : m));
        const cf = p.side === "center" ? 0 : p.side === "left" ? x0 : x1;
        push(p.id, { kind: "button", x: hnp[0] + (cf - hnp[0]) * 0.4, y: hnp[1] + 9 });
      }
    }
  }
  return out;
}

/** Jacket and coat lapels, for the 3D: on each front the lapel is the part of the outline beyond the roll line, from
 *  the gorge (where the collar meets it) down to the break point (the top button). The 3D folds that part outward
 *  along the line, so the facing side shows. Found from the facing seam (lapel tip, via the break, to the hem). */
export interface LapelRoll { pieceId: string; gorge: [number, number]; breakPt: [number, number]; tip: [number, number]; lapel: number[] }
export function lapelRolls(pieces: Piece[], seams: Seam[]): LapelRoll[] {
  const out: LapelRoll[] = [];
  for (const s of seams) {
    if (!/^facing_(left|right)$/.test(s.id) || !("start" in s.a) || !/^front_/.test(s.a.piece)) continue;
    const side = s.a, p = pieces.find((x) => x.id === side.piece);
    if (!p) continue;
    const n = p.outline.length;
    const ix: number[] = [];
    for (let i = side.start; ; i = (i + side.dir + n) % n) { ix.push(i); if (i === side.end || ix.length > n) break; }
    const hem = p.outline[side.end];
    // the break: the highest point of the straight front edge (same x as the hem's front corner)
    const straight = ix.filter((i) => Math.abs(p.outline[i][0] - hem[0]) < 0.05);
    const brk = straight.reduce((a, b) => (p.outline[b][1] < p.outline[a][1] ? b : a), side.end);
    const gorgeIdx = (side.start - side.dir + n) % n;   // the point before the tip, walking away from the facing
    const lapel = ix.slice(0, ix.indexOf(brk) + 1);
    out.push({ pieceId: p.id, gorge: p.outline[gorgeIdx], breakPt: p.outline[brk], tip: p.outline[side.start], lapel: [gorgeIdx, ...lapel] });
  }
  return out;
}

/** Buttons to buy for one garment: every "button" mark (spares are the pack's choice). */
export function buttonCount(marks: Map<string, Mark[]>): number {
  let n = 0;
  for (const list of marks.values()) for (const m of list) if (m.kind === "button") n++;
  return n;
}

/** SVG for the marks of one piece, offset by (dx, dy), at true scale (cm). */
export function marksSvg(marks: Mark[], dx = 0, dy = 0, ink = "#111"): string {
  return marks.map((m) => {
    if (m.kind === "place") {
      return `<path d="${m.d}" transform="translate(${dx} ${dy})" fill="none" stroke="${ink}" stroke-width="0.08" stroke-dasharray="0.6 0.3"/>`;
    }
    if (m.kind === "button") return `<circle cx="${(m.x + dx).toFixed(2)}" cy="${(m.y + dy).toFixed(2)}" r="0.55" fill="none" stroke="${ink}" stroke-width="0.08"/>`;
    const h = HOLE_CM / 2;
    return m.vertical
      ? `<line x1="${(m.x + dx).toFixed(2)}" y1="${(m.y + dy - h).toFixed(2)}" x2="${(m.x + dx).toFixed(2)}" y2="${(m.y + dy + h).toFixed(2)}" stroke="${ink}" stroke-width="0.12"/>`
      : `<line x1="${(m.x + dx - h).toFixed(2)}" y1="${(m.y + dy).toFixed(2)}" x2="${(m.x + dx + h).toFixed(2)}" y2="${(m.y + dy).toFixed(2)}" stroke="${ink}" stroke-width="0.12"/>`;
  }).join("");
}
