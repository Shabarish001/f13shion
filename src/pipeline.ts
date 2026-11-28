// The one place where the stages meet: brief -> sketch -> spec. Owned by A (orchestrator).
import { store } from "./store";
import { generateSketch } from "./sketch/generate";
import { generateSpec } from "./spec/generate";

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
    const spec = await generateSpec(brief, sketch.parts); // Spec subchat
    store().setSpec(spec);
  } catch (e) {
    store().setError(e instanceof Error ? e.message : String(e));
  } finally {
    store().setBusy("sketch", false);
    store().setBusy("spec", false);
  }
}
