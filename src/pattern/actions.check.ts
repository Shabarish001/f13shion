// Store-action checks, run with `npm run check:pattern`. Builds a store like src/store.ts (without the Vite-only
// sketch import) and drives B's commands the way the voice router and the mock command bar will.
import { readFileSync } from "node:fs";
import { create } from "zustand";
import type { Measurements, Spec, StoreState } from "../contract";
import type { Store } from "../store";
import { currentExtras, installPatternSync, newDesign, patternActions } from "./actions";
import { edits, hasEdits } from "./edits";
import { generatePattern } from "./engine";
import { isSide, seamIssues } from "./engine/seamCheck";
import { buttonCount, lapelRolls, pieceMarks } from "./marks";

const root = new URL("../../", import.meta.url);
const json = (p: string) => JSON.parse(readFileSync(new URL(p, root), "utf8"));
const mock = json("mocks/pieces_M.json");
const errors: string[] = [];

const initial: StoreState = {
  brief: "", busy: { sketch: false, spec: false, transcribe: false }, error: null, sketch: null,
  spec: json("mocks/spec.json") as Spec, measurements: mock.measurements as Measurements,
  pieces: mock.pieces, seams: mock.seams, version: 0, changedPieceIds: [], selectedPieceId: null, selectedPieceIds: [], selectedPart: null,
  grading: json("mocks/grading.json").sizes, layout: { fabricWidthCm: 150, lengthCm: 150, usage: 0.58 }, renderImage: null,
};
const noop = async () => {};
const useStore = create<Store>()((set, get) => ({
  ...initial,
  setBrief: (brief) => set({ brief }), setSketch: (sketch) => set({ sketch }), setSpec: (spec) => set({ spec }),
  setBusy: () => {}, setError: (error) => { if (error) errors.push(error); set({ error }); },
  change_design: noop, recolor: () => {}, place_graphic: noop, factory_pack: noop, render: noop, undo: () => {},
  history: [], beginStep: () => {}, endStep: () => {},
  ...patternActions(set, get),
}));
installPatternSync(useStore);
const s = () => useStore.getState();

let failures = 0;
const check = (ok: boolean, msg: string) => { if (!ok) { failures++; console.error("  FAIL " + msg); } else console.log("  ok   " + msg); };
const ids = () => s().pieces.map((p) => p.id);

console.log("actions:");
check(s().version <= 1 && s().pieces.length === 13, `engine replaces mocks on load (version ${s().version})`);
check(!!s().layout && s().layout!.lengthCm > 100, `layout computed: ${s().layout?.lengthCm} cm, usage ${s().layout?.usage}`);

let v = s().version;
const frontW = (id = "front_left") => { const b = s().pieces.find((p) => p.id === id)!.bbox; return b[2] - b[0]; };
const wM = frontW();
s().set_size("L");
check(s().measurements.size === "L" && s().measurements.chest === 110, "set_size L sets grading measurements");
check(s().version === v + 1 && frontW() > wM, `size L regenerates: version ${s().version}, front ${wM.toFixed(1)} -> ${frontW().toFixed(1)} cm`);
check(s().changedPieceIds.includes("front_left") && s().changedPieceIds.includes("sleeve_left"), `changedPieceIds: ${s().changedPieceIds.length} pieces`);

v = s().version;
s().set_measurement("neck", 43);
check(s().version === v + 1 && s().changedPieceIds.includes("collar_stand") && !s().changedPieceIds.includes("cuff_left"),
  `neck 43 changes neck pieces only: ${s().changedPieceIds.join(", ")}`);
s().set_measurement("neck", 500);
check(errors.length === 1 && s().measurements.neck === 43, `neck 500 rejected: "${errors.at(-1)}"`);

const gid = s().addGraphic("front_left", "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'/>");
check(!!gid && s().pieces.find((p) => p.id === "front_left")!.graphics.length === 1, "addGraphic lands on front_left");
check(s().changedPieceIds.join() === "front_left", "addGraphic marks only front_left changed");
s().updateGraphic("front_left", gid!, { x: 12, y: 30, widthCm: 6 });
s().set_size("M");
const g = s().pieces.find((p) => p.id === "front_left")!.graphics[0];
check(!!g && g.x === 12 && g.y === 30 && g.widthCm === 6, "graphic survives a size change");

s().remove_piece("pocket");
check(s().spec.pocket === "none" && !ids().includes("pocket"), "remove_piece pocket -> spec.pocket none, no pocket piece");
s().add_piece("pocket");
check(s().spec.pocket === "chest" && ids().includes("pocket"), "add_piece pocket -> chest pocket back");
s().add_piece("flap");
check(ids().includes("pocket_left") && ids().includes("pocket_flap_right"), "add_piece flap -> two flap pockets");
s().remove_piece("collar");
check(s().spec.collar === "mandarin" && !ids().includes("collar"), "remove_piece collar -> mandarin");
s().add_piece("loop");
s().add_piece("patch");
check(ids().includes("loop") && ids().includes("patch_left"), "add_piece loop + patch");
s().remove_piece("loop");
check(!ids().includes("loop"), "remove_piece loop");
const before = errors.length;
s().remove_piece("back");
check(errors.length === before + 1 && ids().includes("back"), `remove_piece back refused: "${errors.at(-1)}"`);

v = s().version;
s().setSpec({ ...s().spec, colors: { ...s().spec.colors, sleeve: "#d94b4b" } });
check(s().version === v, "recolour alone does not bump version (geometry unchanged)");
s().setSpec({ ...s().spec, sleeve: "short", cuff: "none" });
check(!ids().includes("cuff_left") && !ids().includes("patch_left"), "short sleeves drop cuffs and elbow patches");

s().selectPiece("back");
check(s().selectedPieceId === "back", "selectPiece");
s().remove_piece("pocket_left");
check(s().selectedPieceId === "back", "selection kept while the piece exists");

console.log("hand edits:");
s().setSpec(json("mocks/spec.json"));
s().set_size("M");
s().remove_piece("patch_left");
const pure = () => generatePattern(s().spec, s().measurements);
const piece = (id: string) => s().pieces.find((p) => p.id === id)!;
const seam = (id: string) => s().seams.find((x) => x.id === id);
check(JSON.stringify(s().pieces.map((p) => p.outline)) === JSON.stringify(pure().pieces.map((p) => p.outline)), "no edits: pieces equal the engine output");

// Move the left front's underarm point 3 cm down: the side seam gets shorter than the back's.
const sideA = seam("side_left")!.a as { start: number; lengthCm: number };
const before3 = sideA.lengthCm;
v = s().version;
edits().dragPoint(s().pieces, "front_left", sideA.start, 0, 3, true);
const sideA2 = seam("side_left")!.a as { lengthCm: number };
check(s().version === v + 1 && s().changedPieceIds.includes("front_left") && s().changedPieceIds.includes("front_right"),
  `dragPoint changes front_left and its mirror front_right: ${s().changedPieceIds.join(", ")}`);
check(Math.abs(sideA2.lengthCm - (before3 - 3)) < 0.05, `side seam length follows the edit: ${before3} -> ${sideA2.lengthCm} cm`);
const iss = seamIssues(s().seams).map((x) => x.seamId);
check(iss.includes("side_left") && iss.includes("side_right"), `mismatch found on both sides: ${iss.join(", ")}`);
const fl = piece("front_left"), fr = piece("front_right");
const pl = fl.outline[sideA.start], mirrored = fr.outline.find(([x, y]) => Math.abs(x + pl[0]) < 0.02 && Math.abs(y - pl[1]) < 0.02);
check(!!mirrored, `right front mirrors the moved point (${pl})`);

s().set_size("L");
const pureL = pure().pieces.find((p) => p.id === "front_left")!;
check(Math.abs(piece("front_left").outline[sideA.start][1] - pureL.outline[sideA.start][1] - 3) < 0.02, "the edit survives a size change (still 3 cm down at L)");
s().set_size("M");

// Smooth drag on a centre piece stays symmetric about centre back.
edits().dragPoint(s().pieces, "back", 30, 1.5, 0.5);
const back = piece("back"), [bx0, , bx1] = back.bbox;
const sym = back.outline.every(([x, y]) => back.outline.some(([x2, y2]) => Math.abs(x2 - (bx0 + bx1 - x)) < 0.05 && Math.abs(y2 - y) < 0.05));
check(sym, "a point move on the back is mirrored about centre back");

edits().resetPiece(s().pieces, "front_left");
edits().resetPiece(s().pieces, "back");
check(JSON.stringify(s().pieces.map((p) => p.outline)) === JSON.stringify(pure().pieces.map((p) => p.outline)), "resetPiece restores both fronts and the back");
check(seamIssues(s().seams).length === 0, "and the seams match again");

// Seam editing.
const orig = seam("side_left")!;
edits().flipSeam("side_left");
const fb = seam("side_left")!.b as { start: number; end: number; dir: number }, ob = orig.b as { start: number; end: number; dir: number };
check(fb.start === ob.end && fb.end === ob.start && fb.dir === -ob.dir, "flipSeam reverses the second edge");
edits().setSeamOrder("closure", 3);
check(seam("closure")!.order === 3, "setSeamOrder moves the closure to step 3");
edits().unpickSeam("side_left");
check(!seam("side_left"), "unpickSeam removes the side seam");
const a = piece("pocket"), b = piece("front_left");
const jid = edits().addJoin(a, 0, 1, b, 2, 3);
const j = seam(jid);
check(!!j && isSide(j.a) && isSide(j.b) && j.a.lengthCm === 12 && j.b.lengthCm > 0, `addJoin adds ${jid}: pocket top ${j && isSide(j.a) ? j.a.lengthCm : "?"} cm`);
edits().unpickSeam(jid);
check(!seam(jid), "unpicking a join removes it");
edits().resetSeams();
check(JSON.stringify(s().seams) === JSON.stringify(pure().seams), "resetSeams restores the engine's seams exactly");

// Cutting layout moves.
const len0 = s().layout!.lengthCm;
v = s().version;
edits().movePlacement("pocket#0", 10, 400);
check(s().layout!.lengthCm > 400 && s().version === v, `moving a piece down lengthens the layout (${len0} -> ${s().layout!.lengthCm} cm) without a pattern change`);
edits().repack();
check(s().layout!.lengthCm === len0, "repack restores the packed length");

edits().dragPoint(s().pieces, "yoke", 5, 0.5, 0.5);
edits().flipSeam("shoulder_left");
edits().resetAll();
check(JSON.stringify({ p: s().pieces.map((p) => p.outline), s: s().seams }) === JSON.stringify({ p: pure().pieces.map((p) => p.outline), s: pure().seams }),
  "resetAll returns exactly to the engine output");

console.log("contract v2:");
v = s().version;
s().setSpec({ ...s().spec, garment: "dress", collar: "none", sleeve: "three-quarter", features: { neckline: "v-neck" } } as Spec);
check(ids().includes("bodice_front") && ids().includes("skirt_front") && ids().includes("sleeve_left") && s().layout !== null && s().version === v + 1,
  `dress: bodice, skirt and sleeves, with a layout (${ids().join(", ")})`);
check(seamIssues(s().seams).length === 0 && !!seam("waist_front"), "dress: the bodice is sewn to the skirt and every seam matches");
// a garment nobody drafts (not in the contract): no pieces, the editor says "coming soon", and graphics say why
v = s().version;
s().setSpec({ ...s().spec, garment: "cape" as Spec["garment"] });
check(s().pieces.length === 0 && s().seams.length === 0 && s().layout === null && s().version === v + 1, "unknown garment: no pieces, no layout, version bumped");
let threw = false;
try { s().addGraphic("front_left", "<svg/>"); } catch { threw = true; }
check(threw && /no pattern/.test(s().error ?? ""), `addGraphic with no pattern throws and says why: "${s().error}"`);
s().setSpec(json("mocks/spec.json"));
check(s().pieces.length === 13 && s().layout !== null, "back to the shirt: 13 pieces and a layout");

console.log("other garments:");
const base = json("mocks/spec.json") as Spec;
const garment = (g: Spec["garment"], o: Partial<Spec> = {}) => s().setSpec({ ...base, garment: g, collar: "none", pocket: "none", cuff: "none", sleeve: "long", features: {}, ...o });
garment("trousers", { features: { leg: "wide" } });
check(["leg_front_left", "leg_back_left", "leg_front_right", "leg_back_right", "waistband"].every((x) => ids().includes(x)) && !!seam("crotch_front") && !!seam("inseam_left"),
  `trousers: four legs, a waistband, crotch and leg seams (${ids().join(", ")})`);
const legArea = piece("leg_front_left").areaCm2;
garment("trousers", { features: { leg: "slim" } });
check(piece("leg_front_left").areaCm2 < legArea, `slim legs are narrower than wide ones: ${legArea} -> ${piece("leg_front_left").areaCm2} cm²`);
garment("shorts");
check(piece("leg_front_left").bbox[3] < 60, `shorts are short: ${piece("leg_front_left").bbox[3]} cm from the waist`);
garment("hoodie", { pocket: "chest" });
check(ids().includes("hood_left") && ids().includes("front") && !!seam("pocket"), `hoodie: hood halves, a front on the fold, a kangaroo pocket (${ids().join(", ")})`);
s().remove_piece("hood_left");
check(!ids().some((x) => x.startsWith("hood")) && ids().includes("neckband") && s().spec.features.hood === "none", "removing the hood gives a neckband instead");
garment("t-shirt", { sleeve: "short" });
const tg = s().addGraphic("front", "<svg viewBox='0 0 10 10'/>");
const tgr = piece("front").graphics.find((x) => x.id === tg)!;
check(Math.abs(tgr.x) < 0.5, `a graphic on a t-shirt front lands at centre chest (x = ${tgr.x})`);
garment("blouse");
const blouseMarks = pieceMarks(s().pieces, s().seams, s().spec.collar);
check((blouseMarks.get("front_left") ?? []).some((m) => m.kind === "hole") && (blouseMarks.get("front_right") ?? []).some((m) => m.kind === "button"), "blouse: buttonholes left, buttons right");
garment("hoodie", { features: { closure: "zip" } });
const zipMarks = pieceMarks(s().pieces, s().seams, s().spec.collar);
check(!(zipMarks.get("front_left") ?? []).some((m) => m.kind === "hole"), "zip hoodie: no buttonholes");
garment("jacket", { pocket: "two-flap" });
check(ids().includes("collar") && ids().includes("facing_left") && !!seam("pocket_left") && seamIssues(s().seams).length === 0, "jacket: collar, facings, patch pockets, seams match");
s().setSpec(json("mocks/spec.json"));

s().setSpec({ ...s().spec, sleeve: "none" });
check(!ids().some((x) => /^(sleeve|cuff)/.test(x)) && ids().includes("armhole_binding_left"), `sleeveless: no sleeves or cuffs, armhole bindings (${ids().filter((x) => x.includes("binding")).join(", ")})`);
check(!s().seams.some((x) => /^(armhole|underarm|cuff)_/.test(x.id)) && !!seam("side_left") && !!seam("shoulder_left"), "sleeveless: armhole, underarm and cuff seams gone; side and shoulder kept");
const ab = piece("armhole_binding_left");
check(ab.bbox[2] > 40 && ab.drape === false, `armhole binding is cut to the armhole: ${ab.bbox[2]} cm`);

const cfDepth = () => { const f = piece("front_left"); return Math.min(...f.outline.filter(([x]) => Math.abs(x) < 0.01).map(([, y]) => y)); };   // the centre-front neck point
s().setSpec({ ...s().spec, sleeve: "long", collar: "none", features: {} });
const roundDepth = cfDepth();
check(!ids().includes("collar") && !ids().includes("collar_stand") && ids().includes("neck_binding"), "no collar: no collar or stand, a neck binding");
check(!s().seams.some((x) => x.id.startsWith("neck_")) && seamIssues(s().seams).length === 0, "no collar: no stand seams, all seams match");
s().setSpec({ ...s().spec, features: { neckline: "V-neck" } });
check(cfDepth() > roundDepth + 5, `V-neck is deeper than round: ${roundDepth} -> ${cfDepth()} cm`);
s().setSpec({ ...s().spec, features: { neckline: "boat" } });
check(cfDepth() < roundDepth, `boat neck is shallower: ${cfDepth()} cm`);

s().setSpec({ ...s().spec, collar: "button-down", features: {}, sleeve: "three-quarter", cuff: "none" });
const len = (id: string) => { const b = piece(id).bbox; return b[3] - b[1]; };
const l34 = len("sleeve_left");
s().setSpec({ ...s().spec, sleeve: "short" });
const lShort = len("sleeve_left");
s().setSpec({ ...s().spec, sleeve: "long", cuff: "barrel-2" });
const lLong = len("sleeve_left");
check(lShort < l34 && l34 < lLong, `three-quarter sleeve sits between short and long: ${lShort.toFixed(1)} < ${l34.toFixed(1)} < ${lLong.toFixed(1)} cm`);
s().setSpec({ ...s().spec, sleeve: "three-quarter", cuff: "barrel-1" });
check(ids().includes("cuff_left") && !ids().includes("sleeve_placket_left") && !seamIssues(s().seams).length, "three-quarter with a cuff: band cuff, no placket, seams match");
s().setSpec(json("mocks/spec.json"));

const g1 = s().addGraphic("front_left", "<svg viewBox='0 0 10 10'/>");
const gr = piece("front_left").graphics.find((g) => g.id === g1)!;
const pocketTop = (seam("pocket")!.a as { at: [number, number] }).at[1];
check(gr.y + gr.widthCm / 2 < pocketTop && gr.x > piece("front_left").bbox[0] + 3.5, `default placement: on the chest above the pocket (${gr.x}, ${gr.y}), pocket top ${pocketTop}`);
const g2 = s().addGraphic("back", "<svg/>", { x: 5, y: 40, widthCm: 12 });
const gb = piece("back").graphics.find((g) => g.id === g2)!;
check(gb.x === 5 && gb.y === 40 && gb.widthCm === 12, "place argument wins over the default");

// Batches of removals, as the edit loop sends them (one call per piece).
const batch = (calls: string[]) => { for (const c of calls) s().remove_piece(c); return s().spec.pocket; };
s().setSpec({ ...s().spec, pocket: "two-flap" });
check(batch(["pocket_left", "pocket_right", "pocket_flap_left", "pocket_flap_right"]) === "none", "'remove the pockets' (4 calls) leaves no pocket");
s().setSpec({ ...s().spec, pocket: "two-flap" });
check(batch(["pocket_flap_left", "pocket_flap_right", "pocket_left", "pocket_right"]) === "none", "the same calls in another order: no pocket");
s().setSpec({ ...s().spec, pocket: "two-flap" });
check(batch(["pocket_right", "pocket_left"]) === "none", "right then left pocket: no pocket");
s().setSpec({ ...s().spec, pocket: "two-flap" });
check(batch(["pocket_flap_left", "pocket_flap_right"]) === "chest", "'remove the flaps': one chest pocket");
s().setSpec({ ...s().spec, pocket: "two-flap" });
check(batch(["pocket_right"]) === "chest", "'remove the right pocket': the chest pocket stays");
s().setSpec({ ...s().spec, pocket: "two-flap" });
check(batch(["pocket"]) === "none", "'remove the pocket' on a pair: both go");
s().setSpec({ ...s().spec, pocket: "chest" });
check(batch(["pocket_left", "pocket_right"]) === "none", "a chest pocket named as the left one");
s().setSpec({ ...s().spec, cuff: "barrel-2" });
s().remove_piece("cuff_left"); s().remove_piece("cuff_right");
check(s().spec.cuff === "none" && !ids().includes("cuff_right"), "'remove the cuffs' (2 calls): no cuffs");
const e0 = errors.length;
s().remove_piece("hood");
check(errors.length === e0 + 1 && /no "hood"/.test(s().error ?? ""), `an unknown piece is reported: "${s().error}"`);
s().setSpec(json("mocks/spec.json"));

// Marks.
const mk = pieceMarks(s().pieces, s().seams, "button-down");
const kinds = (id: string) => (mk.get(id) ?? []).map((m) => m.kind).join(",");
check((mk.get("front_left") ?? []).filter((m) => m.kind === "hole").length === 7, `left front: 7 buttonholes (${kinds("front_left")})`);
check((mk.get("front_right") ?? []).filter((m) => m.kind === "button").length === 8, "right front: 7 buttons + 1 under the collar point");
check(buttonCount(pieceMarks(s().pieces, s().seams, "button-down", undefined, "barrel-2")) === 16, "shirt: 16 buttons (7 front, 1 stand, 4 cuffs, 2 plackets, 2 collar points)");
check(buttonCount(pieceMarks(s().pieces, s().seams, "spread", undefined, "french")) === 10, "spread collar, french cuffs: 10 buttons (no cuff buttons, no collar points)");
check((mk.get("front_left") ?? []).some((m) => m.kind === "place"), "left front shows where the pocket goes");
check((mk.get("collar") ?? []).length === 2, "button-down collar: 2 buttonholes");
check(!pieceMarks(s().pieces, s().seams, "spread").has("collar"), "spread collar: none");


console.log("closure:");
s().setSpec({ ...json("mocks/spec.json"), features: { closure: "pullover" } });
check(ids().includes("front") && !ids().includes("front_left") && !ids().includes("front_right"), `pullover: one front (${ids().filter((x) => x.startsWith("front")).join(", ")})`);
check(piece("front").cutInFabric === 1 && piece("front").side === "center", "pullover front: cut once on the fold, centre piece");
check(!s().seams.some((x) => x.type === "closure") && seamIssues(s().seams).length === 0, "pullover: no closure seam, all seams match");
const mkP = pieceMarks(s().pieces, s().seams, "button-down", "pullover");
check(![...mkP.values()].flat().some((m) => m.kind === "hole" && m.vertical) && (mkP.get("front") ?? []).filter((m) => m.kind === "button").length === 2, "pullover: no front closure buttons or buttonholes, only the 2 collar-point buttons");
check((mkP.get("collar") ?? []).length === 2, "pullover keeps the button-down collar's 2 buttonholes");
const gp = s().addGraphic("front_left", "<svg viewBox='0 0 10 10'/>");
check(piece("front").graphics.some((g) => g.id === gp && g.x > 0), "pullover: a graphic for front_left lands on the left chest of the front");
s().setSpec({ ...json("mocks/spec.json"), features: { closure: "front zip" } });
const mkZ = pieceMarks(s().pieces, s().seams, "button-down", "front zip");
check(ids().includes("front_left") && !!seam("closure") && (mkZ.get("front_right") ?? []).filter((m) => m.kind === "button").length === 1, "front zip: two fronts, closure seam, no buttons");
s().setSpec(json("mocks/spec.json"));
check(ids().includes("front_left") && !!seam("closure"), "buttons again: two fronts and the closure seam");

console.log("hand edits belong to one design:");
const specA = s().spec;
s().add_piece("loop");
edits().dragPoint(s().pieces, "front_left", (seam("side_left")!.a as { start: number }).start, 0, 2, true);
edits().unpickSeam("yoke_back");
check(hasEdits(edits()) && currentExtras().loop && !seam("yoke_back"), "edits made: point moved, seam unpicked, loop added");
s().set_size("L"); s().set_size("M");
s().setSpec({ ...s().spec, colors: { body: "#123456" }, fit: "slim" });
check(hasEdits(edits()) && currentExtras().loop && !seam("yoke_back"), "kept across size, colour and fit changes");
const specColour = s().spec;
s().setSpec({ ...s().spec, sleeve: "short" });
check(!hasEdits(edits()) && !currentExtras().loop && !!seam("yoke_back") && seamIssues(s().seams).length === 0, "sleeve change (structure): edits and extras cleared, all seams match");
s().setSpec(specColour);   // what undo does: the exact earlier spec comes back
check(hasEdits(edits()) && currentExtras().loop && !seam("yoke_back"), "undo to the long-sleeve spec brings the edits back");
for (const patch of [{ collar: "mandarin" }, { pocket: "none" }, { features: { closure: "pullover" } }, { garment: "dress" }] as Partial<Spec>[]) {
  s().setSpec(specColour);
  s().setSpec({ ...specColour, ...patch });
  check(!hasEdits(edits()) && !currentExtras().loop, `${JSON.stringify(patch)} clears the edits`);
}
s().setSpec(specColour);
check(hasEdits(edits()), "and undo restores them each time");
newDesign();
s().setSpec({ ...specA, brief: "a new design with the same structure" });
check(!hasEdits(edits()) && !currentExtras().loop && !!seam("yoke_back") && seamIssues(s().seams).length === 0, "new design (same structure): no edits leak, all seams match");
s().setSpec(specColour);
check(hasEdits(edits()) && currentExtras().loop, "undo back to the old design restores its edits");
edits().resetAll(); s().remove_piece("loop");
s().setSpec(json("mocks/spec.json"));
check(!hasEdits(edits()) && seamIssues(s().seams).length === 0, "clean again");

console.log("hand edits keep seams matched:");
s().setSpec(json("mocks/spec.json"));
edits().resetAll();
check(!edits().followSeams, "'Keep seams matched' is off by default: an edit stays on the piece the designer drags");
edits().setFollowSeams(true);
{
  const st = (seam("side_left")!.a as { start: number }).start;
  edits().dragPoint(s().pieces, "front_left", st, 0, 1.5, true, s().seams);
  const bad = seamIssues(s().seams).map((x) => x.seamId);
  check(bad.length === 0, `a point drag 1.5 cm down the side seam: the back follows, every seam matches (${bad.join(", ") || "none"})`);
  edits().undo();
  check(seamIssues(s().seams).length === 0 && !hasEdits(edits()), "undo takes the drag and its followed seam back in one step");
  edits().dragPoint(s().pieces, "front_left", st, 0, 3, true, s().seams);
  check(seamIssues(s().seams).some((x) => x.seamId === "side_left") && !edits().points.back,
    "a 3 cm drag is more than a follower may slide (2 cm): the back is left alone and the mismatch shows");
  edits().resetAll();
  edits().setFollowSeams(false);
  edits().dragPoint(s().pieces, "front_left", st, 0, 3, true, s().seams);
  check(seamIssues(s().seams).some((x) => x.seamId === "side_left"), "with 'Keep seams matched' off the mismatch shows (the editor warns, with 'Undo hand edits')");
  edits().resetAll();
  check(seamIssues(s().seams).length === 0, "'Undo hand edits' brings every seam back");
}

console.log("selection lights whole parts (v2.3: selectedPieceIds, selectedPart):");
s().setSpec(json("mocks/spec.json"));
s().selectPart("collar", ["collar", "collar_stand"], "collar");
check(s().selectedPieceId === "collar" && s().selectedPieceIds.join(",") === "collar,collar_stand" && s().selectedPart === "collar", "drawing collar: collar + collar stand lit, collar first");
s().selectPart("sleeve", ["sleeve_left", "sleeve_right"], "sleeve_right");
check(s().selectedPieceId === "sleeve_right" && s().selectedPieceIds.join(",") === "sleeve_right,sleeve_left", "drawing sleeve: both sleeves, the side clicked first");
s().selectPiece("cuff_left");
check(s().selectedPieceIds.join(",") === "cuff_left" && s().selectedPart === null, "a piece clicked in 2D: only that piece");
s().selectPart("sleeve", ["sleeve_left", "sleeve_right"], "sleeve_left");
useStore.setState({ selectedPieceId: "back" });   // the 3D sets the id directly
check(s().selectedPieceIds.join(",") === "back" && s().selectedPart === null, "a piece clicked in 3D (selectedPieceId set directly): only that piece");
useStore.setState({ selectedPieceId: null });
check(s().selectedPieceIds.length === 0 && s().selectedPart === null, "clearing selectedPieceId clears the whole selection");
s().selectPart("cuff", ["cuff_left", "cuff_right"], "cuff_left");
s().setSpec({ ...json("mocks/spec.json"), cuff: "none" });
check(s().selectedPieceId === null && s().selectedPieceIds.length === 0 && s().selectedPart === null, "pieces gone after a design change: selection cleared");
s().setSpec(json("mocks/spec.json"));
s().selectPart("collar", [], null);
check(s().selectedPieceId === null && s().selectedPieceIds.length === 0, "a part with no pieces selects nothing");

console.log("lapels for the 3D:");
for (const garment of ["jacket", "coat"] as const) for (const closure of [undefined, "double-breasted"]) {
  const p = generatePattern({ ...json("mocks/spec.json"), garment, collar: "none", features: closure ? { closure } : {} }, json("mocks/grading.json").sizes.M);
  const r = lapelRolls(p.pieces, p.seams);
  check(r.length === 2 && r.every((x) => x.gorge[1] < x.tip[1] && x.tip[1] < x.breakPt[1] && x.lapel.length > 3),
    `${garment}${closure ? " " + closure : ""}: both fronts give a roll line, gorge above the lapel tip above the break`);
}

console.log("add 2 cm ease (the 3D's fit suggestion calls set_measurement('chest', chest + 2)):");
for (const garment of ["shirt", "t-shirt", "blouse", "hoodie", "jacket", "coat", "dress", "skirt", "trousers", "shorts", "jumpsuit"] as const) {
  for (const size of ["XS", "M", "XL"] as const) {
    s().setSpec({ ...json("mocks/spec.json"), garment });
    s().set_size(size);
    const before = { ids: ids().join(","), version: s().version, layout: s().layout, chest: s().measurements.chest, e: errors.length };
    // tops grow across the bodice; on the men's chart bottoms grow round the hip too (no hip in that chart: the engine
    // derives it from the chest). On the women's chart (blouse, dress, skirt) the hip is its own measurement, so a
    // blouse whose hem is as wide as the hip grows in area, not in width.
    const width = () => s().pieces.filter((p) => /^(front|back|bodice_front|bodice_back|skirt_front|skirt_back|leg_front|leg_back)$/.test(p.pattern)).reduce((t, p) => t + p.bbox[2] - p.bbox[0], 0);
    const area = () => s().pieces.reduce((t, p) => t + p.areaCm2, 0);
    const w0 = width(), a0 = area();
    s().set_measurement("chest", s().measurements.chest + 2);
    const label = `${garment} ${size}`;
    const ok = errors.length === before.e && s().measurements.chest === before.chest + 2 && ids().join(",") === before.ids
      && seamIssues(s().seams).length === 0 && !!s().layout && s().layout!.lengthCm > 0
      && s().version > before.version && (width() > w0 || area() > a0);
    check(ok, `${label}: chest ${before.chest} -> ${s().measurements.chest} re-drafts cleanly (pieces +${(width() - w0).toFixed(2)} cm wide, fabric ${before.layout?.lengthCm} -> ${s().layout?.lengthCm} cm)`);
  }
}
s().setSpec(json("mocks/spec.json"));
s().set_size("M");

console.log("seam allowance per edge:");
{
  s().setSpec(json("mocks/spec.json"));
  edits().resetAll();
  const fl = s().pieces.find((p) => p.id === "front_left")!, v0 = s().version;
  edits().setSa(1.5, [{ pieceId: "front_left", n: fl.outline.length, segs: [3, 4] }]);
  const after = s().pieces.find((p) => p.id === "front_left")!;
  check(after.edgeSaCm?.[3] === 1.5 && after.edgeSaCm?.[0] === 1 && s().version > v0 && s().changedPieceIds.includes("front_left"),
    "a seam allowance set on two segments reaches the store (new version, the piece listed as changed)");
  edits().undo();
  check(!s().pieces.find((p) => p.id === "front_left")!.edgeSaCm, "undo takes it back");
}

console.log("waist and hip inputs, women's size chart:");
{
  s().setSpec({ ...json("mocks/spec.json"), garment: "skirt" });
  check(s().measurements.chest === 90 && s().measurements.waist === 72 && s().measurements.hip === 98,
    `a skirt is graded on the women's chart (M: bust ${s().measurements.chest}, waist ${s().measurements.waist}, hip ${s().measurements.hip})`);
  const waistSeams = () => s().seams.filter((q) => /^waist/.test(q.id)).reduce((t, q) => t + ("lengthCm" in q.a ? q.a.lengthCm : 0), 0);
  const w0 = waistSeams(), e0 = errors.length;
  s().set_measurement("waist" as "chest", 80);
  check(errors.length === e0 && s().measurements.waist === 80 && waistSeams() > w0 + 3, `waist 72 -> 80 cm widens the waistband seams (${w0.toFixed(1)} -> ${waistSeams().toFixed(1)} cm)`);
  s().set_measurement("waist" as "chest", 0);
  check(s().measurements.waist === 72 && Math.abs(waistSeams() - w0) < 0.01, "waist 0 = back to the chart's 72 cm");
  s().set_measurement("hip" as "chest", 500);
  check(errors.length === e0 + 1 && s().measurements.hip === 98, `hip 500 rejected: "${errors.at(-1)}"`);
  s().setSpec({ ...json("mocks/spec.json"), garment: "trousers" });
  check(s().measurements.chest === 104 && s().measurements.waist === undefined, "trousers are back on the men's chart (waist derived)");
  s().set_measurement("waist" as "chest", 90);
  check(s().measurements.waist === 90 && errors.length === e0 + 1, "a waist can be typed on the men's chart too (it was 'Unknown measurement')");
  s().set_size("L");
  check(s().measurements.waist === undefined && s().measurements.chest === 110, "a new size takes the chart's measurements again");
}
s().setSpec(json("mocks/spec.json"));
s().set_size("M");

if (failures) { console.error(`${failures} failure(s)`); process.exit(1); }
console.log("all action checks passed");
