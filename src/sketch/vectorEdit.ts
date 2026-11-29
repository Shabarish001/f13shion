// Local vector edits: change the CURRENT drawing instead of asking F13 for a new one, so the garment stays exactly
// the same (same pleats, waistband, proportions, colours) and only the asked thing changes. Pure string work on F13's
// SVG (absolute path coordinates), shared by the browser's change_design and the fidelity check.
//   length  the skirt / leg components are stretched or shortened below the waistband (the waistband stays)
//   slit    an opening is cut up from the hem on the asked side (the wearer's left is the viewer's right)
//   pockets two patch pockets are laid onto the front, in the garment's own colour
// F13 can't do these on a reference: given the previous drawing as an image it traces it back unchanged and ignores
// "longer" or "a slit" (docs/proof/fidelity/f13-reference.md). Anything else still goes to an F13 redraw.
import type { Garment, PartName, Sketch, Spec } from "../contract";
import { partBox } from "./fidelity";
import { indexParts } from "./indexParts";
import type { SpecPatch } from "../voice/surgical";
import { lengthClass } from "../voice/surgical";


type Box = [number, number, number, number];
const round = (v: number) => Math.round(v * 10) / 10;

/** Height / width of the hem part (waistband included) each length is drawn at. A flat sketch, not to scale: a
 *  mini reads wider than long, an ankle-length skirt clearly tall (src/sketch/fidelity.ts LENGTH_RATIO checks it).
 *  The drawing goes to this proportion whatever F13 drew before, so "ankle" is always ankle. */
const SKIRT_RATIO: Record<string, number> = { mini: 0.62, knee: 0.95, midi: 1.25, ankle: 1.7 };
/** Legs scale from their current length instead: waist-to-hem as a share of full length (rise 27 + inseam 80 cm),
 *  the pattern engine's leg lengths (src/pattern/engine/garments.ts). F13 draws trousers short and wide, so a fixed
 *  proportion would make "cropped" longer than the full-length legs. */
const LEG_SHARE: Record<string, number> = { mini: 0.31, knee: 0.61, midi: 0.78, cropped: 0.91, ankle: 1 };

/** Every `<g id="component-N" …>…</g>` block, with its id and span. */
function components(svg: string): { id: string; start: number; end: number }[] {
  const out: { id: string; start: number; end: number }[] = [];
  const re = /<g id="(component-\d+)"/g;
  for (let m = re.exec(svg); m; m = re.exec(svg)) {
    let depth = 0, i = m.index;
    const tag = /<g\b|<\/g>/g;
    tag.lastIndex = i;
    for (let t = tag.exec(svg); t; t = tag.exec(svg)) {
      depth += t[0] === "</g>" ? -1 : 1;
      if (!depth) { i = t.index + 4; break; }
    }
    out.push({ id: m[1], start: m.index, end: i });
  }
  return out;
}

/** Maps every point of an absolute path's d with f. */
function mapD(d: string, f: (x: number, y: number) => [number, number]): string {
  if (/[mlcqhvsta]/.test(d)) return d;
  let x = 0, y = 0;
  return d.replace(/([MLCQSTHVZ])([^MLCQSTHVZ]*)/g, (_, cmd: string, args: string) => {
    const n = (args.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
    if (cmd === "Z") return "Z";
    if (cmd === "H") return "H" + n.map((v) => { x = v; return round(f(v, y)[0]); }).join(" ");
    if (cmd === "V") return "V" + n.map((v) => { y = v; return round(f(x, v)[1]); }).join(" ");
    const pts: string[] = [];
    for (let i = 0; i + 1 < n.length; i += 2) { x = n[i]; y = n[i + 1]; const [a, b] = f(x, y); pts.push(`${round(a)} ${round(b)}`); }
    return cmd + pts.join(" ");
  });
}

const mapBlock = (block: string, f: (x: number, y: number) => [number, number]) =>
  block.replace(/(\sd=")([^"]+)(")/g, (_, a: string, d: string, c: string) => a + mapD(d, f) + c);

/** The box of the whole drawing, then the viewBox (and width/height) fitted to it with a margin. */
function refit(svg: string): string {
  const all = partBox(svg, components(svg).map((c) => c.id));
  if (!all) return svg;
  const pad = Math.max(all[2] - all[0], all[3] - all[1]) * 0.04;
  const vb: Box = [round(all[0] - pad), round(all[1] - pad), round(all[2] - all[0] + 2 * pad), round(all[3] - all[1] + 2 * pad)];
  return svg.replace(/<svg\b[^>]*>/, (tag) => tag
    .replace(/viewBox="[^"]*"/, `viewBox="${vb.join(" ")}"`)
    .replace(/\bheight="[\d.]+"/, `height="${Math.round((1024 * vb[3]) / vb[2])}"`)
    .replace(/\bwidth="[\d.]+"/, 'width="1024"'));
}

/** The part that carries the hem, and the parts that stay put above it. */
const hemPart = (g: Garment): PartName => (g === "trousers" || g === "shorts" || g === "jumpsuit" ? "leg" : "skirt");
/** Parts that keep their shape when the hem moves. A skirt or trousers keep only the waistband, belt and pockets:
 *  F13 sometimes names a leg panel "body", and it must stretch with the rest. */
const fixedParts = (g: Garment): PartName[] => (g === "skirt" || g === "trousers" || g === "shorts")
  ? ["waistband", "belt", "pocket"] : ["waistband", "belt", "pocket", "bodice", "body", "collar", "sleeve", "cuff", "strap"];

/** Stretches (or shortens) the hem part below its top so the part (waistband included) ends `ratio` times as tall as
 *  it is wide, keeping everything above it. */
export function stretchLength(svg: string, parts: Sketch["parts"], garment: Garment, ratio: number, factor?: number): string | null {
  const main = parts[hemPart(garment)];
  const box = partBox(svg, main);
  if (!box || !main?.length) return null;
  const wb = partBox(svg, parts.waistband);
  const top = wb?.[3] ?? box[1];
  const start = Math.min(wb?.[1] ?? box[1], box[1]);
  const k = factor ?? (ratio * (box[2] - box[0]) - (top - start)) / (box[3] - top);
  if (!Number.isFinite(k) || k <= 0 || Math.abs(k - 1) < 0.02) return null;
  const fixed = new Set(fixedParts(garment).flatMap((p) => parts[p] ?? []));
  const f = (x: number, y: number): [number, number] => [x, y <= top ? y : top + (y - top) * k];
  let out = "";
  let at = 0;
  for (const c of components(svg)) {
    out += svg.slice(at, c.start);
    const block = svg.slice(c.start, c.end);
    const b = partBox(block, [c.id]);
    // the hem part, and anything else hanging below the waist (pleats, hems, slits), but not pockets or the waistband
    // a "pocket" or "waistband" reaching past the upper half is really a panel of the leg or skirt: it moves too
    const reallyFixed = fixed.has(c.id) && !!b && b[3] < top + (box[3] - top) * 0.5;
    out += !reallyFixed && b && b[3] > top + 2 ? mapBlock(block, f) : block;
    at = c.end;
  }
  return refit(out + svg.slice(at));
}

/** The main fill colour of a part (its largest path's fill). */
function fillOf(svg: string, ids: string[] | undefined): string {
  for (const id of ids ?? []) {
    const m = svg.slice(svg.indexOf(`id="${id}"`)).match(/<path[^>]*\sfill="(#[0-9a-fA-F]{6})"/);
    if (m) return m[1];
  }
  return "#333333";
}

const nextId = (svg: string) => Math.max(0, ...[...svg.matchAll(/component-(\d+)/g)].map((m) => Number(m[1]))) + 1;
const addComponent = (svg: string, name: string, body: string) => {
  const n = nextId(svg);
  return svg.replace(/<\/svg>\s*$/, `<g id="component-${n}" data-component-id="${n}"><g fill="#000000" stroke="none"><!--${name}-->${body}</g></g>\n</svg>`);
};

/** A slit up from the hem: a narrow opening on the asked side (front view: the wearer's left is on the right). */
export function addSlit(svg: string, parts: Sketch["parts"], side: string): string | null {
  const box = partBox(svg, parts.skirt);
  if (!box) return null;
  const [x0, , x1, y1] = box;
  const top = partBox(svg, parts.waistband)?.[3] ?? box[1];
  const w = x1 - x0, h = y1 - top;
  const x = side === "left" ? x1 - w * 0.17 : side === "right" ? x0 + w * 0.17 : (x0 + x1) / 2;
  const lean = side === "left" ? -w * 0.015 : side === "right" ? w * 0.015 : 0;
  const yTop = y1 - h * 0.42, yHem = y1 - h * 0.015, half = w * 0.022;
  const d = `M${round(x + lean)} ${round(yTop)}L${round(x + half)} ${round(yHem + h * 0.01)}L${round(x - half)} ${round(yHem + h * 0.01)}Z`;
  const edge = `M${round(x + lean)} ${round(yTop)}L${round(x + lean + 0.8)} ${round(yTop)}L${round(x + half + 0.8)} ${round(yHem)}L${round(x + half)} ${round(yHem)}Z`;
  return addComponent(svg, `slit (${side})`, `<path d="${d}" fill="#ffffff" /><path d="${edge}" fill="#ffffff" stroke="#ffffff" stroke-width="1.5" />`);
}

/** Two patch pockets stitched onto the front, in the garment's colour, outlined like F13's own seams. */
export function addPockets(svg: string, parts: Sketch["parts"], garment: Garment): string | null {
  const main = parts[hemPart(garment)];
  const box = partBox(svg, main);
  if (!box) return null;
  const top = partBox(svg, parts.waistband)?.[3] ?? box[1];
  const [x0, , x1, y1] = box;
  const w = x1 - x0, h = y1 - top;
  const pw = w * 0.15, ph = Math.min(pw * 1.15, h * 0.3), py = top + h * 0.1;
  const fill = fillOf(svg, main);
  const pocket = (x: number) => {
    const r = round, p = `M${r(x)} ${r(py)}L${r(x + pw)} ${r(py)}L${r(x + pw)} ${r(py + ph - pw * 0.12)}L${r(x + pw / 2)} ${r(py + ph)}L${r(x)} ${r(py + ph - pw * 0.12)}Z`;
    return `<path d="${p}" fill="${fill}" stroke="#ffffff" stroke-width="2" /><path d="M${r(x + 3)} ${r(py + ph * 0.22)}L${r(x + pw - 3)} ${r(py + ph * 0.22)}" stroke="#ffffff" stroke-width="1.5" fill="none" />`;
  };
  let out = addComponent(svg, "patch pocket", pocket(x0 + w * 0.2));
  out = addComponent(out, "patch pocket", pocket(x1 - w * 0.2 - pw));
  return out;
}

/** The fields a local edit can carry. Anything else in the patch needs F13. */
const LOCAL_FEATURES = new Set(["length", "slit", "pocket_style"]);

/** The edit done on the current drawing, or null when it needs an F13 redraw. Returns the new svg and parts. */
export function vectorEdit(sketch: Sketch, prev: Spec, patch: SpecPatch): { svg: string; parts: Sketch["parts"]; did: string[] } | null {
  const g = prev.garment;
  const fields = Object.keys(patch.fields).filter((f) => f !== "pocket");
  const feats = Object.keys(patch.features);
  if (fields.length || feats.some((f) => !LOCAL_FEATURES.has(f)) || (!feats.length && patch.fields.pocket === undefined)) return null;
  let svg = sketch.svg, parts = sketch.parts;
  const did: string[] = [];
  const length = patch.features.length;
  if (length !== undefined) {
    if (!length) return null;
    if (!["skirt", "dress", "trousers", "shorts"].includes(g)) return null;
    let out: string | null;
    if (hemPart(g) === "leg") {
      const from = LEG_SHARE[lengthClass(prev.features.length) ?? "ankle"] ?? 1, to = LEG_SHARE[lengthClass(length) ?? ""];
      if (!to) return null;
      out = stretchLength(svg, parts, g, 0, to / from);
    } else {
      const to = SKIRT_RATIO[lengthClass(length) ?? ""];
      if (!to) return null;
      out = stretchLength(svg, parts, g, to);
    }
    // already drawn at that length: nothing to stretch, the edit is still done
    out = out ?? svg;
    svg = out; did.push(`length ${length}`);
  }
  const slit = patch.features.slit;
  if (slit !== undefined) {
    if (!slit || (g !== "skirt" && g !== "dress")) return null;
    const out = addSlit(svg, parts, slit);
    if (!out) return null;
    svg = out; did.push(`slit ${slit}`);
  }
  const pockets = patch.features.pocket_style ?? (patch.fields.pocket && patch.fields.pocket !== "none" ? "patch" : undefined);
  if (pockets !== undefined) {
    if (!pockets || pockets !== "patch" || (g !== "skirt" && g !== "dress") || parts.pocket?.length) return null;
    const out = addPockets(svg, parts, g);
    if (!out) return null;
    svg = out; did.push("two patch pockets");
  }
  if (!did.length) return null;
  parts = indexParts(svg, g);
  return { svg, parts, did };
}
