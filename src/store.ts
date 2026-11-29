// The one app store (zustand). Starts from the mock pack so every panel renders before the real stages land.
// Owners: setters here are A's foundation. Command actions start as stubs; each owner replaces its own:
//   A: change_design, recolor, place_graphic, factory_pack   B: set_size, set_measurement, add_piece, remove_piece
//   C: render   A (edit loop): undo
// addGraphic is B's: the real placement lives in src/pattern/actions.ts with B's other actions.
import { create } from "zustand";
import type { Busy, Commands, Graphic, Measurements, PartName, Piece, Seam, Sketch, Spec, StoreState } from "./contract";

import { editActions } from "./voice/actions";

import mockSpec from "../mocks/spec.json";
import mockPieces from "../mocks/pieces_M.json";
import mockGrading from "../mocks/grading.json";
import mockLayout from "../mocks/layout.json";
import { openPack } from "./pack/snapshot";
import { installPatternSync, patternActions, type PatternActions } from "./pattern/actions";
import { nextUndoSeq } from "./pattern/edits";

const { size: _size, ...mMeasurements } = mockPieces.measurements;

export const initialState: StoreState = {
  brief: "",
  busy: { sketch: false, spec: false, transcribe: false },
  error: null,
  sketch: null,   // no placeholder drawing: the screens show an empty state until F13 has drawn something
  spec: mockSpec as Spec,
  measurements: { size: "M", ...mMeasurements } as Measurements,
  pieces: mockPieces.pieces as unknown as Piece[],
  seams: mockPieces.seams as unknown as Seam[],
  version: 0,
  changedPieceIds: [],
  selectedPieceId: null,
  selectedPieceIds: [],
  selectedPart: null,
  grading: mockGrading.sizes as StoreState["grading"],
  layout: { fabricWidthCm: mockLayout.fabricWidthCm, ...mockLayout.sizes.M },
  renderImage: null,
};

export interface Setters {
  setBrief(brief: string): void;
  setSketch(sketch: Sketch | null): void;
  setSpec(spec: Spec): void;
  setBusy(key: keyof Busy, on: boolean): void;
  setError(error: string | null): void;
  /** B owns this. Puts an F13 graphic on a pattern piece; returns the new graphic's id. */
  addGraphic(pieceId: string, svg: string, place?: Partial<Omit<Graphic, "id" | "svg">>): string;
}

/** Undo history (A, edit loop): snapshots of the design before each step. Not part of the contract. */
export interface Snapshot { brief: string; sketch: Sketch | null; spec: Spec; measurements: Measurements; pieces?: Piece[]; seq?: number }
export interface History {
  history: Snapshot[];
  /** Group everything until endStep() into one undo step. `withPieces` also snapshots B's pieces (graphics). */
  beginStep(withPieces?: boolean): void;
  endStep(): void;
}
const HISTORY_MAX = 50;

export type Store = StoreState & Setters & Commands & History & PatternActions;

const STUB = Symbol("stub");
const stub = <K extends keyof Commands>(name: K): Commands[K] => {
  const fn = (...args: unknown[]) => {
    console.warn(`[store] ${name} is a stub, not wired yet`, args);
    return Promise.resolve();
  };
  return Object.assign(fn, { [STUB]: true }) as unknown as Commands[K];
};
/** True while an action is still a placeholder (e.g. B's set_size before B lands). Survives minification. */
export const isStub = (fn: unknown): boolean => typeof fn === "function" && STUB in fn;

export const useStore = create<Store>()((set, get) => ({
  ...initialState,

  setBrief: (brief) => set({ brief }),
  setSketch: (sketch) => set({ sketch }),
  setSpec: (spec) => set({ spec }),
  setBusy: (key, on) => set((s) => ({ busy: { ...s.busy, [key]: on } })),
  setError: (error) => set({ error }),
  // A's actions (edit loop): src/voice/actions.ts
  change_design: (text: string) => editActions.change_design(text),
  recolor: (part: PartName, color: string) => editActions.recolor(part, color),
  place_graphic: (prompt: string, pieceId: string) => editActions.place_graphic(prompt, pieceId),
  // B: set_size, set_measurement, add_piece, remove_piece, addGraphic, updateGraphic, removeGraphic, selectPiece, makePattern
  ...patternActions(set, get),
  factory_pack: (language: string) => openPack(get(), language),   // Factory pack subchat
  render: async () => set({ renderImage: await (await import("./render/renderNow")).renderNow() }),   // C: src/render/renderNow.ts

  history: [],
  beginStep: (withPieces = false) => {
    if (hist.hold++ === 0) pushSnapshot(get(), withPieces);
  },
  endStep: () => {
    if (hist.hold === 0 || --hist.hold > 0) return;
    // A step that changed nothing (an error, a no-op) leaves no undo entry.
    const last = get().history.at(-1);
    const s = get();
    if (last && last.sketch === s.sketch && last.spec === s.spec && last.measurements === s.measurements && (!last.pieces || last.pieces === s.pieces)) {
      set({ history: s.history.slice(0, -1) });
    }
  },
  undo: () => {
    const s = get();
    const last = s.history.at(-1);
    if (!last) return;
    hist.restoring = true;
    set({
      history: s.history.slice(0, -1),
      brief: last.brief, sketch: last.sketch, spec: last.spec, measurements: last.measurements,
      ...(last.pieces ? { pieces: last.pieces, version: s.version + 1, changedPieceIds: s.pieces.map((p) => p.id) } : {}),
    });
    hist.restoring = false;
  },
}));

// ---- Undo history (A, edit loop) ----
// Every change to the sketch or spec is recorded, wherever it comes from (voice, buttons, the sketch panel's
// colour menu, a new design), so "undo that" always works. A whole design run (busy) is one step; a burst of
// changes (dragging a colour picker) within COALESCE_MS is one step.
const COALESCE_MS = 600;
// stableBrief: the brief that goes with the current sketch + spec (runDesign sets the new brief before it starts).
const hist = { hold: 0, restoring: false, busyStep: false, lastAuto: 0, stableBrief: initialState.brief };

function pushSnapshot(s: StoreState, withPieces: boolean) {
  const snap: Snapshot = { brief: s.brief, sketch: s.sketch, spec: s.spec, measurements: s.measurements, ...(withPieces ? { pieces: s.pieces } : {}), seq: nextUndoSeq() };
  useStore.setState((cur) => ({ history: [...cur.history, snap].slice(-HISTORY_MAX) }));
}

useStore.subscribe((s, prev) => {
  if (s.sketch !== prev.sketch || s.spec !== prev.spec) hist.stableBrief = s.brief;
  if (hist.restoring) return;
  const busy = s.busy.sketch || s.busy.spec;
  const wasBusy = prev.busy.sketch || prev.busy.spec;
  if (busy && !wasBusy) {
    if (hist.busyStep) return; // the pipeline went idle for a moment (sketch done -> spec starts): same step
    if (hist.hold > 0) return;
    hist.busyStep = true;
    hist.hold++;
    pushSnapshot({ ...prev, brief: hist.stableBrief }, true);
    return;
  }
  if (!busy && wasBusy && hist.busyStep) {
    // runDesign turns busy.sketch off and busy.spec on in the same tick: close the step only if still idle after it.
    queueMicrotask(() => {
      const now = useStore.getState();
      if (!hist.busyStep || now.busy.sketch || now.busy.spec) return;
      hist.busyStep = false;
      now.endStep();
    });
    return;
  }
  if (hist.hold > 0 || (s.sketch === prev.sketch && s.spec === prev.spec && s.measurements === prev.measurements)) return;
  const now = Date.now();
  if (now - hist.lastAuto > COALESCE_MS) pushSnapshot(prev, true);
  hist.lastAuto = now;
});

/** Restore a saved design (brief, sketch, spec, measurements, placed graphics) without recording an undo step. */
export function hydrateSaved(d: {
  brief: string;
  sketch: Sketch;
  spec: Spec;
  measurements?: Measurements;
  graphics?: Record<string, Graphic[]>;
}) {
  hist.restoring = true;
  try {
    useStore.setState({ brief: d.brief, sketch: d.sketch, spec: d.spec });
    if (d.measurements) useStore.setState({ measurements: d.measurements });
    if (d.graphics && Object.keys(d.graphics).length) {
      useStore.setState((s) => ({
        pieces: s.pieces.map((p) => (d.graphics![p.id] ? { ...p, graphics: d.graphics![p.id] } : p)),
        version: s.version + 1,
      }));
    }
    hist.stableBrief = d.brief;
  } finally {
    hist.restoring = false;
  }
}

// B: swap the mock pieces for the pattern engine's, and rebuild them whenever spec or measurements change.
installPatternSync(useStore);

/** Non-React access: `store().setBrief(...)`, always the current state. */
export const store = () => useStore.getState();
