// Region select and graphic handles: UI state that belongs to the sketch's region tool only (not the contract).
//   mode "region": a drag on the sketch draws a box; the box becomes a draft region with a card ("put the logo here").
//   regions: the boxes the user commented, kept as pins on the drawing (like the versions' comment pins).
//   selected: the graphic whose handles show (click a graphic on the sketch, or the co-pilot acting on it).
//   labels: what each graphic is ("logo", "bee"), so "make the bee bigger" finds it.
import { create } from "zustand";
import type { PartName } from "../contract";

/** A box on one view of the drawing, in drawing (SVG user) units. */
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** Where a box on the drawing lands on the pattern. */
export interface Target {
  view: "front" | "back";
  rect: Rect;
  part: PartName;
  pieceId: string;
  /** Centre of the box and its width / height on the piece, in cm (piece coordinates). */
  x: number; y: number; widthCm: number; heightCm: number;
  /** "left chest", "back", "right sleeve": for labels and for the model ("add a pocket here"). */
  where: string;
}

export interface Region {
  n: number;
  target: Target;
  text: string;
  status: "working" | "done" | "failed";
  note?: string;
  at: number;
  /** The design it was made on (pins of an older design don't show). */
  brief: string;
}

interface RegionUi {
  mode: "off" | "region";
  draft: Target | null;
  regions: Region[];
  open: number | null;
  selected: { pieceId: string; graphicId: string } | null;
  labels: Record<string, string>;
  last: string | null;
  /** graphic id -> the id of the placement it came in ("two flowers": both share one), so "make them bigger" acts on all */
  groups: Record<string, string>;
  /** the graphic the user clicked (its handles): commands then act on it alone, not on its group */
  picked: string | null;
}

export const useRegion = create<RegionUi>()(() => ({ mode: "off", draft: null, regions: [], open: null, selected: null, labels: {}, last: null, groups: {}, picked: null }));
export const region = () => useRegion.getState();
export const setRegion = (p: Partial<RegionUi>) => useRegion.setState(p);
