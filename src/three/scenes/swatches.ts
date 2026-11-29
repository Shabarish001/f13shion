// The fabric swatch tray: drag a fabric or a colour onto the garment (or a piece of it) in the 3D, or click it to
// apply to the selected piece / whole garment. Sets spec.fabric or the part's colour directly (no AI call): sync.ts
// re-textures, and a new fabric re-drapes with its physics. Sliders tune the fabric's physics preset live.
import { create } from "zustand";
import type { PartName } from "../../contract";
import { store } from "../../store";
import { recolorPart } from "../../sketch/actions";
import { partOf } from "../../pattern/texture";
import { type FabricPhysics, physicsOf, physicsTuning, presetPhysicsOf, weaveOf } from "../fabric";
import type { ShirtView } from "../scene";

export interface FabricSwatch { kind: "fabric"; id: string; label: string; fabric: string; css: string }
export interface ColorSwatch { kind: "color"; id: string; label: string; color: string }
export type Swatch = FabricSwatch | ColorSwatch;

// little woven looks for the chips (CSS only)
const weaveCss = (base: string, line: string, a: number, b: number, size = 4) =>
  `repeating-linear-gradient(${a}deg, ${line} 0 1px, transparent 1px ${size}px), repeating-linear-gradient(${b}deg, ${line} 0 1px, transparent 1px ${size}px), ${base}`;

export const FABRIC_SWATCHES: FabricSwatch[] = [
  { kind: "fabric", id: "cotton", label: "Cotton", fabric: "cotton poplin", css: weaveCss("#f1efe9", "rgba(0,0,0,.06)", 0, 90, 3) },
  { kind: "fabric", id: "linen", label: "Linen", fabric: "linen", css: weaveCss("#e4dccb", "rgba(90,70,40,.16)", 0, 90, 5) },
  { kind: "fabric", id: "denim", label: "Denim", fabric: "denim twill", css: weaveCss("#3d5a80", "rgba(255,255,255,.22)", 45, 45, 4) },
  { kind: "fabric", id: "jersey", label: "Jersey", fabric: "cotton jersey", css: `repeating-linear-gradient(90deg, rgba(0,0,0,.08) 0 1px, transparent 1px 3px), #d9d9de` },
  { kind: "fabric", id: "silk", label: "Silk", fabric: "silk crepe de chine", css: "linear-gradient(135deg, #f6efe6, #e2d4c2 45%, #faf6f0 55%, #e6d9c8)" },
  { kind: "fabric", id: "wool", label: "Wool", fabric: "wool flannel", css: weaveCss("#7d7f83", "rgba(255,255,255,.12)", 30, 120, 3) },
];

export const COLOR_SWATCHES: ColorSwatch[] = [
  ["white", "White", "#f4f3ef"], ["ecru", "Ecru", "#e8dcc4"], ["sky", "Sky", "#9dbdeb"], ["navy", "Navy", "#1f2a44"],
  ["black", "Black", "#1b1b1d"], ["grey", "Grey marl", "#8a8d91"], ["camel", "Camel", "#b5895a"], ["olive", "Olive", "#5f6b3a"],
  ["emerald", "Emerald", "#0f7b5f"], ["burgundy", "Burgundy", "#6d1f2c"], ["terracotta", "Terracotta", "#c0603d"], ["blush", "Blush", "#e8b4b0"],
].map(([id, label, color]) => ({ kind: "color" as const, id, label, color }));

export const SWATCH_MIME = "application/x-f13-swatch";

/** Applies a swatch to one piece (its part's colour) or, with no piece, the whole garment. Returns what changed. */
export function applySwatch(sw: Swatch, pieceId: string | null): string {
  const s = store();
  if (sw.kind === "fabric") {
    if (weaveOf(s.spec.fabric) === weaveOf(sw.fabric) && s.spec.fabric === sw.fabric) return `already ${sw.label.toLowerCase()}`;
    s.setSpec({ ...s.spec, fabric: sw.fabric });   // one fabric per garment: sync.ts re-drapes with its physics
    return `fabric: ${sw.label.toLowerCase()}`;
  }
  const piece = pieceId ? s.pieces.find((p) => p.id === pieceId) : null;
  if (piece) {
    const part = partOf(piece);
    recolorPart(part, sw.color);
    return `${part}: ${sw.label.toLowerCase()}`;
  }
  // the whole garment: every part the design colours
  const parts = Object.keys(s.spec.colors ?? {}) as PartName[];
  const colors = Object.fromEntries((parts.length ? parts : ["body" as PartName]).map((p) => [p, sw.color]));
  const prints = Object.fromEntries(Object.entries(s.spec.prints ?? {}).map(([k, v]) => [k, v ? { ...v, colors: [sw.color, v.colors[1] ?? sw.color] } : v]));
  s.setSpec({ ...s.spec, colors: { ...s.spec.colors, ...colors }, prints: prints as typeof s.spec.prints });
  return `garment: ${sw.label.toLowerCase()}`;
}

export const useSwatch = create<{ last: string; dragging: boolean; tune: number }>(() => ({ last: "", dragging: false, tune: 0 }));

/** Drop target: the 3D canvas. A drop on a piece colours that piece's part; elsewhere the whole garment. */
export function attachSwatchDrop(view: ShirtView): () => void {
  const el = view.renderer.domElement;
  const over = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes(SWATCH_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    view.setHovered(view.pick(e.clientX, e.clientY));
  };
  const leave = () => view.setHovered(null);
  const drop = (e: DragEvent) => {
    const raw = e.dataTransfer?.getData(SWATCH_MIME);
    if (!raw) return;
    e.preventDefault();
    view.setHovered(null);
    const sw = JSON.parse(raw) as Swatch;
    useSwatch.setState({ last: applySwatch(sw, view.pick(e.clientX, e.clientY)), dragging: false });
  };
  el.addEventListener("dragover", over);
  el.addEventListener("dragleave", leave);
  el.addEventListener("drop", drop);
  return () => { el.removeEventListener("dragover", over); el.removeEventListener("dragleave", leave); el.removeEventListener("drop", drop); };
}

export type Tunable = "weight" | "bend" | "maxStretch";
export const TUNE: { key: Tunable; label: string; min: number; max: number; step: number }[] = [
  { key: "weight", label: "Weight", min: 0.5, max: 2.2, step: 0.05 },
  { key: "bend", label: "Bend", min: 0.02, max: 0.8, step: 0.01 },
  { key: "maxStretch", label: "Stretch", min: 1.05, max: 1.5, step: 0.01 },
];

/** Sets one physics value for the current fabric's weave and re-drapes (call on release, not on every move). */
export function tunePhysics(view: ShirtView | null, key: Tunable, value: number) {
  const w = weaveOf(store().spec.fabric);
  physicsTuning.set(w, { ...physicsTuning.get(w), [key]: value });
  useSwatch.setState((s) => ({ tune: s.tune + 1 }));
  view?.redrape();
}

export function resetPhysics(view: ShirtView | null) {
  physicsTuning.delete(weaveOf(store().spec.fabric));
  useSwatch.setState((s) => ({ tune: s.tune + 1 }));
  view?.redrape();
}

export const currentPhysics = (): FabricPhysics => physicsOf(store().spec.fabric);
export const presetPhysics = (): FabricPhysics => presetPhysicsOf(store().spec.fabric);
