// Autosave the current design in this browser (localStorage), so a mistaken refresh does not lose it. Saves the brief,
// the F13 drawing, the spec, measurements and placed graphics (the pattern is rebuilt from them; hand edits are not kept).
// A refresh on a work screen (/sketch, /pattern, /studio) brings it back at once; the start page offers "Continue"
// instead, so starting fresh stays fresh (and a new design is not stacked on an old one). Owned by A (Glass UI).
import { z } from "zod";
import type { Graphic, Measurements, Sketch, Spec } from "../contract";
import { SpecSchema } from "../spec/schema";
import { hydrateSaved, useStore } from "../store";

const KEY = "f13shion.design.v1";

const MeasurementsSchema = z.object({
  size: z.enum(["XS", "S", "M", "L", "XL"]),
  chest: z.number().positive(),
  neck: z.number().positive(),
  backLength: z.number().positive(),
  shoulder: z.number().positive(),
  sleeve: z.number().positive(),
  wrist: z.number().positive(),
  waist: z.number().positive().optional(),
  hip: z.number().positive().optional(),
  hipDepth: z.number().positive().optional(),
  rise: z.number().positive().optional(),
  inseam: z.number().positive().optional(),
});

const GraphicSchema = z.object({
  id: z.string().min(1),
  svg: z.string().min(1),
  x: z.number().finite(),
  y: z.number().finite(),
  widthCm: z.number().positive(),
  rotateDeg: z.number().finite(),
});

const SketchSchema = z.object({
  svg: z.string().min(1),
  parts: z.record(z.string(), z.array(z.string())),
  source: z.enum(["f13", "import"]).optional(),
  request: z.string().optional(),
});

interface Saved {
  brief: string;
  sketch: Sketch;
  spec: Spec;
  measurements?: Measurements;
  graphics?: Record<string, Graphic[]>;
  at: number;
}

export function savedDesign(): Saved | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") return null;
    if (typeof raw.brief !== "string" || !raw.brief.trim()) return null;
    const sketch = SketchSchema.safeParse(raw.sketch);
    const spec = SpecSchema.safeParse(raw.spec);
    if (!sketch.success || !spec.success) return null;
    const meas = raw.measurements !== undefined ? MeasurementsSchema.safeParse(raw.measurements) : null;
    const gfx = raw.graphics !== undefined ? z.record(z.string(), z.array(GraphicSchema)).safeParse(raw.graphics) : null;
    return {
      brief: raw.brief,
      sketch: sketch.data as Sketch,
      spec: spec.data,
      ...(meas?.success ? { measurements: meas.data } : {}),
      ...(gfx?.success ? { graphics: gfx.data } : {}),
      at: typeof raw.at === "number" ? raw.at : Date.now(),
    };
  } catch { return null; }
}

export function restoreSaved(): boolean {
  const d = savedDesign();
  if (!d || useStore.getState().brief) return false;
  hydrateSaved(d);
  return true;
}

export function installAutosave(): () => void {
  if (location.pathname.replace(/\/$/, "") !== "") restoreSaved();
  let t: ReturnType<typeof setTimeout> | undefined;
  const unsub = useStore.subscribe((s, prev) => {
    if (s.brief === prev.brief && s.sketch === prev.sketch && s.spec === prev.spec && s.measurements === prev.measurements && s.pieces === prev.pieces) return;
    if (s.busy.sketch || !s.brief || !s.sketch) return;
    clearTimeout(t);
    t = setTimeout(() => {
      const st = useStore.getState();
      if (!st.brief || !st.sketch) return;
      const graphics: Record<string, Graphic[]> = {};
      for (const p of st.pieces) if (p.graphics.length) graphics[p.id] = p.graphics;
      try {
        localStorage.setItem(KEY, JSON.stringify({
          brief: st.brief,
          sketch: st.sketch,
          spec: st.spec,
          measurements: st.measurements,
          ...(Object.keys(graphics).length ? { graphics } : {}),
          at: Date.now(),
        }));
      } catch { /* full or blocked: skip */ }
    }, 800);
  });
  return () => { clearTimeout(t); unsub(); };
}
