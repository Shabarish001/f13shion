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
 *  `_closure` (spec.features.closure) is kept for callers; the seam already carries the answer. */
export function pieceMarks(pieces: Piece[], seams: Seam[], collar: Spec["collar"], _closure?: string): Map<string, Mark[]> {
  const out = new Map<string, Mark[]>();
  const push = (id: string, m: Mark) => out.set(id, [...(out.get(id) ?? []), m]);
  const byId = new Map(pieces.map((p) => [p.id, p]));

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
      const x = (pl && Math.abs(pl.x - edgeX) < 0.05 ? pl.x : edgeX) + inward * 1.75;
      for (let y = top + 1.5; y <= bottom - 6; y += BUTTON_SPACING) push(p.id, kind === "hole" ? { kind, x, y, vertical: true } : { kind, x, y });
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
  }
  return out;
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
