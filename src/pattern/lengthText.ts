// Pure: which sentences are exact length changes ("10 cm shorter") and on which garments (src/pattern/length.ts applies them).
import type { Garment } from "../contract";

/** Garments whose length the engine adjusts (the shirt is drafted by its own block and keeps the redraw path). */
export const LENGTH_GARMENTS: readonly Garment[] = ["trousers", "shorts", "jumpsuit", "skirt", "dress", "t-shirt", "blouse", "hoodie", "jacket", "coat"];

const CM = /(\d+(?:[.,]\d+)?)\s*(?:cm|centimet(?:er|re)s?|zentimeter|cent[ií]metros?)\b/;
const SHORTER = /\b(shorter|shorten|reduce[sd]?|decrease[sd]?|crop(?:ped)?|cut|less long)\b|kürzer|kürzen|más corto|acortar|reduc[ie]r/;
const LONGER = /\b(longer|lengthen|extend(?:ed)?|increase[sd]?)\b|länger|verlänger|más largo|alargar/;
const NOT_LENGTH = /\b(ease|wider|width|narrow|sleeve|waist|chest|hip|collar|pocket|cuff|strap|slit|neck|graphic|print|logo)/;

/** cm to add to the length (negative = shorter) when `text` asks for an exact length change, else null. */
export function lengthChange(text: string): number | null {
  const t = text.toLowerCase();
  const m = CM.exec(t);
  if (!m || NOT_LENGTH.test(t)) return null;
  const shorter = SHORTER.test(t), longer = LONGER.test(t);
  if (shorter === longer) return null;
  const n = parseFloat(m[1].replace(",", "."));
  return Number.isFinite(n) && n > 0 && n <= 60 ? (shorter ? -n : n) : null;
}

/** The user said an exact length ("make the dress 10 cm shorter") but the plan lost the number (a cached router answer
 *  was just "shorter length", and F13 then redrew it knee-length: 16.7 cm, not 10). Give the length step the user's
 *  own words back, so src/pattern/length.ts applies exactly what was asked. Other calls are untouched. */
export function keepExactLength<C extends { name: string; args: unknown }>(said: string, calls: C[], garment: Garment): C[] {
  if (lengthChange(said) == null || !LENGTH_GARMENTS.includes(garment)) return calls;
  // the router sometimes plans it as the BODY's back length: the 3D person grows with the dress and nothing shows
  const body = (c: C) => c.name === "set_measurement" && (c.args as { name?: string }).name === "backLength";
  const hasDesign = calls.some((c) => c.name === "change_design");
  return calls.map((c) => (c.name === "change_design" && lengthChange(String((c.args as { change?: string }).change ?? "")) == null) || (!hasDesign && body(c))
    ? ({ name: "change_design", args: { change: said } } as unknown as C) : c);
}
