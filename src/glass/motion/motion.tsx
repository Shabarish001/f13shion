// The parts of the motion system that need JavaScript (docs/design/motion.md). Everything else is CSS
// (./motion.css, ./pack.css). Each piece reads the real app state; nothing here changes what the app does.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../../store";
import { useSketchUi } from "../../sketch/state";
import { usePhysics, currentCloth } from "../../three/physics";
import { level } from "../../brief/recorder";
import type { PartName, Sketch } from "../../contract";
import "./motion.css";
import "./pack.css";

export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- screens ----------
export type Dir = "fwd" | "back" | "up";
/** Which way the screen moved: forward (→, from the right), back (←) or up (from the start page). */
export function useRouteDir<T extends string>(route: T, order: readonly T[]): Dir {
  const prev = useRef(route);
  const dir = useRef<Dir>("up");
  if (prev.current !== route) {
    const a = order.indexOf(prev.current), b = order.indexOf(route);
    dir.current = a < 0 || b < 0 ? "up" : b > a ? "fwd" : "back";
    prev.current = route;
  }
  return dir.current;
}

/** The white thumb of the page dots: slides to the active dot and stretches on the way. */
export function DotThumb({ i }: { i: number }) {
  const [moving, setMoving] = useState(false);
  const last = useRef(i);
  useEffect(() => {
    if (last.current === i) return;
    last.current = i;
    setMoving(true);
    const t = setTimeout(() => setMoving(false), 360);
    return () => clearTimeout(t);
  }, [i]);
  if (i < 0) return null;
  return <span className="mo-thumb" aria-hidden style={{ "--i": i } as CSSProperties} data-moving={moving || undefined} />;
}

// ---------- numbers count to their new value ----------
export function Ticker({ value, format = (n) => String(Math.round(n)), ms = 420 }: { value: number; format?: (n: number) => string; ms?: number }) {
  const [shown, setShown] = useState(value);
  const cur = useRef(value);
  useEffect(() => {
    const from = cur.current;
    if (from === value || !Number.isFinite(value) || !Number.isFinite(from) || reducedMotion()) { cur.current = value; setShown(value); return; }
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3;
      cur.current = from + (value - from) * e;
      setShown(cur.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{format(shown)}</>;
}

// ---------- the orb: its meridians spin up and down smoothly between states ----------
const ORB_RATE: Record<string, number> = { idle: 1, listening: 2.4, thinking: 4.3, speaking: 1.7 };
export function useOrbRate(ref: RefObject<HTMLElement | null>, mode: string) {
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;
    const anims = [...el.querySelectorAll(".gl-orb-m")].flatMap((n) => n.getAnimations());
    if (!anims.length) return;
    const from = anims[0].playbackRate, to = ORB_RATE[mode] ?? 1, t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 600), e = k * k * (3 - 2 * k);
      for (const a of anims) a.playbackRate = from + (to - from) * e;
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ref, mode]);
}

/** Five bars of the real mic level: the newest in the middle, older ones outwards (one sample every 70 ms). */
export function MicWave({ on }: { on: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const bars = [...(ref.current?.children ?? [])] as HTMLElement[];
    if (!on || !bars.length) return;
    const hist = [0, 0, 0];
    let raf = 0, last = 0;
    const shape = [0.55, 0.85, 1, 0.85, 0.55];
    const tick = (t: number) => {
      if (t - last > 70) { last = t; hist.unshift(Math.min(1, level() * 3.2)); hist.length = 3; }
      const v = [hist[2], hist[1], hist[0], hist[1], hist[2]];
      bars.forEach((b, i) => { b.style.transform = `scaleY(${(0.15 + 0.85 * v[i] * shape[i]).toFixed(3)})`; });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); bars.forEach((b) => { b.style.transform = ""; }); };
  }, [on]);
  return <span className="mo-wave" ref={ref} aria-hidden><i /><i /><i /><i /><i /></span>;
}

// ---------- the sketch: F13 drawing, a drawing arriving, a new version, what changed ----------
const SHAPES = "path,circle,rect,polygon,ellipse,polyline,line";
const MAX_SHAPES = 900;   // above this the drawing just rises in (a traced bitmap with thousands of bits)

/** Mark the drawing's shapes for a stroke animation: pathLength 1 and the part's order as --mo-k. */
function mark(svg: SVGSVGElement, cls: string): (() => void) | null {
  const groups = [...svg.querySelectorAll<SVGGElement>('g[id^="component-"]')].filter((g) => !g.parentElement?.closest('g[id^="component-"]'));
  const shapes: SVGElement[] = [];
  groups.forEach((g, k) => {
    for (const el of g.querySelectorAll<SVGElement>(SHAPES)) {
      el.setAttribute("pathLength", "1");
      el.classList.add("mo-shape");
      el.style.setProperty("--mo-k", String(Math.min(k, 24)));
      shapes.push(el);
    }
  });
  if (!shapes.length || shapes.length > MAX_SHAPES) { unmark(shapes); return null; }
  svg.classList.add(cls);
  return () => { svg.classList.remove(cls); unmark(shapes); };
}
function unmark(shapes: SVGElement[]) {
  for (const el of shapes) { el.removeAttribute("pathLength"); el.classList.remove("mo-shape"); el.style.removeProperty("--mo-k"); }
}

/** Parts whose drawing changed between two sketches (same part names, different markup). */
function changedParts(a: Sketch, b: Sketch): PartName[] {
  try {
    const parse = (s: Sketch) => new DOMParser().parseFromString(s.svg, "image/svg+xml");
    const da = parse(a), db = parse(b);
    const markup = (d: Document, ids: string[] | undefined) => (ids ?? []).map((id) => d.getElementById(id)?.innerHTML ?? "").join("|");
    const parts = Object.keys(b.parts) as PartName[];
    const changed = parts.filter((p) => markup(da, a.parts[p]) !== markup(db, b.parts[p]));
    return changed.length && changed.length <= Math.max(1, Math.floor(parts.length * 0.6)) ? changed : [];
  } catch { return []; }
}

const LABEL: Partial<Record<PartName, string>> = { body: "Body", collar: "Collar", sleeve: "Sleeves", cuff: "Cuffs", pocket: "Pockets", placket: "Placket",
  bodice: "Bodice", skirt: "Skirt", waistband: "Waistband", leg: "Legs", hood: "Hood", lapel: "Lapels", strap: "Straps", belt: "Belt", yoke: "Yoke", hem: "Hem" };

/** A square outline that settles onto each part, once. */
function ping(stage: HTMLElement, svg: SVGSVGElement, parts: PartName[], delay = 0) {
  const sr = stage.getBoundingClientRect();
  parts.slice(0, 4).forEach((part, i) => {
    const els = [...svg.querySelectorAll<SVGGElement>(`g[data-part="${part}"]`)].filter((g) => g.style.display !== "none");
    if (!els.length) return;
    const rs = els.map((g) => g.getBoundingClientRect()).filter((r) => r.width > 0);
    if (!rs.length) return;
    const pad = 6;
    const x0 = Math.min(...rs.map((r) => r.left)) - sr.left - pad, y0 = Math.min(...rs.map((r) => r.top)) - sr.top - pad;
    const x1 = Math.max(...rs.map((r) => r.right)) - sr.left + pad, y1 = Math.max(...rs.map((r) => r.bottom)) - sr.top + pad;
    const d = document.createElement("div");
    d.className = "mo-ping";
    d.setAttribute("aria-hidden", "true");
    Object.assign(d.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px`, animationDelay: `${delay + i * 90}ms` });
    const tag = document.createElement("span");
    tag.textContent = LABEL[part] ?? part;
    d.append(tag);
    stage.append(d);
    setTimeout(() => d.remove(), delay + i * 90 + 1000);
  });
}

function useElapsed(on: boolean) {
  const [s, setS] = useState(0);
  useEffect(() => {
    if (!on) { setS(0); return; }
    const t0 = Date.now();
    const t = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 250);
    return () => clearInterval(t);
  }, [on]);
  return s;
}

const GARMENT: Record<string, string> = { "t-shirt": "T-shirt" };

/**
 * Mounted next to the SketchPanel (inside `root`, the sketch body). It finds the live drawing in the DOM:
 * - while F13 draws: retraces the current drawing (or the ghost outline traces itself, ./motion.css) and shows a
 *   mono chip "DRAWING YOUR DRESS · 12 S" with the thinking orb;
 * - when the SVG arrives: its parts draw in; when it replaces a drawing of the same garment the old one wipes off;
 * - what changed (a part redrawn by a comment, a recolour) pings once.
 */
export function SketchMotion({ root, orb }: { root: RefObject<HTMLElement | null>; orb: ReactNode }) {
  const sketch = useStore((s) => s.sketch);
  const drawing = useStore((s) => s.busy.sketch);
  const specBusy = useStore((s) => s.busy.spec);
  const colors = useStore((s) => s.spec.colors);
  const prints = useStore((s) => s.spec.prints);
  const { stage: stageText, drawingGarment, garment, view, backBusy } = useSketchUi();
  const busy = drawing || backBusy;
  const elapsed = useElapsed(busy);
  const [stageEl, setStageEl] = useState<HTMLElement | null>(null);
  const ghost = useRef(false);
  const prev = useRef<Sketch | null>(sketch);
  const prevView = useRef(view);
  const arrivedAt = useRef(0);
  const live = () => root.current?.querySelector<SVGSVGElement>(".sk-host > svg") ?? null;
  const stageOf = () => root.current?.querySelector<HTMLElement>(".sk-stage") ?? null;

  useLayoutEffect(() => { setStageEl(stageOf()); });

  // The drawing that was on screen is the one SketchPanel just replaced: watch the sketch body and take it from the
  // pending mutation records when a new one arrives (exactly as it looked, colours and all; no copies kept around).
  const mo = useRef<MutationObserver | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    mo.current = new MutationObserver(() => {});   // records are read synchronously below; the rest are dropped
    mo.current.observe(el, { childList: true, subtree: true });
    return () => { mo.current?.disconnect(); mo.current = null; };
  }, [root]);
  const takeRemoved = (): SVGSVGElement | null => {
    let out: SVGSVGElement | null = null;
    for (const r of mo.current?.takeRecords() ?? []) {
      if (!(r.target instanceof Element) || !r.target.classList.contains("sk-host")) continue;
      for (const n of r.removedNodes) if (n instanceof SVGSVGElement) out = n;
    }
    return out;
  };

  // F13 starts drawing: the pen retraces the drawing on screen (a new garment shows its ghost outline instead).
  useLayoutEffect(() => {
    if (!drawing) return;
    const g = useSketchUi.getState();
    ghost.current = !!g.drawingGarment && g.drawingGarment !== g.garment;
    const svg = live();
    if (!svg || reducedMotion()) return;
    const undo = mark(svg, "mo-retrace");
    return () => { undo?.(); };
  }, [drawing]);

  // A drawing arrives (a new design, a redraw, a comment's version, undo, a restored version).
  useLayoutEffect(() => {
    const before = prev.current;
    prev.current = sketch;
    const old = takeRemoved();
    const wasGhost = ghost.current;
    ghost.current = false;
    if (!sketch || sketch === before) return;
    arrivedAt.current = performance.now();
    const svg = live(), stage = stageOf(), host = svg?.parentElement;
    if (!svg || !stage || !host) return;
    if (reducedMotion()) { svg.classList.add("mo-drawin-fade"); return; }
    if (before && old && !wasGhost) {
      // the same garment, redrawn (or undone, or restored): the old drawing wipes off over the new one, then what
      // changed pings
      const hr = host.getBoundingClientRect(), sr = stage.getBoundingClientRect();
      const w = document.createElement("div");
      w.className = "mo-wipe";
      w.setAttribute("aria-hidden", "true");
      Object.assign(w.style, { left: `${hr.left - sr.left}px`, top: `${hr.top - sr.top}px`, width: `${hr.width}px`, height: `${hr.height}px` });
      w.style.setProperty("--mo-w", `${hr.width}px`);
      old.classList.remove("mo-retrace", "mo-drawin", "mo-drawin-fade");
      old.removeAttribute("role");
      old.querySelectorAll("[tabindex]").forEach((n) => n.removeAttribute("tabindex"));
      w.append(old);
      stage.append(w);
      setTimeout(() => w.remove(), 560);
      const parts = changedParts(before, sketch);
      if (parts.length) ping(stage, svg, parts, 470);   // after the wipe line has passed
      return;
    }
    // a new drawing: each part's ink is drawn, then its fill comes up
    const undo = mark(svg, "mo-drawin");
    if (!undo) { svg.classList.add("mo-drawin-fade"); return; }
    const n = svg.querySelectorAll('g[id^="component-"]').length;
    const t = setTimeout(undo, Math.min(n, 24) * 35 + 1000);
    return () => { clearTimeout(t); undo(); };
  }, [sketch]);

  // Front ↔ back: the other view rises in.
  useLayoutEffect(() => {
    if (prevView.current === view) return;
    prevView.current = view;
    const svg = live();
    if (!svg) return;
    svg.classList.remove("mo-drawin-fade");
    void svg.getBoundingClientRect();
    svg.classList.add("mo-drawin-fade");
  }, [view, sketch]);

  // A recolour or a new print pings its part (not after a new drawing: the spec follows the drawing then).
  const prevPaint = useRef({ colors, prints, sketch });
  useEffect(() => {
    const p = prevPaint.current;
    prevPaint.current = { colors, prints, sketch };
    if (p.sketch !== sketch || drawing || specBusy || performance.now() - arrivedAt.current < 2500 || reducedMotion()) return;
    const parts = (Object.keys({ ...colors, ...p.colors, ...prints, ...p.prints }) as PartName[])
      .filter((k) => (colors[k] ?? "").toLowerCase() !== (p.colors[k] ?? "").toLowerCase() || JSON.stringify(prints[k] ?? null) !== JSON.stringify(p.prints[k] ?? null));
    const svg = live(), stage = stageOf();
    if (parts.length && parts.length <= 4 && svg && stage) requestAnimationFrame(() => ping(stage, svg, parts));
  }, [colors, prints, sketch, drawing, specBusy]);

  if (!busy || !stageEl) return null;
  const g = (drawingGarment ?? garment ?? "") as string;
  const name = GARMENT[g] ?? (g || "design");
  const what = (stageText ?? (backBusy ? "Drawing the back view" : "Drawing your design")).replace("your design", `your ${name}`).replace(/[.…\s]+$/, "");
  return createPortal(
    <div className="mo-drawchip" aria-hidden>{orb}<span>{what}</span><b>{elapsed} s</b></div>,
    stageEl,
  );
}

// ---------- pattern: pieces travel and morph when the pattern is rebuilt ----------
/** Sets data-mo-morph on `ref` while the pattern changes: "land" for a rebuild (seams flash), "drag" for the user's own edit. */
export function usePatternMorph(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let t = 0, lastPointer = 0, down = false;
    const onDown = () => { down = true; lastPointer = performance.now(); };
    const onUp = () => { if (down) lastPointer = performance.now(); down = false; };   // only a press that started on the pattern
    el.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    const off = useStore.subscribe((s, p) => {
      if (s.pieces === p.pieces || !p.pieces.length || !s.pieces.length || reducedMotion()) return;
      const mine = down || performance.now() - lastPointer < 400;
      el.removeAttribute("data-mo-morph");
      void el.offsetWidth;   // restart the seam flash when rebuilds follow each other
      el.setAttribute("data-mo-morph", mine ? "drag" : "land");
      clearTimeout(t);
      t = window.setTimeout(() => el.removeAttribute("data-mo-morph"), 1200);
    });
    // The editor re-fits its view to the rebuilt pieces: during a rebuild the viewBox glides there too (the user's own
    // zoom and pan stay direct). React only writes the attribute when its value changes, so the frames in between are ours.
    let tween = 0, mine = "";
    let lastMode = el.querySelector<HTMLElement>(".pe")?.dataset.mode ?? "";
    const vb = new MutationObserver((recs) => {
      for (const r of recs) {
        const svg = r.target as SVGSVGElement;
        const cur = svg.getAttribute("viewBox") ?? "";
        const mode = el.querySelector<HTMLElement>(".pe")?.dataset.mode ?? "";
        const modeChanged = mode !== lastMode;
        lastMode = mode;
        if (cur === mine || (!modeChanged && !/^(land|mode)$/.test(el.getAttribute("data-mo-morph") ?? "")) || !svg.classList.contains("pe-mat") || reducedMotion()) continue;
        const from = (mine || r.oldValue || "").trim().split(/[\s,]+/).map(Number), to = cur.trim().split(/[\s,]+/).map(Number);
        if (from.length !== 4 || to.length !== 4 || [...from, ...to].some((n) => !Number.isFinite(n))) continue;
        cancelAnimationFrame(tween);
        const t0 = performance.now();
        const step = (t: number) => {
          const k = Math.min(1, (t - t0) / 480), e = 1 - (1 - k) ** 4;
          mine = k < 1 ? from.map((a, i) => (a + (to[i] - a) * e).toFixed(3)).join(" ") : cur;
          svg.setAttribute("viewBox", mine);
          if (k < 1) tween = requestAnimationFrame(step);
        };
        step(t0);
      }
    });
    vb.observe(el, { attributes: true, attributeFilter: ["viewBox"], attributeOldValue: true, subtree: true });
    // Pieces ↔ On fabric: the editor flips data-mode before it re-renders the layout; the view glides with the pieces
    const modes = new MutationObserver(() => {
      if (reducedMotion()) return;
      el.setAttribute("data-mo-morph", "mode");
      clearTimeout(t);
      t = window.setTimeout(() => el.removeAttribute("data-mo-morph"), 900);
    });
    modes.observe(el, { attributes: true, attributeFilter: ["data-mode"], subtree: true });
    return () => { off(); vb.disconnect(); modes.disconnect(); cancelAnimationFrame(tween); clearTimeout(t); el.removeEventListener("pointerdown", onDown, true); window.removeEventListener("pointerup", onUp, true); };
  }, [ref]);
}

/** While the pattern is first built (no pieces yet), pieces-shaped glass shimmer instead of an empty mat. */
export function PatternSkeleton() {
  const show = useStore((s) => (s.busy.spec || s.busy.sketch) && !s.pieces.length && !!s.brief);
  if (!show) return null;
  return <div className="mo-skel-pat" aria-hidden><i /><i /><i /><i /><i /><i /><i /><i /><span className="gl-label">CUTTING THE PATTERN</span></div>;
}

// ---------- 3D: a plum line under the toolbar that follows the solver ----------
const ARRANGE_MS = 2100;   // physics.ts: INTRO_HOLD_S 0.6 + INTRO_S 1.5
export function SimProgress() {
  const status = usePhysics((p) => p.status);
  const info = usePhysics((p) => p.info);
  const ref = useRef<HTMLSpanElement>(null);
  const p = useRef(0);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = (v: number) => { p.current = v; el.style.setProperty("--p", v.toFixed(4)); };
    if (status === "settled") { set(1); const t = setTimeout(() => setOn(false), 500); return () => clearTimeout(t); }
    if (status !== "running") { setOn(false); set(0); return; }
    const arranging = /arranging/.test(info), restart = arranging || /blending|new fabric/.test(info);
    if (restart && p.current >= 0.99) set(0);
    setOn(true);
    el.parentElement && el.style.setProperty("--mo-w", `${el.offsetWidth}px`);
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const c = currentCloth();
      const target = arranging ? 0.3 * Math.min(1, (t - t0) / ARRANGE_MS)
        : 0.3 + 0.68 * (1 - Math.exp(-(c?.t ?? 0) / 1.8));   // the cloth's own time; it stops by 6 s
      if (target > p.current) set(target);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [status, info]);
  return <span ref={ref} className="mo-sim" data-on={on || undefined} role="progressbar" aria-hidden={!on} aria-label="Arranging and sewing the garment"><i /></span>;
}

// ---------- toasts leave instead of vanishing ----------
/** A toast removed by its owner leaves as a copy that slides out (the owner's DOM is not touched). */
export function useExitGhosts() {
  useEffect(() => {
    if (reducedMotion()) return;
    const mo = new MutationObserver((list) => {
      for (const m of list) {
        for (const n of m.removedNodes) {
          if (!(n instanceof HTMLElement) || !n.classList.contains("edit-toast") || n.classList.contains("mo-leaving")) continue;
          const parent = m.target as HTMLElement;
          if (!parent.isConnected) continue;
          const ghost = n.cloneNode(true) as HTMLElement;
          ghost.classList.remove("edit-toast--working");
          ghost.classList.add("mo-leaving");
          ghost.setAttribute("aria-hidden", "true");
          ghost.removeAttribute("role");
          const next = m.nextSibling && m.nextSibling.parentNode === parent ? m.nextSibling : null;
          parent.insertBefore(ghost, next);
          setTimeout(() => ghost.remove(), 220);
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
}
