// Person B's store actions: set_size, set_measurement, add_piece, remove_piece, plus graphics and selection.
// installPatternSync() regenerates pieces, seams and layout whenever spec or measurements change, from any
// source (A's change_design and recolor, a voice command, the dev page), so nobody has to call B directly.
// Hand edits from the 2D editor (src/pattern/edits.ts) are applied on top of every run.
import type { StoreApi, UseBoundStore } from "zustand";
import { type Commands, type Graphic, type Measurements, type PartName, type Piece, type Size, type Spec, type StoreState } from "../contract";
import type { Setters, Store } from "../store";
import { bodyOf, chartOf, DRAFTED, draftOptions, garmentOptions, generatePattern, OPTIONAL_MEASUREMENTS, WOMEN_GRADING, type Extras, type Pattern } from "./engine";
import { applyEdits, edits, editsKey, NO_EDITS, usePatternEdits, type EditsData } from "./edits";
import { closureOf } from "./engine/draft";
import { computeLayout, hasNap } from "./engine/layout";

export interface PatternActions {
  updateGraphic(pieceId: string, graphicId: string, patch: Partial<Omit<Graphic, "id" | "svg">>): void;
  removeGraphic(pieceId: string, graphicId: string): void;
  /** Shared with C: a click in 2D or 3D selects a piece (null clears). Lights just that piece. */
  selectPiece(id: string | null): void;
  /** A click on a part of the drawing: lights all `pieceIds` (the part's pieces), `primaryId` first (the side
   *  clicked; it becomes selectedPieceId). An empty list clears the selection. */
  selectPart(part: PartName, pieceIds: string[], primaryId?: string | null): void;
  /** Rebuilds the pattern now from the current spec and measurements (the demo's "Make pattern"). */
  makePattern(): void;
  /** Darts on the women's block (bust) and the skirt / trouser backs, drafted by the engine. Off by default: the 3D
   *  doesn't drape darted pieces yet. */
  setDarts(on: boolean): void;
}

// addGraphic is declared in the store's Setters (A's file); B implements it here.
type B = Pick<Commands, "set_size" | "set_measurement" | "add_piece" | "remove_piece"> & Pick<Setters, "addGraphic"> & PatternActions;
type Set = StoreApi<Store>["setState"];
type Get = StoreApi<Store>["getState"];

// Extra pieces that aren't part of the spec (hanger loop, elbow patches). Kept here, not in the shared store.
let extras: Extras = { loop: false, patch: false };
let lastKey = "";
let graphicSeq = 0;

const geometryKey = (s: Pick<StoreState, "spec" | "measurements">) => {
  const { size: _size, ...m } = s.measurements;
  const shape = patternGarment(s.spec) === "shirt" ? draftOptions(s.spec) : garmentOptions(s.spec);   // everything the draft reads
  return JSON.stringify([patternGarment(s.spec), shape, m, extras]) + editsKey(edits());
};

/** True when B drafts this garment: every garment in the contract (engine/garments.ts). A spec without a garment is a v1 shirt.
 *  The contract's PATTERN_GARMENTS (A's) still gates the 3D and the factory pack until A adds them there. */
export const hasPattern = (spec: Partial<Spec>) => DRAFTED.includes(spec.garment ?? "shirt");
const patternGarment = (spec: Partial<Spec>) => (hasPattern(spec) ? spec.garment ?? "shirt" : "none");

/** The pattern for this spec and these measurements, with the current extra pieces and hand edits.
 *  Empty for a garment B doesn't draft yet: never a shirt drawn for a dress. */
export function generateEdited(spec: Partial<Spec>, measurements: Omit<Measurements, "size">, ed: EditsData = edits(), ex: Extras = extras): Pattern {
  if (!hasPattern(spec)) return { pieces: [], seams: [] };
  return applyEdits(generatePattern(spec, measurements, ex), ed);
}

/** Where a graphic goes when the caller doesn't say: on the chest of a front (above a pocket, clear of the
 *  placket), high on the back, on the upper arm of a sleeve, else the middle of the piece. */
function defaultPlace(p: Piece, seams: StoreState["seams"], garment?: Spec["garment"]): Omit<Graphic, "id" | "svg"> {
  const [x0, y0, x1, y1] = p.bbox;
  const w = x1 - x0, h = y1 - y0;
  const widthCm = Math.round(Math.min(8, w * 0.6, h * 0.6) * 10) / 10;
  let x = (x0 + x1) / 2, y = (y0 + y1) / 2;
  if (p.pattern === "front" || p.pattern === "bodice_front") {
    // left or right front: clear of the 3.5 cm placket on the centre-front side. A single front cut on the fold: a
    // pullover shirt takes the left chest (its +x half), other garments (t-shirt, hoodie, dress) the centre chest.
    if (p.side === "center") x = (garment ?? "shirt") === "shirt" ? x1 / 2 : 0;
    else x = p.side === "left" ? (x0 + 3.5 + x1) / 2 : (x0 + x1 - 3.5) / 2;
    y = y0 + h * (p.pattern === "bodice_front" ? 0.4 : 0.3);
    const pocket = seams.find((s) => "placeOn" in s.a && s.a.placeOn === p.id);
    if (pocket && "at" in pocket.a && pocket.a.at[1] < y0 + h * 0.5) y = Math.max(y0 + widthCm / 2 + 6, pocket.a.at[1] - widthCm / 2 - 2);
  } else if (p.pattern === "back" || p.pattern === "bodice_back") y = y0 + h * 0.25;
  else if (p.pattern === "sleeve") y = y0 + h * 0.35;
  else if (p.pattern === "leg_front" || p.pattern === "skirt_front") y = y0 + h * 0.3;
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, widthCm, rotateDeg: 0 };
}

const sameOutline = (a: Piece, b: Piece) => a.outline.length === b.outline.length &&
  a.outline.every((p, i) => p[0] === b.outline[i][0] && p[1] === b.outline[i][1]) &&
  JSON.stringify(a.edgeSaCm ?? null) === JSON.stringify(b.edgeSaCm ?? null) &&   // a new seam allowance is a change too
  JSON.stringify(a.notches) === JSON.stringify(b.notches);                          // so is a notch (a slit's)

/** Rebuilds the pattern from spec + measurements. Keeps placed graphics; bumps version only if something changed. */
function regenerate(s: Store): Partial<StoreState> {
  const { pieces, seams } = generateEdited(s.spec, s.measurements);
  if (!pieces.length) {   // a garment without a pattern yet: clear the shirt so nobody shows it for a dress
    if (!s.pieces.length && !s.seams.length) return { layout: null };
    return { pieces, seams, layout: null, version: s.version + 1, changedPieceIds: s.pieces.map((p) => p.id), selectedPieceId: null, selectedPieceIds: [], selectedPart: null };
  }
  const old = new Map(s.pieces.map((p) => [p.id, p]));
  const changed: string[] = [];
  for (const p of pieces) {
    const prev = old.get(p.id);
    if (prev) {
      const [x0, y0, x1, y1] = p.bbox;   // graphics stay put, clamped inside the new piece box
      p.graphics = prev.graphics.map((g) => ({ ...g, x: Math.min(Math.max(g.x, x0), x1), y: Math.min(Math.max(g.y, y0), y1) }));
    }
    if (!prev || !sameOutline(prev, p)) changed.push(p.id);
    old.delete(p.id);
  }
  changed.push(...old.keys());   // removed pieces
  const seamsChanged = JSON.stringify(seams) !== JSON.stringify(s.seams);
  const { fabricWidthCm, lengthCm, usage } = computeLayout(pieces, s.layout?.fabricWidthCm ?? 150, edits().moves, { allowFlip: !hasNap(s.spec.fabric, s.spec.prints) });
  const layout = { fabricWidthCm, lengthCm, usage };
  if (!changed.length && !seamsChanged) return { layout };
  return {
    pieces, seams, layout, version: s.version + 1, changedPieceIds: changed,
    ...keptSelection(s, pieces),
  };
}

/** The selection after a rebuild: pieces that still exist; the part only while some of its pieces do. */
function keptSelection(s: Store, pieces: Piece[]): Pick<StoreState, "selectedPieceId" | "selectedPieceIds" | "selectedPart"> {
  const have = new Set(pieces.map((p) => p.id));
  const ids = (s.selectedPieceIds ?? []).filter((id) => have.has(id));
  const first = s.selectedPieceId && have.has(s.selectedPieceId) ? s.selectedPieceId : ids[0] ?? null;
  return { selectedPieceId: first, selectedPieceIds: first ? [first, ...ids.filter((x) => x !== first)] : [], selectedPart: first ? s.selectedPart ?? null : null };
}

function sync(set: Set, get: Get, force = false) {
  const s = get();
  const key = geometryKey(s);
  if (!force && key === lastKey) return;
  lastKey = key;
  set(regenerate(s));
}

function updatePiece(set: Set, get: Get, pieceId: string, fn: (p: Piece) => Piece) {
  const s = get();
  if (!s.pieces.some((p) => p.id === pieceId)) return;
  set({ pieces: s.pieces.map((p) => (p.id === pieceId ? fn(p) : p)), version: s.version + 1, changedPieceIds: [pieceId] });
}

// remove_piece on a piece that comes from the spec changes the spec; the sync then rebuilds the pattern.
// The chest pocket is the left one, so taking off the right pocket (or the flaps) of a pair leaves one chest pocket,
// and taking off the left pocket takes off both.
const PIECE_REMOVALS: [RegExp, (spec: Spec) => Partial<Spec> | null][] = [
  [/^pocket_flap_/, () => ({ pocket: "chest" })],
  [/^pocket_right$/, () => ({ pocket: "chest" })],
  [/^pocket/, () => ({ pocket: "none" })],
  [/^collar$/, () => ({ collar: "mandarin" })],
  [/^hood_/, (spec) => ({ features: { ...spec.features, hood: "none" } })],
  [/^(cuff|sleeve_placket)_/, (spec) => (spec.sleeve === "short" ? null : { cuff: "none" })],
];
const REMOVABLE = /^(pocket|collar$|cuff_|sleeve_placket_|loop$|patch_|hood_)/;

export function patternActions(set: Set, get: Get): B {
  const setExtras = (next: Extras) => { extras = next; sync(set, get); };
  return {
    set_size: (size: Size) => {
      const m = get().grading[size];
      if (!m) return get().setError(`No measurements for size ${size}.`);
      set({ measurements: { size, ...m } });
    },

    set_measurement: (name, cm) => {
      const m = get().measurements;
      const optional = (OPTIONAL_MEASUREMENTS as readonly string[]).includes(name);
      if ((!(name in m) && !optional) || name === ("size" as string)) return get().setError(`Unknown measurement "${name}".`);
      if (optional && cm === 0) {   // 0 clears an optional measurement: back to the size chart's, or derived
        const { [name as keyof Measurements]: _gone, ...rest } = m;
        const chart = (get().grading[m.size] ?? {}) as Record<string, number>;
        set({ measurements: (chart[name] != null ? { ...rest, [name]: chart[name] } : rest) as Measurements });
        return;
      }
      if (!Number.isFinite(cm) || cm <= 0) return get().setError(`${name} must be a positive number of cm.`);
      const ref = (get().grading.M as Record<string, number>)[name] ?? (bodyOf(get().grading.M) as unknown as Record<string, number>)[name] ?? cm;
      if (cm < ref * 0.5 || cm > ref * 1.6) return get().setError(`${name} ${cm} cm is out of range (${Math.round(ref * 0.5)} to ${Math.round(ref * 1.6)} cm).`);
      set({ measurements: { ...m, [name]: cm } as Measurements });
    },

    add_piece: (type) => {
      const spec = get().spec;
      if (type === "pocket") set({ spec: { ...spec, pocket: spec.pocket === "none" ? "chest" : "two-flap" } });
      else if (type === "flap") set({ spec: { ...spec, pocket: "two-flap" } });
      else if (type === "loop") setExtras({ ...extras, loop: true });
      else if (type === "patch") {
        if (spec.sleeve === "short") return get().setError("Elbow patches need long sleeves.");
        setExtras({ ...extras, patch: true });
      } else get().setError(`Can't add a "${type}".`);
    },

    remove_piece: (requested) => {
      const s = get();
      const ids = new Set(s.pieces.map((p) => p.id));
      // The edit loop may send one call per piece ("remove the pockets": left, right, both flaps). Once the first
      // call has changed the design, later ones name pieces that are already gone: those do nothing.
      let id = requested;
      if (!ids.has(id)) {
        if (id === "pocket_left" && ids.has("pocket")) id = "pocket";               // the chest pocket is the left one
        else if (id === "pocket" && ids.has("pocket_left")) id = "pocket_left";     // "the pocket" of a pair: both
        else if (REMOVABLE.test(id)) return;                                        // already removed
        else return s.setError(`There is no "${requested}" piece in this pattern.`);
      }
      if (id === "loop") return setExtras({ ...extras, loop: false });
      if (id.startsWith("patch")) return setExtras({ ...extras, patch: false });
      for (const [re, change] of PIECE_REMOVALS) {
        if (!re.test(id)) continue;
        const patch = change(s.spec);
        if (patch) return set({ spec: { ...s.spec, ...patch } });
      }
      const name = s.pieces.find((p) => p.id === id)?.name ?? id;
      s.setError(`Can't remove the ${name.toLowerCase()}: the ${s.spec.garment ?? "shirt"} needs it.`);
    },

    addGraphic: (pieceId, svg, place = {}) => {
      // A pullover has one front ("front"): "front_left" / "front_right" (the chest, by voice) land on it.
      if (/^front_(left|right)$/.test(pieceId) && !get().pieces.some((x) => x.id === pieceId) && get().pieces.some((x) => x.id === "front")) {
        const half = pieceId.endsWith("right") ? -1 : 1;
        const f = get().pieces.find((x) => x.id === "front")!;
        pieceId = "front";
        if (place.x === undefined) place = { ...place, x: Math.round(((half * f.bbox[2]) / 2) * 10) / 10 };
      }
      const p = get().pieces.find((x) => x.id === pieceId);
      if (!p) {
        const msg = get().pieces.length ? `No piece "${pieceId}" to place the graphic on.` : "There is no pattern to place the graphic on yet.";
        get().setError(msg);
        throw new Error(msg);
      }
      const g: Graphic = { id: `g${Date.now().toString(36)}${graphicSeq++}`, svg, ...defaultPlace(p, get().seams, get().spec.garment), ...place };
      updatePiece(set, get, pieceId, (pc) => ({ ...pc, graphics: [...pc.graphics, g] }));
      return g.id;
    },

    updateGraphic: (pieceId, graphicId, patch) => {
      get().beginStep(true);
      try { updatePiece(set, get, pieceId, (pc) => ({ ...pc, graphics: pc.graphics.map((g) => (g.id === graphicId ? { ...g, ...patch } : g)) })); }
      finally { get().endStep(); }
    },

    removeGraphic: (pieceId, graphicId) => {
      get().beginStep(true);
      try { updatePiece(set, get, pieceId, (pc) => ({ ...pc, graphics: pc.graphics.filter((g) => g.id !== graphicId) })); }
      finally { get().endStep(); }
    },

    selectPiece: (id) => set({ selectedPieceId: id, selectedPieceIds: id ? [id] : [], selectedPart: null }),
    selectPart: (part, pieceIds, primaryId) => {
      const ids = [...new Set(pieceIds)];
      const first = primaryId && ids.includes(primaryId) ? primaryId : ids[0] ?? null;
      set(first ? { selectedPieceId: first, selectedPieceIds: [first, ...ids.filter((x) => x !== first)], selectedPart: part }
        : { selectedPieceId: null, selectedPieceIds: [], selectedPart: null });
    },

    makePattern: () => sync(set, get, true),
    setDarts: (on) => setExtras({ ...extras, darts: on }),
  };
}

// ---- Hand edits belong to one design ----
// Hand edits (moved points, seam changes, joins, fabric moves) and the extra pieces (loop, patches) are made on
// one pattern. They are cleared when a new design starts (newDesign(), called by the pipeline for every new brief
// or import) and when the pattern's structure changes (garment, sleeve, collar, closure, pocket, cuff): applied
// to another structure they would move the wrong points and sew the wrong edges. They are kept across colour,
// print, fit, size and measurement changes. Undo still works: the edits in force are stashed under the spec they
// were made on, and come back when undo restores that exact spec object.
interface HandEdits { edits: EditsData; extras: Extras }
const stash = new WeakMap<Spec, HandEdits>();

/** What the hand edits depend on: if this changes, they no longer fit the pattern. */
export const structureKey = (spec: Partial<Spec>) => {
  const g = patternGarment(spec);
  if (g !== "shirt" && g !== "none") {
    // other garments (garments.ts): every drafted option except fit, which only scales the same pieces
    const { fit: _fit, ...o } = garmentOptions(spec);
    return JSON.stringify([g, o]);
  }
  const o = draftOptions(spec);
  return JSON.stringify([g, o.sleeve, o.collar, closureOf(spec.features?.closure), o.pocket, o.cuff]);
};

const snapshotEdits = (): HandEdits => {
  const { points, seamOrder, flipped, unpicked, joins, moves, sa, shape, symmetric, followSeams } = edits();
  return { edits: { points, seamOrder, flipped, unpicked, joins, moves, sa, shape, symmetric, followSeams }, extras };
};
const isEmpty = (h: HandEdits) => !h.extras.loop && !h.extras.patch && editsKey(h.edits) === editsKey(NO_EDITS);

/** Put these hand edits in force (without regenerating: the caller's sync does that). */
function restoreEdits(h: HandEdits) {
  extras = h.extras;
  // keep the user's toggles; the 2D undo history belonged to the other pattern, so it starts afresh
  usePatternEdits.setState({ ...h.edits, symmetric: edits().symmetric, followSeams: edits().followSeams, past: [], future: [] });
}

/** Clears the hand edits and extra pieces, keeping them for undo under `spec` (the spec they were made on). */
function clearEdits(spec: Spec | null) {
  const cur = snapshotEdits();
  if (isEmpty(cur)) return false;
  if (spec) stash.set(spec, cur);
  restoreEdits({ edits: NO_EDITS, extras: { loop: false, patch: false } });
  return true;
}

let installed: { set: Set; get: Get } | null = null;

/** A new design starts (new brief or import): the old design's hand edits and extra pieces don't carry over. */
export function newDesign() {
  if (!installed) return;
  if (clearEdits(installed.get().spec)) sync(installed.set, installed.get);
}

/** Call once after the store is created. Swaps the mock pieces for the engine's and keeps them in sync. */
export function installPatternSync(useStore: UseBoundStore<StoreApi<Store>>) {
  const { setState: set, getState: get } = useStore;
  installed = { set, get };
  const men = get().grading;
  // The size chart follows the garment: a dress, skirt or blouse is graded on the women's chart, the rest on the
  // men's. Switching chart keeps the size and takes that size's measurements from the new chart.
  const chartFor = (spec: Partial<Spec>) => (chartOf(spec.garment) === "women" ? WOMEN_GRADING : men) as StoreState["grading"];
  const applyChart = () => {
    const s = get(), grading = chartFor(s.spec);
    if (s.grading === grading) return false;
    set({ grading, measurements: { size: s.measurements.size, ...grading[s.measurements.size]! } });
    return true;
  };
  applyChart();
  sync(set, get, true);
  useStore.subscribe((s, prev) => {
    // Someone set selectedPieceId directly (the 3D's click): that piece alone is the selection.
    if (s.selectedPieceId !== prev.selectedPieceId && (s.selectedPieceId ? s.selectedPieceIds[0] !== s.selectedPieceId : s.selectedPieceIds.length > 0)) {
      set({ selectedPieceIds: s.selectedPieceId ? [s.selectedPieceId] : [], selectedPart: null });
      return;
    }
    if (s.spec !== prev.spec) {
      const back = stash.get(s.spec);
      if (back) {   // undo (or redo) to a spec whose edits were stashed: bring them back
        stash.set(prev.spec, snapshotEdits());
        restoreEdits(back);
      } else if (structureKey(s.spec) !== structureKey(prev.spec)) clearEdits(prev.spec);
    }
    if (s.spec !== prev.spec && chartOf(s.spec.garment) !== chartOf(prev.spec.garment) && applyChart()) return;   // that set syncs
    if (s.spec !== prev.spec || s.measurements !== prev.measurements) sync(set, get);
  });
  usePatternEdits.subscribe(() => sync(set, get));
}

/** Test hook: the extras the engine is using now. */
export const currentExtras = () => extras;
