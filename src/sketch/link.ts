// The sketch side of "click a part and see it everywhere" (mapping in partLink.ts):
//  - selectPartAt: a click on a part of the drawing selects all of that part's pieces (store.selectPart: collar =
//    collar + collar stand, sleeve = both sleeves), the side clicked first, so the pattern editor and the 3D
//    highlight them too;
//  - useSelectionHighlight: whenever store.selectedPieceId changes (from here, the pattern or the 3D), outline
//    that piece's part in the drawing (class "sel"), and clear it when nothing is selected.
import { useLayoutEffect, type RefObject } from "react";
import type { PartName, Sketch } from "../contract";
import { store, useStore } from "../store";
import { groupsForPiece, partForPiece, pieceForPart, piecesForPart, sideAt } from "./partLink";
import type { View } from "./request";

/** The drawing's horizontal extent on screen: the union of its visible component groups. */
function extent(svg: Element): { centre: number; width: number } | null {
  let x0 = Infinity, x1 = -Infinity;
  for (const g of svg.querySelectorAll('g[id^="component-"]')) {
    const r = g.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    x0 = Math.min(x0, r.left); x1 = Math.max(x1, r.right);
  }
  return x1 > x0 ? { centre: (x0 + x1) / 2, width: x1 - x0 } : null;
}

/** Select the piece for `part`, clicked at screen x (or on `el`, for keyboard and chips). Returns its id. */
export function selectPartAt(part: PartName, host: Element | null, at: { x?: number; el?: Element | null }, view: View): string | null {
  const svg = host?.querySelector("svg");
  const ext = svg ? extent(svg) : null;
  const r = at.el?.getBoundingClientRect();
  const x = at.x ?? (r && r.width ? r.left + r.width / 2 : undefined);
  const side = ext && x != null ? sideAt(x, ext.centre, ext.width, view) : "center";
  const id = pieceForPart(part, store().pieces, { side, view });
  const all = piecesForPart(part, store().pieces, { view });
  store().selectPart(part, id && !all.includes(id) ? [id, ...all] : all, id);
  return id;
}

export function useSelectionHighlight(host: RefObject<HTMLElement | null>, sketch: Sketch | null, view: View, deps: unknown) {
  const selected = useStore((s) => s.selectedPieceId);
  const selectedPart = useStore((s) => s.selectedPart);
  const pieces = useStore((s) => s.pieces);
  useLayoutEffect(() => {
    const svg = host.current?.querySelector("svg");
    if (!svg) return;
    svg.querySelectorAll("g.sel").forEach((g) => g.classList.remove("sel"));
    const piece = selected ? pieces.find((p) => p.id === selected) : null;
    if (!piece || !sketch) return;
    // picked in the drawing: the whole part (both sleeves)
    if (selectedPart && sketch.parts[selectedPart]) {
      for (const id of sketch.parts[selectedPart] ?? []) svg.querySelector(`#${CSS.escape(id)}`)?.classList.add("sel");
      return;
    }
    const part = partForPiece(piece, Object.keys(sketch.parts) as PartName[]);
    const ids = part ? sketch.parts[part] ?? [] : [];
    const ext = extent(svg);
    const centreOf = (id: string) => {
      const r = svg.querySelector(`#${CSS.escape(id)}`)?.getBoundingClientRect();
      return r && r.width ? r.left + r.width / 2 : null;
    };
    const show = ext ? groupsForPiece(piece, ids, centreOf, ext.centre, ext.width, view) : ids;
    for (const id of show) svg.querySelector(`#${CSS.escape(id)}`)?.classList.add("sel");
  }, [host, sketch, view, selected, selectedPart, pieces, deps]);
}

export const SELECTION_CSS = `
.sk-host g.sel path, .sk-host g.sel circle, .sk-host g.sel rect, .sk-host g.sel polygon, .sk-host g.sel ellipse { stroke: var(--accent, #22443a); stroke-width: 5; paint-order: stroke; }
.sk-host g.sel { filter: drop-shadow(0 0 6px color-mix(in srgb, var(--accent, #22443a) 55%, transparent)); }
`;
