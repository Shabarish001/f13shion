// The safety net for negations F13 ignores: "no buttons" still comes back with six buttons. We work out
// which drawn groups the brief or spec rules out and hide them in the panel and the downloaded SVG.
// Pure (no DOM), so check.ts tests it on real drawings.
import type { Garment, PartName, Sketch, Spec } from "../contract";
import { components, indexParts } from "./indexParts";
import { negatedParts, type Suppressed } from "./request";

/** Button-like names in any of our languages (indexParts deliberately leaves these unindexed). */
const BUTTONISH = /\b(button|buttons|buttonhole|button hole|botón|botones|ojal|knopf|knöpfe|knopfloch|botão|botões|snap|rivet)\b/i;

const NOT_BUTTONS = /\b(placket|stand|tab|leiste|tapeta|pala|vista)\b/i;

/** Rules whose groups are painted over in the fabric colour instead of removed: F13 cuts holes for them
 *  into the part underneath, so removing them would leave holes. */
export const COVERED: ReadonlySet<Suppressed> = new Set<Suppressed>(["buttons", "pocket"]);

/** Closures that mean "no visible buttons". */
const BUTTONLESS_CLOSURES = /\b(pullover|popover|slip-?on|none|plain front|zip|zipper|hidden placket|concealed)\b/i;

/** What to rule out, from the brief, the drawing request and the spec. */
export function ruledOut(brief: string, request: string | undefined, spec: Pick<Spec, "features"> | null): Suppressed[] {
  const out = new Set<Suppressed>(negatedParts(`${brief} ${request ?? ""}`));
  const closure = spec?.features?.closure;
  if (closure && BUTTONLESS_CLOSURES.test(closure)) out.add("buttons");
  return [...out];
}

/** The component ids to hide for those rules, in this drawing. */
export function suppressedIds(sketch: Pick<Sketch, "svg" | "parts">, rules: Suppressed[], only?: "covered" | "removed"): string[] {
  if (only) rules = rules.filter((r) => COVERED.has(r) === (only === "covered"));
  const ids = new Set<string>();
  // Groups markRuledOut already marked in the drawing.
  for (const m of sketch.svg.matchAll(/<g\b[^>]*\bid="(component-\d+)"[^>]*\bdata-brief-out="(\w+)"/g)) {
    if (rules.includes(m[2] as Suppressed)) ids.add(m[1]);
  }
  for (const rule of rules) {
    if (rule === "buttons") {
      // Buttons only: the placket and the button-down collar tab stay. F13 sometimes names a button
      // "button placket", so a button-sized group counts as a button whatever its name says.
      const all = components(sketch.svg);
      const xs = all.flatMap((c) => (c.bbox ? [c.bbox[0], c.bbox[2]] : []));
      const width = xs.length ? Math.max(...xs) - Math.min(...xs) : 1024;
      for (const c of all) {
        if (!c.name || !BUTTONISH.test(c.name)) continue;
        const small = c.bbox ? Math.max(c.bbox[2] - c.bbox[0], c.bbox[3] - c.bbox[1]) < width * 0.04 : false;
        if (!NOT_BUTTONS.test(c.name) || small) ids.add(c.id);
      }
    } else {
      for (const id of sketch.parts[rule as PartName] ?? []) ids.add(id);
      // A covered part (pocket) is no longer in the parts list (dropRuledOut), so find it in the drawing.
      if (COVERED.has(rule)) for (const id of indexParts(sketch.svg)[rule as PartName] ?? []) ids.add(id);
    }
  }
  return [...ids];
}

export const RULE_LABEL: Record<Suppressed, string> = {
  buttons: "buttons", pocket: "pockets", collar: "collar", sleeve: "sleeves", cuff: "cuffs", hood: "hood", belt: "belt",
};

/**
 * The parts list feeds the spec ("parts win"), so a part the brief rules out must not be in it: a sleeveless
 * brief whose drawing still shows sleeve-like groups would otherwise turn into long sleeves in the pattern.
 * Those groups fold into the body. A ruled-out pocket is dropped: the panel paints it over (COVERED).
 */
export function dropRuledOut(parts: Sketch["parts"], brief: string, garment: Garment | null | undefined): Sketch["parts"] {
  const out = { ...parts };
  const torso = garment === "dress" ? "bodice" : "body";
  for (const rule of negatedParts(brief)) {
    if (rule === "pocket") { delete out.pocket; continue; }
    if (rule !== "sleeve" && rule !== "cuff" && rule !== "hood" && rule !== "collar") continue;
    const ids = out[rule];
    if (!ids?.length) continue;
    out[torso] = [...(out[torso] ?? []), ...ids];
    delete out[rule];
  }
  return out;
}

/**
 * Mark the buttons a brief rules out in the drawing itself: F13 draws a placket and buttons for "no buttons"
 * whatever the wording. Each such group gets data-brief-out="buttons" and the name "ruled out", so the sketch
 * (and every stage that reads it) has no buttons; the panel still paints them over by id.
 */
export function markRuledOut(svg: string, brief: string): string {
  if (!negatedParts(brief).includes("buttons")) return svg;
  const ids = new Set(suppressedIds({ svg, parts: {} }, ["buttons"]));
  if (!ids.size) return svg;
  const starts = [...svg.matchAll(/<g\b[^>]*\bid="(component-\d+)"/g)];
  let out = svg.slice(0, starts[0]?.index ?? svg.length);
  starts.forEach((m, i) => {
    const frag = svg.slice(m.index!, i + 1 < starts.length ? starts[i + 1].index! : svg.length);
    out += ids.has(m[1])
      ? frag.replace(m[0], `${m[0]} data-brief-out="buttons"`).replace(/<!--[\s\S]*?-->/, "<!-- ruled out -->")
      : frag;
  });
  return out;
}
