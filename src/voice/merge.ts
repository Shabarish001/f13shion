// change_design keeps everything the user didn't ask to change. F13's redraw can invent details (a chest pocket on a
// pocketless shirt), and the spec route's "parts win" rule would copy them in; so after a redraw only the fields the
// revision says it changed come from the new spec. Pure, so src/voice/check.ts tests it without a browser.
import type { PartName, Spec } from "../contract";

const FIELDS = ["garment", "collar", "pocket", "cuff", "sleeve", "fit", "fabric"] as const;

export function mergeSpec(prev: Spec, next: Spec, changed: string[], keepColors: boolean, parts: PartName[]): Spec {
  const ch = new Set(changed.map((c) => c.toLowerCase()));
  const out: Spec = { ...next };
  for (const f of FIELDS) if (!ch.has(f)) (out as unknown as Record<string, unknown>)[f] = prev[f];
  if (ch.has("fabric")) out.fabric = next.fabric;

  // Features: previous ones, with the changed keys taken from the new spec (or dropped when it no longer has them).
  const features = { ...prev.features };
  for (const k of ch) {
    if (FIELDS.includes(k as (typeof FIELDS)[number])) continue;
    if (k in next.features) features[k] = next.features[k];
    else delete features[k];
  }
  // A garment change is a different garment: its features start fresh.
  out.features = ch.has("garment") ? next.features : features;

  if (keepColors) {
    const keep = new Set<PartName>([...parts, ...(Object.keys(next.colors) as PartName[]), "body"]);
    const pick = <T,>(r: Partial<Record<PartName, T>>) =>
      Object.fromEntries(Object.entries(r).filter(([p]) => keep.has(p as PartName))) as Partial<Record<PartName, T>>;
    out.colors = { ...next.colors, ...pick(prev.colors) };
    out.prints = { ...next.prints, ...pick(prev.prints) };
  }
  // A removed pocket has no colour to keep.
  if (out.pocket === "none") { delete out.colors.pocket; delete out.prints.pocket; }
  return out;
}

/** The spec facts the revision needs to keep the design stable (sent with /api/command/revise). */
export const specFacts = (s: Spec) => ({
  garment: s.garment, collar: s.collar, pocket: s.pocket, cuff: s.cuff, sleeve: s.sleeve, fit: s.fit, fabric: s.fabric,
  features: s.features,
});
