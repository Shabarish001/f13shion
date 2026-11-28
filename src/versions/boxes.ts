// Where each part of a drawing sits on screen, measured from the live SVG (its component groups), relative to
// a container. Re-measured on resize, zoom and redraw, so pins stay on their part.
import { useEffect, useState, type RefObject } from "react";
import type { PartName, Sketch } from "../contract";

export interface Box { x: number; y: number; w: number; h: number }
export type Boxes = Partial<Record<PartName, Box>>;

export function measure(svg: SVGSVGElement | null, sketch: Sketch | null, container: Element | null): { boxes: Boxes; host: Box | null } {
  if (!svg || !sketch || !container) return { boxes: {}, host: null };
  const c = container.getBoundingClientRect();
  const rel = (r: DOMRect): Box => ({ x: r.left - c.left, y: r.top - c.top, w: r.width, h: r.height });
  const boxes: Boxes = {};
  for (const [part, ids] of Object.entries(sketch.parts) as [PartName, string[]][]) {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const id of ids ?? []) {
      const g = svg.querySelector<SVGGElement>(`#${CSS.escape(id)}`);
      if (!g || g.style.display === "none") continue;
      const q = g.getBoundingClientRect();
      if (!q.width && !q.height) continue;
      l = Math.min(l, q.left); t = Math.min(t, q.top); r = Math.max(r, q.right); b = Math.max(b, q.bottom);
    }
    if (l < r && t < b) boxes[part] = rel(new DOMRect(l, t, r - l, b - t));
  }
  return { boxes, host: rel(svg.getBoundingClientRect()) };
}

/** The part under a screen point (the topmost component group there that belongs to a part). */
export function partAtPoint(x: number, y: number, svg: SVGSVGElement | null, sketch: Sketch | null): PartName | null {
  if (!svg || !sketch) return null;
  const idToPart = new Map<string, PartName>();
  for (const [p, ids] of Object.entries(sketch.parts) as [PartName, string[]][]) for (const id of ids ?? []) idToPart.set(id, p);
  for (const el of document.elementsFromPoint(x, y)) {
    if (!svg.contains(el)) continue;
    let g: Element | null = el.closest('g[id^="component-"]');
    while (g && svg.contains(g)) {
      const p = idToPart.get(g.id);
      if (p) return p;
      g = g.parentElement?.closest('g[id^="component-"]') ?? null;
    }
  }
  return null;
}

/** Live part boxes for the SVG found by `find` inside `container`, re-measured whenever anything moves. */
export function usePartBoxes(container: RefObject<HTMLElement | null>, find: () => SVGSVGElement | null, sketch: Sketch | null) {
  const [state, setState] = useState<{ boxes: Boxes; host: Box | null; svg: SVGSVGElement | null }>({ boxes: {}, host: null, svg: null });
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    let raf = 0;
    let last = "";
    let lastSvg: SVGSVGElement | null = null;
    const run = () => {
      raf = 0;
      const svg = find();
      const m = measure(svg, sketch, el);
      const key = JSON.stringify(m);
      if (key !== last || svg !== lastSvg) { last = key; lastSvg = svg; setState({ ...m, svg }); }
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(run); };
    kick();
    const ro = new ResizeObserver(kick);
    ro.observe(el);
    const mo = new MutationObserver(kick);
    mo.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["viewBox", "style"] });
    window.addEventListener("resize", kick);
    const t = setInterval(kick, 800); // fonts, late layout
    return () => { cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); window.removeEventListener("resize", kick); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [container, sketch]);
  return state;
}
