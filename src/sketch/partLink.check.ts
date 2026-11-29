// Unit check for src/sketch/partLink.ts:  npx tsx src/sketch/partLink.check.ts
// 1. Every part of every cached F13 drawing (all garments) finds a piece in that garment's real pattern (B's
//    engine), and that piece leads back to a part the drawing has.
// 2. Collar, sleeve and cuff round-trip exactly, left and right pick the matching piece, and every piece of all
//    11 garments maps to some part.
import { readdirSync, readFileSync } from "node:fs";
import type { Garment, PartName, Spec } from "../contract.ts";
import { generatePattern } from "../pattern/engine/index.ts";
import { indexParts } from "./indexParts.ts";
import { groupsForPiece, partForPiece, pieceForPart, piecesForPart, sideAt } from "./partLink.ts";
import { detectGarment } from "./request.ts";

let failures = 0, checks = 0;
const ok = (cond: boolean, line: string) => { checks++; if (!cond) { failures++; console.log(`FAIL ${line}`); } };
const M = { chest: 104, neck: 40, backLength: 78, shoulder: 46, sleeve: 64, wrist: 17.5 };
const GARMENTS: Garment[] = ["shirt", "blouse", "t-shirt", "hoodie", "jacket", "coat", "dress", "skirt", "trousers", "shorts", "jumpsuit"];
const specFor = (garment: Garment, extra: Partial<Spec> = {}) => ({
  garment, collar: "spread", cuff: "barrel-1", pocket: "chest", sleeve: "long", fit: "regular", features: {}, ...extra,
} as Partial<Spec>);

// 1. Real drawings ------------------------------------------------------------------------------------------------
const seen = new Map<Garment, number>();
for (const f of readdirSync("cache")) {
  if (!f.endsWith(".json")) continue;
  const j = JSON.parse(readFileSync(`cache/${f}`, "utf8"));
  const prompt: string | undefined = j.body?.messages?.[0]?.content;
  if (typeof j.svg !== "string" || !prompt || !/component-/.test(j.svg)) continue;
  if (/\b(motif|graphic|embroidered bee)\b|no garment/i.test(prompt)) continue;   // place_graphic drawings (a bee), not garments
  const g = detectGarment(prompt) ?? "shirt";
  const parts = indexParts(j.svg, g);
  const have = Object.keys(parts) as PartName[];
  const { pieces } = generatePattern(specFor(g), M);
  seen.set(g, (seen.get(g) ?? 0) + 1);
  for (const part of have) {
    for (const view of ["front", "back"] as const) {
      const id = pieceForPart(part, pieces, { side: "left", view });
      const piece = pieces.find((p) => p.id === id);
      // Lining / strap may have no piece of their own on some garments; everything else must.
      if (!piece) { ok(part === "lining" || part === "strap", `${g} ${f.slice(0, 8)} ${view}: ${part} -> no piece`); continue; }
      const back = partForPiece(piece, have);
      ok(back != null, `${g} ${f.slice(0, 8)}: ${part} -> ${id} -> ${back}`);
      // A part with a piece of its own comes back as itself (a cuff without a cuff piece is the sleeve's end).
      const own: Partial<Record<PartName, string>> = { collar: "collar", sleeve: "sleeve", cuff: "cuff", pocket: "pocket", hood: "hood", leg: "leg_front", skirt: "skirt_front", waistband: "waistband" };
      if (own[part] && pieces.some((p) => p.pattern === own[part])) {
        ok(back === part, `${g} ${f.slice(0, 8)}: ${part} -> ${id} -> ${back} (want ${part})`);
      }
    }
  }
}
console.log(`drawings: ${[...seen].map(([g, n]) => `${g} ${n}`).join(", ")}`);
for (const g of ["shirt", "dress", "trousers", "hoodie", "skirt"] as Garment[]) ok((seen.get(g) ?? 0) > 0, `cached drawings include a ${g}`);

// 2. Units ------------------------------------------------------------------------------------------------------
for (const g of GARMENTS) {
  for (const extra of [{}, { features: { hood: "yes" } }, { collar: "none", cuff: "none", pocket: "none" }] as Partial<Spec>[]) {
    const { pieces } = generatePattern(specFor(g, extra), M);
    for (const p of pieces) ok(partForPiece(p) != null, `${g}: piece ${p.id} (${p.pattern}) maps to a part`);
    const sides = [...new Set(pieces.filter((p) => p.pattern === "sleeve").map((p) => p.side))];
    if (sides.includes("left")) {
      ok(pieceForPart("sleeve", pieces, { side: "left" }) === "sleeve_left", `${g}: left sleeve`);
      ok(pieceForPart("sleeve", pieces, { side: "right" }) === "sleeve_right", `${g}: right sleeve`);
    }
    if (pieces.some((p) => p.pattern === "cuff")) {
      ok(pieceForPart("cuff", pieces, { side: "right" }) === "cuff_right", `${g}: right cuff`);
      ok(partForPiece(pieces.find((p) => p.id === "cuff_left")!, ["cuff", "sleeve", "body"]) === "cuff", `${g}: cuff_left -> cuff`);
    }
    // a click on a part lights all of its pieces: both sleeves, both cuffs, collar + collar stand
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
    const of = (...pats: string[]) => pieces.filter((p) => pats.includes(p.pattern)).map((p) => p.id);
    if (of("sleeve").length) ok(same(piecesForPart("sleeve", pieces), of("sleeve")), `${g}: sleeve part -> ${of("sleeve").join(" + ")}`);
    if (of("cuff").length) ok(same(piecesForPart("cuff", pieces), of("cuff")), `${g}: cuff part -> ${of("cuff").join(" + ")}`);
    const neck = of("collar", "collar_stand", "neckband", "neck_binding");
    if (neck.length) ok(same(piecesForPart("collar", pieces), neck), `${g}: collar part -> ${neck.join(" + ")}`);
    for (const part of ["body", "collar", "sleeve", "cuff", "pocket", "skirt", "leg", "waistband", "hood"] as const) {
      const ids = piecesForPart(part, pieces);
      ok(ids.every((id) => pieces.some((p) => p.id === id)), `${g}: ${part} part names real pieces`);
    }
    for (const c of ["collar", "collar_stand", "neckband"]) {
      const p = pieces.find((x) => x.id === c);
      if (p) ok(partForPiece(p, ["collar", "body"]) === "collar", `${g}: ${c} -> collar`);
    }
  }
}
const shirt = generatePattern(specFor("shirt"), M).pieces;
ok(pieceForPart("collar", shirt) === "collar", "shirt collar -> collar");
ok(pieceForPart("body", shirt, { side: "left" }) === "front_left", "shirt body, left -> front_left");
ok(pieceForPart("body", shirt, { view: "back" }) === "back", "shirt body, back view -> back");
ok(piecesForPart("collar", shirt).join(",") === "collar_stand,collar" || piecesForPart("collar", shirt).sort().join(",") === "collar,collar_stand", `shirt collar part -> collar + collar stand (${piecesForPart("collar", shirt).join(", ")})`);
const dress = generatePattern(specFor("dress"), M).pieces;
ok(pieceForPart("bodice", dress) === "bodice_front", "dress bodice -> bodice_front");
ok(pieceForPart("skirt", dress) === "skirt_front", "dress skirt -> skirt_front");
ok(pieceForPart("body", dress) === "bodice_front", "dress body (jumpsuit-style naming) -> bodice_front");
const trousers = generatePattern(specFor("trousers"), M).pieces;
ok(pieceForPart("leg", trousers, { side: "right" }) === "leg_front_right", "trousers right leg -> leg_front_right");
ok(pieceForPart("leg", trousers, { side: "left", view: "back" }) === "leg_back_left", "trousers left leg, back view -> leg_back_left");
ok(pieceForPart("waistband", trousers) === "waistband", "trousers waistband");
ok(partForPiece({ pattern: "leg_back" }, ["leg", "waistband"]) === "leg", "leg_back -> leg");
// Front view: the wearer's left is on the viewer's right.
ok(sideAt(800, 512, 1024) === "left" && sideAt(200, 512, 1024) === "right" && sideAt(520, 512, 1024) === "center", "sideAt front");
ok(sideAt(800, 512, 1024, "back") === "right", "sideAt back");
const xs: Record<string, number> = { a: 200, b: 800 };
ok(groupsForPiece({ side: "left" }, ["a", "b"], (id) => xs[id], 512, 1024).join() === "b", "left sleeve -> right-hand group");
ok(groupsForPiece({ side: "center" }, ["a", "b"], (id) => xs[id], 512, 1024).length === 2, "centre piece -> all groups");

console.log(`${checks - failures}/${checks} ok`);
if (failures) process.exit(1);
