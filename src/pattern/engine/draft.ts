// Drafts the half pieces of a men's shirt from body measurements: the TypeScript port of draft() in
// patterns/shirt_pattern.py, plus the spec variants (collar, pocket, sleeve, cuff, fit) the Python lacks,
// and contract v2's shirt options: sleeveless, three-quarter sleeves, and no collar with a shaped neckline.
// With the default options it gives exactly the Python numbers, which the golden check verifies.
import type { Measurements, Spec } from "../../contract";
import { cubic, dist, length, quad, type Poly, type Pt } from "./geometry";

export const SEAM_CM = 1.0;
export const CUFF_H = 6.5;
/** Total sleeve-cap ease on a shirt (cm): half at the back, half at the front. */
export const CAP_EASE = 1.0;

/** pts with a new point at arc length s from the first (none added if a point is already there). */
function insertAt(pts: Pt[], s: number): Pt[] {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1], pts[i]);
    if (acc + d >= s) {
      const t = d ? (s - acc) / d : 0;
      if (t < 1e-3 || t > 1 - 1e-3) return pts;
      return [...pts.slice(0, i), [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t], ...pts.slice(i)];
    }
    acc += d;
  }
  return pts;
}

/** Bisection: x in [lo, hi] where the increasing f(x) reaches target. */
function solve(f: (x: number) => number, target: number, lo: number, hi: number): number {
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (f(mid) < target) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
const EASE: Record<Spec["fit"], number> = { slim: 8, regular: 12, oversized: 20 };
// Collar point offset from the collar's back edge end: how far out and up the point reaches.
const COLLAR_TIP: Record<"button-down" | "spread" | "cutaway", Pt> = {
  "button-down": [2.5, -1.2], spread: [3.5, -0.6], cutaway: [4.5, 0.2],
};

export type Neckline = "round" | "v-neck" | "scoop" | "boat" | "square";
/** How the front closes: a buttoned placket (the default), a zip on the same front edges, or none (pullover). */
export type Closure = "buttons" | "zip" | "pullover";

/** The parts of the spec that change geometry (colours and prints don't). */
export interface DraftOptions {
  collar: Spec["collar"];
  pocket: Spec["pocket"];
  cuff: Spec["cuff"];
  sleeve: Spec["sleeve"];
  fit: Spec["fit"];
  neckline: Neckline;        // used only when there is no collar
  closure: Closure;          // pullover: one front cut on the fold, no placket, no closure seam
  /** cm over the chest on top of the fit's ease: spec.features.ease ("+2 cm"), the 3D's "Add 2 cm ease". The body
   *  (measurements) stays as it is, so the 3D's person doesn't grow with the garment. */
  extraEase?: number;
}

/** spec.features.ease ("+2 cm", "4", "-1 cm") in cm, clamped to -8..20; 0 when absent. */
/** spec.features.lengthadjust ("-10 cm") in cm, -40..40: added to the leg, skirt or top hem (src/pattern/length.ts). */
export function lengthAdjustOf(text: string | undefined): number {
  const m = /(-?\d+(?:[.,]\d+)?)/.exec(text ?? "");
  const v = m ? parseFloat(m[1].replace(",", ".")) : 0;
  return Number.isFinite(v) ? Math.max(-40, Math.min(40, v)) : 0;
}

export function easeOf(text: string | undefined): number {
  const m = /(-?\d+(?:[.,]\d+)?)/.exec(text ?? "");
  const v = m ? parseFloat(m[1].replace(",", ".")) : 0;
  return Number.isFinite(v) ? Math.max(-8, Math.min(20, v)) : 0;
}

/** spec.features.neckline in any wording ("V-neck", "scoop neck", "crew"...) to a shape we can draft; round by default. */
export function necklineOf(text: string | undefined): Neckline {
  const t = (text ?? "").toLowerCase();
  if (/v|v-neck|vneck|v neck|plunge/.test(t)) return "v-neck";
  if (/scoop|u-neck|sweetheart/.test(t)) return "scoop";
  if (/boat|bateau|slash|off.?shoulder/.test(t)) return "boat";
  if (/square/.test(t)) return "square";
  return "round";
}

/** spec.features.closure in any wording to the front we draft. Buttons by default (a shirt with no closure named);
 *  anything that doesn't open down the front (pullover, popover, back zip, drawstring...) drafts a pullover. */
export function closureOf(text: string | undefined): Closure {
  const t = (text ?? "").toLowerCase().trim();
  if (!t || /button|knopf|knöpf|bot[oó]n|snap|druckkn|toggle|stud|press/.test(t)) return "buttons";
  if (/front.?zip|full.?zip|zip.?front|zipper|reißverschluss|reissverschluss|cremallera/.test(t) && !/half|back|side|1\/2|quarter/.test(t)) return "zip";
  return "pullover";
}

export const draftOptions = (spec: Partial<Spec>): DraftOptions => ({
  collar: spec.collar ?? "button-down",
  pocket: spec.pocket ?? "chest",
  cuff: spec.sleeve === "short" || spec.sleeve === "none" ? "none" : spec.cuff ?? "barrel-2",
  sleeve: spec.sleeve ?? "long",
  fit: spec.fit ?? "regular",
  neckline: spec.collar === "none" ? necklineOf(spec.features?.neckline) : "round",
  closure: closureOf(spec.features?.closure),
  extraEase: easeOf(spec.features?.ease),
});

export interface HalfPiece {
  poly: Poly;
  grain: "v" | "h";
  fold?: boolean;
  notches: Pt[];
  keys: Record<string, Pt>;
}

/** Keyed by pattern id: yoke, back, front, sleeve?, collar_stand?, collar?, cuff?, pocket?, pocket_flap?, sleeve_placket? */
export type Draft = Record<string, HalfPiece>;

export function draft(m: Omit<Measurements, "size">, o: DraftOptions): Draft {
  const q = (m.chest + (EASE[o.fit] ?? 12) + (o.extraEase ?? 0)) / 4;   // quarter chest with ease (+ any extra ease)
  const sleeveless = o.sleeve === "none";
  const sx = m.shoulder / 2 - (sleeveless ? 1.5 : 0), sy = 4.5;   // shoulder point; cut in when sleeveless
  const ad = m.chest / 4 + 1;                      // armhole depth
  const L = m.backLength;
  const yokeY = 10;
  const fnd = m.neck / 6 + 2;
  const P: Draft = {};

  // Neckline: the shirt's, sized for its collar stand; without a collar, the shape from features.neckline.
  // nw = half width at the shoulder (same on yoke and front, so the shoulder seams match), fy = centre-front depth,
  // by = centre-back depth on the yoke, fc / bc = curve controls.
  let nw = m.neck / 6 + 0.5, fy = fnd + 2, by = 2;
  let fc: Pt = [nw * 0.9, fnd + 1.5], bc: Pt = [nw * 0.7, 2];
  if (o.collar === "none") {
    const base = m.neck / 6 + 0.5;
    const shape = {
      round: { w: base + 1, f: fnd + 3.5, b: 2, fc: (w: number, f: number): Pt => [w * 0.9, f - 0.5] },
      "v-neck": { w: base + 1, f: fnd + 12, b: 2, fc: (w: number, f: number): Pt => [w / 2, (f + 2.5) / 2] },
      scoop: { w: base + 3, f: fnd + 9, b: 3, fc: (w: number, f: number): Pt => [w * 0.95, f] },
      boat: { w: base + 6, f: 5.5, b: 1, fc: (w: number, f: number): Pt => [w * 0.7, f] },
      square: { w: base + 2, f: fnd + 8, b: 2, fc: (w: number, f: number): Pt => [w, f] },
    }[o.neckline];
    nw = Math.min(shape.w, sx - 4);   // keep at least 4 cm of shoulder seam
    fy = shape.f; by = shape.b; fc = shape.fc(nw, fy); bc = [nw * 0.7, by];
  }

  // Yoke: half, on the centre-back fold.
  P.yoke = {
    poly: [[0, by], ...quad([0, by], bc, [nw, 0]).slice(1), [sx, sy], [sx - 0.6, yokeY + 1], [0, yokeY]],
    grain: "v", fold: true, notches: [[sx - 0.6, yokeY + 1]],
    keys: { cb_neck: [0, by], hnp: [nw, 0], sp: [sx, sy], arm_low: [sx - 0.6, yokeY + 1], cb_low: [0, yokeY] },
  };

  // Back: half, on the fold, with 3 cm extra at centre back for the box pleat. The pleat lives in the yoke seam: the
  // side seam is taken in by the same 3 cm, so the back is q wide from the armhole to the hem and hangs straight
  // (no flare); only its top edge carries the 3 cm that are pleated into the yoke.
  // Waist: a gentle suppression on every side seam (slim 2 cm, regular 1 cm, oversized none), as a real shirt has.
  const qb = q - 3, sup = o.fit === "slim" ? 2 : o.fit === "oversized" ? 0 : 1, wy = L * 0.56;
  const backArm = cubic([sx - 0.6, yokeY + 1], [sx - 1.0, ad - 4], [sx - 1.2, ad + 2], [qb, ad + 2]);
  P.back = {
    poly: [[-3, yokeY], [sx - 0.6, yokeY + 1], ...backArm.slice(1), [qb - sup, wy], [qb, L - 7],
      ...quad([qb, L - 7], [qb * 0.6, L + 0.5], [0, L + 1]).slice(1), [-3, L + 1]],
    grain: "v", fold: true, notches: [backArm[Math.floor(backArm.length / 2)]],
    keys: { cb_top: [-3, yokeY], arm_top: [sx - 0.6, yokeY + 1], underarm: [qb, ad + 2], waist_side: [qb - sup, wy], side_low: [qb, L - 7], cb_hem: [-3, L + 1] },
  };

  // Front: half, with a 3.5 cm placket. A pullover has no placket: half a front, cut on the centre-front fold.
  const frontArm = cubic([sx, sy + 2.5], [sx - 1.5, ad - 8], [sx - 3.0, ad + 2], [q, ad + 2]);
  const pullover = o.closure === "pullover";
  const frontBody: Pt[] = [[0, fy], ...quad([0, fy], fc, [nw, 2.5]).slice(1), [sx, sy + 2.5], ...frontArm.slice(1),
    [q - sup, wy], [q, L - 7], ...quad([q, L - 7], [q * 0.55, L - 1.5], [0, L - 1]).slice(1)];
  P.front = {
    poly: pullover ? frontBody : [...frontBody, [-3.5, L - 1], [-3.5, fy]],
    grain: "v", fold: pullover || undefined, notches: [frontArm[Math.floor(frontArm.length / 2)]],
    keys: { ...(pullover ? { cf_neck: [0, fy] as Pt, cf_hem: [0, L - 1] as Pt } : { placket_neck: [-3.5, fy] as Pt, placket_hem: [-3.5, L - 1] as Pt }),
      hnp: [nw, 2.5], sp: [sx, sy + 2.5], underarm: [q, ad + 2], waist_side: [q - sup, wy], side_low: [q, L - 7], pocket: [q * 0.35, ad - 7] },
  };
  if (!pullover) delete P.front.fold;
  if (o.closure === "zip") P.front.keys.zip_top = [0, fy];   // marks a zipped front for build (no buttons)

  // Sleeve: flat shirt cap, 1 cm longer than the armhole in all (CAP_EASE): each half is solved against its real
  // curve length, the back half to the yoke + back armhole + 0.5 cm, the front half to the front armhole + 0.5 cm,
  // so the cap is asymmetric. None when sleeveless.
  const cuffed = o.cuff !== "none" && !sleeveless;
  let cuffW = m.wrist + 6, placket = true;   // a three-quarter sleeve takes a straight band cuff, no placket
  if (!sleeveless) {
    const ch = 13;
    const yokeArm = dist([sx, sy], [sx - 0.6, yokeY + 1]);
    const half = (w: number) => length(quad([0, ch], [w * 0.55, 0.5], [w, 0]));
    const hb = solve(half, yokeArm + length(backArm) + CAP_EASE / 2, 4, 60);
    const hf = solve(half, length(frontArm) + CAP_EASE / 2, 4, 60);
    const W = hb + hf, hw = W / 2;   // hw: half the sleeve width; the hem is centred on it so both underarm seams match
    const longHem = m.wrist + 4 + 2 * 2.5;   // long sleeve into a cuff: + ease + 2 pleats
    // m.sleeve is taken from the shoulder point to the wrist, so the cap height (ch) is part of it: the sleeve piece
    // (cap top to hem) plus the cuff comes to the measurement + 2 cm (blousing over the cuff, or the turned hem).
    let sl: number, hem: number;
    if (o.sleeve === "short") { sl = 12; hem = 2 * hw * 0.82; }        // short sleeve: ends near the bicep, turned hem
    else if (o.sleeve === "three-quarter") {
      // ends between elbow and wrist (72% of the full sleeve); the width tapers in proportion to the length
      const total = 0.72 * m.sleeve - (cuffed ? CUFF_H : 0);
      sl = total - ch;
      hem = 2 * hw - (2 * hw - longHem) * (sl / (m.sleeve - CUFF_H - ch));
      if (!cuffed) sl += 2;                                           // 2 cm turned hem
      cuffW = hem; placket = false;
    }
    else if (cuffed) { sl = m.sleeve - CUFF_H - ch + 2; hem = longHem; }
    else { sl = m.sleeve - ch + 2; hem = m.wrist + 10; }              // long, no cuff: 2 cm hem allowance
    // an exact point where the yoke ends (measured from the top), so the yoke and the back each match their part
    const backQ = insertAt(quad([0, ch], [hb * 0.55, 0.5], [hb, 0]).reverse(), yokeArm).reverse();
    const cap = [...backQ, ...quad([hb, 0], [hb + hf * 0.45, 0.5], [W, ch]).slice(1)];
    P.sleeve = {
      poly: [...cap, [hw + hem / 2, ch + sl] as Pt, [hw - hem / 2, ch + sl] as Pt],
      grain: "v", notches: [[hb, 0], [hb * 0.45, ch * 0.35], [hb + hf * 0.55, ch * 0.35]],
      keys: { back_under: [0, ch], top: [hb, 0], front_under: [W, ch], hem_front: [hw + hem / 2, ch + sl], hem_back: [hw - hem / 2, ch + sl] },
    };
  }

  // Collar stand and collar: halves on the centre-back fold. A mandarin collar is a taller stand alone.
  // No collar: no stand either; the neckline gets a binding (added in build, from the neckline's length).
  // A pullover's stand ends meet at centre front: no placket to run onto, so each half is 3.5 cm shorter.
  const half = m.neck / 2 - (o.closure === "pullover" ? 3.5 : 0);
  const k = o.collar === "mandarin" ? 4 / 3.5 : 1;   // stand height scale
  const st = (x: number, y: number): Pt => [x, y * k];
  if (o.collar !== "none") P.collar_stand = {
    poly: [...quad(st(0, 3.5), st(half * 0.7, 3.6), st(half + 1.5, 2.0)), st(half + 1.5, 0.6),
      ...quad(st(half + 1.5, 0.6), st(half * 0.7, 0.3), st(0, 0)).slice(1)],
    grain: "h", fold: true, notches: [st(half * 0.5, 3.5)],
    keys: { cb_bottom: st(0, 3.5), end_bottom: st(half + 1.5, 2.0), end_top: st(half + 1.5, 0.6), cb_top: st(0, 0), collar_end: st(half + 0.5, 0.45) },
  };
  if (o.collar !== "mandarin" && o.collar !== "none") {
    const [tx, ty] = COLLAR_TIP[o.collar as keyof typeof COLLAR_TIP] ?? COLLAR_TIP["button-down"];
    P.collar = {
      poly: [...quad([0, 4.5], [half * 0.6, 4.6], [half + 0.5, 4.0]), [half + tx, ty], [half + 0.3, -0.2],
        ...quad([half + 0.3, -0.2], [half * 0.6, 0], [0, 0]).slice(1)],
      grain: "h", fold: true, notches: [],
      keys: { cb_bottom: [0, 4.5], end_bottom: [half + 0.5, 4.0] },
    };
  }

  if (cuffed) {
    const cw = cuffW;
    const h = o.cuff === "french" ? 2 * CUFF_H : CUFF_H;   // a French cuff is folded back on itself
    P.cuff = { poly: [[0, 0], [cw, 0], [cw, h], [0, h]], grain: "h", notches: [[cw / 2, 0]], keys: { top_a: [0, 0], top_b: [cw, 0] } };
    if (placket) P.sleeve_placket = { poly: [[0, 0], [5, 0], [5, 14], [2.5, 16], [0, 14]], grain: "v", notches: [], keys: {} };
  }
  if (o.pocket !== "none") {
    P.pocket = { poly: [[0, 0], [12, 0], [12, 12.5], [6, 14], [0, 12.5]], grain: "v", notches: [], keys: {} };
  }
  if (o.pocket === "two-flap") {
    P.pocket_flap = { poly: [[0, 0], [13, 0], [13, 4.5], [6.5, 6], [0, 4.5]], grain: "v", notches: [], keys: {} };
  }
  return P;
}
