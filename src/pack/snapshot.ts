// What the pack is made from: a snapshot of the store, handed from the app tab to the /pack tab.
// factory_pack(language) saves it to localStorage and opens /pack?lang=<code>. /pack with no snapshot uses the
// store's own state (the mock pack), and says so.
import { currentExtras } from "../pattern/actions";
import { edits, type EditsData } from "../pattern/edits";
import type { Extras } from "../pattern/engine";
import { useSketchUi } from "../sketch/state";
import type { Layout, Measurements, Piece, Seam, Size, Sketch, Spec, StoreState } from "../contract";

export interface PackInput {
  brief: string;
  spec: Spec;
  sketch: Pick<Sketch, "svg" | "request" | "source"> | null;
  backSketchSvg?: string | null;
  measurements: Measurements;
  grading: StoreState["grading"];
  layout: Layout | null;
  pieces: Piece[];
  seams: Seam[];
  renderImage: string | null;
  savedAt: string;
  /** Where the user dragged pieces in the cutting layout (B's edits().moves), so the pack's marker is theirs. */
  moves?: Record<string, [number, number]>;
  edits?: EditsData;
  extras?: Extras;
}

const KEY = "f13shion.pack";

export function snapshotOf(s: StoreState): PackInput {
  const { points, seamOrder, flipped, unpicked, joins, moves, sa, shape, symmetric, followSeams } = edits();
  return {
    brief: s.brief, spec: s.spec,
    sketch: s.sketch ? { svg: s.sketch.svg, request: s.sketch.request, source: s.sketch.source } : null,
    backSketchSvg: useSketchUi.getState().back?.sketch.svg ?? null,
    measurements: s.measurements, grading: s.grading, layout: s.layout,
    pieces: s.pieces, seams: s.seams, renderImage: s.renderImage, savedAt: new Date().toISOString(),
    moves: moves as Record<string, [number, number]>,
    edits: { points, seamOrder, flipped, unpicked, joins, moves, sa, shape, symmetric, followSeams },
    extras: currentExtras(),
  };
}

/** Saves the snapshot. Returns false when the browser refused it even without the render image. */
export function saveSnapshot(input: PackInput): boolean {
  for (const candidate of [input, { ...input, renderImage: null }, { ...input, renderImage: null, backSketchSvg: null }]) {
    try { localStorage.setItem(KEY, JSON.stringify(candidate)); return true; } catch { /* quota: try smaller */ }
  }
  return false;
}

export function loadSnapshot(): PackInput | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const j = JSON.parse(raw) as PackInput;
    return j && j.spec && Array.isArray(j.pieces) ? j : null;
  } catch { return null; }
}

/** The `factory_pack` command: open the printable pack for this design in a new tab. */
export async function openPack(state: StoreState, language: string): Promise<void> {
  const lang = (language || "en").trim();
  saveSnapshot(snapshotOf(state));
  const url = `/pack?lang=${encodeURIComponent(lang)}`;
  const tab = window.open(url, "_blank");
  if (!tab) window.location.assign(url);   // popup blocked: open it here
}

export const SIZES: Size[] = ["XS", "S", "M", "L", "XL"];
