// Autosave the current design in this browser (localStorage), so a mistaken refresh does not lose it. Saves the brief,
// the F13 drawing, the spec, measurements, placed graphics, and pattern editor hand edits.
// A refresh on a work screen (/sketch, /pattern, /studio) brings it back at once; the start page offers "Continue"
// instead, so starting fresh stays fresh (and a new design is not stacked on an old one). Owned by A (Glass UI).
import { z } from "zod";
import type { Graphic, Measurements, Sketch, Spec } from "../contract";
import { NO_EDITS, edits, hasEdits, usePatternEdits, type EditsData } from "../pattern/edits";
import { SpecSchema } from "../spec/schema";
import { hydrateSaved, useStore } from "../store";
import { ensureV1 } from "../versions/store";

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

const VecSchema = z.tuple([z.number().finite(), z.number().finite()]);
const SideSchema = z.object({ piece: z.string().min(1), start: z.number().int().nonnegative(), end: z.number().int().nonnegative(), dir: z.union([z.literal(1), z.literal(-1)]) });
const ShapeOpSchema = z.union([
  z.object({ piece: z.string().min(1), n: z.number().int().positive(), ins: z.object({ seg: z.number().int().nonnegative(), t: z.number().finite() }) }),
  z.object({ piece: z.string().min(1), n: z.number().int().positive(), del: z.number().int().nonnegative() }),
  z.object({ piece: z.string().min(1), n: z.number().int().positive(), dart: z.object({ seg: z.number().int().nonnegative(), t: z.number().finite(), len: z.number().positive(), w: z.number().positive() }) }),
]);
const PatternEditsSchema = z.object({
  points: z.record(z.string(), z.object({ n: z.number().int().positive(), d: z.record(z.string(), VecSchema) })),
  seamOrder: z.record(z.string(), z.number().int()),
  flipped: z.array(z.string()),
  unpicked: z.array(z.string()),
  joins: z.array(z.object({ id: z.string().min(1), order: z.number().int(), a: SideSchema, b: SideSchema, na: z.number().int().positive(), nb: z.number().int().positive() })),
  moves: z.record(z.string(), VecSchema),
  sa: z.record(z.string(), z.object({ n: z.number().int().positive(), d: z.record(z.string(), z.number().nonnegative()) })),
  shape: z.array(ShapeOpSchema),
  symmetric: z.boolean(),
  followSeams: z.boolean(),
});

interface Saved {
  brief: string;
  sketch: Sketch;
  spec: Spec;
  measurements?: Measurements;
  graphics?: Record<string, Graphic[]>;
  patternEdits?: EditsData;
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
    const pe = raw.patternEdits !== undefined ? PatternEditsSchema.safeParse(raw.patternEdits) : null;
    return {
      brief: raw.brief,
      sketch: sketch.data as Sketch,
      spec: spec.data,
      ...(meas?.success ? { measurements: meas.data } : {}),
      ...(gfx?.success ? { graphics: gfx.data } : {}),
      ...(pe?.success ? { patternEdits: pe.data as EditsData } : {}),
      at: typeof raw.at === "number" ? raw.at : Date.now(),
    };
  } catch { return null; }
}

export function restoreSaved(): boolean {
  const d = savedDesign();
  if (!d || useStore.getState().brief) return false;
  usePatternEdits.setState({ ...NO_EDITS, ...(d.patternEdits ?? {}), past: [], future: [] });
  hydrateSaved(d);
  ensureV1();
  return true;
}

export function installAutosave(): () => void {
  if (location.pathname.replace(/\/$/, "") !== "") restoreSaved();
  let t: ReturnType<typeof setTimeout> | undefined;
  const unsub = useStore.subscribe((s, prev) => {
    if (s.brief === prev.brief && s.sketch === prev.sketch && s.spec === prev.spec && s.measurements === prev.measurements && s.pieces === prev.pieces && s.seams === prev.seams && s.layout === prev.layout) return;
    if (s.busy.sketch || !s.brief || !s.sketch) return;
    clearTimeout(t);
    t = setTimeout(() => {
      const st = useStore.getState();
      if (!st.brief || !st.sketch) return;
      const graphics: Record<string, Graphic[]> = {};
      for (const p of st.pieces) if (p.graphics.length) graphics[p.id] = p.graphics;
      const ed = edits();
      const patternEdits: EditsData | undefined = hasEdits(ed)
        ? { points: ed.points, seamOrder: ed.seamOrder, flipped: ed.flipped, unpicked: ed.unpicked, joins: ed.joins, moves: ed.moves, sa: ed.sa, shape: ed.shape, symmetric: ed.symmetric, followSeams: ed.followSeams }
        : undefined;
      try {
        localStorage.setItem(KEY, JSON.stringify({
          brief: st.brief,
          sketch: st.sketch,
          spec: st.spec,
          measurements: st.measurements,
          ...(Object.keys(graphics).length ? { graphics } : {}),
          ...(patternEdits ? { patternEdits } : {}),
          at: Date.now(),
        }));
      } catch { /* full or blocked: skip */ }
    }, 800);
  });
  return () => { clearTimeout(t); unsub(); };
}
