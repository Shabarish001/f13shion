// Local 3D view options (not the contract, not the store): fit map, compare sizes, how F13 graphics look.
import { create } from "zustand";
import type { Size } from "../contract";
import type { GraphicMode } from "./graphics";

export const useView3D = create<{ fitMap: boolean; compare: Size | null; graphics: GraphicMode }>(() => ({
  fitMap: false, compare: null, graphics: "print",
}));
