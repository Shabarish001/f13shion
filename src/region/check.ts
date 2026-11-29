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
import { fit, targetFor } from "./place.ts";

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

try { execFileSync("npx", ["tsx", "src/region/intent.check.ts"], { stdio: "pipe" }); ok(true, "sentence parser: all cases"); }
catch (e) { ok(false, `sentence parser: ${String((e as { stdout?: Buffer }).stdout ?? e).split("\n").filter((l) => l.startsWith("FAIL")).join(" | ")}`); }

console.log(failed ? `\n${failed} failed` : "\nregion check: all passed");
process.exit(failed ? 1 : 0);
