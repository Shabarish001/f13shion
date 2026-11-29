// What the pack is made from: a snapshot of the store, handed from the app tab to the /pack tab.
// factory_pack(language) saves it to localStorage and opens /pack?lang=<code>. /pack with no snapshot uses the
// store's own state (the mock pack), and says so.
import { edits } from "../pattern/edits";
import type { Layout, Measurements, Piece, Seam, Size, Sketch, Spec, StoreState } from "../contract";

export interface PackInput {
  brief: string;
  spec: Spec;
  sketch: Pick<Sketch, "svg" | "request" | "source"> | null;
  measurements: Measurements;
  grading: StoreState["grading"];
  layout: Layout | null;
  pieces: Piece[];
  seams: Seam[];
  renderImage: string | null;
  savedAt: string;
  /** Where the user dragged pieces in the cutting layout (B's edits().moves), so the pack's marker is theirs. */
  moves?: Record<string, [number, number]>;
}

const KEY = "f13shion.pack";

export function snapshotOf(s: StoreState): PackInput {
  return {
    brief: s.brief, spec: s.spec,
    sketch: s.sketch ? { svg: s.sketch.svg, request: s.sketch.request, source: s.sketch.source } : null,
    measurements: s.measurements, grading: s.grading, layout: s.layout,
    pieces: s.pieces, seams: s.seams, renderImage: s.renderImage, savedAt: new Date().toISOString(),
    moves: edits().moves as Record<string, [number, number]>,
  };
}

/** Saves the snapshot. Returns false when the browser refused it even without the render image. */
export function saveSnapshot(input: PackInput): boolean {
  for (const candidate of [input, { ...input, renderImage: null }]) {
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
