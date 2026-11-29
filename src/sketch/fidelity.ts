// Does a redrawn F13 sketch show what the edit asked for? Pure string parsing (no DOM), so the browser's
// change_design, the server and the fidelity check script share it.
//   lengthRatio(svg, parts): skirt (or leg) height / its width at the top, from the drawing's own coordinates.
//   checkEdit(svg, parts, want): is the hem where the edit put it, is the slit / pocket there?
// F13's paths are absolute (M, L, C, Q, H, V, Z), so a part's box is the box of its points (curve control points
// included: a few px too generous at the bulges, never too small).
import type { PartName, Sketch } from "../contract";

type Box = [number, number, number, number];

/** The id="component-N" group's inner SVG (its paths), or "". Components don't nest in F13's output. */
function group(svg: string, id: string): string {
  const at = svg.indexOf(`id="${id}"`);
  if (at < 0) return "";
  const start = svg.lastIndexOf("<g", at);
  let depth = 0;
  const re = /<g\b|<\/g>/g;
  re.lastIndex = start;
  for (let m = re.exec(svg); m; m = re.exec(svg)) {
    depth += m[0] === "</g>" ? -1 : 1;
    if (!depth) return svg.slice(start, m.index);
  }
  return svg.slice(start);
}

/** Box of every absolute path point in `inner`. Relative commands are skipped (they'd need a running point). */
function pathsBox(inner: string): Box | null {
  let b: Box | null = null;
  const add = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    b = b ? [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] : [x, y, x, y];
  };
  for (const m of inner.matchAll(/\sd="([^"]+)"/g)) {
    const d = m[1];
    if (/[mlcqhvsta]/.test(d)) continue;   // relative path: not F13's style, skip rather than guess
    let x = 0, y = 0;
    for (const seg of d.matchAll(/([MLCQSTHVZ])([^MLCQSTHVZ]*)/g)) {
      const n = (seg[2].match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
      if (seg[1] === "H") { for (const v of n) add((x = v), y); continue; }
      if (seg[1] === "V") { for (const v of n) add(x, (y = v)); continue; }
      for (let i = 0; i + 1 < n.length; i += 2) add((x = n[i]), (y = n[i + 1]));
    }
  }
  return b;
}

/** The box around all of a part's components in the drawing, or null when the part isn't there. */
export function partBox(svg: string, ids: string[] | undefined): Box | null {
  let b: Box | null = null;
  for (const id of ids ?? []) {
    const g = pathsBox(group(svg, id));
    if (g) b = b ? [Math.min(b[0], g[0]), Math.min(b[1], g[1]), Math.max(b[2], g[2]), Math.max(b[3], g[3])] : g;
  }
  return b;
}

/** Height / width of the part that carries the hem (the skirt of a skirt or dress, the legs of trousers), waistband
 *  included. F13 scales every drawing to fill its canvas, so the length only shows as this proportion. */
export function lengthRatio(svg: string, parts: Sketch["parts"], garment: string): number | null {
  const main: PartName = garment === "trousers" || garment === "shorts" || garment === "jumpsuit" ? "leg" : "skirt";
  const box = partBox(svg, [...(parts[main] ?? []), ...(garment === "skirt" ? parts.waistband ?? [] : [])]);
  if (!box || !parts[main]?.length) return null;
  const w = box[2] - box[0];
  return w > 0 ? Math.round(((box[3] - box[1]) / w) * 100) / 100 : null;
}

/** Height / width F13 draws for each length (measured on its skirts, docs/proof/fidelity/README.md): every
 *  length up to midi comes back about 0.8, "ankle-length maxi ... tall and narrow" about 1.5. So only the long one
 *  can be told apart, and a long one must not stay short. */
export const LENGTH_RATIO: Record<string, [number, number]> = {
  mini: [0, 1.2], knee: [0, 1.25], midi: [0.6, 2.4], ankle: [1.25, 9], maxi: [1.25, 9], full: [1.25, 9],
};

const lengthKey = (l: string) => (/ankle|floor|maxi|full/.test(l) ? "ankle" : /midi|calf/.test(l) ? "midi" : /knee/.test(l) ? "knee" : /mini|thigh/.test(l) ? "mini" : l);

export interface EditWant { length?: string; slit?: string; pockets?: boolean }
export interface EditCheck { ok: boolean; problems: string[]; ratio: number | null }

/** Checks a redraw against what the edit asked for. Only what can be seen reliably is checked. */
export function checkEdit(svg: string, parts: Sketch["parts"], garment: string, want: EditWant): EditCheck {
  const problems: string[] = [];
  const ratio = want.length && ["skirt", "dress", "trousers", "jumpsuit"].includes(garment) ? lengthRatio(svg, parts, garment) : null;
  if (want.length && ratio != null) {
    const range = LENGTH_RATIO[lengthKey(want.length)];
    if (range && (ratio < range[0] || ratio > range[1])) problems.push(`hem drawn at ${ratio}× the width, ${want.length} wants ${range[0]}–${range[1]}`);
  }
  // F13 names each component in a comment: a slit or vent comes back as its own component, or the skirt
  // panels come back split. A slit asked for and no word of it in the drawing: not drawn.
  if (want.slit && !/<!--[^>]*\b(slit|split|vent|opening)\b[^>]*-->/i.test(svg)) problems.push("no slit in the drawing");
  if (want.pockets && !parts.pocket?.length) problems.push("no pocket in the drawing");
  return { ok: !problems.length, problems, ratio };
}
