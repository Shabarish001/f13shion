// Checks for smart reshaping (src/pattern/smart.ts) and edit history. Run: npx tsx src/pattern/smart.check.ts
import { readFileSync } from "node:fs";
import type { Measurements, Spec } from "../contract";
import { applyEdits, edits } from "./edits";
import { generatePattern } from "./engine";
import { seamIssues } from "./engine/seamCheck";
import { cutLine, edgeSa, notchSlit } from "./allowance";
import { area as polyArea, type Pt } from "./engine/geometry";
import { alongOutline, capEase, capEaseText, easeText } from "./measure";
import { densify, smoothSpan } from "./smart";
import { cutDart } from "./shapeOps";
import { dxfAama, readDxf } from "./dxf";
import { pieceMarks } from "./marks";
import { isSide } from "./engine/seamCheck";
import { analyse, applyDeltas, fullMove, moveCorner, moveProblem, moveSpan, bendSpan, seamEnds } from "./smart";

let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failed++; };
const spec = JSON.parse(readFileSync("mocks/spec.json", "utf8")) as Spec;
const meas = JSON.parse(readFileSync("mocks/pieces_M.json", "utf8")).measurements as Measurements;
const s = () => applyEdits(generatePattern(spec, meas), edits());
const piece = (id: string) => s().pieces.find((p) => p.id === id)!;
const shapeOf = (id: string) => analyse(piece(id).outline, seamEnds(id, s().seams));

edits().resetAll();

console.log("handles:");
let total = 0, raw = 0;
for (const p of s().pieces) {
  const sh = shapeOf(p.id);
  total += sh.keys.length + sh.spans.filter((x) => x.len >= 3).length;
  raw += p.outline.length;
  console.log(`     ${p.id}: ${p.outline.length} points -> ${sh.keys.length} corners, ${sh.spans.length} edges`);
  check(sh.keys.length >= 3 && sh.keys.length <= 16, `${p.id} has a handful of corners (${sh.keys.length})`);
  const ends = seamEnds(p.id, s().seams);
  const missing = [...ends].filter((i) => !sh.keys.some((k) => Math.hypot(p.outline[k][0] - p.outline[i][0], p.outline[k][1] - p.outline[i][1]) < 0.7));
  check(missing.length === 0, `${p.id}: every seam end has a corner handle`);
}
console.log(`     ${raw} raw points -> ${total} handles in all`);

console.log("moves:");
// Push the left front's hem down 2 cm: with seams kept matched, the back follows and the side seams still match.
const fl = shapeOf("front_left");
const hem = fl.spans.reduce((best, sp) => (sp.normal[1] > 0.9 && sp.len > (best?.len ?? 0) ? sp : best), null as null | (typeof fl.spans)[number]);
check(!!hem, `found the front hem edge (${hem?.len.toFixed(1)} cm)`);
const sideBefore = (s().seams.find((x) => x.id === "side_left")!.a as { lengthCm: number }).lengthCm;
const mv = fullMove(s().pieces, s().seams, "front_left", moveSpan(fl, hem!.k, [0, 2]), true, true);
check(mv.has("front_left") && mv.has("front_right") && mv.has("back"), `hem move reaches both fronts and the back: ${[...mv.keys()].join(", ")}`);
check(moveProblem(s().pieces, mv) === null, "the hem move is a valid shape");
edits().applyMove(s().pieces, mv);
const sideAfter = (s().seams.find((x) => x.id === "side_left")!.a as { lengthCm: number }).lengthCm;
check(Math.abs(sideAfter - sideBefore - 2) < 0.1, `side seam 2 cm longer: ${sideBefore} -> ${sideAfter} cm`);
check(seamIssues(s().seams).length === 0, `seams still match: ${seamIssues(s().seams).map((x) => x.seamId).join(", ") || "none off"}`);
const back = piece("back"), [bx0, , bx1] = back.bbox;
check(back.outline.every(([x, y]) => back.outline.some(([x2, y2]) => Math.abs(x2 - (bx0 + bx1 - x)) < 0.05 && Math.abs(y2 - y) < 0.05)), "the back stays symmetric");

// The same move with seams not followed leaves the back alone, and the side seams are flagged.
edits().undo();
check(seamIssues(s().seams).length === 0 && Math.abs((s().seams.find((x) => x.id === "side_left")!.a as { lengthCm: number }).lengthCm - sideBefore) < 0.01, "undo puts the hem back");
edits().redo();
check(Math.abs((s().seams.find((x) => x.id === "side_left")!.a as { lengthCm: number }).lengthCm - sideAfter) < 0.01, "redo moves it down again");
edits().undo();
const mv2 = fullMove(s().pieces, s().seams, "front_left", moveSpan(shapeOf("front_left"), hem!.k, [0, 2]), true, false);
check(!mv2.has("back"), "without seam follow the back is untouched");
// Moving a whole symmetric edge of a centre piece (the back hem) moves every point on it 1× (no 2× doubling or V-cleft).
const bhSh = shapeOf("back");
const bh = bhSh.spans.reduce((b, sp) => (sp.normal[1] > (b?.normal[1] ?? -1) ? sp : b), null as null | (typeof bhSh.spans)[number])!;
const mvBack = fullMove(s().pieces, s().seams, "back", moveSpan(bhSh, bh.k, [0, 2]), true, false).get("back")!;
check(bh.idx.every((i) => Math.abs((mvBack.get(i)?.[1] ?? 0) - 2) < 0.01), "centre-piece symmetric hem move shifts every hem point by 2 cm (no doubling)");

// Corners stay put when one corner moves; a straight edge stays straight.
const sh = shapeOf("front_left");
const k = 0, d = moveCorner(sh, k, [1, 1]);
const others = sh.keys.filter((_, j) => j !== k);
check(others.every((i) => !d.has(i)), "moving a corner leaves the other corners where they are");
const after = applyDeltas(piece("front_left").outline, d);
const straight = sh.spans.filter((sp) => sp.straight && (sp.k === k || sp.k === (k - 1 + sh.spans.length) % sh.spans.length));
const isStraight = (idx: number[]) => {
  const a = after[idx[0]], b = after[idx[idx.length - 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return idx.every((i) => Math.abs((b[0] - a[0]) * (a[1] - after[i][1]) - (a[0] - after[i][0]) * (b[1] - a[1])) / L < 0.02);
};
check(straight.every((sp) => isStraight(sp.idx)), `straight edges next to the corner stay straight (${straight.length})`);

// Bending an edge moves its middle and keeps its ends.
const sp = sh.spans.reduce((a, b) => (b.idx.length > a.idx.length ? b : a));
const bd = bendSpan(sh, sp.k, [0, -1.5]);
check(!bd.has(sp.a) && !bd.has(sp.b) && Math.max(...[...bd.values()].map((v) => Math.abs(v[1]))) > 1.4, "a bend moves the middle of the edge, not its ends");

// Guards: dragging a corner across the piece is refused.
const far = fullMove(s().pieces, s().seams, "front_left", moveCorner(sh, 0, [80, 80]), true, true);
const bad = moveProblem(s().pieces, far);
check(!!bad, `a corner dragged across the piece is refused: "${bad?.why}"`);

// Notches ride with the outline.
const sl = shapeOf("sleeve_left");
const n0 = piece("sleeve_left").notches.map((x) => [...x]);
const sp0 = piece("sleeve_left");
const notchSpan = sl.spans.find((x) => x.idx.length >= 5 && sp0.notches.some((nt) => x.idx.slice(2, -2).some((i) => Math.hypot(sp0.outline[i][0] - nt[0], sp0.outline[i][1] - nt[1]) < 1.5)))!;
check(!!notchSpan, "found a curved sleeve edge with a notch on it");
edits().applyMove(s().pieces, fullMove(s().pieces, s().seams, "sleeve_left", bendSpan(sl, notchSpan.k, [0, -1]), true, true));
const n1 = piece("sleeve_left").notches;
check(n1.some((x, i) => x[0] !== n0[i][0] || x[1] !== n0[i][1]), "notches on a curved edge move with it");
edits().resetAll();
check(edits().past.length > 0, "clearing all edits can itself be undone");

console.log("measuring:");
{
  const c = capEase("sleeve_left", s().seams);
  check(!!c && Math.abs(c.total - 1) < 0.06 && Math.abs(c.back - 0.5) < 0.06 && Math.abs(c.front - 0.5) < 0.06, `sleeve: ${c && capEaseText(c)}`);
  check(capEase("front_left", s().seams) === null && capEase("back", s().seams) === null && capEase("collar", s().seams) === null, "only a sleeve has a cap ease");
  const nm = (id: string) => piece(id).name;
  const front = s().seams.find((x) => x.id === "armhole_front_left")!, side = s().seams.find((x) => x.id === "side_left")!;
  check(easeText(front, nm) === "Sleeve (left) +0.5 cm ease", `armhole front: "${easeText(front, nm)}"`);
  check(easeText(side, nm) === "lengths match", `side seam: "${easeText(side, nm)}"`);
  const cuff = piece("cuff_left").outline;   // a 6.5 cm tall rectangle: corner 0 to corner 2 the short way is width + height
  const w = cuff[1][0] - cuff[0][0];
  check(Math.abs(alongOutline(cuff, 0, 2) - (w + 6.5)) < 0.01 && alongOutline(cuff, 0, 1) === w, `ruler along the cuff outline: ${alongOutline(cuff, 0, 2).toFixed(1)} cm`);
}

console.log("adding and deleting points, smooth bends:");
{
  edits().resetAll();
  const seamLens = () => JSON.stringify(s().seams.map((x) => [x.id, (x.a as { lengthCm?: number }).lengthCm, x.b?.lengthCm]));
  const L0 = seamLens(), n0 = piece("back").outline.length;
  // the back hem: the span whose normal points down
  const backHem = () => shapeOf("back").spans.reduce((b, sp) => (sp.normal[1] > (b?.normal[1] ?? -1) ? sp : b), null as null | (ReturnType<typeof shapeOf>["spans"][number]));
  const hem = backHem()!;
  const seg = hem.idx[1];
  edits().insertPoints(s(), [{ pieceId: "back", seg, t: 0.5 }]);
  check(piece("back").outline.length === n0 + 1 && seamLens() === L0 && seamIssues(s().seams).length === 0,
    `a point added on the back hem: ${n0} -> ${piece("back").outline.length} points, every seam keeps its length (seams renumbered)`);
  edits().dragPoint(s().pieces, "back", seg + 1, 0, 1, true);
  check(Math.abs(piece("back").outline[seg + 1][1] - (applyEdits(generatePattern(spec, meas), { ...edits(), points: {} }).pieces.find((p) => p.id === "back")!.outline[seg + 1][1] + 1)) < 0.01,
    "the new point can be dragged like any other");
  edits().undo();
  edits().deletePoints(s(), [{ pieceId: "back", i: seg + 1 }]);
  check(piece("back").outline.length === n0 && seamLens() === L0, "deleting it gives the original outline back");
  edits().undo(); edits().undo();
  check(piece("back").outline.length === n0 && !edits().shape.length, "undo takes both steps back");

  // A straight edge bent without extra points folds at its middle; with points added first it is a smooth curve.
  const maxTurn = (o: number[][], idx: number[]) => Math.max(...idx.slice(1, -1).map((i, j) => {
    const p = o[idx[j]], q = o[i], r = o[idx[j + 2]];
    const a = Math.atan2(q[1] - p[1], q[0] - p[0]), b = Math.atan2(r[1] - q[1], r[0] - q[0]);
    let d = Math.abs(b - a) * 180 / Math.PI; if (d > 180) d = 360 - d; return d;
  }));
  const fl = piece("front_left"), shp = shapeOf("front_left");
  const straight = shp.spans.filter((sp) => sp.straight && sp.len > 30).sort((a, b) => b.len - a.len)[0];
  check(!!straight, `found a long straight edge on the front (${straight?.len.toFixed(1)} cm, ${straight?.idx.length} points)`);
  const at = densify(fl.outline, straight);
  edits().insertPoints(s(), at.map((x) => ({ pieceId: "front_left", ...x })));
  const sh2 = shapeOf("front_left"), sp2 = sh2.spans.find((sp) => sp.straight && Math.abs(sp.len - straight.len) < 0.01)!;
  const bent = applyDeltas(piece("front_left").outline, bendSpan(sh2, sp2.k, [sp2.normal[0] * 3, sp2.normal[1] * 3]));
  check(sp2.idx.length > 20 && maxTurn(bent, sp2.idx) < 6, `bent 3 cm out after ${at.length} points were added: the sharpest turn along it is ${maxTurn(bent, sp2.idx).toFixed(1)}° (a smooth curve)`);
  const lumpy = applyDeltas(piece("front_left").outline, new Map(sp2.idx.slice(1, -1).map((i, j) => [i, [j % 2 ? 0.4 : -0.4, 0] as [number, number]])));
  const sm = smoothSpan(lumpy, sh2, sp2.k);
  check(maxTurn(applyDeltas(lumpy, sm), sp2.idx) < maxTurn(lumpy, sp2.idx) / 3, "Smooth edge irons a zig-zag out");
  edits().resetAll();
}

console.log("darts:");
{
  // a dart cut by hand into a sewn edge: the trouser front's waist, sewn to the waistband
  const tr = generatePattern({ ...spec, garment: "trousers", pocket: "none" }, meas);
  const lf = tr.pieces.find((p) => p.id === "leg_front_left")!;
  const wb = tr.seams.find((x) => [x.a, x.b].some((y) => isSide(y) && y.piece === "leg_front_left" && /^waistband/.test(x.id)))!;
  const mine = [wb.a, wb.b].find((y) => isSide(y) && y.piece === "leg_front_left") as { start: number; end: number; dir: 1 | -1; lengthCm: number };
  const other = (mine === wb.a ? wb.b : wb.a) as { lengthCm: number };
  const seg = mine.dir === 1 ? mine.start : mine.end;   // the waist is one segment here
  const r = cutDart(tr, "leg_front_left", { seg, t: 0.5, len: 9, w: 1.5 });
  check(!!r, "a 1.5 cm dart cut into the trouser front's waist");
  if (r) {
    const d = r.seams.find((x) => x.id === "dart_leg_front_left_1")!;
    const halves = r.seams.filter((x) => x.id === wb.id || x.id === wb.id + "_2");
    const mineLen = halves.reduce((t, x) => t + ([x.a, x.b].find((y) => isSide(y) && y.piece === "leg_front_left") as { lengthCm: number }).lengthCm, 0);
    const otherLen = halves.reduce((t, x) => t + ([x.a, x.b].find((y) => isSide(y) && y.piece !== "leg_front_left") as { lengthCm: number }).lengthCm, 0);
    check(!!d && Math.abs((d.a as { lengthCm: number }).lengthCm - (d.b as { lengthCm: number }).lengthCm) < 0.02,
      `the dart's legs are a seam of equal sides (${(d?.a as { lengthCm: number })?.lengthCm} cm)`);
    check(halves.length === 2 && Math.abs(mineLen - (mine.lengthCm - 1.5)) < 0.05 && Math.abs(otherLen - other.lengthCm) < 0.05,
      `the waistband seam is split round the dart: front ${mine.lengthCm} -> ${mineLen.toFixed(2)} cm in two parts, band ${other.lengthCm} cm split to match`);
    check(r.pieces.find((p) => p.id === "leg_front_left")!.outline.length === lf.outline.length + 3, "the outline gains the two legs and the point");
    check(seamIssues(r.seams).length === 0, `every seam still sews (${seamIssues(r.seams).map((x) => x.seamId).join(", ") || "none off"})`);
  }
  // the engine's own darts
  const on = { loop: false, patch: false, darts: true };
  check(!generatePattern({ ...spec, garment: "skirt", pocket: "none" }, meas).seams.some((x) => /dart/.test(x.id)), "engine darts are off unless asked for (the 3D doesn't drape them yet)");
  const sk = generatePattern({ ...spec, garment: "skirt", pocket: "none" }, { ...meas, chest: 90, waist: 72, hip: 98 }, on);
  check(sk.seams.some((x) => x.id === "back_dart_left") && sk.seams.some((x) => x.id === "front_dart_left") && seamIssues(sk.seams).length === 0,
    "a skirt has back and front waist darts, every seam matching");
  const dr = generatePattern({ ...spec, garment: "dress", pocket: "none", collar: "none" }, { ...meas, chest: 90, waist: 72, hip: 98 }, on);
  check(dr.seams.some((x) => x.id === "bust_dart_left") && seamIssues(dr.seams).length === 0, "a dress has bust darts, the side seams sewn round them");
  const trD = generatePattern({ ...spec, garment: "trousers", pocket: "none" }, meas, on);
  check(trD.seams.some((x) => x.id === "back_dart_left") && seamIssues(trD.seams).length === 0, "trousers have back waist darts");
}

console.log("trouser fly and pockets, wrap ties:");
{
  const tr = generatePattern({ ...spec, garment: "trousers", pocket: "none", features: { rise: "high", leg: "wide", pocket_style: "side-seam" } }, meas);
  const ids = tr.pieces.map((p) => p.id);
  const zip = tr.seams.find((x) => x.id === "fly_zip");
  check(ids.includes("fly_facing") && ids.includes("fly_shield") && zip?.type === "closure" && /^Zipped/.test(zip.note ?? ""),
    `trousers: fly facing and shield, and a closure "${zip?.note?.slice(0, 40)}…" (the pack's BOM reads "Zipped")`);
  check(["fly_facing", "fly_shield"].every((id) => tr.pieces.find((p) => p.id === id)!.drape === false) && seamIssues(tr.seams).length === 0,
    "the fly pieces are pattern-only (the 3D leaves them out) and every seam matches");
  check(ids.filter((id) => /^pocket_bag_/.test(id)).length === 2 && ids.filter((id) => /^pocket_facing_/.test(id)).length === 2
    && tr.pieces.find((p) => p.id === "pocket_bag_left")!.cutInFabric === 4,
    "side-seam pockets (pocket_style: side-seam): a bag pair and a facing each side, 4 bags cut");
  check(tr.pieces.find((p) => p.id === "leg_front_left")!.notches.length >= 2, "the pocket opening is notched on the side seam");
  const plain = generatePattern({ ...spec, garment: "trousers", pocket: "none", features: {} }, meas);
  check(!plain.pieces.some((p) => /^pocket_bag/.test(p.id)) && plain.pieces.some((p) => p.id === "fly_facing"), "no pockets asked for: none, but still a fly");
  const dr = generatePattern({ ...spec, garment: "dress", collar: "none", pocket: "none", features: { silhouette: "wrap", neckline: "v-neck", length: "midi" } }, meas);
  const ties = dr.pieces.filter((p) => p.pattern === "tie");
  check(ties.length === 2 && ties.every((p) => !p.drape && p.bbox[2] - p.bbox[0] <= 135) && dr.seams.some((x) => x.id === "tie_long" && /side seam/.test(x.note ?? "")),
    `a wrap dress has its two ties (${ties.map((p) => p.bbox[2] - p.bbox[0]).join(" and ")} cm)`);
}

console.log("DXF (AAMA):");
{
  const pat = s();
  const txt = dxfAama([{ size: "M", ...pat, marks: pieceMarks(pat.pieces, pat.seams, spec.collar) }], { style: "Oxford shirt" });
  const d = readDxf(txt);
  check(d.units === 4 && d.blocks.size === pat.pieces.length && d.inserts.length === pat.pieces.length, `one block per piece (${d.blocks.size}), all inserted, units mm`);
  const fl = pat.pieces.find((p) => p.id === "front_left")!, blk = d.blocks.get("front_left_M")!;
  const sew = blk.find((e) => e.type === "POLYLINE" && e.layer === "14")!, cut = blk.find((e) => e.type === "POLYLINE" && e.layer === "1")!;
  const perim = (pts: [number, number][]) => pts.reduce((t, q, i) => t + Math.hypot(pts[(i + 1) % pts.length][0] - q[0], pts[(i + 1) % pts.length][1] - q[1]), 0);   // simplified curves keep the length
  const w = (pts: [number, number][]) => Math.max(...pts.map((q) => q[0])) - Math.min(...pts.map((q) => q[0]));
  check(!!sew && sew.closed === true && sew.points.length >= 4 && sew.points.length <= fl.outline.length && Math.abs(perim(sew.points) - perim(fl.outline.map(([x, y]) => [x * 10, y * 10] as [number, number]))) < 0.5 && Math.abs(w(sew.points) - (fl.bbox[2] - fl.bbox[0]) * 10) < 0.2,
    `sew line on layer 14: closed, ${sew?.points.length} points (simplified, same perimeter), ${w(sew?.points ?? []).toFixed(1)} mm wide (piece ${((fl.bbox[2] - fl.bbox[0]) * 10).toFixed(1)} mm)`);
  // on the cuff (a rectangle: no mitred corner reaching further out) the cut line is exactly 10 mm outside the sew line
  const cb = d.blocks.get("cuff_left_M")!, cs = cb.find((e) => e.type === "POLYLINE" && e.layer === "14")!, cc = cb.find((e) => e.type === "POLYLINE" && e.layer === "1")!;
  check(!!cut && cut.closed === true && Math.abs(w(cc.points) - w(cs.points) - 20) < 0.5, `cut line on layer 1, closed: 10 mm outside the sew line each side (cuff ${w(cs.points).toFixed(0)} -> ${w(cc.points).toFixed(0)} mm)`);
  // The allowance is measured along each edge, not on the box: from the middle of every sew-line edge to the cut line,
  // against that edge's own allowance (edgeSa: 1 cm, a hem deeper). A mitred corner reaches further out than the
  // allowance, so the box of a shaped piece is wider than sew + 2 allowances (oxford front: 325.0 -> 345.7 mm), and
  // that is right.
  {
    const segDist = (q: Pt, a: Pt, b: Pt) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L)); return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy); };
    let edges = 0, worst = 0;
    for (const id of ["front_left", "back", "sleeve_left", "collar", "cuff_left"]) {
      const piece = pat.pieces.find((p) => p.id === id)!, b = d.blocks.get(`${id}_M`)!;
      const sp = b.find((e) => e.type === "POLYLINE" && e.layer === "14")!.points, cp = b.find((e) => e.type === "POLYLINE" && e.layer === "1")!.points;
      const want = edgeSa(piece);
      for (let i = 0; i < sp.length; i++) {
        const a = sp[i], c = sp[(i + 1) % sp.length];
        if (Math.hypot(c[0] - a[0], c[1] - a[1]) < 3) continue;   // a curve's tiny steps: their corners mitre
        const mid: Pt = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        const got = Math.min(...cp.map((q, k) => segDist(mid, q, cp[(k + 1) % cp.length])));
        worst = Math.max(worst, Math.abs(got - want[i] * 10));
        edges++;
      }
    }
    check(edges > 100 && worst < 0.5, `seam allowance along every edge (front, back, sleeve, collar, cuff: ${edges} edges): within ${worst.toFixed(2)} mm of each edge's own allowance`);
  }
  const rows = txt.split(/\r?\n/);
  const declared = (kind: string, name: string) => rows.some((r, k) => r === kind && rows[k - 1]?.trim() === "0" && rows[k + 1]?.trim() === "2" && rows[k + 2] === name);
  check(["1", "4", "7", "8", "13", "14"].every((l) => declared("LAYER", l)) && declared("STYLE", "STANDARD"),
    "layers 1, 4, 7, 8, 13, 14 and the text style declared in TABLES (strict importers)");
  check(blk.filter((e) => e.layer === "4" && e.type === "LINE").length === fl.notches.length && blk.filter((e) => e.layer === "7").length === 1,
    `notches on layer 4 (${fl.notches.length}), grain on layer 7`);
  check(blk.some((e) => e.type === "TEXT" && e.text === "Piece Name: Front (left)") && blk.some((e) => e.text === "Size: M") && blk.some((e) => e.text === "Quantity: 1"),
    "text: piece name, size, quantity");
  check(blk.some((e) => e.layer === "8" && e.type === "POLYLINE") || !pat.seams.some((x) => "placeOn" in x.a && x.a.placeOn === "front_left"), "the pocket's place on layer 8");
  const tr = generatePattern({ ...spec, garment: "trousers", pocket: "none" }, meas, { loop: false, patch: false, darts: true });
  const dt = readDxf(dxfAama([{ size: "M", ...tr }, { size: "L", ...generatePattern({ ...spec, garment: "trousers", pocket: "none" }, meas, { loop: false, patch: false, darts: true }) }]));
  const back = dt.blocks.get("leg_back_left_M")!;
  check(back.some((e) => e.type === "POINT" && e.layer === "13") && back.some((e) => e.layer === "8" && e.type === "LINE"), "a dart: centre line on layer 8, drill hole on layer 13");
  check(dt.blocks.has("leg_back_left_L") && dt.blocks.size === tr.pieces.length * 2, "two sizes in one file: a block per piece per size");
  // Graded file: every size of a piece has the same points (cut line, sew line, turn points), so CLO / Gerber can pair
  // point k across sizes. Simplifying each size on its own gave e.g. back cut 51 / 57 / 61 / 63 / 61 points XS-XL.
  {
    const grades = JSON.parse(readFileSync("mocks/grading.json", "utf8")).sizes as Record<string, Measurements>;
    const sizes = Object.keys(grades);
    const dg = readDxf(dxfAama(sizes.map((size) => ({ size, ...generatePattern(spec, { ...grades[size], size } as Measurements) }))));
    const counts = (b: ReturnType<typeof readDxf>["blocks"] extends Map<string, infer E> ? E : never) =>
      [b.find((e) => e.type === "POLYLINE" && e.layer === "1")!.points.length, b.find((e) => e.type === "POLYLINE" && e.layer === "14")!.points.length, b.filter((e) => e.layer === "2").length].join("/");
    const ids = [...dg.blocks.keys()].filter((k) => k.endsWith(`_${sizes[0]}`)).map((k) => k.slice(0, -sizes[0].length - 1));
    const off = ids.filter((id) => new Set(sizes.map((z) => counts(dg.blocks.get(`${id}_${z}`)!))).size > 1);
    check(ids.length > 10 && off.length === 0, `graded ${sizes.join("-")}: same cut/sew/turn points in every size (${ids.length} pieces${off.length ? `; differ: ${off.join(", ")}` : ""})`);
  }
}

console.log("seam allowance, notches:");
{
  const cuff = piece("cuff_left");   // a rectangle w x 6.5
  const w = cuff.bbox[2] - cuff.bbox[0], h = cuff.bbox[3] - cuff.bbox[1];
  const cut = cutLine(cuff);
  check(Math.abs(polyArea(cut) - (w + 2) * (h + 2)) < 0.05, `cuff cut line = the sewing line + 1 cm all round (${polyArea(cut).toFixed(1)} cm²)`);
  const hemmed = { ...cuff, edgeSaCm: cuff.outline.map((_, i) => (i === 2 ? 3 : 1)) };   // segment 2: the bottom edge
  check(Math.abs(polyArea(cutLine(hemmed)) - (w + 2) * (h + 4)) < 0.05, "a 3 cm hem on one edge: the cut line is 2 cm deeper there, mitred at the corners");
  const sl = piece("sleeve_left");
  const [[ax, ay], [bx, by]] = notchSlit(sl, sl.notches[0]);
  const depth = Math.hypot(bx - ax, by - ay), fromSew = Math.hypot(ax - sl.notches[0][0], ay - sl.notches[0][1]);
  check(Math.abs(depth - 0.6) < 0.01 && Math.abs(fromSew - 1) < 0.01 && ay < sl.notches[0][1], `notch = a 0.6 cm slit in from the cut line (${depth.toFixed(2)} cm, starts ${fromSew.toFixed(2)} cm out)`);
  const skirt = generatePattern({ ...spec, garment: "skirt" }, meas).pieces.find((p) => p.pattern === "skirt_front")!;
  const sa = edgeSa(skirt);
  check(sa.some((v) => v === 3) && sa.filter((v) => v === 3).length < sa.length / 2, `a skirt gets a 3 cm hem on its free bottom edge (${sa.filter((v) => v === 3).length} of ${sa.length} segments)`);
  check(!piece("front_left").edgeSaCm, "a shirt keeps its narrow 1 cm hem (no per-edge allowance)");
}

console.log(failed ? `${failed} failed` : "all smart checks pass");
process.exit(failed ? 1 : 0);
