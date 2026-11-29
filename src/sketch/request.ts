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
  const chunks = positivePhrasing(brief)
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

// ---------- negations ----------
// F13 ignores "no X" (asked for "no buttons" it still draws six). So we (1) phrase requests positively and
// (2) hide the parts the brief or spec rules out, as a safety net (see SketchPanel).

/** What a brief or spec rules out. "buttons" covers buttons and buttonholes; the rest are PartNames. */
export type Suppressed = "buttons" | "pocket" | "collar" | "sleeve" | "cuff" | "hood" | "belt";

const NO = String.raw`(?:no|without|w\/o|zero|sin|ohne|sem|keine?n?)`;
// Nouns, with the typos briefs really contain ("colar", "sleve", "buton", "pockit").
const BUTTON_N = String.raw`(?:butt?ons?|botones?|knöpfe|knopf|botões|botão)`;
const POCKET_N = String.raw`(?:pock?(?:et|it)s?|poc?ket?s?|bolsillos?|taschen?|bolsos?)`;
const COLLAR_N = String.raw`(?:coll?[ae]r|coll?or|cuello|kragen|gola)`;
const SLEEVE_N = String.raw`(?:slee?ves?|mangas?|ärmel|ärmeln)`;
const SLEEVELESS = String.raw`\bsle+ve?le?s+\b`; // sleeveless, sleveless, sleevless, sleevles
const NEGATIONS: [Suppressed, RegExp][] = [
  ["buttons", new RegExp(String.raw`\b${NO}\s+(?:\w+\s+){0,2}${BUTTON_N}\b|\bbutt?on-?less\b|\bknopflos\w*|\bbutton-?free\b`, "i")],
  ["pocket", new RegExp(String.raw`\b${NO}\s+(?:\w+\s+){0,2}${POCKET_N}\b|\bpocketless\b|\bohne\s+brusttasche\b`, "i")],
  ["collar", new RegExp(String.raw`\b${NO}\s+(?:\w+\s+){0,2}${COLLAR_N}\b|\bcollarless\b|\bkragenlos\w*`, "i")],
  ["sleeve", new RegExp(String.raw`\b${NO}\s+(?:\w+\s+){0,2}${SLEEVE_N}\b|${SLEEVELESS}|\bärmellos\w*|\bsin\s+mangas\b`, "i")],
  ["cuff", new RegExp(String.raw`\b${NO}\s+(?:\w+\s+){0,2}(?:cuffs?|puños?|manschetten?|bündchen)\b`, "i")],
  ["hood", new RegExp(String.raw`\b${NO}\s+(?:\w+\s+){0,2}(?:hood|capucha|kapuze)\b`, "i")],
  ["belt", new RegExp(String.raw`\b${NO}\s+(?:\w+\s+){0,2}(?:belt|tie|cinturón|gürtel)\b`, "i")],
];

/** The parts a brief explicitly rules out ("no buttons", "sin bolsillos", "ohne Knöpfe", "collarless"...). */
export function negatedParts(text: string): Suppressed[] {
  return NEGATIONS.filter(([p, re]) => re.test(text) && !(p === "pocket" && asksOtherPockets(text, re))).map(([p]) => p);
}

/** "two side pockets, no kangaroo pocket": one kind of pocket is ruled out, pockets as such are not. */
function asksOtherPockets(text: string, re: RegExp): boolean {
  const rest = text.replace(new RegExp(re.source, "gi"), " ");
  return new RegExp(String.raw`\b${POCKET_N}`, "i").test(rest);
}

// Positive phrasing F13 does follow, for the deterministic fallback (Gemini is told the same rule).
const POSITIVE: [RegExp, string][] = [
  [new RegExp(String.raw`\b${NO}\s+(?:\w+\s+){0,2}${BUTTON_N}\b|\bbutt?on-?less\b`, "gi"), "a plain pullover front"],
  [new RegExp(String.raw`\b${NO}\s+(?:\w+\s+){0,2}${POCKET_N}\b|\bpocketless\b`, "gi"), "a clean plain chest"],
  [new RegExp(String.raw`\b${NO}\s+(?:\w+\s+){0,2}${SLEEVE_N}\b|${SLEEVELESS}`, "gi"), "sleeveless"],
  [new RegExp(String.raw`\b${NO}\s+(?:\w+\s+){0,2}${COLLAR_N}\b|\bcollarless\b`, "gi"), "a simple round neckline"],
];

/** Rewrite "no X" phrases as what IS there, so F13 draws the right thing. */
export function positivePhrasing(text: string): string {
  // A ruled-out kind of pocket next to pockets that stay ("no kangaroo pocket"): just drop the phrase.
  const keepPockets = !negatedParts(text).includes("pocket") && NEGATIONS[1][1].test(text);
  return POSITIVE.reduce((s, [re, rep]) => s.replace(re, keepPockets && rep === "a clean plain chest" ? "" : rep), text)
    .replace(/\s*,\s*(,|$)/g, "$1").replace(/\s+/g, " ").trim();
}

// "A clean plain chest" (for "no pocket") also makes F13 leave the buttons off, while the spec still says a
// buttoned shirt. So a shirt or blouse request names its closure unless the brief rules buttons out.
const BUTTONED: Garment[] = ["shirt", "blouse"];
const CLOSURE_WORDS = /\b(butt?ons?|buttoned|button-down|zip|zipper|pullover|popover|snaps?|toggles?|placket|wrap|tie front)\b/i;

/** The description with "buttons down the front" added when a shirt's closure would otherwise be left out. */
export function withClosure(description: string, brief: string, garment: Garment | null | undefined): string {
  if (!garment || !BUTTONED.includes(garment)) return description;
  if (negatedParts(brief).includes("buttons") || CLOSURE_WORDS.test(description)) return description;
  return `${description.trim().replace(/[.\s]+$/, "")}, with buttons down the front`;
}
