// The one app store (zustand). Starts from the mock pack so every panel renders before the real stages land.
// Owners: setters here are A's foundation. Command actions start as stubs; each owner replaces its own:
//   A: change_design, recolor, place_graphic, factory_pack   B: set_size, set_measurement, add_piece, remove_piece
//   C: render
import { create } from "zustand";
import type { Busy, Commands, Measurements, PartName, Piece, Seam, Size, Sketch, Spec, StoreState } from "./contract";

import mockSpec from "../mocks/spec.json";
import mockSketchSvg from "../mocks/sketch.svg?raw";
import mockSketchParts from "../mocks/sketch_parts.json";
import mockPieces from "../mocks/pieces_M.json";
import mockGrading from "../mocks/grading.json";
import mockLayout from "../mocks/layout.json";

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
}

export type Store = StoreState & Setters & Commands;

const stub = (name: keyof Commands) => (...args: unknown[]) => {
  console.warn(`[store] ${name} is a stub, not wired yet`, args);
};

export const useStore = create<Store>()((set) => ({
  ...initialState,

  setBrief: (brief) => set({ brief }),
  setSketch: (sketch) => set({ sketch }),
  setSpec: (spec) => set({ spec }),
  setBusy: (key, on) => set((s) => ({ busy: { ...s.busy, [key]: on } })),
  setError: (error) => set({ error }),

  change_design: async (text: string) => stub("change_design")(text),
  recolor: (part: PartName, color: string) => stub("recolor")(part, color),
  place_graphic: async (prompt: string, pieceId: string) => stub("place_graphic")(prompt, pieceId),
  set_size: (size: Size) => stub("set_size")(size),
  set_measurement: (name, cm) => stub("set_measurement")(name, cm),
  add_piece: (type) => stub("add_piece")(type),
  remove_piece: (id) => stub("remove_piece")(id),
  factory_pack: async (language: string) => stub("factory_pack")(language),
  render: async () => stub("render")(),
}));

/** Non-React access: `store().setBrief(...)`, always the current state. */
export const store = () => useStore.getState();
