// Sketch edits that write the spec, so B's 2D pattern and C's 3D follow. Usable from anywhere (no React).
import type { PartName, Print } from "../contract";
import { store } from "../store";
import { contrast, defaultPrint } from "./prints";

/** Set spec.colors[part]. If the part has a print, its base colour follows. */
export function recolorPart(part: PartName, color: string) {
  const { spec, setSpec } = store();
  const prev = spec.prints[part];
  setSpec({
    ...spec,
    colors: { ...spec.colors, [part]: color },
    prints: prev ? { ...spec.prints, [part]: { ...prev, colors: [color, prev.colors[1] ?? contrast(color)] } } : spec.prints,
  });
}

/** Set or clear spec.prints[part]. `base` is the colour to print on when the spec has none for the part. */
export function setPartPrint(part: PartName, type: Print["type"] | null, base = "#ffffff") {
  const { spec, setSpec } = store();
  const prints = { ...spec.prints };
  if (type) prints[part] = defaultPrint(type, spec.colors[part] ?? base);
  else delete prints[part];
  setSpec({ ...spec, prints });
}
