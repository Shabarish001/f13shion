// How change_design gets its new drawing, shared by the app (src/voice/actions.ts) and the fidelity check:
//   1. a local vector edit of the current drawing when the change allows it (length, slit, patch pockets): the
//      garment stays exactly the same (src/sketch/vectorEdit.ts);
//   2. otherwise an F13 redraw from the minimal-diff request, gated: the drawing must show the ask (checkEdit) and
//      still be the same garment (sameGarment: the same structural parts, the same main colour unless the change is
//      about colour). It is redrawn once (stronger wording when there is one) and the closer drawing is kept.
// F13 takes no usable reference: an image of the previous drawing comes back traced, without the change
// (docs/proof/fidelity/f13-reference.md), so a redraw can't be pinned to the old drawing.
import type { PartName, Sketch, Spec } from "../contract";
import { checkEdit, partBox, type EditCheck, type EditWant } from "../sketch/fidelity";
import { indexParts } from "../sketch/indexParts";
import { vectorEdit } from "../sketch/vectorEdit";
import type { SpecPatch } from "./surgical";

export interface RevisionLike { request: string; retryRequest: string | null; patch: SpecPatch; want: EditWant }
export interface NewDrawing {
  svg: string; parts: Sketch["parts"]; request: string;
  how: "vector" | "f13" | "f13-retry";
  check: EditCheck | null; same: string[]; did?: string[];
}

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const dist = (a: string, b: string) => { const x = hex(a), y = hex(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };

/** The fill covering the most area in the drawing (the garment's main colour). */
export function mainFill(svg: string): string | null {
  const area = new Map<string, number>();
  for (const m of svg.matchAll(/<path[^>]*\sd="([^"]+)"[^>]*\sfill="(#[0-9a-fA-F]{6})"/g)) {
    const b = partBox(`<g id="x"><path d="${m[1]}"/></g>`, ["x"]);
    if (b) area.set(m[2].toLowerCase(), (area.get(m[2].toLowerCase()) ?? 0) + (b[2] - b[0]) * (b[3] - b[1]));
  }
  return [...area.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Ways a redraw is no longer the same garment: a structural part gone or new (beyond what the change adds or
 *  removes), or the main colour changed when the change isn't about colour. [] = the same garment. */
export function sameGarment(prev: Sketch, svg: string, parts: Sketch["parts"], patch: SpecPatch, keepColors = true): string[] {
  const touched = new Set<string>([...Object.keys(patch.fields), ...Object.keys(patch.features)].flatMap((f) =>
    f === "pocket" || f === "pocket_style" ? ["pocket"] : f === "sleeve" ? ["sleeve", "cuff"] : f === "hood" ? ["hood"] : f === "collar" ? ["collar"] : f === "waist" ? ["belt", "waistband"] : []));
  const STRUCT: PartName[] = ["collar", "sleeve", "cuff", "pocket", "hood", "waistband", "leg", "skirt", "bodice", "lapel", "strap", "belt"];
  const had = new Set(Object.keys(prev.parts).filter((p) => prev.parts[p as PartName]?.length));
  const has = new Set(Object.keys(parts).filter((p) => parts[p as PartName]?.length));
  const out: string[] = [];
  for (const p of STRUCT) {
    if (touched.has(p)) continue;
    if (had.has(p) && !has.has(p)) out.push(`lost the ${p}`);
    if (!had.has(p) && has.has(p)) out.push(`gained a ${p}`);
  }
  const a = mainFill(prev.svg), b = mainFill(svg);
  if (keepColors && !Object.keys(patch.colors).length && a && b && dist(a, b) > 70) out.push(`colour ${a} -> ${b}`);
  return out;
}

/** The new drawing for a revision. `draw` asks F13 (the app: POST /api/draw; the check: drawFromBody). */
export async function newDrawing(prev: Sketch, prevSpec: Spec, rev: RevisionLike, draw: (request: string) => Promise<string>, keepColors = true): Promise<NewDrawing> {
  const local = rev.patch ? vectorEdit(prev, prevSpec, rev.patch) : null;
  if (local) return { svg: local.svg, parts: local.parts, request: rev.request, how: "vector", check: checkEdit(local.svg, local.parts, prevSpec.garment, rev.want ?? {}), same: [], did: local.did };
  const garment = rev.patch?.fields.garment ?? prevSpec.garment;
  const judge = (svg: string) => {
    const parts = indexParts(svg, garment);
    const check = checkEdit(svg, parts, garment, rev.want ?? {});
    const same = garment === prevSpec.garment ? sameGarment(prev, svg, parts, rev.patch ?? { fields: {}, features: {}, colors: {} }, keepColors) : [];
    return { svg, parts, check, same, bad: check.problems.length + same.length };
  };
  // F13 draws from words and may drop a detail the design has (a slit, pockets, the length): put those back with the
  // same local edits, so the redraw and the recipe agree.
  const next = { ...prevSpec.features, ...Object.fromEntries(Object.entries(rev.patch?.features ?? {}).filter(([, v]) => v !== null)) } as Record<string, string>;
  const pocket = rev.patch?.fields.pocket ?? prevSpec.pocket;
  const reconcile = (svg: string) => {
    let sk: Sketch = { svg, parts: indexParts(svg, garment) };
    const spec = { ...prevSpec, garment } as Spec;
    const steps: SpecPatch[] = [];
    // only when F13 drew it at another length: a drawing already at the length stays as F13 drew it
    if (next.length && !checkEdit(svg, sk.parts, garment, { length: next.length }).ok) steps.push({ fields: {}, features: { length: next.length }, colors: {} });
    if (next.slit && !/<!--[^>]*\bslit\b/i.test(svg)) steps.push({ fields: {}, features: { slit: next.slit }, colors: {} });
    if ((next.pocket_style === "patch" || (pocket !== "none" && garment === "skirt")) && !sk.parts.pocket?.length) steps.push({ fields: { pocket: "two-flap" }, features: { pocket_style: "patch" }, colors: {} });
    for (const st of steps) {
      const r = vectorEdit(sk, { ...spec, features: { ...spec.features, length: next.length ?? "" } }, st);
      if (r) sk = { svg: r.svg, parts: r.parts };
    }
    return sk.svg;
  };
  const first = judge(reconcile(await draw(rev.request)));
  if (!first.bad) return { ...first, request: rev.request, how: "f13" };
  const again = rev.retryRequest && !first.check.ok ? rev.retryRequest : rev.request;
  try {
    // F13 is not deterministic: the same request can come back as the same garment the second time
    const second = judge(reconcile(await draw(again === rev.request ? `${rev.request.replace(/,?\s*laid flat\s*$/i, "")}, laid flat, technical flat sketch` : again)));
    if (second.bad < first.bad) return { ...second, request: again, how: "f13-retry" };
  } catch { /* keep the first drawing */ }
  return { ...first, request: rev.request, how: "f13" };
}
