// The region tool's pure parts, offline: npx tsx src/region/check.ts
//   1. sketch <-> piece cm round trip (graphicFrame) on the mock shirt, front and back
//   2. a box over the left chest maps to front_left at its centre, in cm; a box on the back to the back piece
//   3. fit keeps a graphic inside its piece and off the placket; shrinks a 60 cm logo to what fits
//   4. the sentence parser (intent.check.ts cases)
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import type { Piece } from "../contract.ts";
import { graphicFrame } from "../sketch/graphics.ts";
import { indexParts } from "../sketch/indexParts.ts";
import { fit, fitsAt, targetFor } from "./place.ts";
import { parseSpot, parseZone, resolveSpot, zonesFor } from "./spot.ts";
import { placementPlan } from "./plan.ts";
import { zoneRect } from "../pattern/look.ts";

let failed = 0;
const ok = (c: boolean, what: string) => { console.log(`${c ? "ok  " : "FAIL"} ${what}`); if (!c) failed++; };

const svg = readFileSync("mocks/sketch.svg", "utf8");
const parts = indexParts(svg, "shirt");
const pieces = JSON.parse(readFileSync("mocks/pieces_M.json", "utf8")).pieces as Piece[];
const P = (id: string) => pieces.find((p) => p.id === id)!;

for (const [id, view] of [["front_left", "front"], ["front_right", "front"], ["back", "back"], ["sleeve_left", "front"]] as const) {
  const f = graphicFrame({ svg, parts }, pieces, P(id), view)!;
  const g = { x: id === "sleeve_left" ? (P(id).bbox[0] + P(id).bbox[2]) / 2 : id === "front_right" ? -12 : 10, y: 25, widthCm: 8 };
  const s = f.toSvg(g);
  const back = f.fromSvg(s.cx, s.cy, s.w);
  ok(Math.abs(back.x - g.x) < 0.01 && Math.abs(back.y - g.y) < 0.01 && Math.abs(back.widthCm - 8) < 0.01, `frame round trip ${id} (${view}): (${g.x}, ${g.y}, 8 cm) -> svg -> (${back.x.toFixed(2)}, ${back.y.toFixed(2)}, ${back.widthCm.toFixed(2)} cm)`);
}

{
  const f = graphicFrame({ svg, parts }, pieces, P("front_left"), "front")!;
  const c = f.toSvg({ x: 12, y: 20, widthCm: 10 });
  const t = targetFor({ svg, parts }, pieces, "front", { x0: c.cx - c.w / 2, y0: c.cy - c.w / 3, x1: c.cx + c.w / 2, y1: c.cy + c.w / 3 });
  ok(!!t && t.pieceId === "front_left" && Math.abs(t.x - 12) < 0.2 && Math.abs(t.y - 20) < 0.2 && Math.abs(t.widthCm - 10) < 0.2 && /left chest/.test(t.where),
    `box over the left chest -> ${t?.pieceId} (${t?.x}, ${t?.y}) ${t?.widthCm} x ${t?.heightCm} cm "${t?.where}"`);
  const r = f.toSvg({ x: 12, y: 20, widthCm: 10 });
  const mirror = { x0: 2 * f.box[0] + (f.box[2] - f.box[0]) - (r.cx + r.w / 2), x1: 2 * f.box[0] + (f.box[2] - f.box[0]) - (r.cx - r.w / 2) };
  const t2 = targetFor({ svg, parts }, pieces, "front", { ...mirror, y0: r.cy - 10, y1: r.cy + 10 });
  ok(t2?.pieceId === "front_right", `the same box on the viewer's left -> ${t2?.pieceId} (the wearer's right)`);
  const fb = graphicFrame({ svg, parts }, pieces, P("back"), "back");
  if (fb) {
    const b = fb.toSvg({ x: 0, y: 35, widthCm: 25 });
    const tb = targetFor({ svg, parts }, pieces, "back", { x0: b.cx - b.w / 2, y0: b.cy - 5, x1: b.cx + b.w / 2, y1: b.cy + 5 });
    ok(tb?.pieceId === "back" && Math.abs((tb?.widthCm ?? 0) - 25) < 0.5, `box on the back view -> ${tb?.pieceId} ${tb?.widthCm} cm`);
  }
}

{
  const fl = P("front_left");
  const a = fit(fl, { x: 1, y: 25, widthCm: 8 });
  ok(a.x - 4 >= fl.bbox[0] + 3.5, `fit keeps a logo off the placket: x 1 -> ${a.x} (edge ${a.x - a.widthCm / 2})`);
  const b = fit(fl, { x: 14, y: 30, widthCm: 60 });
  ok(b.shrunk && b.widthCm < fl.bbox[2] - fl.bbox[0], `fit shrinks a 60 cm logo to ${b.widthCm} cm`);
  const c = fit(fl, { x: 14, y: 30, widthCm: 8 });
  ok(c.moved === 0 && !c.shrunk && c.x === 14 && c.y === 30, "fit leaves a logo that fits where it is");
}

// ---------- placement language on real designs (docs/proof/placement) ----------
const dress = JSON.parse(readFileSync("mocks/dress_wrap.json", "utf8")) as { sketch: { svg: string; parts: Record<string, string[]> }; pieces: Piece[] };
const shirt = JSON.parse(readFileSync("mocks/shirt_oxford.json", "utf8")) as typeof dress;
const D = (id: string) => dress.pieces.find((p) => p.id === id)!;
const drawnAt = (d: typeof dress, q: { pieceId: string; x: number; y: number }, view: "front" | "back" = "front") => {
  const p = d.pieces.find((x) => x.id === q.pieceId)!;
  const f = graphicFrame(d.sketch, d.pieces, p, view)!;
  const all = d.pieces.map((x) => graphicFrame(d.sketch, d.pieces, x, view)).filter(Boolean).map((x) => x!.box);
  const B = [Math.min(...all.map((b) => b[0])), Math.min(...all.map((b) => b[1])), Math.max(...all.map((b) => b[2])), Math.max(...all.map((b) => b[3]))];
  const s = f.toSvg({ x: q.x, y: q.y, widthCm: 0 });
  return { u: (s.cx - B[0]) / (B[2] - B[0]), v: (s.cy - B[1]) / (B[3] - B[1]) };   // 0..1 across / down the drawing
};
{
  const plan = placementPlan("I want two flowers in the bottom left corner of the dress");
  ok(plan?.[0]?.name === "place_graphic" && (plan[0].args as { count?: number }).count === 2, `"two flowers in the bottom left corner" -> place_graphic ×${(plan?.[0]?.args as { count?: number })?.count}`);
  const r = resolveSpot(parseSpot("I want two flowers in the bottom left corner of the dress")!, dress.sketch, dress.pieces)!;
  const at = r.placements.map((q) => drawnAt(dress, q));
  ok(r.placements.length === 2 && r.placements.every((q) => q.pieceId === "skirt_front") && at.every((a) => a.u < 0.42 && a.v > 0.8),
    `two flowers land bottom-left on the drawing: ${at.map((a) => `(${a.u.toFixed(2)}, ${a.v.toFixed(2)})`).join(" ")} on ${r.placements.map((q) => q.pieceId).join(", ")} · "${r.where}"`);
  ok(r.widthCm >= 8 && r.widthCm <= 16, `a dress flower is a readable size: ${r.widthCm} cm`);
  const sh = resolveSpot(parseSpot("two flowers in the bottom left corner of the shirt")!, shirt.sketch, shirt.pieces)!;
  ok(sh.placements.every((q) => q.pieceId === "front_right" && q.x < 0), `on a shirt, viewer's bottom left = the wearer's right front: ${sh.placements.map((q) => `${q.pieceId} x ${q.x}`).join(", ")}`);
  const hip = resolveSpot(parseSpot("put a bee on the left hip")!, dress.sketch, dress.pieces)!;
  ok(hip.placements[0].x > 0 && hip.placements[0].y < 20, `"left hip" = the wearer's left, high on the skirt: x ${hip.placements[0].x}, y ${hip.placements[0].y}`);
  const row = resolveSpot(parseSpot("add a row of hearts along the hem")!, dress.sketch, dress.pieces)!;
  ok(row.placements.length === 7 && row.placements.every((q) => q.y > 44), `a row along the hem: ${row.placements.length} at y ${row.placements.map((q) => q.y).join("/")}`);
  const sc = resolveSpot(parseSpot("scatter small stars across the skirt")!, dress.sketch, dress.pieces)!;
  ok(sc.placements.length >= 6 && new Set(sc.placements.map((q) => Math.round(q.y / 15))).size >= 3, `scatter spreads ${sc.placements.length} stars over the skirt`);
}
{
  // dragging never shrinks: dropped past the hem it stops at the hem, same size
  const sk = D("skirt_front");
  const dragged = fit(sk, { x: -20, y: 70, widthCm: 10 });
  ok(!dragged.shrunk && dragged.widthCm === 10 && dragged.y < 54 && dragged.y > 44, `a 10 cm flower dragged 16 cm past the hem stops at the hem, still 10 cm (y ${dragged.y})`);
  const grown = fit(sk, { x: -24, y: 47, widthCm: 15 });
  ok(!grown.shrunk && grown.widthCm === 15, `"bigger" in the corner moves it inward instead of shrinking it (${grown.widthCm} cm at ${grown.x}, ${grown.y})`);
  ok(fitsAt(sk, dragged.x, dragged.y, 10), "the stop is a spot where it really fits");
}
{
  // zone prints: the bottom half of the skirt, a hem border, the left side
  const z = parseZone("Make the bottom half of the skirt flower-printed")!;
  const zs = zonesFor(z, dress.sketch);
  ok(zs.length === 1 && zs[0].part === "skirt" && zs[0].zone.y0 === 0.5 && zs[0].zone.y1 === 1, `"bottom half of the skirt" -> ${JSON.stringify(zs)}`);
  const rect = zoneRect(D("skirt_front"), zs[0].zone)!;
  ok(Math.abs(rect[1] - 27) < 0.5 && Math.abs(rect[3] - 54) < 0.1, `the zone on skirt_front is y ${rect[1]}–${rect[3]} cm`);
  const b = zonesFor(parseZone("a floral border along the hem")!, dress.sketch);
  ok(b.length === 1 && b[0].zone.y0 >= 0.75, `"a floral border along the hem" -> ${JSON.stringify(b)}`);
  const l = zonesFor(parseZone("print only the left side with flowers")!, dress.sketch);
  ok(l.length >= 2 && l.every((x) => x.zone.side === "right"), `"only the left side" (viewer's) -> the wearer's right on ${l.map((x) => x.part).join(", ")}`);
  ok(zoneRect(D("bodice_back_left"), { y0: 0, y1: 1, side: "right" }) === null && !!zoneRect(D("bodice_back_right"), { y0: 0, y1: 1, side: "right" }), "a one-side zone skips the other back half");
  const whole = zonesFor(parseZone("print the bottom half of the dress with flowers")!, dress.sketch);
  ok(whole.some((x) => x.part === "skirt") && !whole.some((x) => x.part === "bodice" && x.zone.y0 < 0.9), `"bottom half of the dress" maps onto each part: ${JSON.stringify(whole)}`);
  const fade = parseZone("a gradient of flowers fading up from the hem");
  ok(fade?.fade === "up", `"fading up from the hem" -> fade ${fade?.fade}`);
}

try { execFileSync("npx", ["tsx", "src/region/intent.check.ts"], { stdio: "pipe" }); ok(true, "sentence parser: all cases"); }
catch (e) { ok(false, `sentence parser: ${String((e as { stdout?: Buffer }).stdout ?? e).split("\n").filter((l) => l.startsWith("FAIL")).join(" | ")}`); }

console.log(failed ? `\n${failed} failed` : "\nregion check: all passed");
process.exit(failed ? 1 : 0);
