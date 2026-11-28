// The one app store (zustand). Starts from the mock pack so every panel renders before the real stages land.
// Owners: setters here are A's foundation. Command actions start as stubs; each owner replaces its own:
//   A: change_design, recolor, place_graphic, factory_pack   B: set_size, set_measurement, add_piece, remove_piece
//   C: render   A (edit loop): undo
// addGraphic is B's: the real placement lives in src/pattern/actions.ts with B's other actions.
import { create } from "zustand";
import type { Busy, Commands, Graphic, Measurements, PartName, Piece, Seam, Sketch, Spec, StoreState } from "./contract";

import mockSpec from "../mocks/spec.json";
import mockSketchSvg from "../mocks/sketch.svg?raw";
import mockSketchParts from "../mocks/sketch_parts.json";
import mockPieces from "../mocks/pieces_M.json";
import mockGrading from "../mocks/grading.json";
import mockLayout from "../mocks/layout.json";
import { openPack } from "./pack/snapshot";
import { installPatternSync, patternActions, type PatternActions } from "./pattern/actions";

// mocks/sketch_parts.json uses F13's own part names; fold them into PartName for the starting sketch.
const MOCK_ALIASES: Record<string, PartName | null> = {
  body: "body", "shirt interior": "body", sleeve: "sleeve", cuff: "cuff", collar: "collar",
  "button-down tab": "placket", button: null,
};
function mockSketch(): Sketch {
  const parts: Sketch["parts"] = {};
  for (const [name, ids] of Object.entries(mockSketchParts["sketch.svg"])) {
    const part = MOCK_ALIASES[name];
    if (part) parts[part] = [...(parts[part] ?? []), ...ids];
  }
  return { svg: mockSketchSvg, parts };
}

const { size: _size, ...mMeasurements } = mockPieces.measurements;

export const initialState: StoreState = {
  brief: "",
  busy: { sketch: false, spec: false, transcribe: false },
  error: null,
  sketch: mockSketch(),
  spec: mockSpec as Spec,
  measurements: { size: "M", ...mMeasurements } as Measurements,
  pieces: mockPieces.pieces as unknown as Piece[],
  seams: mockPieces.seams as unknown as Seam[],
  version: 0,
  changedPieceIds: [],
  selectedPieceId: null,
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

export type Store = StoreState & Setters & Commands & PatternActions;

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
  change_design: stub("change_design"),
  recolor: stub("recolor"),
  place_graphic: stub("place_graphic"),
  // B: set_size, set_measurement, add_piece, remove_piece, addGraphic, updateGraphic, removeGraphic, selectPiece, makePattern
  ...patternActions(set, get),
  factory_pack: (language: string) => openPack(get(), language),   // Factory pack subchat
  render: stub("render"),
  undo: stub("undo"),
}));

// B: swap the mock pieces for the pattern engine's, and rebuild them whenever spec or measurements change.
installPatternSync(useStore);

/** Non-React access: `store().setBrief(...)`, always the current state. */
export const store = () => useStore.getState();
