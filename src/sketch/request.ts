// Pure helpers shared by the browser and the server (server/routes/draw.ts imports this file):
// garment detection in en/es/de, the deterministic brief -> F13 request fallback, and front/back views.
import type { Garment } from "../contract";

export type View = "front" | "back";

export const GARMENTS: readonly Garment[] = [
  "shirt", "blouse", "t-shirt", "dress", "skirt", "trousers", "shorts", "jacket", "coat", "hoodie", "jumpsuit",
];

// Order matters: more specific words first (a "shirt dress" is a dress, a "hoodie jacket" is a hoodie).
// German compounds put the garment last ("Sommerkleid", "Jeansjacke", "Stoffhose"), so German words match
// at the end of a word, not only at its start.
const GARMENT_WORDS: [Garment, RegExp][] = [
  ["jumpsuit", /\b(jumpsuit|overall|boiler ?suit|mono|monos|overall|einteiler)\b/i],
  ["hoodie", /\b(hoodie|hoody|hooded sweat\w*|sudadera con capucha|kapuzen\w*|hoodies)\b/i],
  ["dress", /\b(dress|gown|vestido)\b|(kleid|kleider)\b/i],
  ["coat", /\b(coat|trench|parka|overcoat|abrigo)\b|(mantel|mäntel)(?![a-zäöüß])/i],
  ["jacket", /\b(jacket|blazer|bomber|chaqueta|cazadora|americana|sakko)\b|(jacke|jacken)\b/i],
  ["skirt", /\b(skirt|falda)\b|(rock)\b|(röcke)(?![a-zäöüß])/i],
  ["shorts", /\b(shorts|bermudas?|pantal[oó]n(?:es)? cortos?|kurze hose)\b/i],
  ["trousers", /\b(trousers|pants|jeans|chinos|slacks|joggers|pantal[oó]n(?:es)?)\b|(hose|hosen)\b/i],
  ["t-shirt", /\b(t-?shirt|tee|camiseta|polo)\b/i],
  ["blouse", /\b(blouse|blusa)\b|(bluse|blusen)\b/i],
  ["shirt", /\b(shirt|overshirt|camisa)\b|(hemd|hemden)\b/i],
];

/** The garment a brief names, or null. German compounds ("Kapuzenpulli", "Hosenrock") are matched by their parts. */
export function detectGarment(text: string): Garment | null {
  for (const [g, re] of GARMENT_WORDS) if (re.test(text)) return g;
  return null;
}

/**
 * Deterministic fallback when the AI rewrite is unavailable: keeps the brief's own garment and words.
 * "Light blue oxford shirt, button-down collar, chest pocket" ->
 * "a light blue oxford shirt with button-down collar and chest pocket"
 */
export function briefToDescription(brief: string): string {
  const chunks = brief
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/g, "")
    .split(/[,;]| with /i)
    .map((c) => c.trim())
    .filter(Boolean);
  if (!chunks.length) return "";
  let head = chunks[0].charAt(0).toLowerCase() + chunks[0].slice(1);
  if (!detectGarment(brief)) head = `${head} garment`;
  const details = chunks.slice(1);
  const withPart = details.length
    ? ` with ${details.length > 1 ? `${details.slice(0, -1).join(", ")} and ${details.at(-1)}` : details[0]}`
    : "";
  const phrase = `${head}${withPart}`;
  return /^(a|an|the)\s/i.test(phrase) ? phrase : `${/^[aeiou]/i.test(phrase) ? "an" : "a"} ${phrase}`;
}

/** The full F13 request for a garment description and a view. */
export function requestFor(description: string, view: View = "front"): string {
  return `${description.trim().replace(/[.\s]+$/, "")}, ${view} view, laid flat`;
}

/** The same request for the other view. Works on any request built by requestFor (and edits of it). */
export function withView(request: string, view: View): string {
  if (/\b(front|back) view\b/i.test(request)) return request.replace(/\b(front|back) view\b/i, `${view} view`);
  return `${request.replace(/[.\s]+$/, "")}, ${view} view`;
}

/** Back-compat for round-1 callers: the brief's full front request using the fallback description. */
export function briefToRequest(brief: string): string {
  const d = briefToDescription(brief);
  return d ? requestFor(d, "front") : "";
}
