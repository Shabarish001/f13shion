// The one place where the stages meet: brief -> sketch -> spec. Owned by A (orchestrator).
import { store } from "./store";
import { generateSketch } from "./sketch/generate";
import { requestSpec } from "./spec/generate";

export async function runDesign(brief: string) {
  const s = store();
  s.setBrief(brief);
  s.setError(null);
  try {
    s.setBusy("sketch", true);
    const sketch = await generateSketch(brief);           // Sketch subchat
    store().setSketch(sketch);
    store().setBusy("sketch", false);

    store().setBusy("spec", true);
    // Spec subchat. On a warning the route fell back to defaults: keep the current design and say so.
    const { spec, warning } = await requestSpec(brief, sketch.parts);
    if (warning) store().setError(warning);
    else store().setSpec(spec);
  } catch (e) {
    store().setError(e instanceof Error ? e.message : String(e));
  } finally {
    store().setBusy("sketch", false);
    store().setBusy("spec", false);
  }
}
