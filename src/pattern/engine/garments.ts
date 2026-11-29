// Patterns for every garment besides the shirt: blouse, t-shirt, hoodie, jacket, coat, dress, skirt, trousers,
// shorts and jumpsuit. Three blocks, reused the way a pattern maker would:
//   - a bodice (front and back from the neck to a hem or the waist, with a set-in sleeve), for every top and the
//     top half of dresses and jumpsuits;
//   - a skirt (front and back from the waist, straight, A-line, flared or wrapped), for skirts and dresses;
//   - a trouser leg (front and back with crotch extensions), for trousers, shorts and jumpsuits.
// Pieces go through the shirt's Builder (fold, mirror, seams by key point), so they follow the same contract
// conventions and every seam's two sides are measured on the real outlines.
// Measurements are the shirt's (contract v2). Waist, hip, rise and inseam aren't in it yet, so they are derived
// from the chest and the back length with standard proportions (bodyOf).
import type { Garment, Measurements, Piece, Seam, Spec } from "../../contract";
import { Builder, toPieces } from "./build";
import { easeOf, lengthAdjustOf, necklineOf, type HalfPiece, type Neckline } from "./draft";
import { cubic, dist, quad, type Pt } from "./geometry";

type M = Omit<Measurements, "size">;
type LR = "left" | "right";
const SIDES: LR[] = ["left", "right"];

/** Every garment B drafts. The shirt has its own engine (draft.ts, build.ts); the rest are here. */
export const DRAFTED: readonly Garment[] = [
  "shirt", "blouse", "t-shirt", "hoodie", "jacket", "coat", "dress", "skirt", "trousers", "shorts", "jumpsuit",
];

// ---------------- body ----------------

export interface Body extends M {
  napeWaist: number; waist: number; hip: number; hipDepth: number; rise: number; inseam: number;
}

/** The shirt measurements plus the ones a skirt or trousers need: the ones given (a size chart's, or typed in the
 *  inspector), else in standard proportion to chest and length. */
export function bodyOf(m: M): Body {
  const f = Math.sqrt(m.chest / 104);
  return {
    ...m, napeWaist: m.backLength * 0.56, waist: m.waist ?? m.chest * 0.85, hip: m.hip ?? m.chest + 2,
    hipDepth: m.hipDepth ?? 20 * f, rise: m.rise ?? 26.5 * f, inseam: m.inseam ?? m.sleeve * 1.25,
  };
}

/** Measurements a size chart may leave out (bodyOf derives them); the inspector can set or clear them. */
export const OPTIONAL_MEASUREMENTS = ["waist", "hip", "hipDepth", "rise", "inseam"] as const;

/** Women's body chart (EU 34–42), for the garments cut on a women's block. chest = bust. backLength is the shirt's
 *  convention (nape to a hip-length hem; nape to waist = 0.56 of it, 39–41 cm here). */
export const WOMEN_GRADING: Record<"XS" | "S" | "M" | "L" | "XL", M> = {
  XS: { chest: 82, waist: 64, hip: 90, neck: 33, backLength: 70, shoulder: 37, sleeve: 58, wrist: 15, hipDepth: 19.5, rise: 25.5, inseam: 77 },
  S: { chest: 86, waist: 68, hip: 94, neck: 34, backLength: 71, shoulder: 38, sleeve: 59, wrist: 15.5, hipDepth: 20, rise: 26, inseam: 78 },
  M: { chest: 90, waist: 72, hip: 98, neck: 35, backLength: 72, shoulder: 39, sleeve: 60, wrist: 16, hipDepth: 20.5, rise: 26.5, inseam: 79 },
  L: { chest: 96, waist: 78, hip: 104, neck: 36.5, backLength: 73, shoulder: 40.5, sleeve: 61, wrist: 16.5, hipDepth: 21, rise: 27.5, inseam: 80 },
  XL: { chest: 102, waist: 84, hip: 110, neck: 38, backLength: 74, shoulder: 42, sleeve: 61.5, wrist: 17, hipDepth: 21.5, rise: 28.5, inseam: 80.5 },
};

/** Which size chart a garment is graded on: dresses, skirts and blouses on the women's, the rest on the men's. */
export const chartOf = (garment: Garment | undefined): "women" | "men" =>
  garment === "dress" || garment === "skirt" || garment === "blouse" ? "women" : "men";

// ---------------- options from the spec ----------------

type Length = "cropped" | "mini" | "short" | "knee" | "midi" | "maxi" | null;
type Silhouette = "straight" | "pencil" | "a-line" | "flare" | "wrap";
type Leg = "slim" | "straight" | "wide" | "flare";

export interface GarmentOptions {
  garment: Garment;
  fit: Spec["fit"];
  sleeve: Spec["sleeve"];
  cuff: Spec["cuff"];
  collar: Spec["collar"];
  pocket: Spec["pocket"];
  neckline: Neckline;
  length: Length;
  silhouette: Silhouette;
  leg: Leg;
  rise: "low" | "mid" | "high";
  closure: "none" | "buttons" | "zip" | "double" | "back-zip" | "wrap";
  hood: boolean;
  /** A slit at the hem of a skirt or dress: on the wearer's left or right side seam, or centre back / front. */
  slit: "left" | "right" | "front" | "back" | null;
  /** cm over the chest on top of the fit's ease (spec.features.ease, draft.ts easeOf). */
  extraEase: number;
  /** cm added to the length (negative = shorter): legs, skirt or top hem (spec.features.lengthadjust, src/pattern/length.ts). */
  lengthAdj: number;
  /** Straps instead of a shoulder (sleeveless dress or jumpsuit): spaghetti (1.2 cm) or wide (3 cm), from
   *  spec.features.straps. Halter, one-shoulder and strapless aren't drafted yet: see patternLimits(). */
  straps: "spaghetti" | "wide" | null;
  /** The neckline asked for was a sweetheart (drafted as such on a strapped bodice; a scoop otherwise). */
  sweetheart: boolean;
}

const has = (t: string, re: RegExp) => re.test(t.toLowerCase());

export function garmentOptions(spec: Partial<Spec>): GarmentOptions {
  const g = (spec.garment ?? "shirt") as Garment;
  const f = spec.features ?? {};
  const all = Object.values(f).join(" ").toLowerCase() + " " + (spec.brief ?? "").toLowerCase();
  const len = (f.length ?? "").toLowerCase();
  const length: Length = /crop/.test(len) ? "cropped" : /mini/.test(len) ? "mini" : /short/.test(len) ? "short"
    : /knee/.test(len) ? "knee" : /midi|mid-calf|calf|tea/.test(len) ? "midi" : /maxi|floor|ankle|long|full/.test(len) ? "maxi" : null;
  const sil = (f.silhouette ?? f.skirt ?? "").toLowerCase() + " " + (f.closure ?? "").toLowerCase();
  const silhouette: Silhouette = /wrap/.test(sil) ? "wrap" : /flare|circle|full|skater|swing|fit-and-flare/.test(sil) ? "flare"
    : /a-line|aline|a line|trapeze/.test(sil) ? "a-line" : /pencil|sheath|bodycon|fitted|tube|wiggle/.test(sil) ? "pencil"
    : /straight|column|shift|slip/.test(sil) ? "straight"
    // no silhouette named: a slim-fit dress or skirt follows the body (straight), the others flare a little (A-line)
    : (g === "skirt" || g === "dress") && spec.fit !== "slim" ? "a-line" : "straight";
  const legT = (f.leg ?? f.silhouette ?? "").toLowerCase();
  const leg: Leg = /wide|palazzo|baggy|relaxed|loose/.test(legT) ? "wide" : /flare|boot/.test(legT) ? "flare"
    : /slim|skinny|tapered|cigarette/.test(legT) ? "slim" : "straight";
  const riseT = (f.rise ?? f.waist ?? "").toLowerCase();
  const rise = /high/.test(riseT) ? "high" : /low|hip/.test(riseT) ? "low" : "mid";
  const cl = (f.closure ?? "").toLowerCase();
  const defaults: Partial<Record<Garment, GarmentOptions["closure"]>> = {
    blouse: "buttons", jacket: "buttons", coat: "buttons", dress: "back-zip", skirt: "back-zip", jumpsuit: "zip",
  };
  let closure: GarmentOptions["closure"] = has(cl, /double/) ? "double" : has(cl, /wrap|tie/) ? "wrap"
    : has(cl, /back/) ? "back-zip" : has(cl, /zip/) ? (g === "dress" || g === "skirt" ? "back-zip" : "zip")
    : has(cl, /button|snap|toggle/) ? "buttons" : has(cl, /none|pull|slip/) ? "none" : defaults[g] ?? "none";
  if (silhouette === "wrap" && (g === "dress" || g === "skirt")) closure = "wrap";
  if ((g === "jacket" || g === "coat") && /double/.test(all)) closure = "double";
  if ((g === "skirt" || g === "trousers" || g === "shorts") && closure !== "wrap") closure = g === "skirt" ? "back-zip" : "zip";
  const hoodT = (f.hood ?? "").toLowerCase();
  return {
    garment: g, fit: spec.fit ?? "regular",
    sleeve: spec.sleeve ?? (g === "t-shirt" ? "short" : "long"),
    cuff: spec.cuff ?? "none", collar: spec.collar ?? "none", pocket: spec.pocket ?? "none",
    neckline: necklineOf(f.neckline), length, silhouette, leg, rise, closure,
    hood: g === "hoodie" ? !/none|no|without/.test(hoodT) : /yes|hood/.test(hoodT) && (g === "jacket" || g === "coat"),
    slit: (g === "skirt" || g === "dress") && /^(left|right|front|back)$/.test(f.slit ?? "") ? (f.slit as GarmentOptions["slit"]) : null,
    extraEase: easeOf(f.ease),
    lengthAdj: lengthAdjustOf(f.lengthadjust),
    straps: strapsOf(g, spec),
    sweetheart: /sweetheart/.test((f.neckline ?? "").toLowerCase()),
  };
}

const STRAPPED: readonly Garment[] = ["dress", "jumpsuit"];
/** Straps the bodice is drafted with: only on a sleeveless, collarless dress or jumpsuit. */
function strapsOf(g: Garment, spec: Partial<Spec>): GarmentOptions["straps"] {
  const v = (spec.features?.straps ?? "").toLowerCase();
  if (!STRAPPED.includes(g) || (spec.collar && spec.collar !== "none")) return null;
  if ((spec.sleeve ?? "none") !== "none") return null;
  return v === "spaghetti" ? "spaghetti" : v === "wide" ? "wide" : null;
}

/** What the spec asks for that this pattern does not draft (yet), in words for the UI, so a different garment is
 *  never substituted silently. Empty when the pattern follows the spec. */
export function patternLimits(spec: Partial<Spec>): string[] {
  const g = (spec.garment ?? "shirt") as Garment;
  const f = spec.features ?? {};
  const out: string[] = [];
  const st = (f.straps ?? "").toLowerCase();
  if (st && STRAPPED.includes(g)) {
    if (st === "halter" || st === "one-shoulder" || st === "strapless")
      out.push(`${st === "strapless" ? "A strapless" : st === "halter" ? "A halter" : "A one-shoulder"} bodice isn't drafted yet: the pattern shows a regular sleeveless bodice.`);
    else if ((spec.sleeve ?? "none") !== "none") out.push(`The spec has both ${st} straps and sleeves: the pattern keeps the sleeves, without straps.`);
    else if (spec.collar && spec.collar !== "none") out.push(`The spec has both ${st} straps and a collar: the pattern keeps the collar, without straps.`);
  }
  const nl = (f.neckline ?? "").toLowerCase();
  if (["halter", "off-shoulder", "cowl", "turtleneck", "mock-neck", "keyhole"].includes(nl) && g !== "shirt")
    out.push(`The ${nl} neckline isn't drafted yet: the pattern uses the nearest neckline it has.`);
  if (nl === "sweetheart" && STRAPPED.includes(g) && !strapsOf(g, spec))
    out.push("The sweetheart neckline is drafted as a scoop on a full-shoulder bodice (sweetheart is drafted with straps).");
  return out;
}

// ---------------- small geometry helpers ----------------

const sum = (pts: Pt[]) => { let s = 0; for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]); return s; };

/** Splits a polyline at arc length s, returning the points with the split point inserted and its index. */
function splitAt(pts: Pt[], s: number): { pts: Pt[]; at: number } {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1], pts[i]);
    if (acc + d >= s) {
      const t = d ? (s - acc) / d : 0;
      if (t < 1e-3) return { pts, at: i - 1 };
      if (t > 1 - 1e-3) return { pts, at: i };
      const p: Pt = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
      return { pts: [...pts.slice(0, i), p, ...pts.slice(i)], at: i };
    }
    acc += d;
  }
  return { pts, at: pts.length - 1 };
}

/** Bisection: x in [lo, hi] where f(x) = target, f increasing. */
function solve(f: (x: number) => number, target: number, lo: number, hi: number): number {
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (f(mid) < target) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

const rect = (w: number, h: number, keys: Record<string, Pt> = {}): HalfPiece =>
  ({ poly: [[0, 0], [w, 0], [w, h], [0, h]], grain: "h", notches: [], keys: { tl: [0, 0], tr: [w, 0], br: [w, h], bl: [0, h], ...keys } });

// ---------------- the bodice block ----------------

interface BodiceSpec {
  ease: number;          // over the chest
  hemY: number;          // from the high neck point
  waistQ?: number;       // quarter waist when shaped (dress, jumpsuit, fitted blouse)
  hemQ?: number;         // quarter width at the hem (default: the chest quarter)
  ext: number;           // front overlap past centre front; 0 with a zip; <0: cut on the fold
  wrap: boolean;         // wrap front: the front edge runs from the neck point down to the waist
  neck: { w: number; f: number; b: number; fc: Pt; bc: Pt };
  lapel: boolean;        // jacket and coat: lapel and gorge line instead of a neckline
  sleeveless: boolean;
  armDrop: number;       // extra armhole depth (jackets, coats, oversized)
  bustDart?: number;     // women's block: a side bust dart this wide (cm), 4 cm below the underarm, aimed at the bust
  /** Strapped bodice: a low top edge (bust level in front, below the shoulder blades behind) and a strap of width w
   *  cut on at each side, rising to the shoulder line; the shoulder seam joins the front and back straps. */
  strap?: { w: number; sweetheart: boolean };
}

interface Bodice { front: HalfPiece; back: HalfPiece; backArm: number; frontArm: number; q: number; waistY: number }

function neckShape(b: Body, n: Neckline, sx: number): BodiceSpec["neck"] {
  const base = b.neck / 6 + 0.5, fnd = b.neck / 6 + 2;
  const shape = {
    round: { w: base + 1, f: fnd + 1.5, b: 2, fc: (w: number, f: number): Pt => [w * 0.9, f - 0.5] },   // a crew neck, ~10 cm deep
    "v-neck": { w: base + 1, f: fnd + 12, b: 2, fc: (w: number, f: number): Pt => [w / 2, (f + 2.5) / 2] },
    scoop: { w: base + 3, f: fnd + 9, b: 3, fc: (w: number, f: number): Pt => [w * 0.95, f] },
    boat: { w: base + 6, f: 5.5, b: 1, fc: (w: number, f: number): Pt => [w * 0.7, f] },
    square: { w: base + 2, f: fnd + 8, b: 2, fc: (w: number, f: number): Pt => [w, f] },
  }[n];
  const w = Math.min(shape.w, sx - 4);
  return { w, f: shape.f, b: shape.b, fc: shape.fc(w, shape.f), bc: [w * 0.7, shape.b] };
}

/** A collar's neckline: the shirt's, sized for a stand. */
function collarNeck(b: Body): BodiceSpec["neck"] {
  const w = b.neck / 6 + 0.5, fnd = b.neck / 6 + 2;
  return { w, f: fnd + 2, b: 2, fc: [w * 0.9, fnd + 1.5], bc: [w * 0.7, 2] };
}

function bodice(b: Body, o: BodiceSpec): Bodice {
  const q = (b.chest + o.ease) / 4;
  const sx = b.shoulder / 2 - (o.sleeveless ? 1.5 : 0), sy = 4.5;
  const ad = b.chest / 4 + 3 + o.armDrop;
  const waistY = b.napeWaist;
  const { w: nw, f: fy, b: by, fc, bc } = o.neck;
  const hemQ = o.hemQ ?? q;
  // side seam: underarm, waist (if shaped and the bodice reaches it), hem. Front and back share it exactly.
  const side: Pt[] = [[q, ad]];
  if (o.waistQ !== undefined && o.hemY > waistY + 4) side.push([o.waistQ, waistY]);
  side.push([o.hemY <= waistY + 4 && o.waistQ !== undefined ? o.waistQ : hemQ, o.hemY]);
  const hemSide = side[side.length - 1];
  const backArm = cubic([sx, sy], [sx - 0.8, ad - 8], [sx - 1.2, ad - 0.5], [q, ad]);
  const frontArm = cubic([sx, sy], [sx - 1.6, ad - 9], [sx - 3.2, ad - 0.5], [q, ad]);

  const sideKeys: Record<string, Pt> = { underarm: [q, ad], hem_side: hemSide };
  if (side.length === 3) sideKeys.waist_side = side[1];

  // Bust dart (women's block): the front's side seam opens at dy by w and everything below it on the side moves down
  // by w, so the front is w longer at the side (room over the bust); sewn, the dart takes the w back out and the
  // side seams match. The front hem slopes by w to the centre front, level again once the dart is closed.
  const w = o.bustDart ?? 0, dy = ad + 4;
  const dart = w > 0 && side[1][1] > dy + 3 ? (() => {
    const [x0, y0] = side[0], [x1, y1] = side[1];
    const xd = x0 + ((x1 - x0) * (dy - y0)) / (y1 - y0);
    const bpX = Math.max(q * 0.38, 8.5);   // bust point: about half the bust span from centre front
    const apex: Pt = [bpX + 2.5, dy + w / 2];   // stops 2.5 cm short of the bust point
    const down = (p: Pt): Pt => [p[0], p[1] + w];
    return { top: [xd, dy] as Pt, apex, bot: [xd, dy + w] as Pt, rest: side.slice(1).map(down), down };
  })() : null;
  const frontSide: Pt[] = dart ? [dart.top, dart.apex, dart.bot, ...dart.rest] : side.slice(1);
  const backSide: Pt[] = dart ? [dart.top, ...side.slice(1)] : side.slice(1);
  const frontSideKeys: Record<string, Pt> = dart
    ? { ...sideKeys, hem_side: dart.down(hemSide), ...(side.length === 3 ? { waist_side: dart.down(side[1]) } : {}),
      dart_top: dart.top, dart_apex: dart.apex, dart_bot: dart.bot }
    : sideKeys;

  if (o.strap) {
    // Strapped: same block and coordinates (y from the high neck point), so the shoulder line, side seams, waist and
    // dart are unchanged; only the top is cut away round the strap.
    const st = o.strap;
    const shY = (x: number) => (sy * (x - nw)) / (sx - nw);
    const xc = nw + (sx - nw) * 0.45, xi = xc - st.w / 2, xo = xc + st.w / 2;
    const topF = ad - 7, topB = ad - 5;                          // where the straps meet the bodice
    const cfY = st.sweetheart ? topF + 4.5 : topF + 2, cbY = topB + 1.5;
    const strapUp = (top: number): Pt[] => {                     // up the inner edge, across, down the outer edge (1 cm steps)
      const n = Math.max(2, Math.ceil(top - shY(xi)));
      const inner: Pt[] = [], outer: Pt[] = [];
      for (let i = 0; i <= n; i++) { const t = i / n; inner.push([xi, top + (shY(xi) - top) * t]); outer.push([xo, shY(xo) + (top - shY(xo)) * t]); }
      return [...inner, ...outer];
    };
    const frontTop: Pt[] = st.sweetheart
      ? [...quad([0, cfY], [xi * 0.12, topF - 1.5], [xi * 0.55, topF - 2]).slice(0, -1), ...quad([xi * 0.55, topF - 2], [xi * 0.9, topF - 2], [xi, topF])]
      : quad([0, cfY], [xi * 0.5, cfY - 0.5], [xi, topF]);
    const frontUnder = quad([xo, topF], [q - 1, topF + 0.5], [q, ad]);
    const backTop = quad([0, cbY], [xi * 0.5, cbY], [xi, topB]);
    const backUnder = quad([xo, topB], [q - 2, topB + 0.5], [q, ad]);
    const back: HalfPiece = {
      poly: [...backTop.slice(0, -1), ...strapUp(topB), ...backUnder.slice(1), ...backSide, [0, o.hemY]],
      grain: "v", notches: [],
      keys: { cb_neck: [0, cbY], hnp: [xi, shY(xi)], sp: [xo, shY(xo)], strap_in: [xi, topB], strap_out: [xo, topB], ...sideKeys,
        hem_cb: [0, o.hemY], ...(dart ? { dart_mate: dart.top } : {}) },
    };
    const edge: Pt[] = o.ext > 0 ? [[-o.ext, o.hemY], [-o.ext, cfY]] : [[0, o.hemY]];
    const front: HalfPiece = {
      poly: [...frontTop.slice(0, -1), ...strapUp(topF), ...frontUnder.slice(1), ...frontSide, ...edge],
      grain: "v", notches: [],
      keys: { hnp: [xi, shY(xi)], sp: [xo, shY(xo)], strap_in: [xi, topF], strap_out: [xo, topF], ...frontSideKeys,
        neck_cf: o.ext > 0 ? [-o.ext, cfY] : [0, cfY], hem_cf: o.ext > 0 ? [-o.ext, o.hemY] : [0, o.hemY], cf_neck: [0, cfY] },
    };
    return { front, back, backArm: sum([[xo, topB], ...backUnder.slice(1)]), frontArm: sum([[xo, topF], ...frontUnder.slice(1)]), q, waistY };
  }

  const back: HalfPiece = {
    poly: [[0, by], ...quad([0, by], bc, [nw, 0]).slice(1), [sx, sy], ...backArm.slice(1), ...backSide, [0, o.hemY]],
    grain: "v", notches: [backArm[Math.floor(backArm.length / 2)]],
    keys: { cb_neck: [0, by], hnp: [nw, 0], sp: [sx, sy], ...sideKeys, hem_cb: [0, o.hemY], ...(dart ? { dart_mate: dart.top } : {}) },
  };

  let front: HalfPiece;
  const frontKeys = { hnp: [nw, 0] as Pt, sp: [sx, sy] as Pt, ...frontSideKeys };
  if (o.wrap) {
    // the front edge runs from the neck point down across the body to the waist on the other side
    const wx = -(o.waistQ ?? q) * 0.7;
    const edge = quad([wx, o.hemY], [nw * 0.2, o.hemY * 0.45], [nw, 0]);
    front = {
      poly: [...edge, [sx, sy], ...frontArm.slice(1), ...frontSide, [wx, o.hemY]].slice(0, -1) as Pt[],
      grain: "v", notches: [frontArm[Math.floor(frontArm.length / 2)]],
      keys: { ...frontKeys, neck_cf: [wx, o.hemY], hem_cf: [wx, o.hemY] },
    };
  } else if (o.lapel) {
    // lapel: from the gorge below the neck point out to the lapel tip, then down the front edge to the break point
    const ext = Math.max(o.ext, 0), breakY = ad - 2;
    const gorge: Pt = [nw - 2.5, 5], tip: Pt = [-ext - 3, 10];
    front = {
      poly: [[nw, 0], [sx, sy], ...frontArm.slice(1), ...side.slice(1), [-ext, o.hemY], [-ext, breakY],
        ...quad([-ext, breakY], [-ext - 3.5, breakY * 0.55], tip).slice(1), gorge],
      grain: "v", notches: [frontArm[Math.floor(frontArm.length / 2)]],
      keys: { ...frontKeys, neck_cf: [-ext, breakY], hem_cf: [-ext, o.hemY], edge_break: [-ext, breakY], lapel_tip: tip, gorge },
    };
  } else {
    const neck = quad([0, fy], fc, [nw, 0]);
    const edge: Pt[] = o.ext > 0 ? [[-o.ext, o.hemY], [-o.ext, fy]] : [[0, o.hemY]];
    front = {
      poly: [...neck, [sx, sy], ...frontArm.slice(1), ...frontSide, ...edge],
      grain: "v", notches: [frontArm[Math.floor(frontArm.length / 2)]],
      keys: { ...frontKeys, neck_cf: o.ext > 0 ? [-o.ext, fy] : [0, fy], hem_cf: o.ext > 0 ? [-o.ext, o.hemY] : [0, o.hemY], cf_neck: [0, fy] },
    };
  }
  return { front, back, backArm: sum(backArm), frontArm: sum(frontArm), q, waistY };
}

// ---------------- sleeve ----------------

interface SleeveSpec { backArm: number; frontArm: number; ease: number; capH: number; below: number; hem: number }

function sleevePiece(o: SleeveSpec): HalfPiece {
  const AH = o.backArm + o.frontArm + o.ease;
  const ch = o.capH;
  const capOf = (hw: number) => [...quad([0, ch], [hw * 0.55, 0.5], [hw, 0]), ...quad([hw, 0], [hw * 1.45, 0.5], [2 * hw, ch]).slice(1)];
  const hw = solve((x) => sum(capOf(x)), AH, 4, 60);
  // split the cap where the back part matches the back armhole plus 0.5 cm ease; the rest goes to the front
  const { pts: cap, at } = splitAt(capOf(hw), o.backArm + 0.5);
  const y = ch + o.below;
  const hem = Math.min(o.hem, 2 * hw);
  return {
    poly: [...cap, [hw + hem / 2, y], [hw - hem / 2, y]],
    grain: "v", notches: [[hw, 0]],
    keys: { back_under: [0, ch], top: [hw, 0], front_under: [2 * hw, ch], cap_split: cap[at], hem_front: [hw + hem / 2, y], hem_back: [hw - hem / 2, y] },
  };
}

// ---------------- skirt and trouser blocks ----------------

interface SkirtSpec { waistQ: number; hipQ: number; hipDepth: number; length: number; silhouette: Silhouette; ext: number; dart?: Dart }
/** A waist dart: `w` cm wide at the waist, `len` cm long. The waist is drafted `w` wider so it comes out right once
 *  the dart is sewn; the side seam takes that much less suppression. */
interface Dart { w: number; len: number }

/** A V cut into the waist edge a -> b at its middle, pointing into the piece: [left leg, apex, right leg]. */
function waistDart(a: Pt, b: Pt, d: Dart): [Pt, Pt, Pt] {
  const L = dist(a, b) || 1e-9, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
  const c: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return [[c[0] - (ux * d.w) / 2, c[1] - (uy * d.w) / 2], [c[0] - uy * d.len, c[1] + ux * d.len], [c[0] + (ux * d.w) / 2, c[1] + (uy * d.w) / 2]];
}

/** Half skirt panel: centre at x = 0 (or the wrap edge at x = -ext), side seam at the right. Same side seam front and back. */
function skirtPanel(o0: SkirtSpec): HalfPiece {
  const o = o0.dart ? { ...o0, waistQ: o0.waistQ + o0.dart.w } : o0;
  const L = o.length;
  // pencil (bodycon, sheath, fitted): tapers in from the hip, 3 cm a quarter to a knee hem (2 cm on a longer one)
  const flare = o.silhouette === "flare" ? L * 0.38 : o.silhouette === "a-line" || o.silhouette === "wrap" ? L * 0.16
    : o.silhouette === "pencil" ? (L > 70 ? -2 : -3) : -1.5;
  const hipSide: Pt = [o.hipQ, o.hipDepth];
  const hemSide: Pt = [o.hipQ + flare, L - Math.max(flare, 0) * 0.12];
  const sideTop = quad([o.waistQ, 0], [o.hipQ, o.hipDepth * 0.35], hipSide);
  const hemCurve = quad(hemSide, [(o.hipQ + flare) * 0.5, L + 0.2], [0, L]).slice(1);
  const left: Pt[] = o.ext > 0 ? [[-o.ext, L], [-o.ext, 0]] : [];
  const dart = o.dart ? waistDart([0, 0], [o.waistQ, 0], o.dart) : null;
  return {
    poly: [[0, 0], ...(dart ?? []), ...sideTop, hemSide, ...hemCurve, ...left],
    grain: "v", notches: [hipSide],
    keys: { waist_c: [0, 0], waist_side: [o.waistQ, 0], hip_side: hipSide, hem_side: hemSide, hem_c: [0, L],
      ...(o.ext > 0 ? { edge_waist: [-o.ext, 0], edge_hem: [-o.ext, L] } : {}),
      ...(dart ? { dart_l: dart[0], dart_apex: dart[1], dart_r: dart[2] } : {}) },
  };
}

interface LegSpec {
  waistQ: number; hipQ: number; hipDepth: number; rise: number; length: number; kneeY: number | null;
  knee: number; hem: number; ext: number; back: boolean; crotchDrop: number; dart?: Dart;
  fly?: number;          // front: a point this far down the centre front where the fly zip ends
  pocket?: [number, number];   // side-seam pocket opening: notches this far below the waist (top, bottom)
}

/** Front or back trouser leg for the left side: centre front/back at x = 0, side seam at the right. */
function legPiece(o: LegSpec): HalfPiece {
  const ws = (o.back ? o.waistQ + 1 : o.waistQ - 1) + (o.dart?.w ?? 0);
  const hs = o.back ? o.hipQ + 1 : o.hipQ - 1;
  const R = o.rise + o.crotchDrop;
  const xc = (hs - o.ext) / 2;                       // crease line
  const cbWaist: Pt = o.back ? [2, -2.5] : [0, 0];   // the back rises at centre back
  const sideTop = quad([ws, 0], [hs, o.hipDepth * 0.4], [hs, o.hipDepth]);
  const sideLow: Pt[] = o.kneeY !== null ? [[xc + o.knee / 2, o.kneeY]] : [];
  const inLow: Pt[] = o.kneeY !== null ? [[xc - o.knee / 2, o.kneeY]] : [];
  const crotch: Pt = [-o.ext, R];
  const crotchCurve = quad(crotch, [o.back ? 1 : 0, R], [o.back ? 1 : 0, o.hipDepth]);
  const dart = o.dart ? waistDart(cbWaist, [ws, 0], o.dart) : null;
  const fly: Pt[] = !o.back && o.fly && o.fly < o.hipDepth - 0.5 ? [[0, o.fly]] : [];
  const poly: Pt[] = [cbWaist, ...(dart ?? []), ...sideTop, ...sideLow, [xc + o.hem / 2, o.length], [xc - o.hem / 2, o.length], ...inLow, ...crotchCurve, ...fly];
  // pocket opening notches on the side seam, at the outline point nearest each depth
  const onSide = (y: number): Pt => sideTop.reduce((a, b) => (Math.abs(b[1] - y) < Math.abs(a[1] - y) ? b : a));
  const pocketNotches: Pt[] = o.pocket ? [onSide(o.pocket[0]), onSide(o.pocket[1])] : [];
  return {
    poly, grain: "v", notches: [...(o.kneeY !== null ? [[xc + o.knee / 2, o.kneeY] as Pt] : []), ...pocketNotches],
    keys: { waist_c: cbWaist, waist_side: [ws, 0], hip_side: [hs, o.hipDepth], hem_side: [xc + o.hem / 2, o.length],
      hem_in: [xc - o.hem / 2, o.length], crotch, c_hip: [o.back ? 1 : 0, o.hipDepth],
      ...(dart ? { dart_l: dart[0], dart_apex: dart[1], dart_r: dart[2] } : {}), ...(fly.length ? { fly_end: fly[0] } : {}) },
  };
}

const at = (p: HalfPiece, k: string) => p.poly.findIndex((x) => x[0] === p.keys[k][0] && x[1] === p.keys[k][1]);
const inseamLength = (p: HalfPiece) => sum(p.poly.slice(at(p, "hem_in"), at(p, "crotch") + 1));

// ---------------- building a garment ----------------

const EASE: Record<string, Record<Spec["fit"], number>> = {
  knit: { slim: 0, regular: 6, oversized: 18 },
  woven: { slim: 6, regular: 10, oversized: 20 },
  hoodie: { slim: 8, regular: 14, oversized: 26 },
  jacket: { slim: 12, regular: 16, oversized: 26 },
  coat: { slim: 16, regular: 20, oversized: 30 },
};

const CUT: Record<string, number> = { collar: 2, collar_stand: 2, cuff: 2, hood: 1, pocket_bag: 2 };

export function buildGarment(spec: Partial<Spec>, m: M, opts: { darts?: boolean } = {}): { pieces: Piece[]; seams: Seam[] } {
  const darts = !!opts.darts;
  const o = garmentOptions(spec);
  const b = bodyOf(m);
  const B = new Builder({});
  const S = B.side.bind(B);
  const g = o.garment;
  const isTop = g === "blouse" || g === "t-shirt" || g === "hoodie" || g === "jacket" || g === "coat";
  const withBodice = isTop || g === "dress" || g === "jumpsuit";
  const withSkirt = g === "dress" || g === "skirt";
  const withLegs = g === "trousers" || g === "shorts" || g === "jumpsuit";
  const scale = Math.sqrt(m.chest / 104);
  const waistY = b.napeWaist;

  // waist quarters shared by the bodice and the skirt or legs below it
  const waistEase = o.fit === "slim" ? 2 : o.fit === "oversized" ? 10 : 4;
  const waistQ = (b.waist + waistEase) / 4;
  const hipQ = (b.hip + (o.fit === "slim" ? 2 : o.fit === "oversized" ? 10 : 4)) / 4;

  // ---- bodice ----
  let bodiceRefs: { front: (s: LR) => [string, (k: string) => string]; back: (s: LR) => [string, (k: string) => string] } | null = null;
  let armholes = { back: 0, front: 0 };
  if (withBodice) {
    const kind = g === "t-shirt" ? "knit" : g === "hoodie" ? "hoodie" : g === "jacket" ? "jacket" : g === "coat" ? "coat" : "woven";
    const ease = EASE[kind][o.fit] + (o.extraEase ?? 0);
    const lengthOf: Partial<Record<Garment, number>> = {
      "t-shirt": 0.9, blouse: 0.84, hoodie: 0.88, jacket: 0.95,
      coat: o.length === "maxi" ? 1.6 : o.length === "midi" ? 1.45 : o.length === "short" || o.length === "mini" ? 1.05 : 1.3,
    };
    let hemY = isTop ? m.backLength * (lengthOf[g] ?? 0.9) : waistY;
    if (isTop && o.length === "cropped") hemY = waistY + 2;
    if (isTop && o.lengthAdj) hemY = Math.max(waistY + 2, hemY + o.lengthAdj);
    const lapel = (g === "jacket" || g === "coat") && o.collar !== "mandarin";
    const open = o.closure === "buttons" || o.closure === "zip" || o.closure === "double" || lapel;
    const wrap = g === "dress" && o.closure === "wrap";
    const ext = wrap ? 0 : !open ? -1 : o.closure === "zip" ? 0 : o.closure === "double" ? 7 : g === "blouse" ? 1.5 : 2.5;
    const hasCollar = ((g === "blouse" || g === "dress" || g === "jumpsuit") && o.collar !== "none") || ((g === "jacket" || g === "coat") && o.collar === "mandarin");
    const strapped = !!o.straps && !isTop;
    const sleeveless = o.sleeve === "none" || strapped;
    const sx = b.shoulder / 2 - (sleeveless ? 1.5 : 0);
    const neck = strapped ? neckShape(b, "round", sx) : hasCollar ? collarNeck(b) : o.hood ? neckShape(b, "round", sx) : neckShape(b, g === "t-shirt" && o.neckline === "round" ? "round" : o.neckline, sx);
    const shaped = g === "dress" || g === "jumpsuit" || (g === "blouse" && o.fit !== "oversized");
    const bspec: BodiceSpec = {
      ease, hemY, ext, wrap, neck, lapel, sleeveless,
      waistQ: shaped ? (g === "jumpsuit" ? waistQ - 1 : waistQ) : undefined,
      hemQ: g === "blouse" && shaped ? Math.max(hipQ, (b.chest + ease) / 4 - 2) : undefined,
      armDrop: kind === "jacket" ? 1.5 : kind === "coat" ? 2.5 : o.fit === "oversized" ? 2 : 0,
      // women's woven tops and dresses get a bust dart (about 2 cm at M); not oversized, not over a wrap's crossing edge
      bustDart: darts && (g === "dress" || g === "blouse") && o.fit !== "oversized" ? Math.round((2 + (b.chest - 90) * 0.05) * 10) / 10 : 0,
      strap: strapped ? { w: o.straps === "wide" ? 3 : 1.2, sweetheart: o.sweetheart } : undefined,
    };
    const bd = bodice(b, bspec);
    armholes = { back: bd.backArm, front: bd.frontArm };
    const fName = g === "dress" || g === "jumpsuit" ? "bodice_front" : "front";
    const bName = g === "dress" || g === "jumpsuit" ? "bodice_back" : "back";
    const frontSplit = ext >= 0;
    const backSplit = g === "dress" && o.closure === "back-zip";
    const ref = (base: string, split: boolean) => (s: LR): [string, (k: string) => string] =>
      split ? [`${base}_${s}`, (k) => k] : [base, (k) => (s === "left" ? k : k + "_r")];
    if (frontSplit) {
      B.add(`${fName}_left`, fName, "left", bd.front);
      B.add(`${fName}_right`, fName, "right", bd.front, { mirrorAx: 0 });
    } else B.add(fName, fName, "center", bd.front, { foldX: 0 });
    if (backSplit) {
      B.add(`${bName}_left`, bName, "left", bd.back);
      B.add(`${bName}_right`, bName, "right", bd.back, { mirrorAx: 0 });
    } else B.add(bName, bName, "center", bd.back, { foldX: 0 });
    bodiceRefs = { front: ref(fName, frontSplit), back: ref(bName, backSplit) };
    const F = bodiceRefs.front, K = bodiceRefs.back;

    for (const s of SIDES) {
      const [fi, fk] = F(s), [bi, bk] = K(s);
      B.seam(`shoulder_${s}`, "seam", 2, S(bi, bk("hnp"), bk("sp")), S(fi, fk("hnp"), fk("sp")));
      if (bd.front.keys.dart_top) {
        // the side seam runs round the bust dart: underarm to the dart, then the dart's lower leg to the hem
        B.seam(`side_top_${s}`, "seam", 5, S(fi, fk("underarm"), fk("dart_top")), S(bi, bk("underarm"), bk("dart_mate")));
        B.seam(`side_${s}`, "seam", 5, S(fi, fk("dart_bot"), fk("hem_side")), S(bi, bk("dart_mate"), bk("hem_side")));
        B.seam(`bust_dart_${s}`, "seam", 3, S(fi, fk("dart_top"), fk("dart_apex")), S(fi, fk("dart_bot"), fk("dart_apex")),
          "Bust dart: fold it on its centre line, sew from the side edge to the point, tie off and press it down.");
      } else B.seam(`side_${s}`, "seam", 5, S(fi, fk("underarm"), fk("hem_side")), S(bi, bk("underarm"), bk("hem_side")));
    }
    if (backSplit) {
      B.seam("centre_back", "seam", 1, S(`${bName}_left`, "cb_neck", "hem_cb"), S(`${bName}_right`, "cb_neck", "hem_cb"),
        "Centre-back seam: leave it open from the neck down for the invisible zip.");
    }
    if (frontSplit && !wrap) {
      const [l] = F("left"), [r] = F("right");
      B.seam("closure", "closure", 10, S(l, "neck_cf", "hem_cf"), S(r, "neck_cf", "hem_cf"),
        o.closure === "zip" ? "Zip: sew one tape to each front edge, the teeth meeting at centre front."
          : `Buttoned, not sewn: lay left over right with the centre fronts (${ext} cm in from these edges) on top of each other.`);
    }

    // sleeves
    if (!sleeveless) {
      const knit = kind === "knit" || kind === "hoodie";
      const capH = knit ? 10 : kind === "jacket" || kind === "coat" ? 15 : 13;
      const cuffKind = g === "hoodie" ? (o.sleeve === "long" ? "rib" : "none") : g === "blouse" && o.sleeve !== "short" && o.cuff !== "none" ? "band" : "none";
      const cuffH = cuffKind === "rib" ? 7 : cuffKind === "band" ? (o.cuff === "french" ? 13 : 6) : 0;
      const wristHem = b.wrist + (kind === "coat" ? 18 : kind === "jacket" ? 15 : knit ? (cuffKind === "rib" ? 8 : 6) : cuffKind === "band" ? 4 : 12);
      const full = b.sleeve + (kind === "jacket" || kind === "coat" ? 2 : 0) - capH;
      let below: number, hem: number;
      const hwGuess = (armholes.back + armholes.front) / 2.2;
      if (o.sleeve === "short") { below = g === "t-shirt" ? 9 : 11; hem = hwGuess * 1.6; }
      // a three-quarter sleeve ends on the forearm (about 1.5 × the wrist round): its hem is that plus the garment's
      // ease, so it tapers like a sleeve, not a kimono sleeve (was the bicep-to-wrist average, 37 cm on a dress)
      else if (o.sleeve === "three-quarter") { below = full * 0.66; hem = b.wrist * 1.5 + (kind === "coat" ? 9 : kind === "jacket" ? 7 : knit ? 3 : 5); }
      else { below = full - cuffH; hem = wristHem; }
      const sp = sleevePiece({ backArm: armholes.back, frontArm: armholes.front, ease: knit ? 0.5 : kind === "woven" ? 2 : 3, capH, below, hem });
      const hw = sp.keys.top[0];
      B.add("sleeve_left", "sleeve", "left", sp);
      B.add("sleeve_right", "sleeve", "right", sp, { mirrorAx: hw });
      const hemW = sp.keys.hem_front[0] - sp.keys.hem_back[0];
      if (cuffKind !== "none") {
        const c = rect(hemW, cuffH, { top_a: [0, 0], top_b: [hemW, 0] });
        B.add("cuff_left", "cuff", "left", c);
        B.add("cuff_right", "cuff", "right", c, { mirrorAx: hemW / 2 });
      }
      for (const s of SIDES) {
        const [fi, fk] = F(s), [bi, bk] = K(s), sl = `sleeve_${s}`;
        B.seam(`armhole_back_${s}`, "seam", 4, S(bi, bk("sp"), bk("underarm")), S(sl, "cap_split", "back_under"));
        B.seam(`armhole_front_${s}`, "seam", 4, S(fi, fk("sp"), fk("underarm")), S(sl, "cap_split", "front_under"),
          "Ease the sleeve cap into the armhole.");
        B.seam(`underarm_${s}`, "seam", 5, S(sl, "back_under", "hem_back"), S(sl, "front_under", "hem_front"));
        if (B.pieces.has(`cuff_${s}`)) {
          B.seam(`cuff_${s}`, "seam", 7, S(sl, "hem_back", "hem_front"), S(`cuff_${s}`, "top_a", "top_b"),
            cuffKind === "rib" ? "Rib cuff: fold it in half lengthwise and stretch it slightly as you sew." : "Band cuff: sew it to the sleeve edge, then close the underarm and cuff in one seam.");
        }
      }
    } else if (!strapped) {
      const arm = armholes.back + armholes.front;
      B.add("armhole_binding_left", "armhole_binding", "left", strip(arm + 2), { drape: false });
      B.add("armhole_binding_right", "armhole_binding", "right", strip(arm + 2), { drape: false });
    }

    // neck finish: neckband (knit, closed front), hood, collar stand and collar, jacket collar, or a bias binding
    const neckParts: [string, string, string, string?][] = [];   // [piece, from, to, via] round the neckline, right to left
    if (strapped) {
      // A strapped bodice is self-lined: the lining is the bodice cut again, sewn to it round the whole top edge
      // (centre, up and down each strap, to the underarm) and turned through, so the straps come out clean.
      const [fp] = F("left"), [bpL] = K("left"), [bpR] = K("right");
      const fLin = fp.replace("bodice_front", "bodice_front_lining"), lining = (id: string) => id.replace(/^bodice_(front|back)/, "bodice_$1_lining");
      if (frontSplit) {
        B.add(lining(F("left")[0]), "bodice_front_lining", "left", bd.front, { drape: false });
        B.add(lining(F("right")[0]), "bodice_front_lining", "right", bd.front, { drape: false, mirrorAx: 0 });
      } else B.add(fLin, "bodice_front_lining", "center", bd.front, { drape: false, foldX: 0 });
      if (backSplit) {
        B.add(lining(bpL), "bodice_back_lining", "left", bd.back, { drape: false });
        B.add(lining(bpR), "bodice_back_lining", "right", bd.back, { drape: false, mirrorAx: 0 });
      } else B.add(lining(bpL), "bodice_back_lining", "center", bd.back, { drape: false, foldX: 0 });
      const note = "Lining to bodice, right sides together, round the top edge and both edges of each strap; trim, turn through the strap, understitch.";
      const tops: [string, string, string, string][] = [];
      if (frontSplit) for (const s of SIDES) tops.push([F(s)[0], "neck_cf", "underarm", "hnp"]);
      else tops.push([fp, "underarm_r", "underarm", "cf_neck"]);
      if (backSplit) for (const s of SIDES) tops.push([K(s)[0], "cb_neck", "underarm", "hnp"]);
      else tops.push([bpL, "underarm_r", "underarm", "cb_neck"]);
      for (const [pc, a, z, v] of tops) B.seam(`lining_top_${pc.replace(/^bodice_/, "")}`, "seam", 3, S(pc, a, z, v), S(lining(pc), a, z, v), note);
    } else if (!wrap && !lapel) {
      if (frontSplit) neckParts.push([F("right")[0], "neck_cf", "hnp"]);
      else neckParts.push([F("left")[0], "hnp_r", "cf_neck"]);
      if (backSplit) { neckParts.push([K("right")[0], "hnp", "cb_neck"], [K("left")[0], "cb_neck", "hnp"]); }
      else neckParts.push([K("left")[0], "hnp_r", "hnp", "cb_neck"]);
      if (frontSplit) neckParts.push([F("left")[0], "hnp", "neck_cf"]);
      else neckParts.push([F("left")[0], "cf_neck", "hnp"]);
    }
    const sides = neckParts.map(([p, a, z, v]) => S(p, a, z, v));
    const neckTotal = sides.reduce((t, x) => t + x[0].lengthCm, 0);
    if (strapped) {
      // finished by the lining (above)
    } else if (o.hood) {
      draftHood(B, b, bodiceRefs, frontSplit);
    } else if (lapel) {
      const [bi] = K("left");
      const backNeck = S(bi, "hnp_r", "hnp", "cb_neck");
      const half = backNeck[0].lengthCm / 2;
      const neckEnd: Pt = [half, 6.3];
      const collar: HalfPiece = {
        // neck edge along the bottom (sewn up to the shoulder, then 3 cm free down the gorge), collar point out
        // at the end, outer edge along the top
        poly: [[0, 7], ...quad([0, 7], [half * 0.6, 7.1], neckEnd).slice(1), [half + 3, 6.6], [half + 7.5, -1],
          ...quad([half + 7.5, -1], [half * 0.6, 0], [0, 0]).slice(1)],
        grain: "h", notches: [], keys: { cb_neck: [0, 7], neck_end: neckEnd },
      };
      B.add("collar", "collar", "center", collar, { foldX: 0 });
      B.seam("collar_back", "seam", 6, S("collar", "neck_end_r", "neck_end", "cb_neck"), backNeck,
        "Upper collar to the back neckline, between the shoulder seams; the ends roll over the lapels.");
      if (g === "coat") {
        // Coat under-collar (bias-cut / felted under-leaf rolled slightly shorter inside the upper collar)
        const uc: HalfPiece = {
          poly: [[0, 6.8], ...quad([0, 6.8], [half * 0.6, 6.9], [half, 6.1]).slice(1), [half + 2.8, 6.4], [half + 7.1, -0.7],
            ...quad([half + 7.1, -0.7], [half * 0.6, 0.2], [0, 0.2]).slice(1)],
          grain: "h", notches: [], keys: { cb_neck: [0, 6.8], neck_end: [half, 6.1] },
        };
        B.add("under_collar", "under_collar", "center", uc, { foldX: 0, drape: false });
        B.place("under_collar", "under_collar", "collar", [0, 0], 6,
          "Under-collar (cut on bias/melton): stitch to upper collar along outer edge with a 2 mm turn of cloth.");
      }
      // facings: the front edge from the lapel tip to the hem, 8 cm wide
      const [fl] = F("left");
      const fp = B.pieces.get(fl)!.src;
      const { lapel_tip: tip, edge_break: brk, hem_cf: hem, gorge } = fp.keys;
      const facing: HalfPiece = {
        poly: [tip, ...quad(brk, [brk[0] - 3.5, brk[1] * 0.55], tip).slice(0, -1).reverse(), hem, [hem[0] + 8, hem[1]], [hem[0] + 8, 12], [gorge[0] - 1, gorge[1] + 1]],
        grain: "v", notches: [], keys: { lapel_tip: tip, edge_break: brk, hem_cf: hem },
      };
      B.add("facing_left", "facing", "left", facing, { drape: false });
      B.add("facing_right", "facing", "right", facing, { drape: false, mirrorAx: 0 });
      for (const s of SIDES) {
        B.seam(`facing_${s}`, "seam", 8, S(`front_${s}`, "lapel_tip", "hem_cf", "edge_break"), S(`facing_${s}`, "lapel_tip", "hem_cf", "edge_break"),
          "Facing to the front edge, right sides together; turn it to the inside below the break point.");
      }
      if (g === "coat") {
        // Coat body & sleeve linings (pattern & lining BOM; kept out of 3D shell drape)
        const bp = B.pieces.get(bi)!.keys;
        const ad = fp.keys.underarm[1], by = bp.cb_neck[1], sy = bp.sp[1];
        const linF: HalfPiece = {
          poly: [[8, 8], [bd.q, ad], [bd.q, hemY - 2], [8, hemY - 2]],
          grain: "v", notches: [], keys: {},
        };
        const linB: HalfPiece = {
          poly: [[0, by + 2], [sx, sy + 1], [bd.q, ad], [bd.q, hemY - 2], [0, hemY - 2]],
          grain: "v", notches: [], keys: {},
        };
        B.add("lining_front_left", "lining_front", "left", linF, { drape: false });
        B.add("lining_front_right", "lining_front", "right", linF, { drape: false, mirrorAx: 0 });
        B.add("lining_back", "lining_back", "center", linB, { foldX: 0, drape: false });
        B.place("lining_front_left", "lining_front_left", "front_left", [8, 8], 9, "Join front lining to facing inside edge and bag out hem.");
        B.place("lining_front_right", "lining_front_right", "front_right", [-bd.q, 8], 9, "Join front lining to facing inside edge and bag out hem.");
        B.place("lining_back", "lining_back", "back", [-bd.q, by + 2], 9, "Sew centre-back pleat in back lining and join to front linings.");
        if (!sleeveless && B.pieces.has("sleeve_left")) {
          const sl = B.pieces.get("sleeve_left")!;
          const [sx0, sy0, sx1, sy1] = [Math.min(...sl.outline.map((p) => p[0])), Math.min(...sl.outline.map((p) => p[1])), Math.max(...sl.outline.map((p) => p[0])), Math.max(...sl.outline.map((p) => p[1]))];
          const linS: HalfPiece = { poly: [[sx0, sy0], [sx1, sy0], [sx1 * 0.85 + sx0 * 0.15, sy1 - 2], [sx0 * 0.85 + sx1 * 0.15, sy1 - 2]], grain: "v", notches: [], keys: {} };
          B.add("lining_sleeve_left", "lining_sleeve", "left", linS, { drape: false });
          B.add("lining_sleeve_right", "lining_sleeve", "right", linS, { drape: false, mirrorAx: (sx0 + sx1) / 2 });
          B.place("lining_sleeve_left", "lining_sleeve_left", "sleeve_left", [sx0, sy0], 9, "Bag sleeve lining to sleeve hem and tack at armhole.");
          B.place("lining_sleeve_right", "lining_sleeve_right", "sleeve_right", [sx0, sy0], 9, "Bag sleeve lining to sleeve hem and tack at armhole.");
        }
      }
    } else if (hasCollar) {
      const half = neckTotal / 2 - 1.5;
      const k = o.collar === "mandarin" ? 4 / 3.5 : 1;
      const st = (x: number, y: number): Pt => [x, y * k];
      const stand: HalfPiece = {
        poly: [...quad(st(0, 3.5), st(half * 0.7, 3.6), st(half + 1.5, 2.0)), st(half + 1.5, 0.6), ...quad(st(half + 1.5, 0.6), st(half * 0.7, 0.3), st(0, 0)).slice(1)],
        grain: "h", notches: [st(half * 0.5, 3.5)],
        keys: { cb_bottom: st(0, 3.5), end_bottom: st(half + 1.5, 2.0), cb_top: st(0, 0), collar_end: st(half + 0.5, 0.45) },
      };
      B.add("collar_stand", "collar_stand", "center", stand, { foldX: 0 });
      bandSeams(B, S("collar_stand", "end_bottom_r", "end_bottom", "cb_bottom"), sides, "neck", 6);
      if (o.collar !== "mandarin") {
        const tipOf: Record<string, Pt> = { "button-down": [2.5, -1.2], spread: [3.5, -0.6], cutaway: [4.5, 0.2] };
        const [tx, ty] = tipOf[o.collar] ?? tipOf["button-down"];
        const ch = half;
        const collar: HalfPiece = {
          poly: [...quad([0, 4.5], [ch * 0.6, 4.6], [ch + 0.5, 4.0]), [ch + tx, ty], [ch + 0.3, -0.2], ...quad([ch + 0.3, -0.2], [ch * 0.6, 0], [0, 0]).slice(1)],
          grain: "h", notches: [], keys: { cb_bottom: [0, 4.5], end_bottom: [ch + 0.5, 4.0] },
        };
        B.add("collar", "collar", "center", collar, { foldX: 0 });
        B.seam("collar_to_stand", "seam", 6, S("collar", "end_bottom_r", "end_bottom", "cb_bottom"), S("collar_stand", "collar_end_r", "collar_end", "cb_top"));
      }
    } else if (!frontSplit && !wrap && (g === "t-shirt" || g === "hoodie")) {
      // rib neckband, 7% shorter than the neckline so it lies flat, closed into a ring
      band(B, "neckband", "neckband", sides, { h: 5, over: 0, scale: 0.93, order: 3, drape: false,
        note: "Close the band into a ring, fold it in half and stretch it slightly to fit the neckline." });
      B.seam("neckband_join", "seam", 2, S("neckband", "tl", "k0"), S("neckband", "tr", "kend"));
    } else {
      const total = wrap ? (S(F("left")[0], "hnp", "neck_cf")[0].lengthCm * 2 + S(K("left")[0], "hnp_r", "hnp", "cb_neck")[0].lengthCm) : neckTotal;
      B.add("neck_binding", "neck_binding", "center", strip(total + 2), { drape: false });
    }

    // pockets (inspect structured spec.features only, never free-text spec.brief)
    const pf = `${spec.features?.pocket_style ?? ""} ${spec.features?.pockets ?? ""} ${spec.features?.pocket ?? ""}`.toLowerCase();
    const featPocket = !/\b(no|none|without|ohne|sin|sem)\b/.test(pf) && /\b(kangaroo|känguru|patch|flap|welt|jet|chest)\b/.test(pf);
    if (o.pocket !== "none" || featPocket) {
      const [fl] = F("left"), [fr] = F("right");
      const fp = B.pieces.get(fl)!;
      const hemYf = fp.keys.hem_side[1];
      if (g === "hoodie" && !frontSplit) {
        const w = 34 * scale, h = 20;
        B.add("pocket", "pocket", "center", { poly: [[5, 0], [w - 5, 0], [w, h * 0.45], [w, h], [0, h], [0, h * 0.45]], grain: "v", notches: [], keys: {} }, { drape: false });
        B.place("pocket", "pocket", fl, [-w / 2, hemYf - h - 6], 1, "Kangaroo pocket: hem the slanted openings, then topstitch the top and sides.");
      } else if (g === "jacket" || g === "coat") {
        const w = 15 * scale, h = 17 * scale;
        const pk: HalfPiece = { poly: [[0, 0], [w, 0], [w, h - 2], [w - 2, h], [2, h], [0, h - 2]], grain: "v", notches: [], keys: {} };
        const at: Pt = [bd.q * 0.25, Math.min(hemYf - h - 6, waistY + 10)];
        B.add("pocket_left", "pocket", "left", pk, { drape: false });
        B.add("pocket_right", "pocket", "right", pk, { drape: false, mirrorAx: w / 2 });
        B.place("pocket_left", "pocket_left", fl, at, 1, "Patch pocket: topstitch on three sides.");
        B.place("pocket_right", "pocket_right", fr, [-(at[0] + w), at[1]], 1, "Patch pocket: topstitch on three sides.");
        if (o.pocket === "two-flap" || /\bflap\b/.test(pf)) {
          const fw = w + 1;
          const flap: HalfPiece = { poly: [[0, 0], [fw, 0], [fw, 4.5], [fw / 2, 5.5], [0, 4.5]], grain: "v", notches: [], keys: {} };
          B.add("pocket_flap_left", "pocket_flap", "left", flap, { drape: false });
          B.add("pocket_flap_right", "pocket_flap", "right", flap, { drape: false, mirrorAx: fw / 2 });
          B.place("pocket_flap_left", "pocket_flap_left", fl, [at[0] - 0.5, at[1] - 1], 1, "Pocket flap: sew along its top edge 1 cm above the pocket.");
          B.place("pocket_flap_right", "pocket_flap_right", fr, [-(at[0] + fw - 0.5), at[1] - 1], 1, "Pocket flap: sew along its top edge 1 cm above the pocket.");
        }
      } else if (isTop || g === "jumpsuit") {
        const pk: HalfPiece = { poly: [[0, 0], [12, 0], [12, 12.5], [6, 14], [0, 12.5]], grain: "v", notches: [], keys: {} };
        B.add("pocket", "pocket", "left", pk, { drape: false });
        const ad = fp.keys.underarm[1];
        B.place("pocket", "pocket", fl, [bd.q * 0.35, ad - 7], 1, "Chest pocket: topstitch on three sides.");
      }
    }
    if (g === "hoodie") {
      // Ribbed waist hem band (2× folded height 7 cm), cut from rib knit like the cuffs
      const hemParts = frontSplit
        ? [S(F("right")[0], "hem_cf", "hem_side"), S(K("left")[0], "hem_side_r", "hem_side", "hem_cb"), S(F("left")[0], "hem_side", "hem_cf")]
        : [S(F("left")[0], "hem_side_r", "hem_side", "hem_cf"), S(K("left")[0], "hem_side_r", "hem_side", "hem_cb")];
      band(B, "hem_band", "hem_band", hemParts, { h: 7, over: 0, scale: 0.93, order: 7, drape: false,
        note: "Rib hem band: fold in half lengthwise, sew to the bottom hem stretching evenly to fit." });
    }
  }

  // ---- skirt ----
  if (withSkirt) {
    const lengths: Record<string, number> = { mini: 42, short: 45, knee: 58, midi: 76, maxi: 100 };
    const L = Math.max(20, (lengths[o.length ?? "knee"] ?? 58) * scale + (o.lengthAdj ?? 0));
    const wrapSkirt = o.closure === "wrap";
    const frontQ = g === "dress" && bodiceRefs ? S(bodiceRefs.front("left")[0], "hem_side", "hem_cf")[0].lengthCm : waistQ;
    const backQ = g === "dress" && bodiceRefs ? S(bodiceRefs.back("left")[0], "hem_side", "hem_cb")[0].lengthCm : waistQ;
    const sil = o.silhouette;
    const panel = (wq: number, ext: number, dart?: Dart) => skirtPanel({ waistQ: wq, hipQ: Math.max(hipQ, wq + 1 + (dart?.w ?? 0)), hipDepth: b.hipDepth, length: L, silhouette: sil, ext, dart });
    // a skirt's back takes one waist dart a side (a dress's skirt follows its bodice's waist instead)
    const backDart: Dart | undefined = darts && g === "skirt" && hipQ - waistQ > 2.5 ? { w: Math.round(Math.min(3, (hipQ - waistQ) * 0.45) * 10) / 10, len: Math.round(b.hipDepth * 0.65) } : undefined;
    // and a smaller one in the front (not a wrap's), so front and back side seams curve alike
    const frontDart: Dart | undefined = backDart && !wrapSkirt ? { w: Math.round(backDart.w * 0.7 * 10) / 10, len: Math.round(b.hipDepth * 0.45) } : undefined;
    // A dress's skirt front follows its bodice: split in two when the bodice front is (wrap, buttons, zip), with the
    // same overlap past centre front, so the waist seams match piece for piece.
    const bodiceSplit = g === "dress" && !!bodiceRefs && bodiceRefs.front("left")[0] !== bodiceRefs.front("right")[0];
    const fs = wrapSkirt || bodiceSplit;
    const over = g === "dress" ? frontQ - waistQ : wrapSkirt ? waistQ * 0.7 : 0;
    const fExt = over > 0.3 ? over : 0;   // rounding leaves the bodice a hair wider than the waist: not an overlap
    const ek = fExt > 0 ? "edge_waist" : "waist_c", ekHem = fExt > 0 ? "edge_hem" : "hem_c";
    const front = panel(g === "dress" ? frontQ - fExt : waistQ, fExt, frontDart);
    const back = panel(backQ, 0, backDart);
    const bs = o.closure === "back-zip";
    if (fs) { B.add("skirt_front_left", "skirt_front", "left", front); B.add("skirt_front_right", "skirt_front", "right", front, { mirrorAx: 0 }); }
    else B.add("skirt_front", "skirt_front", "center", front, { foldX: 0 });
    if (bs) { B.add("skirt_back_left", "skirt_back", "left", back); B.add("skirt_back_right", "skirt_back", "right", back, { mirrorAx: 0 }); }
    else B.add("skirt_back", "skirt_back", "center", back, { foldX: 0 });
    const SF = (s: LR): [string, (k: string) => string] => (fs ? [`skirt_front_${s}`, (k) => k] : ["skirt_front", (k) => (s === "left" ? k : k + "_r")]);
    const SB = (s: LR): [string, (k: string) => string] => (bs ? [`skirt_back_${s}`, (k) => k] : ["skirt_back", (k) => (s === "left" ? k : k + "_r")]);
    for (const s of SIDES) {
      const [fi, fk] = SF(s), [bi, bk] = SB(s);
      B.seam(`skirt_side_${s}`, "seam", 8, S(fi, fk("waist_side"), fk("hem_side")), S(bi, bk("waist_side"), bk("hem_side")));
    }
    if (bs) B.seam("skirt_centre_back", "seam", 8, S("skirt_back_left", "waist_c", "hem_c"), S("skirt_back_right", "waist_c", "hem_c"),
      g === "dress" ? "Continue the bodice's centre-back seam; leave the top 20 cm open for the zip." : "Leave the top 20 cm open for the invisible zip.");
    // waist: to the bodice (dress) or into a waistband (skirt)
    const fWaist = (s: LR) => (s === "right" ? S(SF(s)[0], "waist_side", ek) : S(SF(s)[0], ek, "waist_side"));
    if (fs && !wrapSkirt) B.seam("skirt_closure", "closure", 10, S("skirt_front_left", ek, ekHem), S("skirt_front_right", ek, ekHem),
      o.closure === "zip" ? "Zip: continue the bodice's zip down the skirt front, or close the seam below it."
        : "Buttoned, not sewn: continue the bodice's buttons down the skirt front, left over right.");
    if (g === "dress" && bodiceRefs) {
      if (fs) for (const s of SIDES) B.seam(`waist_front_${s}`, "seam", 9, S(bodiceRefs.front(s)[0], "hem_side", "hem_cf"), S(`skirt_front_${s}`, "waist_side", ek));
      else B.seam("waist_front", "seam", 9, S(bodiceRefs.front("left")[0], "hem_side_r", "hem_side", "hem_cf"), S("skirt_front", "waist_side_r", "waist_side", "waist_c"));
      if (bs) for (const s of SIDES) B.seam(`waist_back_${s}`, "seam", 9, S(bodiceRefs.back(s)[0], "hem_side", "hem_cb"), S(`skirt_back_${s}`, "waist_side", "waist_c"));
      else B.seam("waist_back", "seam", 9, S(bodiceRefs.back("left")[0], "hem_side_r", "hem_side", "hem_cb"), S("skirt_back", "waist_side_r", "waist_side", "waist_c"));
    } else {
      const parts: ReturnType<typeof S>[] = [];
      // a back half from centre back to the side (or back), round its dart when it has one
      const half = (pid: string, r: string, out: boolean) => {
        const k = (x: string) => x + r;
        if (!backDart) return [out ? S(pid, k("waist_c"), k("waist_side")) : S(pid, k("waist_side"), k("waist_c"))];
        return out ? [S(pid, k("waist_c"), k("dart_l")), S(pid, k("dart_r"), k("waist_side"))] : [S(pid, k("waist_side"), k("dart_r")), S(pid, k("dart_l"), k("waist_c"))];
      };
      if (bs) parts.push(...half("skirt_back_right", "", true));
      else parts.push(...half("skirt_back", "_r", true));
      if (fs) parts.push(fWaist("right"), fWaist("left"));
      else if (frontDart) parts.push(S("skirt_front", "waist_side_r", "dart_r_r"), S("skirt_front", "dart_l_r", "dart_l", "waist_c"), S("skirt_front", "dart_r", "waist_side"));
      else parts.push(S("skirt_front", "waist_side_r", "waist_side", "waist_c"));
      if (bs) parts.push(...half("skirt_back_left", "", false));
      else parts.push(...half("skirt_back", "", false));
      waistband(B, parts, "skirt");
      if (backDart) for (const s of SIDES) {
        const [pid, r] = bs ? [`skirt_back_${s}`, ""] : ["skirt_back", s === "left" ? "" : "_r"];
        B.seam(`back_dart_${s}`, "seam", 3, S(pid, "dart_l" + r, "dart_apex" + r), S(pid, "dart_r" + r, "dart_apex" + r),
          "Back waist dart: fold on its centre line, sew from the waist to the point, press towards centre back.");
      }
      if (frontDart && !fs) for (const s of SIDES) {
        const r = s === "left" ? "" : "_r";
        B.seam(`front_dart_${s}`, "seam", 3, S("skirt_front", "dart_l" + r, "dart_apex" + r), S("skirt_front", "dart_r" + r, "dart_apex" + r),
          "Front waist dart: sew from the waist to the point, press towards centre front.");
      }
    }
    if (o.pocket !== "none") patchPair(B, SF, [hipQ * 0.35, b.hipDepth - 4], "Patch pocket on the front: topstitch on three sides.", scale);
  }

  // ---- trouser legs ----
  if (withLegs) {
    const shorts = g === "shorts";
    const riseAdj = o.rise === "high" ? 4 : o.rise === "low" ? -4 : 0;
    const R = b.rise + riseAdj;
    const ef = b.hip / 16, eb = b.hip / 8;
    const style: Record<Leg, [number, number]> = { slim: [38, 33], straight: [44, 42], wide: [58, 60], flare: [42, 54] };   // knee, hem (round the leg)
    const [knee, hemRound] = style[o.leg];
    const shortLen: Record<string, number> = { mini: 6, short: 12, knee: 26, midi: 34 };
    // long legs: full inseam, or shortened for a cropped (7/8), calf (midi) or knee length
    const legLen: Record<string, number> = { cropped: 0.88, midi: 0.7, knee: 0.48 };
    const L = Math.max(R + 4, (shorts ? R + (shortLen[o.length ?? "short"] ?? 14) * scale : R + b.inseam * (g === "trousers" ? legLen[o.length ?? ""] ?? 1 : 1)) + (o.lengthAdj ?? 0));
    const kneeY = shorts ? null : Math.min(R + b.inseam * 0.45, L - 4);
    // the back legs take a waist dart each (not a jumpsuit's: its legs hang from the bodice)
    const legDart: Dart | undefined = darts && g !== "jumpsuit" && hipQ - waistQ > 2 ? { w: Math.round(Math.min(2.5, (hipQ - waistQ) * 0.4) * 10) / 10, len: 11 } : undefined;
    // a fly zip down the top of the centre front (not on a jumpsuit: it opens at the back or the front bodice), and
    // side-seam pockets when the design has pockets or names side pockets
    const withFly = g !== "jumpsuit";
    const flyL = Math.round(Math.min(18, b.hipDepth - 2) * 10) / 10;
    const sidePockets = g !== "jumpsuit" && (o.pocket !== "none" || /side/.test(Object.values(spec.features ?? {}).join(" ").toLowerCase()));
    const opening: [number, number] = [3, 3 + Math.round(16 * scale * 10) / 10];
    const mk = (back: boolean, drop: number) => legPiece({
      waistQ, hipQ, hipDepth: b.hipDepth, rise: R, length: L, kneeY,
      knee: knee / 2 + (back ? 2 : -2), hem: (shorts ? (hipQ * 2 + (back ? eb : ef)) * 0.95 : hemRound) / 2 + (back ? 1 : -1) * (shorts ? 0 : 1),
      ext: back ? eb : ef, back, crotchDrop: drop, dart: back ? legDart : undefined,
      fly: withFly && !back ? flyL : undefined, pocket: sidePockets ? opening : undefined,
    });
    const front = mk(false, 0);
    // lower the back crotch until the back inseam matches the front's
    const target = inseamLength(front);
    const drop = solve((d) => -inseamLength(mk(true, d)), -target, -6, 6);
    const back = mk(true, drop);
    for (const s of SIDES) {
      const mirror = s === "left" ? {} : { mirrorAx: 0 };
      B.add(`leg_front_${s}`, "leg_front", s, front, mirror);
      B.add(`leg_back_${s}`, "leg_back", s, back, mirror);
      B.seam(`outseam_${s}`, "seam", 7, S(`leg_front_${s}`, "waist_side", "hem_side"), S(`leg_back_${s}`, "waist_side", "hem_side"));
      B.seam(`inseam_${s}`, "seam", 7, S(`leg_front_${s}`, "crotch", "hem_in"), S(`leg_back_${s}`, "crotch", "hem_in"));
    }
    B.seam("crotch_front", "seam", 8, S("leg_front_left", "waist_c", "crotch"), S("leg_front_right", "waist_c", "crotch"),
      g === "jumpsuit" ? "Centre-front crotch seam." : `Sew the fly zip into the top ${Math.round(flyL)} cm first, then close the seam below it.`);
    B.seam("crotch_back", "seam", 8, S("leg_back_left", "waist_c", "crotch"), S("leg_back_right", "waist_c", "crotch"));
    if (g === "jumpsuit" && bodiceRefs) {
      // legs hang from the bodice: front halves to front legs, back to back legs
      for (const s of SIDES) {
        const [fi, fk] = bodiceRefs.front(s), [bi, bk] = bodiceRefs.back(s);
        B.seam(`waist_front_${s}`, "seam", 9, S(fi, fk("hem_cf"), fk("hem_side")), S(`leg_front_${s}`, "waist_c", "waist_side"),
          "Bodice to trousers at the waist; ease any difference in.");
        B.seam(`waist_back_${s}`, "seam", 9, S(bi, bk("hem_cb"), bk("hem_side")), S(`leg_back_${s}`, "waist_c", "waist_side"),
          "Bodice to trousers at the waist; ease any difference in.");
      }
    } else {
      const backR = legDart ? [S("leg_back_right", "waist_c", "dart_l"), S("leg_back_right", "dart_r", "waist_side")] : [S("leg_back_right", "waist_c", "waist_side")];
      const backL = legDart ? [S("leg_back_left", "waist_side", "dart_r"), S("leg_back_left", "dart_l", "waist_c")] : [S("leg_back_left", "waist_side", "waist_c")];
      waistband(B, [...backR, S("leg_front_right", "waist_side", "waist_c"), S("leg_front_left", "waist_c", "waist_side"), ...backL], "trousers");
      if (legDart) for (const s of SIDES) B.seam(`back_dart_${s}`, "seam", 3, S(`leg_back_${s}`, "dart_l", "dart_apex"), S(`leg_back_${s}`, "dart_r", "dart_apex"),
        "Back waist dart: fold on its centre line, sew from the waist to the point, press towards centre back.");
    }
    if (withFly) {
      // fly: a facing on the left front, a shield (folded) on the right, the zip between them on the centre front
      const facing: HalfPiece = { poly: [[0, 0], [4, 0], [4, flyL - 2.5], [2, flyL], [0, flyL]], grain: "v", notches: [], keys: { top: [0, 0], end: [0, flyL] } };
      const shield: HalfPiece = { poly: [[0, 0], [7, 0], [7, flyL], [3.5, flyL + 1.5], [0, flyL]], grain: "v", notches: [], keys: { top: [0, 0], end: [0, flyL] } };
      B.add("fly_facing", "fly_facing", "center", facing, { drape: false });
      B.add("fly_shield", "fly_shield", "center", shield, { drape: false });
      B.seam("fly_facing", "seam", 6, S("fly_facing", "top", "end"), S("leg_front_left", "waist_c", "fly_end"),
        "Fly facing to the left front's centre front, interfaced; topstitch the J-curve 3.5 cm in from the edge.");
      B.seam("fly_shield", "seam", 6, S("fly_shield", "top", "end"), S("leg_front_right", "waist_c", "fly_end"),
        "Fold the fly shield in half lengthwise and sew it behind the right front's centre front.");
      B.seam("fly_zip", "closure", 9, S("fly_facing", "top", "end"), S("fly_shield", "top", "end"),
        `Zipped: a ${Math.round(flyL - 1)} cm trouser zip, one tape on the fly facing, the other on the fly shield, before the crotch seam is closed below it.`);
    }
    if (sidePockets) {
      // side-seam pockets: a bag (lining, two per side) and a facing (shell) behind the opening on the back leg
      const h = opening[1] + 12;
      const bag: HalfPiece = { poly: [[0, 0], [16, 0], [18, h - 8], ...quad([18, h - 8], [16, h + 1], [5, h]).slice(1), [0, opening[1] + 2]],
        grain: "v", notches: [[0, opening[0]], [0, opening[1]]], keys: { top: [0, 0], open_end: [0, opening[1] + 2] } };
      const fac: HalfPiece = { poly: [[0, 0], [6, 0], [6, opening[1] + 4], [0, opening[1] + 4]], grain: "v", notches: [], keys: { top: [0, 0], low: [0, opening[1] + 4] } };
      for (const s of SIDES) {
        const mirror = s === "left" ? {} : { mirrorAx: 9 };
        B.add(`pocket_bag_${s}`, "pocket_bag", s, bag, { drape: false, ...mirror });
        B.add(`pocket_facing_${s}`, "pocket_facing", s, fac, { drape: false, ...(s === "left" ? {} : { mirrorAx: 3 }) });
        const [bs] = S(`pocket_bag_${s}`, "top", "open_end"), [fs] = S(`pocket_facing_${s}`, "top", "low");
        B.seams.push({ id: `pocket_bag_${s}`, type: "seam", order: 6, a: bs,
          note: `Side-seam pocket: sew one bag to the front leg's side seam edge between the notches (${opening[0]} to ${opening[1]} cm below the waist) and one, with the facing on it, to the back leg's; close the side seam above and below the opening, then the bag round its curve.` });
        B.seams.push({ id: `pocket_facing_${s}`, type: "topstitch", order: 6, a: fs,
          note: "Pocket facing: edge-stitch it onto the back pocket bag, so shell fabric shows in the opening." });
      }
    }
    if (o.pocket !== "none" && g !== "jumpsuit") {
      const LB = (s: LR): [string, (k: string) => string] => [`leg_back_${s}`, (k) => k];
      patchPair(B, LB, [3, 7], "Back patch pocket: topstitch on three sides.", scale);
    }
  }

  // a wrap dress ties at the waist: a long tie on the right front's wrap point that goes round through an opening in
  // the left side seam, a short one on the left side seam; each cut 9 cm wide, folded to a 4 cm finish
  if (g === "dress" && o.closure === "wrap") {
    const tie = (len: number): HalfPiece => ({ poly: [[0, 0], [len, 0], [len, 9], [0, 9]], grain: "v", notches: [[len / 2, 0]], keys: { end_a: [0, 0], end_b: [0, 9] } });
    const longT = Math.min(135, Math.round((b.waist * 0.9 + 60) * scale)), shortT = Math.round(60 * scale);   // fits across 150 cm fabric
    B.add("tie_long", "tie", "right", tie(longT), { drape: false });
    B.add("tie_short", "tie", "left", tie(shortT), { drape: false });
    const [la] = S("tie_long", "end_a", "end_b"), [sa] = S("tie_short", "end_a", "end_b");
    B.seams.push({ id: "tie_long", type: "seam", order: 8, a: la,
      note: `Long tie (${longT} cm): fold, sew and turn it; sew its open end to the right front's wrap point at the waist. It wraps round through a 3 cm opening left in the left side seam at the waist.` });
    B.seams.push({ id: "tie_short", type: "seam", order: 8, a: sa,
      note: `Short tie (${shortT} cm): sew its open end into the right side seam at the waist, to tie with the long one at the left hip.` });
  }

  const pieces = toPieces(B, (pattern) => [...B.pieces.values()].filter((p) => p.pattern === pattern).length * (CUT[pattern] ?? 1));
  if (withSkirt && o.slit) markSlit(pieces, B.seams, o.slit);
  return { pieces, seams: B.seams };
}

/** A slit: the seam it opens is sewn from the waist down to a notch, the rest is left open to the hem. Only the
 *  pieces on that seam change (a notch each); a centre-front slit on a front cut on the fold is a notch on the fold. */
function markSlit(pieces: Piece[], seams: Seam[], side: "left" | "right" | "front" | "back") {
  const seam = seams.find((x) => x.id === (side === "back" ? "skirt_centre_back" : side === "front" ? "skirt_closure" : `skirt_side_${side}`));
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const hemDrop = (p: Piece) => p.bbox[3] - p.bbox[1];
  if (seam && "start" in seam.a && seam.b) {
    const len = Math.round(Math.min(Math.max(seam.a.lengthCm * 0.45, 15), 50));
    for (const sd of [seam.a, seam.b]) {
      const p = byId.get(sd.piece);
      if (!p) continue;
      const at = pointAlong(p.outline, sd.start, sd.end, sd.dir, sd.lengthCm - len);
      if (at) p.notches = [...p.notches, at];
    }
    seam.note = `${seam.note ? `${seam.note} ` : ""}Slit: sew from the waist down to the notch, leave the last ${len} cm open to the hem; press the allowances open and topstitch round the opening.`;
    return;
  }
  // Front cut on the fold: notch the fold line, the slit is cut and faced there.
  const front = byId.get("skirt_front");
  if (side === "front" && front) {
    const len = Math.round(Math.min(Math.max(hemDrop(front) * 0.4, 15), 50));
    front.notches = [...front.notches, [0, Math.round((front.bbox[3] - len) * 10) / 10]];
    seams.push({ id: "slit_front", type: "seam", order: 11, a: { piece: "skirt_front", placeOn: "skirt_front", at: [0, front.bbox[3] - len] },
      note: `Centre-front slit: cut ${len} cm up from the hem on the fold, face the opening and topstitch.` });
  }
}

/** The outline point `d` cm along the walk start -> end (stepping dir, wrapping). */
function pointAlong(outline: [number, number][], start: number, end: number, dir: 1 | -1, d: number): [number, number] | null {
  const n = outline.length;
  let acc = 0;
  for (let i = start; i !== end; i = (i + dir + n) % n) {
    const a = outline[i], b = outline[(i + dir + n) % n];
    const l = dist(a, b);
    if (acc + l >= d) {
      const t = l ? (d - acc) / l : 0;
      return [Math.round((a[0] + (b[0] - a[0]) * t) * 10) / 10, Math.round((a[1] + (b[1] - a[1]) * t) * 10) / 10];
    }
    acc += l;
  }
  return null;
}

// ---------------- pieces shared by several garments ----------------

/** A 3.2 cm bias strip, for binding a neckline or armhole. */
const strip = (lengthCm: number): HalfPiece => ({ poly: [[0, 0], [lengthCm, 0], [lengthCm, 3.2], [0, 3.2]], grain: "h", notches: [], keys: {} });

/** Splits one long edge (a collar stand's neck edge) across several edges, in proportion to their lengths. */
function bandSeams(B: Builder, band: ReturnType<Builder["side"]>, parts: ReturnType<Builder["side"]>[], prefix: string, order: number) {
  const [bs, idx] = band;
  const poly = B.pieces.get(bs.piece)!.outline;
  const cum = [0];
  for (let t = 1; t < idx.length; t++) cum.push(cum[t - 1] + dist(poly[idx[t - 1]], poly[idx[t]]));
  const total = parts.reduce((t, p) => t + p[0].lengthCm, 0);
  let acc = 0;
  const bounds = [idx[0]];
  for (const p of parts.slice(0, -1)) {
    acc += (p[0].lengthCm / total) * cum[cum.length - 1];
    let best = 0;
    for (let t = 1; t < cum.length; t++) if (Math.abs(cum[t] - acc) < Math.abs(cum[best] - acc)) best = t;
    bounds.push(idx[best]);
  }
  bounds.push(idx[idx.length - 1]);
  parts.forEach((p, n) => {
    const a = { piece: bs.piece, start: bounds[n], end: bounds[n + 1], dir: bs.dir, lengthCm: 0 };
    const w = [] as number[];
    for (let i = a.start; ; i = (i + a.dir + poly.length) % poly.length) { w.push(i); if (i === a.end) break; }
    a.lengthCm = Math.round(w.slice(1).reduce((t, i, k) => t + dist(poly[w[k]], poly[i]), 0) * 100) / 100;
    B.seams.push({ id: `${prefix}_${n + 1}`, type: "seam", order, a, b: p[0], note: n === 0 ? "Stand to neckline, matching the notches." : undefined });
    if (B.seams[B.seams.length - 1].note === undefined) delete B.seams[B.seams.length - 1].note;
  });
}

type SideOf = ReturnType<Builder["side"]>;

/** A straight band sewn along the given edges in order (a waistband or a neckband). Its sewn edge has a point
 *  where each edge starts, so every seam has its own stretch of band; `scale` < 1 makes a band that is stretched on. */
function band(B: Builder, id: string, pattern: string, parts: SideOf[], o: { h: number; over: number; scale: number; order: number; drape: boolean; note: string }) {
  const xs = [0];
  for (const p of parts) xs.push(xs[xs.length - 1] + p[0].lengthCm * o.scale);
  const total = xs[xs.length - 1];
  const keys: Record<string, Pt> = { tl: [0, 0], tr: [total + o.over, 0], kend: [total, o.h] };
  xs.forEach((x, i) => { keys[`k${i}`] = [x, o.h]; });
  const bottom = xs.map((x): Pt => [x, o.h]).reverse();
  const poly: Pt[] = [[0, 0], [total + o.over, 0], ...(o.over > 0 ? [[total + o.over, o.h] as Pt] : []), ...bottom];
  B.add(id, pattern, "center", { poly, grain: "h", notches: [], keys }, { drape: o.drape });
  parts.forEach((p, i) => B.seam(`${id}_${i + 1}`, "seam", o.order, B.side(id, `k${i}`, `k${i + 1}`), p, i === 0 ? o.note : undefined));
}

function waistband(B: Builder, parts: SideOf[], what: string) {
  band(B, "waistband", "waistband", parts, { h: 4, over: 3, scale: 1, order: 10, drape: true,
    note: `Waistband to the ${what}: interface it, sew it on, fold it to the inside and close with a button over the 3 cm overlap.` });
}

function patchPair(B: Builder, ref: (s: LR) => [string, (k: string) => string], at: Pt, note: string, scale: number) {
  const w = 14 * scale, h = 15 * scale;
  const pk: HalfPiece = { poly: [[0, 0], [w, 0], [w, h - 2], [w / 2, h], [0, h - 2]], grain: "v", notches: [], keys: {} };
  B.add("pocket_left", "pocket", "left", pk, { drape: false });
  B.add("pocket_right", "pocket", "right", pk, { drape: false, mirrorAx: w / 2 });
  B.place("pocket_left", "pocket_left", ref("left")[0], at, 1, note);
  B.place("pocket_right", "pocket_right", ref("right")[0], [-(at[0] + w), at[1]], 1, note);
}

/** Two hood halves sewn at centre back, their neck edges split at the shoulder to meet the front and back necklines. */
function draftHood(B: Builder, b: Body, refs: { front: (s: LR) => [string, (k: string) => string]; back: (s: LR) => [string, (k: string) => string] }, frontSplit: boolean) {
  const S = B.side.bind(B);
  const [fl] = refs.front("left"), [bl, bk] = refs.back("left");
  const frontHalf = S(fl, frontSplit ? "neck_cf" : "cf_neck", "hnp")[0].lengthCm;
  const backHalf = S(bl, bk("hnp"), bk("cb_neck"))[0].lengthCm;
  const H = 34 * Math.sqrt(b.chest / 104);
  const target = frontHalf + backHalf;
  const neckOf = (D: number) => quad([0, H], [D * 0.5, H + 1.5], [D, H - 3]);
  const D = solve((d) => sum(neckOf(d)), target, 5, 60);
  const { pts: neck, at } = splitAt(neckOf(D), frontHalf);
  const top = quad([D, H * 0.45], [D * 0.95, -2], [D * 0.25, 0]);
  const hood: HalfPiece = {
    poly: [...neck, ...top, [0, 3]],
    grain: "v", notches: [neck[at]],
    keys: { face_neck: [0, H], split: neck[at], cb_neck: [D, H - 3], back_mid: [D, H * 0.45], face_top: [0, 3] },
  };
  B.add("hood_left", "hood", "left", hood);
  B.add("hood_right", "hood", "right", hood, { mirrorAx: 0 });
  B.seam("hood_centre", "seam", 3, S("hood_left", "cb_neck", "face_top", "back_mid"), S("hood_right", "cb_neck", "face_top", "back_mid"),
    "Hood centre seam, from the neck over the crown to the face edge.");
  for (const s of SIDES) {
    const [fi, fkk] = refs.front(s), [bi, bkk] = refs.back(s);
    const fA = frontSplit ? S(fi, "neck_cf", "hnp") : S(fi, fkk("cf_neck"), fkk("hnp"));
    B.seam(`hood_neck_front_${s}`, "seam", 6, S(`hood_${s}`, "face_neck", "split"), fA);
    B.seam(`hood_neck_back_${s}`, "seam", 6, S(`hood_${s}`, "split", "cb_neck"), S(bi, bkk("hnp"), bkk("cb_neck")));
  }
}
