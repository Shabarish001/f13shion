// Construction marks drawn on pieces for the 2D view and the factory export: where pockets, flaps, patches and
// the loop are placed, buttons and buttonholes on the plackets, and the buttonholes on a button-down collar.
// Derived from pieces + seams, so they follow sizes and hand edits; the shared contract stays unchanged.
import type { Piece, Seam, Spec } from "../contract";
import { closureOf } from "./engine/draft";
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

/** Marks per piece id. `closure` is spec.features.closure: buttons and buttonholes only on a buttoned front
 *  (a pullover has one front and no placket; a zipped front has no buttons). */
export function pieceMarks(pieces: Piece[], seams: Seam[], collar: Spec["collar"], closure?: string): Map<string, Mark[]> {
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

  // Plackets: buttonholes on the left front (it laps over), buttons on the right, 1.75 cm in from the edge.
  const buttoned = closureOf(closure) === "buttons" && seams.some((s) => s.type === "closure");
  for (const [id, side, kind] of buttoned ? [["front_left", "min", "hole"], ["front_right", "max", "button"]] as const : []) {
    const p = byId.get(id);
    const pl = p && placket(p, side);
    if (!pl) continue;
    const x = side === "min" ? pl.x + 1.75 : pl.x - 1.75;
    for (let y = pl.top + 1.5; y <= pl.bottom - 6; y += BUTTON_SPACING) {
      push(id, kind === "hole" ? { kind, x, y, vertical: true } : { kind, x, y });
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
