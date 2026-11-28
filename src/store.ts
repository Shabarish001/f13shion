// The one app store (zustand). Starts from the mock pack so every panel renders before the real stages land.
// Owners: setters here are A's foundation. Command actions start as stubs; each owner replaces its own:
//   A: change_design, recolor, place_graphic, factory_pack   B: set_size, set_measurement, add_piece, remove_piece
//   C: render   A (edit loop): undo
// addGraphic is B's: a simple default (centre of the piece, 8 cm wide) so A's place_graphic works before B lands.
import { create } from "zustand";
import type { Busy, Commands, Graphic, Measurements, PartName, Piece, Seam, Size, Sketch, Spec, StoreState } from "./contract";

import mockSpec from "../mocks/spec.json";
import mockSketchSvg from "../mocks/sketch.svg?raw";
import mockSketchParts from "../mocks/sketch_parts.json";
import mockPieces from "../mocks/pieces_M.json";
import mockGrading from "../mocks/grading.json";
import mockLayout from "../mocks/layout.json";
import { openPack } from "./pack/snapshot";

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

export type Store = StoreState & Setters & Commands;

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
  addGraphic: (pieceId, svg, place = {}) => {
    const piece = get().pieces.find((p) => p.id === pieceId);
    if (!piece) throw new Error(`No piece "${pieceId}"`);
    const [x0, y0, x1, y1] = piece.bbox;
    const g: Graphic = {
      id: `g${Date.now().toString(36)}`, svg,
      x: (x0 + x1) / 2, y: (y0 + y1) / 3, widthCm: 8, rotateDeg: 0, ...place,
    };
    set((s) => ({
      pieces: s.pieces.map((p) => (p.id === pieceId ? { ...p, graphics: [...p.graphics, g] } : p)),
      version: s.version + 1,
      changedPieceIds: [pieceId],
    }));
    return g.id;
  },

  change_design: stub("change_design"),
  recolor: stub("recolor"),
  place_graphic: stub("place_graphic"),
  set_size: stub("set_size"),
  set_measurement: stub("set_measurement"),
  add_piece: stub("add_piece"),
  remove_piece: stub("remove_piece"),
  factory_pack: (language: string) => openPack(get(), language),   // Factory pack subchat
  render: stub("render"),
  undo: stub("undo"),
}));

/** Non-React access: `store().setBrief(...)`, always the current state. */
export const store = () => useStore.getState();
