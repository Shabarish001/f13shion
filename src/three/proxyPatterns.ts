// Approximate patterns for the 3D only, for every garment B does not draft yet (contract PATTERN_GARMENTS):
// t-shirt, blouse, dress, skirt, trousers, shorts, jacket, coat, hoodie, jumpsuit. Same shape as B's pieces
// (outline in cm, y down, positive shoelace; seams with start, end and dir), so they drape on the very same path
// as the shirt. Never shown in the pattern panel and never sent to the factory pack: as soon as B drafts a garment
// (it joins PATTERN_GARMENTS) B's exact pattern replaces these.
// Missing measurements (waist, hip, rise, inseam) come from standard proportions of the ones we have.
import type { Garment, Measurements, Piece, Seam, Spec } from "../contract";

export interface ProxyPattern { pieces: Piece[]; seams: Seam[] }

type Pt = [number, number];
type M = Omit<Measurements, "size">;

/** A polygon under construction: points with names, so seams can be written by name. */
class Poly {
  pts: Pt[] = [];
  names = new Map<string, number>();
  add(p: Pt, name?: string) { if (name) this.names.set(name, this.pts.length); this.pts.push(p); return this; }
  curve(a: Pt, c: Pt, b: Pt, n: number) {     // quadratic Bézier from a (excluded) to b (excluded)
    for (let i = 1; i < n; i++) {
      const t = i / n, u = 1 - t;
      this.pts.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
    }
    return this;
  }
}

interface Built { piece: Piece; idx: (name: string) => number; flipped: boolean }

function build(id: string, name: string, pattern: string, side: Piece["side"], poly: Poly, grain: Piece["grain"] = "vertical", drape = true): Built {
  let pts = poly.pts.map((p) => [round(p[0]), round(p[1])] as Pt);
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; area += x0 * y1 - x1 * y0; }
  const flipped = area < 0;
  const n = pts.length;
  if (flipped) pts = pts.slice().reverse();
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const piece: Piece = {
    id, name, pattern, side, drape, cutInFabric: 1, grain, seamAllowanceCm: 1,
    bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    areaCm2: Math.abs(area) / 2, outline: pts, notches: [], graphics: [],
  };
  return { piece, flipped, idx: (nm) => { const i = poly.names.get(nm); if (i === undefined) throw new Error(`${id}: no point ${nm}`); return flipped ? n - 1 - i : i; } };
}

const round = (v: number) => Math.round(v * 100) / 100;

/** A seam side from point `a` to point `b`, walking the way that passes the polygon's construction order (`dir` before any flip). */
function side(b: Built, a: string, e: string, dir: 1 | -1) {
  const o = b.piece.outline, n = o.length;
  const start = b.idx(a), end = b.idx(e), d = (b.flipped ? -dir : dir) as 1 | -1;
  let len = 0;
  for (let i = start, g = 0; i !== end && g < n; g++) { const j = (((i + d) % n) + n) % n; len += Math.hypot(o[j][0] - o[i][0], o[j][1] - o[i][1]); i = j; }
  return { piece: b.piece.id, start, end, dir: d, lengthCm: round(len) };
}

let seamN = 0;
const seam = (id: string, order: number, a: ReturnType<typeof side>, b: ReturnType<typeof side>, note?: string): Seam =>
  ({ id: `${id}`, type: "seam", order, a, b, ...(note ? { note } : {}) }) as Seam;

// ---------- measurements ----------

function derived(m: M, spec: Partial<Spec>) {
  const woman = ["blouse", "dress", "skirt"].includes(spec.garment ?? "");
  const waist = m.chest * (woman ? 0.78 : 0.86);
  const hip = m.chest * (woman ? 1.04 : 0.98);
  return { waist, hip, waistDepth: m.backLength * 0.63, rise: 26, inseam: 78 };
}

// ---------- blocks ----------

interface TorsoOpts { ease: number; length: number; neckline: string; frontNeck: number; sleeveless: boolean; waistTo?: number; closure: boolean; ext?: number }

/** A front or back body block, centred on x = 0 (wearer's left +x); `closure` splits it at CF later. */
function torso(m: M, o: TorsoOpts, isFront: boolean, half: "both" | "left" | "right" = "both"): Poly {
  const q = (m.chest + o.ease) / 4;
  const nw = m.neck / 6 + (o.neckline === "scoop" ? 3 : o.neckline === "boat" ? 5 : 1);
  const fnd = isFront ? o.frontNeck : 2.2;
  const sx = m.shoulder / 2 - (o.sleeveless ? 2 : 0), sy = 4.5;
  const ad = m.chest / 4 + (o.sleeveless ? 2.5 : 1.5);
  const L = o.length;
  const qw = o.waistTo ?? q;                       // side seam at the hem (or waist, for a bodice)
  const v = o.neckline === "v-neck";
  const ext = o.ext ?? 0;
  const P = new Poly();
  // right half (x >= 0), clockwise from centre front at the neck, then the left half mirrored
  const rightHalf = (sgn: 1 | -1, pre: string) => {
    const S = (p: Pt): Pt => [sgn * p[0], p[1]];
    const pts: [Pt, string?][] = [];
    if (v) pts.push([S([nw * 0.5, fnd * 0.5])]);
    pts.push([S([nw, 0]), `${pre}Neck`], [S([sx, sy]), `${pre}Shoulder`]);
    return pts;
  };
  if (half === "both") {
    P.add([0, fnd], "cfNeck");
    if (!v) P.curve([0, fnd], [nw * 0.95, fnd * 0.95], [nw, 0], 6);
    for (const [p, nm] of rightHalf(1, "r")) P.add(p, nm);
    P.curve([sx, sy], [sx - 1.8, ad * 0.8], [q, ad], 7);
    P.add([q, ad], "rUnder").add([qw, L - 1], "rHem");
    P.curve([qw, L - 1], [qw * 0.5, L + 1], [0, L + 0.9], 4);
    P.add([0, L + 0.9], "cfHem");
    P.curve([0, L + 0.9], [-qw * 0.5, L + 1], [-qw, L - 1], 4);
    P.add([-qw, L - 1], "lHem").add([-q, ad], "lUnder");
    P.curve([-q, ad], [-sx + 1.8, ad * 0.8], [-sx, sy], 7);
    P.add([-sx, sy], "lShoulder").add([-nw, 0], "lNeck");
    if (v) P.add([-nw * 0.5, fnd * 0.5]);
    else P.curve([-nw, 0], [-nw * 0.95, fnd * 0.95], [0, fnd], 6);
    return P;
  }
  // one front half with a closure extension past centre front (left: +x side, its CF edge at x = -ext)
  const sgn = half === "left" ? 1 : -1;
  const X = (x: number) => sgn * x;
  P.add([X(-ext), fnd], "cfNeck").add([X(0), fnd]);
  if (!v) P.curve([X(0), fnd], [X(nw * 0.95), fnd * 0.95], [X(nw), 0], 6);
  else P.add([X(nw * 0.5), fnd * 0.5]);
  P.add([X(nw), 0], "neck").add([X(sx), sy], "shoulder");
  P.curve([X(sx), sy], [X(sx - 1.8), ad * 0.8], [X(q), ad], 7);
  P.add([X(q), ad], "under").add([X(qw), L - 1], "hem");
  P.curve([X(qw), L - 1], [X(qw * 0.5), L + 1], [X(0), L + 0.9], 5);
  P.add([X(-ext), L + 0.9], "cfHem");
  return P;
}

function sleevePoly(m: M, len: number, capW: number, capH: number, wristW: number): Poly {
  const P = new Poly();
  P.add([0, capH], "underF");                      // underarm, front side (x = 0)
  P.curve([0, capH], [capW * 0.22, 0], [capW / 2, 0], 6);
  P.add([capW / 2, 0], "top");
  P.curve([capW / 2, 0], [capW * 0.78, 0], [capW, capH], 6);
  P.add([capW, capH], "underB");
  P.add([capW / 2 + wristW / 2, len], "hemB").add([capW / 2 - wristW / 2, len], "hemF");
  void m;
  return P;
}

/** A waistband, centre front in the middle (x = 0), sides at ±len/4, centre back at both ends; bottom edge marked. */
function band(len: number, h: number): Poly {
  return new Poly().add([-len / 2, 0], "tl").add([len / 2, 0], "tr").add([len / 2, h], "cbL").add([len / 4, h], "sideL")
    .add([0, h], "cf").add([-len / 4, h], "sideR").add([-len / 2, h], "cbR");
}

function strip(len: number, h: number): Poly {
  return new Poly().add([-len / 2, 0], "tl").add([len / 2, 0], "tr").add([len / 2, h], "br").add([-len / 2, h], "bl");
}

// ---------- garments ----------

const LENGTH: Record<string, number> = { mini: 42, short: 45, "knee": 58, "knee-length": 58, midi: 75, "tea-length": 85, maxi: 100, "floor-length": 105, ankle: 98 };

/** The approximate pattern for a garment B does not draft yet, or null for a shirt (B drafts it). */
export function proxyPattern(spec: Partial<Spec>, m: M): ProxyPattern | null {
  const g: Garment = spec.garment ?? "shirt";
  if (g === "shirt") return null;
  seamN = 0;
  const f = spec.features ?? {};
  const d = derived(m, spec);
  const pieces: Piece[] = [], seams: Seam[] = [];
  const neckline = (f.neckline ?? (g === "t-shirt" || g === "hoodie" ? "crew" : "round")).toLowerCase();
  const frontNeck = neckline === "v-neck" ? m.neck / 6 + 12 : neckline === "scoop" ? m.neck / 6 + 9 : neckline === "crew" ? m.neck / 6 + 1.8 : m.neck / 6 + 3;
  const sleeve = spec.sleeve ?? (g === "dress" ? "none" : g === "t-shirt" ? "short" : "long");
  const sleeveless = sleeve === "none";

  const top = (o: { ease: number; length: number; closure: boolean; waist?: boolean }) => {
    const waistTo = o.waist ? (d.waist + 6) / 4 : undefined;
    const length = o.waist ? d.waistDepth : o.length;
    const T: TorsoOpts = { ease: o.ease, length, neckline, frontNeck, sleeveless, waistTo, closure: o.closure, ext: o.closure ? 2.5 : 0 };
    const fp = o.waist ? "bodice_front" : "front", bp = o.waist ? "bodice_back" : "back";
    const back = build(bp === "back" ? "back" : "bodice_back", "Back", bp, "center", torso(m, T, false));
    pieces.push(back.piece);
    const fronts: { b: Built; pre: string; side: 1 | -1 }[] = [];
    if (o.closure) {
      const fl = build(`${fp}_left`, "Front (left)", fp, "left", torso(m, T, true, "left"));
      const fr = build(`${fp}_right`, "Front (right)", fp, "right", torso(m, T, true, "right"));
      pieces.push(fl.piece, fr.piece);
      fronts.push({ b: fl, pre: "", side: 1 }, { b: fr, pre: "", side: -1 });
      seams.push({ id: "closure", type: "closure", order: 9, a: side(fl, "cfHem", "cfNeck", 1), b: side(fr, "cfHem", "cfNeck", 1),
        note: "Buttoned or zipped: lay left over right with the centre-front lines on top of each other." } as Seam);
    } else {
      const fc = build(fp, "Front", fp, "center", torso(m, T, true));
      pieces.push(fc.piece);
      fronts.push({ b: fc, pre: "r", side: 1 }, { b: fc, pre: "l", side: -1 });
    }
    const bk = (s: 1 | -1, nm: string) => `${s > 0 ? "r" : "l"}${nm}`;
    for (const fr of fronts) {
      const s = fr.side, lr = s > 0 ? "left" : "right";
      // construction order: on a centred piece the left half (x < 0) runs backwards
      const fd = (fr.pre ? s : 1) as 1 | -1, bd = s as 1 | -1;
      const P = (nm: string) => (fr.pre ? `${fr.pre}${nm[0].toUpperCase()}${nm.slice(1)}` : nm);
      // shoulder and side seams, front to back (front: neck → shoulder, under → hem)
      seams.push(seam(`shoulder_${lr}`, 3, side(fr.b, P("neck"), P("shoulder"), fd), side(back, bk(s, "Neck"), bk(s, "Shoulder"), bd)));
      seams.push(seam(`side_${lr}`, 7, side(fr.b, P("under"), P("hem"), fd), side(back, bk(s, "Under"), bk(s, "Hem"), bd)));
      if (!sleeveless) {
        const armF = side(fr.b, P("shoulder"), P("under"), fd), armB = side(back, bk(s, "Shoulder"), bk(s, "Under"), bd);
        const len = sleeve === "short" ? 22 : sleeve === "three-quarter" ? 44 : m.sleeve - 4;
        const capW = (armF.lengthCm + armB.lengthCm) * 0.86, capH = m.chest / 4 * 0.55;
        const wrist = sleeve === "long" ? (g === "coat" ? 34 : g === "jacket" ? 30 : m.wrist + 8) : capW * 0.82;
        const sl = build(`sleeve_${lr}`, `Sleeve (${lr})`, "sleeve", lr as Piece["side"], sleevePoly(m, len, capW, capH, wrist));
        pieces.push(sl.piece);
        // cap: top → front underarm sewn to the front armhole (shoulder → under), top → back underarm to the back
        seams.push(seam(`armhole_front_${lr}`, 6, armF, side(sl, "top", "underF", -1)));
        seams.push(seam(`armhole_back_${lr}`, 6, armB, side(sl, "top", "underB", 1)));
        seams.push(seam(`underarm_${lr}`, 7, side(sl, "underF", "hemF", -1), side(sl, "underB", "hemB", 1)));
      }
    }
    return { back, fronts };
  };

  const neckbandOn = (back: Built, fronts: { b: Built; pre: string; side: 1 | -1 }[], short = 0.9) => {
    // crew neckband, a little shorter than the neckline (stretched in); its middle at centre back, ends at CF
    const fc = fronts[0].b;
    if (!(fronts.length === 2 && fronts[0].b === fronts[1].b)) return;
    const fL = side(fc, "cfNeck", "rNeck", 1), fR = side(fc, "lNeck", "cfNeck", 1);   // x > 0 is the wearer's left
    const bN = side(back, "rNeck", "lNeck", -1);
    const Lb = bN.lengthCm * short, Lf = fL.lengthCm * short, L = Lb + 2 * Lf, h = 2.4;
    const P = new Poly().add([-L / 2, 0], "tl").add([L / 2, 0], "tr").add([L / 2, h], "br").add([Lb / 2, h], "q1").add([-Lb / 2, h], "q2").add([-L / 2, h], "bl");
    const nb = build("neckband", "Neckband", "neckband", "center", P, "horizontal");
    pieces.push(nb.piece);
    const note = "Neckband shorter than the neckline on purpose: stretched in.";
    seams.push(seam("neckband_front_left", 5, side(nb, "br", "q1", 1), fL, note));
    seams.push(seam("neckband_back", 5, side(nb, "q1", "q2", 1), bN, note));
    seams.push(seam("neckband_front_right", 5, side(nb, "q2", "bl", 1), fR, note));
  };

  switch (g) {
    case "t-shirt": case "blouse": case "jacket": case "coat": case "hoodie": {
      const conf = {
        "t-shirt": { ease: 8, length: m.backLength * 0.9, closure: false },
        blouse: { ease: 10, length: m.backLength * 0.86, closure: !/pullover|over/.test((f.closure ?? "buttons").toLowerCase()) },
        jacket: { ease: 16, length: m.backLength + 4, closure: true },
        coat: { ease: 22, length: m.backLength * 1.42, closure: true },
        hoodie: { ease: 18, length: m.backLength * 0.92, closure: /zip/.test((f.closure ?? "").toLowerCase()) },
      }[g];
      const { back, fronts } = top(conf);
      if (g === "t-shirt" || (g === "hoodie" && !conf.closure)) neckbandOn(back, fronts);
      if (g === "hoodie") {
        // the hood, down on the back like a big collar
        const hood = build("hood", "Hood", "hood", "center", new Poly().add([-28, 0], "tl").add([28, 0], "tr").add([30, 30], "br").add([0, 34], "bm").add([-30, 30], "bl"));
        pieces.push(hood.piece);
        // kangaroo pocket on the front
        const fc = fronts[0].b.piece;
        const kp = build("pocket_kangaroo", "Kangaroo pocket", "pocket", "center", new Poly().add([0, 0]).add([30, 0]).add([36, 20]).add([-6, 20]), "vertical", false);
        pieces.push(kp.piece);
        seams.push({ id: "pocket_kangaroo", type: "topstitch", order: 1, a: { piece: kp.piece.id, placeOn: fc.id, at: [-18, conf.length - 26] } } as Seam);
      }
      if ((g === "jacket" || g === "coat") && spec.collar !== "none") {
        const col = build("collar", "Collar", "collar", "center", new Poly().add([-21, 0], "tl").add([21, 0], "tr").add([24, 7], "br").add([-24, 7], "bl"), "horizontal");
        pieces.push(col.piece);
      }
      break;
    }
    case "dress": case "jumpsuit": {
      const { back, fronts } = top({ ease: 8, length: 0, closure: false, waist: true });
      if (g === "dress") {
        const len = LENGTH[(f.length ?? "knee").toLowerCase()] ?? 60;
        skirtPanels(d, len, (f.silhouette ?? "a-line").toLowerCase(), pieces, seams, { back, front: fronts[0].b });
      } else {
        legs(d, m, pieces, seams, 92, { back, front: fronts[0].b });
      }
      break;
    }
    case "skirt": {
      const len = LENGTH[(f.length ?? "knee").toLowerCase()] ?? 58;
      skirtPanels(d, len, (f.silhouette ?? "a-line").toLowerCase(), pieces, seams, null);
      break;
    }
    case "trousers": case "shorts": {
      legs(d, m, pieces, seams, g === "shorts" ? 40 : (LENGTH[(f.length ?? "").toLowerCase()] ?? 92), null);   // to the ankle
      break;
    }
    default:
      return null;
  }
  return { pieces, seams };
}

/** Skirt front and back (each centred, opened), joined at the sides; at the waist either to a bodice or a waistband. */
function skirtPanels(d: ReturnType<typeof derived>, len: number, silhouette: string, pieces: Piece[], seams: Seam[], bodice: { back: Built; front: Built } | null) {
  const wq = (d.waist + 6) / 4, hq = d.hip / 4 + 2;
  const flare = /pencil|sheath|straight|bodycon/.test(silhouette) ? 0.02 : /fit-and-flare|full|circle|ball|flared/.test(silhouette) ? 0.55 : /wrap|a-line|a line/.test(silhouette) ? 0.25 : 0.2;
  const eq = Math.max(hq, hq + (len - 18) * flare);
  const panel = (id: string, name: string, pattern: string) => {
    const P = new Poly().add([-wq, 0], "lTop").add([0, 0.6], "cTop").add([wq, 0], "rTop").add([hq, 18], "rHip").add([eq, len], "rHem");
    P.curve([eq, len], [eq * 0.5, len + 1.5], [0, len + 1.5], 4);
    P.add([0, len + 1.5], "cHem");
    P.curve([0, len + 1.5], [-eq * 0.5, len + 1.5], [-eq, len], 4);
    P.add([-eq, len], "lHem").add([-hq, 18], "lHip");
    return build(id, name, pattern, "center", P);
  };
  const sf = panel("skirt_front", "Skirt front", "skirt_front"), sb = panel("skirt_back", "Skirt back", "skirt_back");
  pieces.push(sf.piece, sb.piece);
  seams.push(seam("skirt_side_left", 7, side(sf, "rTop", "rHem", 1), side(sb, "rTop", "rHem", 1)));
  seams.push(seam("skirt_side_right", 7, side(sf, "lTop", "lHem", -1), side(sb, "lTop", "lHem", -1)));
  if (bodice) {
    seams.push(seam("waist_front", 8, side(bodice.front, "lHem", "rHem", -1), side(sf, "lTop", "rTop", 1)));
    seams.push(seam("waist_back", 8, side(bodice.back, "lHem", "rHem", -1), side(sb, "lTop", "rTop", 1)));
  } else {
    // the waistband holds the skirt at the waist: front half to the skirt front, the back in two halves
    const wb = build("waistband", "Waistband", "waistband", "center", band(4 * wq, 4), "horizontal");
    pieces.push(wb.piece);
    seams.push(seam("waistband_front", 8, side(wb, "sideR", "sideL", -1), side(sf, "lTop", "rTop", 1)));
    seams.push(seam("waistband_back_left", 8, side(wb, "sideL", "cbL", -1), side(sb, "rTop", "cTop", -1)));
    seams.push(seam("waistband_back_right", 8, side(wb, "sideR", "cbR", 1), side(sb, "lTop", "cTop", 1)));
  }
}

/** Trouser legs, front and back per side, with a waistband (or sewn to a bodice for a jumpsuit). */
function legs(d: ReturnType<typeof derived>, m: M, pieces: Piece[], seams: Seam[], len: number, bodice: { back: Built; front: Built } | null) {
  const wq = (d.waist + 4) / 4, hq = d.hip / 4 + 1.5, rise = d.rise;
  const thigh = hq * 0.62, hem = 11;
  const built = new Map<string, Built>();
  for (const s of [1, -1] as const) {
    const lr = s > 0 ? "left" : "right";
    const leg = (isFront: boolean) => {
      const crotch = isFront ? 5 : 9;                // crotch extension (inside leg, x < 0 before mirroring)
      const X = (x: number) => s * x;
      // x: 0 = centre (front or back), + towards the side seam; mirrored for the right leg
      const P = new Poly().add([X(0), 0], "cTop").add([X(wq), 0], "sTop").add([X(hq), 18], "sHip").add([X(hq * 0.92), rise + 8])
        .add([X(hem + 2), len], "sHem").add([X(-hem + 2), len], "iHem").add([X(-crotch), rise], "crotch");
      P.curve([X(-crotch), rise], [X(0), rise], [X(0), rise - 10], 4);
      P.add([X(0), rise - 10], "cSeat");
      void thigh;
      return build(`leg_${isFront ? "front" : "back"}_${lr}`, `${isFront ? "Front" : "Back"} leg (${lr})`, isFront ? "leg_front" : "leg_back", lr as Piece["side"], P);
    };
    const lf = leg(true), lb = leg(false);
    pieces.push(lf.piece, lb.piece);
    built.set(lf.piece.id, lf); built.set(lb.piece.id, lb);
    seams.push(seam(`outseam_${lr}`, 7, side(lf, "sTop", "sHem", 1), side(lb, "sTop", "sHem", 1)));
    seams.push(seam(`inseam_${lr}`, 7, side(lf, "crotch", "iHem", -1), side(lb, "crotch", "iHem", -1)));
  }
  // the crotch seams join the two legs: centre front (left front to right front) and centre back
  for (const part of ["front", "back"]) {
    const L = built.get(`leg_${part}_left`)!, R = built.get(`leg_${part}_right`)!;
    seams.push(seam(`crotch_${part}`, 6, side(L, "cTop", "crotch", -1), side(R, "cTop", "crotch", -1)));
  }
  // the legs hang from the waistband (trousers) or from the bodice (jumpsuit)
  const tops: [string, string, number][] = [];
  if (!bodice) {
    const wb = build("waistband", "Waistband", "waistband", "center", band(4 * wq, 4), "horizontal");
    pieces.push(wb.piece);
    const lf = built.get("leg_front_left")!, rf = built.get("leg_front_right")!, lbk = built.get("leg_back_left")!, rbk = built.get("leg_back_right")!;
    seams.push(seam("waistband_front_left", 8, side(wb, "cf", "sideL", -1), side(lf, "cTop", "sTop", 1)));
    seams.push(seam("waistband_front_right", 8, side(wb, "cf", "sideR", 1), side(rf, "cTop", "sTop", 1)));
    seams.push(seam("waistband_back_left", 8, side(wb, "cbL", "sideL", 1), side(lbk, "cTop", "sTop", 1)));
    seams.push(seam("waistband_back_right", 8, side(wb, "cbR", "sideR", -1), side(rbk, "cTop", "sTop", 1)));
  } else {
    const lf = built.get("leg_front_left")!, rf = built.get("leg_front_right")!, lbk = built.get("leg_back_left")!, rbk = built.get("leg_back_right")!;
    seams.push(seam("waist_front_left", 8, side(bodice.front, "cfHem", "rHem", -1), side(lf, "cTop", "sTop", 1)));
    seams.push(seam("waist_front_right", 8, side(bodice.front, "cfHem", "lHem", 1), side(rf, "cTop", "sTop", 1)));
    void lbk; void rbk; void tops;
  }
  void m;
}
