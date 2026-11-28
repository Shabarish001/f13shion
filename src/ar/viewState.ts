// Which camera view the panel last chose (null once someone turns the 3D by hand).
import { create } from "zustand";

export type ViewName = "front" | "back" | "side" | "three-quarter";

export const useViewState = create<{ active: ViewName | null }>(() => ({ active: null }));
