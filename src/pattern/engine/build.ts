// Turns the drafted half pieces into the contract's pieces and seams: opens fold pieces, makes left and right
// copies, and finds every seam with its sewing order. TypeScript port of Builder and build() in
// patterns/export_mocks.py, extended for the spec variants and the extra pieces (loop, elbow patch).
import type { Piece, Seam, SeamSide } from "../../contract";
import type { Draft, HalfPiece } from "./draft";
import { SEAM_CM } from "./draft";
import { area, bbox, dist, mirror, nearest, norm, polyLength, r1, r2, unfold, walk, type Poly, type Pt } from "./geometry";

export const NAME_EN: Record<string, string> = {
  yoke: "Yoke", back: "Back", front: "Front", sleeve: "Sleeve", collar_stand: "Collar stand", collar: "Collar",
  cuff: "Cuff", pocket: "Pocket", pocket_flap: "Pocket flap", sleeve_placket: "Sleeve placket",
  loop: "Hanger loop", patch: "Elbow patch", neck_binding: "Neck binding", armhole_binding: "Armhole binding",
  // other garments (src/pattern/engine/garments.ts)
  bodice_front: "Bodice front", bodice_back: "Bodice back", skirt_front: "Skirt front", skirt_back: "Skirt back",
  waistband: "Waistband", neckband: "Neckband", hem_band: "Hem band", hood: "Hood", facing: "Front facing", leg_front: "Front leg",
  leg_back: "Back leg", fly_facing: "Fly facing", fly_shield: "Fly shield", pocket_bag: "Pocket bag", pocket_facing: "Pocket facing",
  under_collar: "Under collar", lining_front: "Front lining", lining_back: "Back lining", lining_sleeve: "Sleeve lining",
  tie: "Tie", bodice_front_lining: "Bodice front lining", bodice_back_lining: "Bodice back lining",
};
const FOLD_X: Record<string, number> = { yoke: 0, back: -3, collar_stand: 0, collar: 0 };

/** Pieces cut from fabric per pattern, counted over all its pieces (front_left and front_right share 2). */
export function cutCount(pattern: string, pocketStyle: string, pullover = false): number {
  const cut: Record<string, number> = {
    yoke: 2, back: 1, front: pullover ? 1 : 2, sleeve: 2, collar_stand: 2, collar: 2, cuff: 4,
    pocket: pocketStyle === "two-flap" ? 2 : 1, pocket_flap: 4, sleeve_placket: 2, loop: 1, patch: 2,
    neck_binding: 1, armhole_binding: 2,
  };
  return cut[pattern] ?? 1;
}

/** Extra pieces that live outside the spec: added with add_piece("loop" | "patch"). */
/** Pieces and options outside the spec: a hanger loop, elbow patches, and darts on the women's block and the
 *  skirt / trouser backs (`darts`, off unless asked for: the 3D doesn't drape darted pieces yet). */
export interface Extras { loop: boolean; patch: boolean; darts?: boolean }

interface Work {
  id: string; name: string; pattern: string; side: Piece["side"]; drape: boolean;
  outline: Poly; keys: Record<string, Pt>; src: HalfPiece; notches: Pt[];
}

type Side = [SeamSide, number[]];
type KeyOrPt = string | Pt;

export class Builder {
  pieces = new Map<string, Work>();
  seams: Seam[] = [];
  constructor(public P: Draft) {}

  add(id: string, pattern: string, side: Piece["side"], src: HalfPiece, opts: { drape?: boolean; mirrorAx?: number; foldX?: number } = {}) {
    const fx = opts.foldX ?? FOLD_X[pattern];
    const ax = opts.mirrorAx;
    const tf = (p: Pt): Pt => (ax === undefined ? p : [2 * ax - p[0], p[1]]);
    let full = fx !== undefined ? unfold(src.poly, fx) : src.poly;
    if (ax !== undefined) full = mirror(full, ax);
    full = norm(full);
    const keys: Record<string, Pt> = {};
    for (const [name, pt] of Object.entries(src.keys)) {
      keys[name] = tf(pt);
      if (fx !== undefined) keys[name + "_r"] = tf([2 * fx - pt[0], pt[1]]);   // the other half of a fold piece
    }
    this.pieces.set(id, {
      id, name: (NAME_EN[pattern] ?? pattern) + (side !== "center" ? ` (${side})` : ""), pattern, side, drape: opts.drape ?? true,
      outline: full, keys, src, notches: src.notches.map(tf),
    });
  }

  side(pid: string, a: KeyOrPt, b: KeyOrPt, via?: string): Side {
    const pc = this.pieces.get(pid)!;
    const poly = pc.outline, n = poly.length;
    const at = (k: KeyOrPt) => nearest(poly, typeof k === "string" ? pc.keys[k] : k);
    const i = at(a), j = at(b);
    const f = walk(n, i, j, 1), r = walk(n, i, j, -1);
    let idx: number[], d: 1 | -1;
    if (via !== undefined) {
      const v = at(via);
      [idx, d] = f.includes(v) ? [f, 1] : [r, -1];
    } else {
      [idx, d] = polyLength(poly, f) <= polyLength(poly, r) ? [f, 1] : [r, -1];
    }
    return [{ piece: pid, start: i, end: j, dir: d, lengthCm: r2(polyLength(poly, idx)) }, idx];
  }

  seam(id: string, type: Seam["type"], order: number, a: Side, b: Side, note?: string) {
    const s: Seam = { id, type, order, a: a[0], b: b[0] };
    if (note) s.note = note;
    this.seams.push(s);
  }

  place(id: string, piece: string, placeOn: string, at: Pt, order: number, note: string) {
    this.seams.push({ id, type: "topstitch", order, a: { piece, placeOn, at: [r2(at[0]), r2(at[1])] }, note });
  }
}

/** A 3.2 cm bias strip of the given length, for binding a neckline or armhole (folds to a 0.8 cm finish). */
const strip = (lengthCm: number): HalfPiece => ({ poly: [[0, 0], [lengthCm, 0], [lengthCm, 3.2], [0, 3.2]], grain: "h", notches: [], keys: {} });

export function build(P: Draft, extras: Extras = { loop: false, patch: false }): { pieces: Piece[]; seams: Seam[] } {
  const B = new Builder(P);
  B.add("yoke", "yoke", "center", P.yoke);
  B.add("back", "back", "center", P.back);
  // Pullover: one front, opened on the centre-front fold (its "_r" keys are the right half). Otherwise two fronts.
  const pullover = !!P.front.fold;
  if (pullover) B.add("front", "front", "center", P.front, { foldX: 0 });
  else {
    B.add("front_left", "front", "left", P.front);
    B.add("front_right", "front", "right", P.front, { mirrorAx: 0 });
  }
  const FL = pullover ? "front" : "front_left", FR = pullover ? "front" : "front_right";
  if (P.sleeve) {
    const hw = P.sleeve.keys.front_under[0] / 2;   // the sleeve's centre line (the cap is asymmetric)
    B.add("sleeve_left", "sleeve", "left", P.sleeve);
    B.add("sleeve_right", "sleeve", "right", P.sleeve, { mirrorAx: hw });
  }
  if (P.cuff) {
    const cw = P.cuff.keys.top_b[0];
    B.add("cuff_left", "cuff", "left", P.cuff);
    B.add("cuff_right", "cuff", "right", P.cuff, { mirrorAx: cw / 2 });
  }
  if (P.collar_stand) B.add("collar_stand", "collar_stand", "center", P.collar_stand);
  if (P.collar) B.add("collar", "collar", "center", P.collar);
  const twoPockets = !!P.pocket_flap;
  if (P.pocket && !twoPockets) B.add("pocket", "pocket", "left", P.pocket, { drape: false });
  if (P.sleeve_placket) {
    B.add("sleeve_placket_left", "sleeve_placket", "left", P.sleeve_placket, { drape: false });
    B.add("sleeve_placket_right", "sleeve_placket", "right", P.sleeve_placket, { drape: false, mirrorAx: 2.5 });
  }
  if (P.pocket && twoPockets) {
    B.add("pocket_left", "pocket", "left", P.pocket, { drape: false });
    B.add("pocket_right", "pocket", "right", P.pocket, { drape: false, mirrorAx: 6 });
    B.add("pocket_flap_left", "pocket_flap", "left", P.pocket_flap!, { drape: false });
    B.add("pocket_flap_right", "pocket_flap", "right", P.pocket_flap!, { drape: false, mirrorAx: 6.5 });
  }
  if (extras.loop) {
    B.add("loop", "loop", "center", { poly: [[0, 0], [1.5, 0], [1.5, 8], [0, 8]], grain: "v", notches: [], keys: {} }, { drape: false });
  }
  const patches = extras.patch && !!P.sleeve && P.sleeve.keys.hem_back[1] - P.sleeve.keys.back_under[1] > 30;   // long sleeves only
  if (patches) {
    const oval = Array.from({ length: 24 }, (_, i): Pt => [5 + 5 * Math.cos((i / 24) * 2 * Math.PI), 7 + 7 * Math.sin((i / 24) * 2 * Math.PI)]);
    const src: HalfPiece = { poly: oval, grain: "v", notches: [], keys: {} };
    B.add("patch_left", "patch", "left", src, { drape: false });
    B.add("patch_right", "patch", "right", src, { drape: false, mirrorAx: 5 });
  }

  const S = B.side.bind(B);
  let armholeLen = 0;   // set when sleeveless: the binding strips are cut to the armhole's length
  // 1 pockets, topstitched onto the fronts at their top-left corner.
  const pk = B.pieces.get(FL)!.keys.pocket;
  if (B.pieces.has("pocket")) {
    B.place("pocket", "pocket", FL, pk, 1, "Pocket is topstitched on all sides except the top, at this point (its top-left corner) on the front.");
  }
  if (twoPockets) {
    B.place("pocket_left", "pocket_left", FL, pk, 1, "Pocket is topstitched on all sides except the top, at this point (its top-left corner) on the front.");
    B.place("pocket_right", "pocket_right", FR, [-(pk[0] + 12), pk[1]], 1, "Pocket is topstitched on all sides except the top, at this point (its top-left corner) on the front.");
    B.place("pocket_flap_left", "pocket_flap_left", FL, [pk[0] - 0.5, pk[1] - 1], 1, "Flap is sewn along its top edge only, 1 cm above the pocket.");
    B.place("pocket_flap_right", "pocket_flap_right", FR, [-(pk[0] + 12.5), pk[1] - 1], 1, "Flap is sewn along its top edge only, 1 cm above the pocket.");
  }
  if (extras.loop) B.place("loop", "loop", "yoke", [-0.75, 4], 2, "Fold the loop in half and sew both ends into the yoke-to-back seam at centre back.");
  if (patches) {
    const sk = B.pieces.get("sleeve_left")!.keys;
    const elbowY = sk.back_under[1] + (sk.hem_back[1] - sk.back_under[1]) * 0.55;
    B.place("patch_left", "patch_left", "sleeve_left", [sk.top[0] * 0.55 - 5, elbowY - 7], 1, "Topstitch all round, centred on the elbow.");
    B.place("patch_right", "patch_right", "sleeve_right", [sk.front_under[0] - sk.top[0] * 0.55 - 5, elbowY - 7], 1, "Topstitch all round, centred on the elbow.");
  }

  // 2 yoke to back, full width; the back carries a 3 cm box pleat.
  B.seam("yoke_back", "seam", 2, S("yoke", "arm_low_r", "arm_low", "cb_low"), S("back", "arm_top_r", "arm_top", "cb_top"),
    "Back is 6 cm longer here: a 3 cm box pleat at centre back.");
  for (const [side, fr, sl, cf] of [["left", FL, "sleeve_left", "cuff_left"], ["right", FR, "sleeve_right", "cuff_right"]] as const) {
    const r = side === "left" ? "" : "_r";
    const fk = pullover ? r : "";   // the single pullover front carries both halves' keys
    // 3 shoulders
    B.seam(`shoulder_${side}`, "seam", 3, S("yoke", "hnp" + r, "sp" + r), S(fr, "hnp" + fk, "sp" + fk));
    if (!B.pieces.has(sl)) {
      // sleeveless: the armhole is finished with a bias binding cut to its length; only the side seam joins here
      B.seam(`side_${side}`, "seam", 7, S(fr, "underarm" + fk, "side_low" + fk), S("back", "underarm" + r, "side_low" + r));
      const arm = S("yoke", "sp" + r, "arm_low" + r)[0].lengthCm + S("back", "arm_top" + r, "underarm" + r)[0].lengthCm + S(fr, "sp" + fk, "underarm" + fk)[0].lengthCm;
      armholeLen = Math.max(armholeLen, arm);
      continue;
    }
    // 6 armhole: sleeve cap to yoke + back (back half) and to front (front half)
    const [, capIdx] = S(sl, "top", "back_under");
    const yokeArmLen = S("yoke", "sp" + r, "arm_low" + r)[0].lengthCm;
    const poly = B.pieces.get(sl)!.outline;
    // Split the cap where its length from the top best matches the yoke's armhole (Python takes the first point
    // past it; on the big oversized caps that point can be 2 cm off).
    let acc = 0, split = capIdx[capIdx.length - 1], bestErr = Infinity;
    for (let t = 1; t < capIdx.length; t++) {
      acc += dist(poly[capIdx[t - 1]], poly[capIdx[t]]);
      const err = Math.abs(acc - yokeArmLen);
      if (err < bestErr) { bestErr = err; split = capIdx[t]; }
      if (acc >= yokeArmLen) break;
    }
    B.pieces.get(sl)!.keys.cap_split = poly[split];
    B.seam(`armhole_yoke_${side}`, "seam", 6, S("yoke", "sp" + r, "arm_low" + r), S(sl, "top", "cap_split"));
    B.seam(`armhole_back_${side}`, "seam", 6, S("back", "arm_top" + r, "underarm" + r), S(sl, "cap_split", "back_under"));
    B.seam(`armhole_front_${side}`, "seam", 6, S(fr, "sp" + fk, "underarm" + fk), S(sl, "top", "front_under"),
      "Sleeve cap is about 1 cm longer than the armhole (0.5 cm back, 0.5 cm front): ease it in.");
    // 7 side and underarm seams
    B.seam(`side_${side}`, "seam", 7, S(fr, "underarm" + fk, "side_low" + fk), S("back", "underarm" + r, "side_low" + r));
    B.seam(`underarm_${side}`, "seam", 7, S(sl, "back_under", "hem_back"), S(sl, "front_under", "hem_front"));
    // 8 cuffs (the sleeve carries two 2.5 cm pleats)
    if (B.pieces.has(cf)) {
      B.seam(`cuff_${side}`, "seam", 8, S(sl, "hem_back", "hem_front"), S(cf, "top_a", "top_b"),
        B.pieces.has(`sleeve_placket_${side}`) ? "Sleeve hem is wider than the cuff: two 2.5 cm pleats near the placket."
          : "Band cuff: sew it to the sleeve hem edge to edge, then close the underarm and cuff in one seam.");
    }
  }
  // 4 collar to collar stand
  if (B.pieces.has("collar")) {
    B.seam("collar_to_stand", "seam", 4, S("collar", "end_bottom_r", "end_bottom", "cb_bottom"),
      S("collar_stand", "collar_end_r", "collar_end", "cb_top"));
  }
  // 5 collar stand to neckline, split by length into right front + yoke + left front
  const parts = pullover
    ? [S("front", "cf_neck", "hnp_r"), S("yoke", "hnp_r", "hnp", "cb_neck"), S("front", "hnp", "cf_neck")]
    : [S("front_right", "placket_neck", "hnp"), S("yoke", "hnp_r", "hnp", "cb_neck"), S("front_left", "hnp", "placket_neck")];
  const total = parts.reduce((s, p) => s + p[0].lengthCm, 0);
  if (B.pieces.has("collar_stand")) {
    const [standSide, standIdx] = S("collar_stand", "end_bottom_r", "end_bottom", "cb_bottom");
    const spoly = B.pieces.get("collar_stand")!.outline;
    const cum = [0];
    for (let t = 1; t < standIdx.length; t++) cum.push(cum[t - 1] + dist(spoly[standIdx[t - 1]], spoly[standIdx[t]]));
    const cuts: number[] = [];
    let acc = 0;
    for (const p of parts.slice(0, -1)) {
      acc += (p[0].lengthCm / total) * cum[cum.length - 1];
      let best = 0;
      for (let t = 1; t < cum.length; t++) if (Math.abs(cum[t] - acc) < Math.abs(cum[best] - acc)) best = t;
      cuts.push(standIdx[best]);
    }
    const bounds = [standIdx[0], ...cuts, standIdx[standIdx.length - 1]];
    (["neck_front_right", "neck_back", "neck_front_left"] as const).forEach((id, n) => {
      const sa = bounds[n], sb = bounds[n + 1];
      const a: SeamSide = { piece: "collar_stand", start: sa, end: sb, dir: standSide.dir,
        lengthCm: r2(polyLength(spoly, walk(spoly.length, sa, sb, standSide.dir))) };
      B.seams.push({ id, type: "seam", order: 5, a, b: parts[n][0] });
    });
  } else {
    // no collar: a bias strip binds the whole neckline, front edge to front edge, plus 2 cm to turn the ends in
    B.add("neck_binding", "neck_binding", "center", strip(total + 2), { drape: false });
  }
  if (armholeLen > 0) {
    B.add("armhole_binding_left", "armhole_binding", "left", strip(armholeLen + 2), { drape: false });
    B.add("armhole_binding_right", "armhole_binding", "right", strip(armholeLen + 2), { drape: false });
  }
  // 9 closure: left placket over right, buttoned (or zipped), not sewn. A pullover has none.
  if (!pullover) {
    B.seam("closure", "closure", 9, S("front_left", "placket_neck", "placket_hem"), S("front_right", "placket_neck", "placket_hem"),
      P.front.keys.zip_top
        ? "Zipped, not sewn: set the zip between the fronts, the centre-front lines (3.5 cm in from these edges) meeting at the teeth."
        : "Buttoned, not sewn: lay left over right with the centre-front lines (3.5 cm in from these edges) on top of each other.");
  }

  const pocketStyle = twoPockets ? "two-flap" : "chest";
  return { pieces: toPieces(B, (pattern) => cutCount(pattern, pocketStyle, pullover)), seams: B.seams };
}

/** The builder's pieces in contract form, rounded to 0.01 cm. */
export function toPieces(B: Builder, cutOf: (pattern: string) => number): Piece[] {
  return [...B.pieces.values()].map((pc) => {
    const [x0, y0, x1, y1] = bbox(pc.outline);
    return {
      id: pc.id, name: pc.name, pattern: pc.pattern, side: pc.side, drape: pc.drape,
      cutInFabric: cutOf(pc.pattern), grain: pc.src.grain === "v" ? "vertical" : "horizontal",
      seamAllowanceCm: SEAM_CM, bbox: [r2(x0), r2(y0), r2(x1), r2(y1)], areaCm2: r1(area(pc.outline)),
      outline: pc.outline.map(([x, y]): [number, number] => [r2(x), r2(y)]),
      notches: pc.notches.map(([x, y]): [number, number] => [r2(x), r2(y)]),
      graphics: [],
    };
  });
}
