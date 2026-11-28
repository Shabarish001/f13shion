// The one place where the stages meet. Owned by A (orchestrator).
//   runDesign(brief): words -> F13 sketch -> spec
//   runImport(file):  user's SVG / image -> sketch + brief -> spec
import type { Sketch } from "./contract";
import { store } from "./store";
import { generateSketch } from "./sketch/generate";
import { importSketch } from "./sketch/import";
import { requestSpec } from "./spec/generate";
import type { SpecConflict } from "./spec/generate";
import { newDesign } from "./pattern/actions";
import { create } from "zustand";

/** Where the brief and the drawing disagree on the last design (the spec follows the brief). UI-only state. */
export const useConflicts = create<{ list: SpecConflict[] }>(() => ({ list: [] }));

async function specFor(brief: string, parts: Sketch["parts"]) {
  store().setBusy("spec", true);
  // On a warning the route fell back to defaults: keep the current design and say so.
  const { spec, warning, conflicts } = await requestSpec(brief, parts);
  if (warning) store().setError(warning);
  else {
    newDesign();   // B: the previous design's hand edits and extra pieces don't carry over (undo brings them back)
    store().setSpec(spec);
    useConflicts.setState({ list: conflicts ?? [] });
  }
}

async function run(stage: () => Promise<{ sketch: Sketch; brief: string }>) {
  store().setError(null);
  useConflicts.setState({ list: [] });
  try {
    store().setBusy("sketch", true);
    const { sketch, brief } = await stage();
    store().setBrief(brief);
    store().setSketch(sketch);
    store().setBusy("sketch", false);
    await specFor(brief, sketch.parts);
  } catch (e) {
    store().setError(e instanceof Error ? e.message : String(e));
  } finally {
    store().setBusy("sketch", false);
    store().setBusy("spec", false);
  }
}

export function runDesign(brief: string) {
  store().setBrief(brief);
  return run(async () => ({ sketch: await generateSketch(brief), brief }));
}

export function runImport(file: File) {
  return run(() => importSketch(file));
}
