// F13 print on one part (contract v2.4, Print type "f13"), run with check:pattern. Pure: the engine, the look and the
// factory pack, without the app's store (tileRequest's file imports it, so its wording is checked by reading it).
import { readFileSync } from "node:fs";
import type { Measurements, Spec } from "../contract";
import { generatePattern } from "./engine";
import { computeLayout } from "./engine/layout";
import { pieceLook, printedParts } from "./look";
import { packModel } from "../pack/build";

const json = (p: string) => JSON.parse(readFileSync(new URL("../../" + p, import.meta.url), "utf8"));
let failures = 0;
const check = (ok: boolean, msg: string) => { if (!ok) { failures++; console.error("  FAIL " + msg); } else console.log("  ok   " + msg); };
const grading = json("mocks/grading.json").sizes;
const measurements = { size: "M", ...grading.M } as Measurements;

console.log("F13 print on one part (contract v2.4, Print type \"f13\"):");
{
  const tile = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><circle cx="20" cy="20" r="8" fill="#1f2a44"/></svg>';
  const base = json("mocks/spec.json") as Spec;
  const spec: Spec = { ...base, colors: { ...base.colors, collar: "#f5f5f2" }, prints: { ...base.prints, collar: { type: "f13", colors: ["#f5f5f2"], widthCm: 10, svg: tile, motif: "navy floral" } } };
    const pat = generatePattern(spec, grading.M);
  const { fabricWidthCm, lengthCm, usage } = computeLayout(pat.pieces, 150);
  const layout = { fabricWidthCm, lengthCm, usage };
  const lit = pat.pieces.filter((p) => pieceLook(p, spec).print?.type === "f13").map((p) => p.id).sort();
  check(lit.join(",") === "collar,collar_stand", `only the collar's pieces wear it: ${lit.join(", ")}`);
  check(pat.pieces.filter((p) => /^(front|back|sleeve|cuff|yoke)/.test(p.id)).every((p) => !pieceLook(p, spec).print), "body, sleeves, cuffs and yoke stay plain");
  const pp = printedParts(pat.pieces, spec);
  check(pp.length === 1 && pp[0].part === "collar" && pp[0].pieceIds.length === 2, "printedParts: the collar, two pieces");
  const input = { brief: base.brief, spec: spec, sketch: null, measurements: measurements, grading: grading, layout: layout, pieces: pat.pieces, seams: pat.seams, renderImage: null, savedAt: "2026-11-29T12:00:00.000Z" };
  const model = packModel(input);
  const en = (k: string) => model.source[model.keys.indexOf(k)];
  const row = model.bom.find((b) => en(b.itemKey) === "Contrast fabric, F13 print");
  check(!!row && /^0\.\d+ m × 150 cm$/.test(row.quantity) && row.noteKeys.some((k) => en(k) === "Collar") && row.noteKeys.some((k) => /navy floral print/i.test(en(k) ?? "")),
    `BOM: contrast fabric ${row?.quantity} for ${row?.noteKeys.map(en).join(" · ")}`);
  const plain = packModel({ ...input, spec: base });
  check(!plain.keys.includes("v:contrastFabric"), "a pack without an F13 print gets no new words (its cached translation still fits)");
  const req = readFileSync(new URL("./printTile.ts", import.meta.url), "utf8");
  check(req.includes("`a seamless repeating pattern tile of a small ${m} print, flat vector`"), "the F13 tile request has one fixed wording (the demo's cached tile)");
  }


if (failures) { console.error(`${failures} failure(s)`); process.exit(1); }
console.log("all F13 print checks passed");
