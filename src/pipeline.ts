// The one place where the stages meet. Owned by A (orchestrator).
//   runDesign(brief): words -> F13 sketch -> spec
//   runImport(file):  user's SVG / image -> sketch + brief -> spec
import { briefPrintMotif } from "./voice/tools";
import { putF13Print } from "./pattern/printTile";
import type { PartName, Sketch, Spec } from "./contract";
import { store } from "./store";
import { partColour } from "./sketch/colours";
import { generateSketch } from "./sketch/generate";
import { importSketch } from "./sketch/import";
import { detectGarment } from "./sketch/request";
import { requestSpec } from "./spec/generate";
import type { SpecConflict } from "./spec/generate";
import { DEFAULT_COLOR, norm } from "./spec/schema";
import { DEFAULT_FABRIC, GARMENT_RULES, PART_NAMES } from "./spec/vocab";
import { newDesign } from "./pattern/actions";
import { create } from "zustand";

/** The last design that failed to draw, so the UI can offer Retry. UI-only state. */
export const useLastFail = create<{ brief: string | null }>(() => ({ brief: null }));

/** Where the brief and the drawing disagree on the last design (the spec follows the brief). UI-only state. */
export const useConflicts = create<{ list: SpecConflict[] }>(() => ({ list: [] }));

let runSeq = 0;
let settledBrief = store().brief;

function fallbackSpec(brief: string, sketch: Sketch): Spec {
  const garment = detectGarment(brief) ?? "shirt";
  const R = GARMENT_RULES[garment];
  const has = (p: PartName) => Boolean(sketch.parts[p]?.length);
  const colors: Spec["colors"] = {};
  let mainColor: string | undefined;
  for (const p of [...R.core, ...R.optional]) {
    const hex = has(p) ? norm(partColour(sketch.svg, sketch.parts[p])) : null;
    if (hex) {
      colors[p] = hex;
      if (!mainColor && R.core.includes(p)) mainColor = hex;
    }
  }
  const fallback = mainColor ?? colors.body ?? colors.bodice ?? colors.skirt ?? colors.leg ?? DEFAULT_COLOR;
  for (const p of R.core) if (!colors[p]) colors[p] = fallback;
  for (const p of Object.keys(sketch.parts) as PartName[]) {
    if ((PART_NAMES as readonly string[]).includes(p) && has(p) && !colors[p]) {
      colors[p] = norm(partColour(sketch.svg, sketch.parts[p])) ?? fallback;
    }
  }
  const sleeve = !R.sleeves || !has("sleeve") ? "none" : "long";
  const collar = !R.collar || !has("collar") ? "none" : "button-down";
  const cuff = !R.cuff || sleeve === "none" || !has("cuff") ? "none" : "barrel-2";
  const pocket = !R.chestPocket || !has("pocket") ? "none" : "chest";
  return {
    brief,
    garment,
    collar,
    pocket,
    cuff,
    sleeve,
    fit: "regular",
    fabric: DEFAULT_FABRIC[garment],
    colors,
    prints: {},
    features: {},
  };
}

async function specFor(brief: string, sketch: Sketch, hadDesign: boolean, seq: number) {
  store().setBusy("spec", true);
  // On a warning the route fell back to defaults: keep the current design (or synthesize a matching first spec) and say so.
  const { spec, warning, conflicts } = await requestSpec(brief, sketch.parts);
  if (seq !== runSeq) return;
  if (warning) {
    store().setError(warning);
    if (!hadDesign) {
      newDesign();
      store().setSpec(fallbackSpec(brief, sketch));
    }
  } else {
    newDesign();   // B: the previous design's hand edits and extra pieces don't carry over (undo brings them back)
    store().setSpec(spec);
    // A figurative print in the brief ("black floral crepe dress") becomes the fabric's F13 repeat tile, so the
    // pattern, the 3D and the factory pack carry the same print the sketch shows.
    const motif = briefPrintMotif(brief);
    if (motif && !Object.values(store().spec.prints ?? {}).some((p) => p?.type === "f13")) {
      void putF13Print("all", motif).catch((e) => console.warn("[print]", e));
    }
    useConflicts.setState({ list: conflicts ?? [] });
  }
}

async function run(stage: () => Promise<{ sketch: Sketch; brief: string }>, onFail?: () => void) {
  const seq = ++runSeq;
  const hadDesign = Boolean(store().sketch);
  store().setError(null);
  useLastFail.setState({ brief: null });
  useConflicts.setState({ list: [] });
  let drawn = false;
  try {
    store().setBusy("sketch", true);
    const { sketch, brief } = await stage();
    if (seq !== runSeq) return;
    drawn = true;
    settledBrief = brief;
    store().setBrief(brief);
    store().setSketch(sketch);
    store().setBusy("sketch", false);
    await specFor(brief, sketch, hadDesign, seq);
  } catch (e) {
    if (seq !== runSeq) return;
    if (!drawn) onFail?.();   // the drawing failed (a later spec failure keeps the new drawing and its brief)
    store().setError(e instanceof Error ? e.message : String(e));
  } finally {
    if (seq === runSeq) {
      store().setBusy("sketch", false);
      store().setBusy("spec", false);
    }
  }
}

export function runDesign(brief: string) {
  if (!store().busy.sketch && !store().busy.spec) settledBrief = store().brief;
  store().setBrief(brief);
  // On failure the previous design stays as it was (its brief included), and Retry is offered for the new one.
  return run(async () => ({ sketch: await generateSketch(brief), brief }), () => {
    store().setBrief(settledBrief);
    useLastFail.setState({ brief });
  });
}

export function runImport(file: File) {
  return run(() => importSketch(file));
}
