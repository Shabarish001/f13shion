// The command bar's own UI state (not part of the shared store): what the bar is doing right now,
// so submitText() and import can be called from anywhere and the bar still shows progress.
import { create } from "zustand";

export type BarTask = null | "routing" | "importing";

interface BriefUi {
  task: BarTask;
  /** Text the bar's input should show (set by voice, chips, import); the input reads and clears it. */
  draft: string | null;
  setTask(task: BarTask): void;
  setDraft(text: string | null): void;
}

export const useBriefUi = create<BriefUi>()((set) => ({
  task: null,
  draft: null,
  setTask: (task) => set({ task }),
  setDraft: (draft) => set({ draft }),
}));

export const briefUi = () => useBriefUi.getState();
