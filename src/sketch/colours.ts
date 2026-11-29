// Front and back must be the same garment in the same colours. F13 draws each view from its own request, so a back
// can drift (a lighter blue, a cuff a shade off, a sleeve band in the body colour). matchColours repaints the back:
// for each part both views have, the back's fills move by the difference between the two main colours, so the
// back keeps its own shading but lands on the front's colour. Pure string work (no DOM): browser, server, scripts.
import type { Sketch } from "../contract";
import { components } from "./indexParts";

type RGB = [number, number, number];
const rgb = (c: string): RGB | null => {
  const m = c.trim().toLowerCase().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
};
const toHex = (c: RGB) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
export const colourDistance = (a: string, b: string) => {
  const x = rgb(a), y = rgb(b);
  return x && y ? Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) : 0;
};

// Parts that carry the garment's colours. Small trims (buttons, pockets, prints) are left as drawn.
const PARTS = ["body", "bodice", "skirt", "leg", "sleeve", "hood", "collar", "cuff", "waistband", "hem", "yoke", "strap", "belt"] as const;

/** Each component's source fragment, by id. */
function fragments(svg: string): Map<string, { start: number; end: number }> {
  const out = new Map<string, { start: number; end: number }>();
  const starts = [...svg.matchAll(/<g\b[^>]*\bid="(component-\d+)"/g)];
  starts.forEach((m, i) => out.set(m[1], { start: m.index!, end: i + 1 < starts.length ? starts[i + 1].index! : svg.lastIndexOf("</svg>") }));
  return out;
}

const MAX_DRIFT = 150;

/** Prints and motifs keep their own colours. */
const GRAPHIC = /\b(print|graphic|logo|motif|star|embroider\w*|crest|pattern|stripes?|flower|floral|smiley|text|lettering)\b/i;

const FILL = /(<(?:path|circle|rect|ellipse|polygon)\b[^>]*?\bfill=")(#[0-9a-fA-F]{3,6})(")/g;

/** The main fill of a part: the fill covering the largest bounding-box area among its groups. */
export function partColour(svg: string, ids: string[] = []): string | null {
  const frags = fragments(svg);
  const comps = components(svg);
  const boxes = new Map(comps.map((c) => [c.id, c.bbox]));
  // A print or motif on the part is not the part's colour (a gold bee once made a blue shirt's body "gold").
  const graphic = new Set(comps.filter((c) => c.name && GRAPHIC.test(c.name)).map((c) => c.id));
  ids = ids.filter((id) => !graphic.has(id));
  const area = new Map<string, number>();
  for (const id of ids) {
    const f = frags.get(id);
    if (!f) continue;
    const fill = [...svg.slice(f.start, f.end).matchAll(FILL)][0]?.[2]?.toLowerCase();
    if (!fill) continue;
    const b = boxes.get(id);
    area.set(fill, (area.get(fill) ?? 0) + (b ? (b[2] - b[0]) * (b[3] - b[1]) : 1));
  }
  return [...area.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Repaint the back's parts onto the front's colours (only where they differ by more than `tolerance`). */
export function matchColours(back: Pick<Sketch, "svg" | "parts">, front: Pick<Sketch, "svg" | "parts">, tolerance = 40): { svg: string; changed: string[] } {
  const frags = fragments(back.svg);
  const graphics = new Set(components(back.svg).filter((c) => c.name && GRAPHIC.test(c.name)).map((c) => c.id));
  const shifts = new Map<string, RGB>();          // component id -> colour shift
  const changed: string[] = [];
  for (const p of PARTS) {
    const f = partColour(front.svg, front.parts[p]), b = partColour(back.svg, back.parts[p]);
    // Shading drift is 40-110 apart; more than MAX_DRIFT means the two views read the part differently (a different
    // group under the same name), and repainting would do harm.
    if (!f || !b || colourDistance(f, b) <= tolerance || colourDistance(f, b) > MAX_DRIFT) continue;
    const [fr, br] = [rgb(f)!, rgb(b)!];
    const shift: RGB = [fr[0] - br[0], fr[1] - br[1], fr[2] - br[2]];
    for (const id of back.parts[p] ?? []) if (!shifts.has(id) && !graphics.has(id)) shifts.set(id, shift);
    changed.push(p);
  }
  if (!shifts.size) return { svg: back.svg, changed };
  // Rebuild the SVG with each shifted component's fills moved by its part's shift.
  const edits = [...shifts.entries()].map(([id, s]) => ({ ...frags.get(id)!, s })).filter((e) => e.start !== undefined).sort((a, b) => a.start - b.start);
  let out = "", at = 0;
  for (const e of edits) {
    out += back.svg.slice(at, e.start);
    out += back.svg.slice(e.start, e.end).replace(FILL, (_m, a: string, c: string, z: string) => {
      const v = rgb(c)!;
      return `${a}${toHex([v[0] + e.s[0], v[1] + e.s[1], v[2] + e.s[2]])}${z}`;
    });
    at = e.end;
  }
  return { svg: out + back.svg.slice(at), changed };
}
