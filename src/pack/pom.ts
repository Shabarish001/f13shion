// Finished-garment measurements (points of measure, POM) taken from B's pattern itself, per size: what QC checks on
// the sewn garment laid flat, with tolerances and grade steps. Body measurements (the size chart) say who it fits;
// this says what the factory must deliver.
// All on the sewing line (seam allowance excluded). Girths are given flat (½), as a QC table measures them.
import type { Piece, Seam, Size } from "../contract";

export interface PomRow {
  key: string;                     // pw:pom:<key> is its label, pw:how:<key> how to measure
  values: Partial<Record<Size, number>>;
  tol: number;
}

const r5 = (n: number) => Math.round(n * 2) / 2;
const h = (p: Piece) => p.bbox[3] - p.bbox[1];

/** Width of the outline along the horizontal line y (outermost crossings). */
export function widthAt(p: Piece, y: number): number {
  const xs: number[] = [];
  const o = p.outline;
  for (let i = 0; i < o.length; i++) {
    const [x0, y0] = o[i], [x1, y1] = o[(i + 1) % o.length];
    if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
  }
  return xs.length >= 2 ? Math.max(...xs) - Math.min(...xs) : 0;
}
const maxWidth = (p: Piece, from = 0, to = 1) => {
  let w = 0;
  for (let i = 0; i <= 40; i++) w = Math.max(w, widthAt(p, p.bbox[1] + h(p) * (from + ((to - from) * i) / 40)));
  return w;
};
const seamLen = (seams: Seam[], re: RegExp) => {
  const s = seams.find((x) => re.test(x.id) && "lengthCm" in x.a);
  return s && "lengthCm" in s.a ? s.a.lengthCm : 0;
};
/** The y where this piece's side seam starts (the underarm) or ends (the hem at the side), from the seam's own ends. */
function sideY(p: Piece, seams: Seam[], end: "top" | "bottom"): number | null {
  for (const s of seams) {
    if (!/^side_/.test(s.id)) continue;
    for (const side of [s.a, s.b]) {
      if (!side || !("start" in side) || side.piece !== p.id) continue;
      const ys = [p.outline[side.start][1], p.outline[side.end][1]];
      return end === "top" ? Math.min(...ys) : Math.max(...ys);
    }
  }
  return null;
}

/** The y where a lower piece's side waist sits (top of outseam / skirt side seam). */
function waistSideY(p: Piece, seams: Seam[]): number | null {
  for (const s of seams) {
    if (!/^(outseam|skirt_side)_/.test(s.id)) continue;
    for (const side of [s.a, s.b]) {
      if (!side || !("start" in side) || side.piece !== p.id) continue;
      return Math.min(p.outline[side.start][1], p.outline[side.end][1]);
    }
  }
  return null;
}

const by = (pieces: Piece[], re: RegExp) => pieces.filter((p) => re.test(p.pattern));

/** The garment's points of measure at one size. */
export function measure(pieces: Piece[], seams: Seam[]): Record<string, number> {
  const out: Record<string, number> = {};
  const closure = seams.find((s) => s.type === "closure");
  const ext = Number(/\(([\d.]+) cm in/.exec(closure?.note ?? "")?.[1] ?? 0);   // each front past centre front

  // ---- tops and bodices ----
  const fronts = by(pieces, /^(front|bodice_front)$/), backs = by(pieces, /^(back|bodice_back)$/);
  if (fronts.length && backs.length) {
    const at = (p: Piece) => { const y = sideY(p, seams, "top"); return y == null ? maxWidth(p, 0, 0.5) : widthAt(p, y + 2.5); };
    const back = backs.reduce((a, p) => a + at(p), 0);
    // two fronts lap over each other: past centre front by `ext` each; a wrap (no closure seam) is taken as the back
    let front = fronts.reduce((a, p) => a + at(p), 0);
    if (fronts.length === 2) front = closure ? front - 2 * ext : back;
    out.chest = (front + back) / 2;
    // at the foot of the side seam: a shirt tail curves below it
    const bottom = (p: Piece) => { const y = sideY(p, seams, "bottom"); return widthAt(p, (y ?? p.bbox[3]) - 0.3); };
    const lowerParts = by(pieces, /^(skirt_front|skirt_back)$/);
    if (!lowerParts.length && !by(pieces, /^leg_/).length) {
      let fb = fronts.reduce((a, p) => a + bottom(p), 0);
      if (fronts.length === 2) fb = closure ? fb - 2 * ext : backs.reduce((a, p) => a + bottom(p), 0);
      out.hem = (fb + backs.reduce((a, p) => a + bottom(p), 0)) / 2;
    }
    const below = by(pieces, /^(skirt_front|leg_front)$/);
    const yoke = by(pieces, /^yoke$/).length ? 2.5 : 0;
    out.length = Math.max(...fronts.map(h)) + yoke + (below.length ? Math.max(...below.map(h)) : 0);
  }
  const sleeve = by(pieces, /^sleeve$/)[0];
  if (sleeve) {
    const cuff = by(pieces, /^cuff$/)[0];
    const rib = cuff && /rib/i.test(seams.find((s) => /^cuff_/.test(s.id))?.note ?? "");
    const folded = cuff && (h(cuff) >= 12 || rib);
    out.sleeve = h(sleeve) + (cuff ? (folded ? h(cuff) / 2 : h(cuff)) : 0);
    out.bicep = maxWidth(sleeve) / 2;
    out.sleeveOpening = cuff ? (rib ? cuff.bbox[2] - cuff.bbox[0] : cuff.bbox[2] - cuff.bbox[0] - 2) / 2 : widthAt(sleeve, sleeve.bbox[3] - 0.3) / 2;
  }
  const collar = by(pieces, /^collar$/)[0];
  if (collar) out.collar = collar.bbox[2] - collar.bbox[0];

  // ---- skirts, trousers, the lower half of dresses and jumpsuits ----
  const legs = by(pieces, /^(leg_front|leg_back)$/), skirts = by(pieces, /^(skirt_front|skirt_back)$/);
  // a wrap skirt's two fronts lap over each other: one of them makes the front
  const wrap = !closure && skirts.some((p) => p.pattern === "skirt_front" && p.side === "right") && skirts.some((p) => p.pattern === "skirt_front" && p.side === "left");
  const lower = [...legs, ...skirts.filter((p) => !(wrap && p.pattern === "skirt_front" && p.side === "right"))];
  if (lower.length) {
    const band = by(pieces, /^waistband$/)[0];
    const waistSeams = seams.filter((s) => /^waist_/.test(s.id) && "lengthCm" in s.a && !(wrap && /front_right/.test(s.id))).reduce((a, s) => a + ("lengthCm" in s.a ? s.a.lengthCm : 0), 0);
    // per lower piece, one leg or skirt half counts once: legs come left and right, so all of them make the girth
    const tops = lower.reduce((a, p) => a + widthAt(p, p.bbox[1] + 0.3), 0);
    out.waist = (band ? band.bbox[2] - band.bbox[0] - 3 : waistSeams || tops) / 2;
    const hipY = (p: Piece) => (waistSideY(p, seams) ?? (p.pattern === "leg_back" ? p.bbox[1] + 2.5 : p.bbox[1])) + 20;
    out.hip = lower.reduce((a, p) => a + widthAt(p, hipY(p)), 0) / 2;
    if (legs.length) {
      const left = legs.filter((p) => p.side !== "right");
      out.thigh = left.reduce((a, p) => a + maxWidth(p), 0) / 2;
      out.legOpening = left.reduce((a, p) => a + widthAt(p, p.bbox[3] - 0.3), 0) / 2;
      out.inseam = seamLen(seams, /^inseam_/);
      out.outseam = seamLen(seams, /^outseam_/);
      out.frontRise = seamLen(seams, /^crotch_front/);
      out.backRise = seamLen(seams, /^crotch_back/);
    } else {
      out.skirtLength = Math.max(...skirts.map(h));
      out.sweep = lower.reduce((a, p) => a + widthAt(p, p.bbox[3] - 0.3), 0) / 2;
    }
  }
  for (const k of Object.keys(out)) if (!out[k] || !Number.isFinite(out[k])) delete out[k];
  return out;
}

const ORDER = ["chest", "length", "hem", "sleeve", "bicep", "sleeveOpening", "collar", "waist", "hip", "thigh", "legOpening",
  "inseam", "outseam", "frontRise", "backRise", "skirtLength", "sweep"];

/** One row per point of measure, values per size, tolerance (½ girths ±1 when large, else ±0.5; lengths ±1 / ±0.5). */
export function pomTable(bySize: Partial<Record<Size, Record<string, number>>>): PomRow[] {
  const keys = ORDER.filter((k) => Object.values(bySize).some((m) => m && m[k]));
  return keys.map((key) => {
    const values: Partial<Record<Size, number>> = {};
    for (const [s, m] of Object.entries(bySize) as [Size, Record<string, number>][]) if (m?.[key]) values[s] = r5(m[key]);
    const v = Math.max(...Object.values(values).map(Number));
    return { key, values, tol: v >= 30 ? 1 : 0.5 };
  });
}

/** Grade steps between neighbouring sizes, e.g. "2 · 2 · 2.5 · 2.5". */
export function gradeSteps(row: PomRow, sizes: Size[]): string {
  const steps: string[] = [];
  for (let i = 1; i < sizes.length; i++) {
    const a = row.values[sizes[i - 1]], b = row.values[sizes[i]];
    steps.push(a != null && b != null ? String(r5(b - a)) : "—");
  }
  return steps.join(" · ");
}
