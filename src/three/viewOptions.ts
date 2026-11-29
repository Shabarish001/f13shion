// Local 3D view options (not the contract, not the store): fit map, compare sizes, how F13 graphics look.
import { create } from "zustand";
import type { Size } from "../contract";
import type { GraphicMode } from "./graphics";
import type { PoseName } from "./scene";

export const useView3D = create<{ fitMap: boolean; compare: Size | null; graphics: GraphicMode; pose: PoseName; runway: boolean; wireframe: boolean }>(() => ({
  fitMap: false, compare: null, graphics: "print", pose: "down", runway: false, wireframe: false,
}));
