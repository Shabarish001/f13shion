// Spec schemas (Spec subchat). Shared by the server route and the browser.
//   SpecSchema      - zod, matches `Spec` in src/contract.ts exactly (checked at compile time below).
//   ModelSpecSchema - what the model returns. Strict structured outputs allow no optional keys, so colours and
//                     prints are lists and every feature is a nullable enum from the vocabulary in vocab.ts.
//   toSpec()        - ModelSpec -> Spec: per-garment rules, defaults, and "the sketch's parts win".
import { z } from "zod";
import type { Garment, PartName, Sketch, Spec } from "../contract";
import { colorsNamedIn, nearestColor } from "./colors";
import { COLLAR_WORDS, FEATURE_WORDS, FIT_WORDS, SLEEVE_WORDS } from "./describe";
import { DEFAULT_FABRIC, FABRIC_COLOR, STYLE_FABRIC, FEATURES, FEATURE_KEYS, GARMENTS, GARMENT_RULES, PART_NAMES, type FeatureKey } from "./vocab";

export { GARMENTS, PART_NAMES, FEATURES } from "./vocab";

export const COLLARS = ["button-down", "spread", "cutaway", "mandarin", "none"] as const;
export const POCKETS = ["none", "chest", "two-flap"] as const;
export const CUFFS = ["barrel-1", "barrel-2", "french", "none"] as const;
export const SLEEVES = ["long", "short", "three-quarter", "none"] as const;
export const FITS = ["slim", "regular", "oversized"] as const;
export const PRINT_TYPES = ["stripes", "check", "dots"] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "colour must be #rrggbb");

export const PrintSchema = z.object({
  // "f13" (contract v2.4): a repeat tile F13 drew for one part ("floral print on the collar"); the model never
  // writes it (PRINT_TYPES below), only the print action does, with the tile in svg
  type: z.enum([...PRINT_TYPES, "f13"]),
  colors: z.array(hex).min(1),
  widthCm: z.number().positive().max(50),
  svg: z.string().optional(),
  motif: z.string().optional(),
});

const partial = <T extends z.ZodType>(v: T) =>
  z.object(Object.fromEntries(PART_NAMES.map((p) => [p, v.optional()])) as Record<PartName, z.ZodOptional<T>>);

export const SpecSchema = z.object({
  brief: z.string(),
  garment: z.enum(GARMENTS),
  collar: z.enum(COLLARS),
  pocket: z.enum(POCKETS),
  cuff: z.enum(CUFFS),
  sleeve: z.enum(SLEEVES),
  fit: z.enum(FITS),
  fabric: z.string().min(1),
  colors: partial(hex),
  prints: partial(PrintSchema),
  features: z.record(z.string(), z.string()),
  assumed: z.array(z.string()).optional(), // contract v2.1 (orchestrator); filled by the Spec subchat
}).superRefine((s, ctx) => {
  // features must come from the vocabulary and belong to the garment
  const allowed = GARMENT_RULES[s.garment].features as readonly string[];
  for (const [k, v] of Object.entries(s.features)) {
    const values = (FEATURES as Record<string, readonly string[]>)[k];
    if (!values || !allowed.includes(k) || !values.includes(v)) {
      ctx.addIssue({ code: "custom", path: ["features", k], message: `"${k}: ${v}" is not a ${s.garment} feature` });
    }
  }
});

// Compile-time proof that SpecSchema and Spec are the same type, both ways.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const _specMatchesContract: Same<z.infer<typeof SpecSchema>, Spec> = true;
void _specMatchesContract;

// ---- What the model returns (strict: every key required, nulls instead of optional) ----
// No hex regex here: values are normalised and then validated with SpecSchema, so a bad value fails loudly.
const PartEnum = z.enum(PART_NAMES);
/** Feature pairs "key:value" from the vocabulary: a short list in the answer instead of an object of mostly-nulls. */
export const FEATURE_PAIRS = FEATURE_KEYS.flatMap((k) => FEATURES[k].map((v) => `${k}:${v}`)) as [string, ...string[]];
/** Fields the model can mark as inferred (garment, fabric and colour have their own *_named flags). */
export const ASSUMABLE = ["collar", "pocket", "cuff", "sleeve", "fit", ...FEATURE_KEYS.map((k) => `features.${k}`)] as [string, ...string[]];
export const ModelSpecSchema = z.object({
  garment_named: z.boolean().describe("true if the brief names the garment (in any language)"),
  garment: z.enum(GARMENTS),
  collar: z.enum(COLLARS),
  pocket: z.enum(POCKETS),
  cuff: z.enum(CUFFS),
  sleeve: z.enum(SLEEVES),
  fit: z.enum(FITS),
  fabric_named: z.boolean().describe("true if the brief names the fabric or a word that fixes it (jeans = denim)"),
  fabric: z.string().describe("main fabric in English, one or two lowercase words, e.g. oxford, linen, silk, wool, denim"),
  color_named: z.boolean().describe("true only if the brief names a colour; 'jeans' or 'linen' alone name no colour"),
  main_color: z.string().describe("hex #rrggbb of the main fabric colour"),
  part_colors: z.array(z.object({ part: PartEnum, color: z.string() }))
    .describe("only parts whose colour differs from main_color"),
  prints: z.array(z.object({
    type: z.enum(PRINT_TYPES),
    colors: z.array(z.string()).describe("hex colours, ground colour first"),
    widthCm: z.number().describe("repeat width in cm"),
    parts: z.array(PartEnum).describe("parts that carry this print"),
  })),
  features: z.array(z.enum(FEATURE_PAIRS)).describe("garment-specific details as key:value, only those that apply"),
  assumed: z.array(z.enum(ASSUMABLE)).describe("every other field above whose value the brief did not state and you inferred"),
});
export type ModelSpec = z.infer<typeof ModelSpecSchema>;

/** JSON Schema for strict structured outputs (`response_format: { type: "json_schema", strict: true }`). */
export function modelJsonSchema(): Record<string, unknown> {
  const { $schema: _drop, ...schema } = z.toJSONSchema(ModelSpecSchema) as Record<string, unknown>;
  return schema;
}
/** JSON Schema of the contract `Spec` itself, for anyone who wants it. */
export const specJsonSchema = () => z.toJSONSchema(SpecSchema);

// ---- Defaults ----
export const DEFAULT_COLOR = "#f5f5f2";
export const DEFAULTS = {
  garment: "shirt", collar: "button-down", pocket: "none", cuff: "barrel-2", sleeve: "long", fit: "regular", fabric: "oxford",
} as const satisfies Partial<Spec>;

export function defaultSpec(brief = ""): Spec {
  return {
    brief, ...DEFAULTS, features: {},
    colors: { body: DEFAULT_COLOR, collar: DEFAULT_COLOR, sleeve: DEFAULT_COLOR, cuff: DEFAULT_COLOR, placket: DEFAULT_COLOR },
    prints: {},
  };
}

/** Feature values that only restate the default. */
const UNINFORMATIVE: Record<string, string> = { waist: "natural", hem: "straight", sleeve_style: "set-in", rise: "mid", lining: "unlined" };

/** Parts that carry the garment's main fabric (a print with no parts goes here). */
const MAIN_PARTS: PartName[] = ["body", "bodice", "skirt", "leg"];

/**
 * Model answer -> contract Spec. Deterministic rules on top of the prompt, so they hold even if the model slips:
 *  - shirt-only fields are "none" on garments that cannot have them (cuffs on trousers, a collar on a hoodie);
 *  - parts win: with a known sketch, a part missing from the sketch is absent from the spec (no pocket part ->
 *    pocket "none", no sleeve part -> sleeveless, no hood part -> no hood feature...), and a shirt sketch with a
 *    pocket / cuffs / sleeves gets them even if the brief did not say;
 *  - short or no sleeves have no cuff;
 *  - features only from the vocabulary, only keys that belong to the garment;
 *  - every part the garment has gets a colour (its own, else the main colour).
 */
export function toSpec(brief: string, m: ModelSpec, parts: Sketch["parts"]): Spec {
  const garment: Garment = m.garment;
  const R = GARMENT_RULES[garment];
  const known = Object.values(parts ?? {}).some((ids) => ids && ids.length > 0);
  const has = (p: PartName) => Boolean(parts?.[p]?.length);
  // The brief wins over the drawing, both ways: a part the brief asks for by name is kept even when the drawing
  // lacks it (negations are applied below). The drawing only fills what the brief leaves open.
  const asked = mentionsPart(brief);
  const askedPart = (p: PartName) => asked.has(PART_TERM[p] ?? "");
  const missing = (p: PartName) => known && !has(p) && !askedPart(p);
  /** What the model says it inferred; values the sketch or the garment decide are not assumptions. */
  const assumed = new Set<string>(m.assumed);
  if (!m.garment_named) assumed.add("garment");
  if (!m.fabric_named) assumed.add("fabric");
  if (!m.color_named) assumed.add("main_color");
  const modelFeatures: Record<string, string> = {};
  for (const pair of m.features) {
    const i = pair.indexOf(":");
    const k = pair.slice(0, i);
    if (!(k in modelFeatures)) modelFeatures[k] = pair.slice(i + 1);
  }
  const decided = (path: string) => assumed.delete(path);

  // Shirt-style fields (forced values come from the garment or the sketch: not assumptions)
  let collar = R.collar ? m.collar : (decided("collar"), "none" as const);
  if (missing("collar")) { collar = "none"; decided("collar"); }
  if (garment === "shirt" && has("collar") && collar === "none") collar = "button-down";

  let sleeve = R.sleeves ? m.sleeve : (decided("sleeve"), "none" as const);
  if (missing("sleeve")) { sleeve = "none"; decided("sleeve"); }
  if (R.sleeves && has("sleeve") && sleeve === "none") { sleeve = "long"; decided("sleeve"); }

  let cuff = R.cuff ? m.cuff : (decided("cuff"), "none" as const);
  if (sleeve === "none" || sleeve === "short" || missing("cuff")) { if (cuff !== "none" || !R.cuff) decided("cuff"); cuff = "none"; }
  if (garment === "shirt" && sleeve === "long" && has("cuff") && cuff === "none") cuff = "barrel-2";

  let pocket = R.chestPocket ? m.pocket : (decided("pocket"), "none" as const);
  if (missing("pocket")) { pocket = "none"; decided("pocket"); }
  if (garment === "shirt" && has("pocket") && pocket === "none") { pocket = "chest"; decided("pocket"); }

  // Features: vocabulary, garment, parts
  const features: Record<string, string> = {};
  for (const k of R.features) {
    const v = modelFeatures[k];
    if (v && (FEATURES[k] as readonly string[]).includes(v)) features[k] = v;
  }
  const dropIfMissing: [FeatureKey, PartName][] = [["hood", "hood"], ["lapel", "lapel"], ["pocket_style", "pocket"]];
  for (const [k, p] of dropIfMissing) if (missing(p)) delete features[k];
  // Straps the brief names stay, even when F13 indexed them into the bodice (a thin strap is rarely its own part):
  // dropping them turned a spaghetti-strap dress into a full-shoulder one. Only straps nobody asked for go.
  if (missing("strap") && features.straps && features.straps !== "strapless" && !STRAP_WORDS.test(fold(brief))) delete features.straps;
  if (!features.straps && R.features.includes("straps")) {
    const t = fold(brief);
    if (/\bspaghetti|\bcami(sole)?\b|\bslip dress|\bthin straps?|\bspaghettitrager|\btirantes? finos?/.test(t)) features.straps = "spaghetti";
    else if (/\b(wide|broad) straps?|\bbreite trager|\btirantes? anchos?/.test(t)) features.straps = "wide";
  }
  // A strapped bodice has no sleeves (the model sometimes keeps a default sleeve on a strappy dress).
  if (features.straps && features.straps !== "strapless" && !asked.has("sleeves") && R.sleeves) { sleeve = "none"; decided("sleeve"); }
  if (has("hood") && !features.hood && R.features.includes("hood")) features.hood = "plain";
  if (garment === "hoodie" && !missing("hood") && !features.hood) { features.hood = "plain"; assumed.add("features.hood"); }
  if (sleeve === "none") { delete features.sleeve_style; delete features.cuff_style; }
  // Defaults carry no information; keeping them would make every spec (and its summary) noisy.
  for (const [k, v] of Object.entries(UNINFORMATIVE)) if (features[k] === v) delete features[k];
  if (garment === "shirt" && features.closure === "buttons") delete features.closure;
  if (["t-shirt", "hoodie"].includes(garment) && features.closure === "pullover") delete features.closure;
  if (garment === "skirt" && features.pleats && !features.silhouette) features.silhouette = "pleated"; // a skirt with pleats is pleated
  if (features.rise && (features.waist === "high" || features.waist === "low")) delete features.waist;

  // A print the brief names is a print, not embroidery (the model sometimes files "floral" under detail).
  if (R.features.includes("print") && !features.print) {
    for (const v of FEATURES.print) {
      if ([v, ...(FEATURE_WORDS[`print:${v}`] ?? []), ...(PLAIN_WORDS[`print:${v}`] ?? [])].some((w) => mentions(brief, w))) { features.print = v; break; }
    }
  }
  if (features.detail === "embroidery" && !/embroider|stick|bordad/i.test(brief)) delete features.detail;

  // Negations are stated facts and beat both the model and the sketch ("no buttons", "without a pocket", "ärmellos").
  const neg = negations(brief);
  const stated = (path: string) => assumed.delete(path);
  if (neg.has("buttons")) {
    if (!features.closure || ["buttons", "snaps"].includes(features.closure)) {
      if (["shirt", "blouse", "dress", "t-shirt", "hoodie", "jumpsuit"].includes(garment) && R.features.includes("closure")) features.closure = "pullover";
      else delete features.closure;
    }
    if (features.cuff_style === "buttoned") delete features.cuff_style;
    delete features.breasted;
    stated("features.closure");
  }
  if (neg.has("zip") && features.closure && /zip/.test(features.closure)) { delete features.closure; stated("features.closure"); }
  if (neg.has("pocket")) { pocket = "none"; delete features.pocket_style; stated("pocket"); }
  if (neg.has("collar")) { collar = "none"; stated("collar"); }
  if (neg.has("sleeves")) { sleeve = "none"; delete features.sleeve_style; delete features.cuff_style; stated("sleeve"); }
  if (neg.has("cuffs") || sleeve === "none") { cuff = "none"; delete features.cuff_style; if (neg.has("cuffs")) stated("cuff"); }
  if (neg.has("hood")) { delete features.hood; stated("features.hood"); }
  if (neg.has("lining")) { delete features.lining; stated("features.lining"); }
  // Consistency: no buttons (or a pullover) means no button-down collar; short sleeves have no buttoned cuffs.
  if ((neg.has("buttons") || features.closure === "pullover") && collar === "button-down") {
    collar = /\b(band|stand|mandarin|grandad|stehkragen|mao)\b/i.test(brief) ? "mandarin" : "spread";
    assumed.add("collar");
  }
  if (sleeve === "short" && cuff !== "none") cuff = "none";

  // Which parts exist
  const present = new Set<PartName>(R.core);
  if (collar !== "none") present.add("collar");
  if (sleeve !== "none") present.add("sleeve");
  if (cuff !== "none" || (features.cuff_style && sleeve !== "short")) present.add("cuff");
  if (pocket !== "none" || features.pocket_style) present.add("pocket");
  if (features.hood) present.add("hood");
  if (features.lapel) present.add("lapel");
  if (features.straps && features.straps !== "strapless") present.add("strap");
  if (features.lining && features.lining !== "unlined") present.add("lining");
  if (features.waist === "belted") present.add("belt");
  const allowed = new Set<PartName>([...R.core, ...R.optional]);
  for (const pc of m.part_colors) if (allowed.has(pc.part)) present.add(pc.part);
  for (const pr of m.prints) for (const p of pr.parts) if (allowed.has(p)) present.add(p);
  if (known) {
    for (const p of [...present]) if (!R.core.includes(p) && missing(p)) present.delete(p); // the drawing fills the rest
    for (const p of PART_NAMES) if (has(p)) present.add(p);                              // sketch parts get colours
  }
  if (sleeve === "none") { present.delete("sleeve"); present.delete("cuff"); }
  // ...and negations beat the sketch too
  const negParts: [string, PartName][] = [["pocket", "pocket"], ["collar", "collar"], ["sleeves", "sleeve"], ["cuffs", "cuff"], ["hood", "hood"], ["lining", "lining"]];
  for (const [n, p] of negParts) if (neg.has(n)) present.delete(p);
  if (neg.has("sleeves")) present.delete("cuff");

  // Fabric, and its usual colour when the brief named no colour (jeans are denim blue, not navy)
  let fabric = m.fabric.trim().toLowerCase();
  if (!fabric) { fabric = DEFAULT_FABRIC[garment]; assumed.add("fabric"); }
  if (!m.fabric_named && features.style && STYLE_FABRIC[features.style]) fabric = STYLE_FABRIC[features.style]; // bomber -> nylon
  const colourAssumed = assumed.delete("main_color");
  const fabricColour = colourAssumed ? FABRIC_COLOR[fabric] ?? FABRIC_COLOR[fabric.split(" ").at(-1)!] : undefined;
  const main = fabricColour ?? norm(m.main_color) ?? DEFAULT_COLOR;

  // Colours and prints
  const own = new Map(m.part_colors.map((pc) => [pc.part, norm(pc.color)]));
  // A print the brief names is never lost (the model sometimes drops "tartan" or "Karo"): add it on the main fabric.
  const printsIn = [...m.prints];
  const namedPrint = PRINT_WORDS.find(([, re]) => re.test(fold(brief)))?.[0];
  const printReachesMain = printsIn.some((pr) => (pr.parts.length ? pr.parts : MAIN_PARTS).some((p) => present.has(p) && MAIN_PARTS.includes(p)));
  if (namedPrint && !printReachesMain) {
    const second = m.part_colors.map((pc) => norm(pc.color)).find((c) => c && c !== main)
      ?? colorsNamedIn(brief).find((c) => nearestColor(c).en !== nearestColor(main).en)
      ?? (namedPrint === "dots" ? (isDark(main) ? "#f5f5f2" : "#1c1c1c") : main === "#3b5ba5" ? "#f5f5f2" : "#3b5ba5");
    const width = namedPrint === "dots" ? 2 : namedPrint === "stripes" ? 1 : /tartan|plaid|schotten/.test(fold(brief)) ? 5 : 0.6;
    printsIn.push({ type: namedPrint, colors: [main, second], widthCm: width, parts: [] });
  }
  const colors: Spec["colors"] = {};
  const prints: Spec["prints"] = {};
  for (const p of PART_NAMES) {
    if (!present.has(p)) continue;
    const c = own.get(p);
    colors[p] = c ?? main;
    if (!c && colourAssumed) assumed.add(`colors.${p}`);
  }
  for (const pr of printsIn) {
    const targets = pr.parts.length ? pr.parts : MAIN_PARTS;
    const prColors = pr.colors.map((c) => norm(c) ?? c);
    const widthCm = Number.isFinite(pr.widthCm) && pr.widthCm > 50 ? 50 : pr.widthCm;
    for (const p of targets) {
      if (!present.has(p)) continue;
      prints[p] = { type: pr.type, colors: prColors.length ? prColors : [colors[p] ?? main], widthCm };
    }
  }

  // Guard against the model flagging what the brief says: a value whose own words are in the brief is stated.
  const said = (words: (string | undefined)[]) => words.some((w) => w && mentions(brief, w));
  for (const path of [...assumed]) {
    const [head, key] = path.split(".");
    const v = head === "features" ? features[key] : undefined;
    if (head === "features" && v && said([v, ...(FEATURE_WORDS[`${key}:${v}`] ?? []), ...(PLAIN_WORDS[`${key}:${v}`] ?? [])])) assumed.delete(path);
    else if (head === "fit" && m.fit !== "regular" && said([m.fit, "relaxed", "loose", "weit", "holgado", ...FIT_WORDS[m.fit]])) assumed.delete(path);
    else if (head === "sleeve" && said([...SLEEVE_WORDS[sleeve], ...(sleeve === "none" ? ["no sleeves", "sin manga"] : [])])) assumed.delete(path);
    else if (head === "collar" && collar !== "none" && said([collar, ...COLLAR_WORDS[collar]])) assumed.delete(path);
  }

  // Only keep assumptions about values the spec actually has
  const exists = (path: string) => {
    const [head, key] = path.split(".");
    if (head === "features") return key in features;
    if (head === "colors") return key in colors;
    return (["garment", "collar", "pocket", "cuff", "sleeve", "fit", "fabric"] as string[]).includes(head);
  };
  // An absent shirt part ("none" collar on a dress) is not an assumption worth showing.
  const absent = (path: string) => ({ collar, pocket, cuff } as Record<string, string>)[path] === "none";
  const assumedList = [...assumed].filter((p) => exists(p) && !absent(p)).sort();

  return {
    brief, garment, collar, pocket, cuff, sleeve, fit: m.fit, fabric,
    colors, prints, features, assumed: assumedList,
  };
}

/** Part words in en/de/es, typo-tolerant ("sleve", "pockt", "colar"), and the stems that take -less / -los. */
const TERMS: Record<string, [nouns: string, stems: string]> = {
  buttons: ["but+ons?|knopfe?n?|botone?s?", "but+on|knopf"],
  pocket: ["(?:chest |breast )?poc?ke?ts?|(?:brust)?taschen?|bolsillos?", "poc?ke?t|taschen"],
  collar: ["coll?ars?|coll?ers?|kragen|cuellos?", "coll?ar|kragen"],
  sleeves: ["sle{1,2}ve?s?|armeln?|mangas?", "sle{1,2}ve?|armel"],
  cuffs: ["cuf+s?|manschetten?|punos?", "cuf+"],
  hood: ["hoods?|kapuzen?|capuchas?", "hood|kapuzen"],
  lining: ["linings?|futter|forros?", "lining"],
  zip: ["zips?|zippers?|reissverschluss|reißverschluss|cremalleras?", "zip"],
};
const NEG = "(?:no|not|without|w/o|sans|ohne|kein|keine|keinen|keiner|sin|ni)";

/** Parts the brief asks for by name, and does not negate ("short sleeves", "chest pocket", "mit Kapuze"). */
export function mentionsPart(brief: string): Set<string> {
  const t = fold(brief), neg = negations(brief), out = new Set<string>();
  for (const [key, [nouns]] of Object.entries(TERMS)) {
    if (key === "buttons" || key === "zip" || neg.has(key)) continue;
    if (new RegExp(`(?:^|[^\\p{L}])(?:${nouns})(?:$|[^\\p{L}])`, "u").test(t)) out.add(key);
  }
  return out;
}

/** Brief words that name a print the Print type can draw, in en/de/es (folded: no accents). */
const PRINT_WORDS: [(typeof PRINT_TYPES)[number], RegExp][] = [
  ["check", /\b(check(ed)?|checkered|gingham|plaid|tartan|karo|kariert|schotten|vichy|cuadros?|escoces[ae]?)\b/],
  ["stripes", /\b(stripe[sd]?|pinstripe[sd]?|streifen|gestreift|rayas?|rayad[ao])\b/],
  ["dots", /\b(polka|dots?|dotted|punkte|gepunktet|lunares)\b/],
];
const isDark = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return 0.299 * r + 0.587 * g + 0.114 * b < 110; };

/** Brief words that name straps (folded), in en/de/es. */
const STRAP_WORDS = /\b(straps?|strappy|spaghetti|camisole|cami|slip dress|trager\w*|tirantes?|breteles?)\b/;

/** PartName -> the TERMS key that names it in a brief. */
const PART_TERM: Partial<Record<PartName, string>> = { pocket: "pocket", sleeve: "sleeves", collar: "collar", cuff: "cuffs", hood: "hood", lining: "lining" };

export interface SpecConflict { path: string; brief: string; sketch: string; message: string }

/** Where the brief and the drawing disagree, for the UI ("the drawing shows sleeves but you said sleeveless").
 *  Derived from brief + parts + the final spec, so it also works on a cached answer. */
export function specConflicts(brief: string, spec: Spec, parts: Sketch["parts"]): SpecConflict[] {
  const has = (p: PartName) => Boolean(parts?.[p]?.length);
  const known = Object.values(parts ?? {}).some((ids) => ids && ids.length > 0);
  if (!known) return [];
  const neg = negations(brief), asked = mentionsPart(brief);
  const out: SpecConflict[] = [];
  const rows: [key: string, part: PartName, path: string, noun: string][] = [
    ["sleeves", "sleeve", "sleeve", "sleeves"], ["pocket", "pocket", "pocket", "a pocket"], ["collar", "collar", "collar", "a collar"],
    ["cuffs", "cuff", "cuff", "cuffs"], ["hood", "hood", "features.hood", "a hood"], ["lining", "lining", "features.lining", "a lining"],
  ];
  for (const [key, part, path, noun] of rows) {
    if (neg.has(key) && has(part)) out.push({ path, brief: "none", sketch: "drawn", message: `The drawing shows ${noun}, but you said no ${key}; the spec follows your brief.` });
    else if (asked.has(key) && !has(part) && GARMENT_RULES[spec.garment].optional.includes(part)) {
      out.push({ path, brief: "asked", sketch: "not drawn", message: `You asked for ${noun}, but the drawing has none; the spec follows your brief.` });
    }
  }
  return out;
}

function asksOtherPockets(t: string, nouns: string, before: RegExp, suffix: RegExp): boolean {
  const rest = t.replace(new RegExp(before.source, "gu"), " ").replace(new RegExp(suffix.source, "gu"), " ");
  return new RegExp(`(?:^|[^\\p{L}])(?:${nouns})(?:$|[^\\p{L}])`, "u").test(rest);
}

/** What a brief explicitly rules out, in en/de/es: "no buttons", "without a chest pocket", "buttonless",
 *  "ohne Knöpfe", "kein Kragen", "kragenlos", "ärmellos", "sin botones", "sin bolsillo", "unlined". */
export function negations(brief: string): Set<string> {
  const t = fold(brief);
  const out = new Set<string>();
  for (const [key, [nouns, stems]] of Object.entries(TERMS)) {
    const before = new RegExp(`(?:^|[^\\p{L}])${NEG}\\s+(?:[\\p{L}-]+\\s+){0,2}?(?:${nouns})(?:$|[^\\p{L}])`, "u");
    const suffix = new RegExp(`(?:${stems})(?:less|los)`, "u");
    if (before.test(t) || suffix.test(t)) {
      if (key === "pocket" && asksOtherPockets(t, nouns, before, suffix)) continue;
      out.add(key);
    }
  }
  if (/\b(unlined|ungefuttert|sin forro)\b/.test(t)) out.add("lining");
  return out;
}

/** Lowercase, accents removed, hyphens as spaces: "Ärmellos, Knöpfe" -> "armellos, knopfe". */
function fold(t: string): string {
  return t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[-_]/g, " ");
}

/** Extra words that state a feature value in briefs (adjective forms the summary words don't cover). */
const PLAIN_WORDS: Record<string, string[]> = {
  "leg:wide": ["weit", "ancho", "amplio", "palazzo"], "leg:slim": ["schmal", "estrecho"], "leg:straight": ["gerade", "recto"],
  "leg:flared": ["schlag", "campana"], "length:maxi": ["lang", "largo"], "length:mini": ["kurz", "corto"],
  "rise:high": ["high waist", "high-waisted", "hoher bund", "tiro alto", "talle alto"], "lining:full": ["lined", "gefüttert", "forrado"],
  "closure:front zip": ["zip", "reißverschluss", "cremallera"], "closure:buttons": ["button", "knopf", "botones"],
  "print:floral": ["flower", "flowers", "flowered", "blumen", "flores", "floreado", "floral"], "print:animal": ["leopard", "zebra", "snake", "leo"],
  "print:camouflage": ["camo", "tarn"], "print:houndstooth": ["pied de poule", "pied-de-poule"],
  "closure:pullover": ["pullover", "popover", "pull-on", "slip-on", "schlupf", "überzieh"],
};

/** Word-start, case- and accent-insensitive match of a phrase in the brief ("midi", "V-neck", "manga corta"). */
function mentions(brief: string, phrase: string): boolean {
  const p = fold(phrase).trim();
  if (p.length < 3) return false;
  // allow a short inflection ending: ärmellos -> ärmelloses, kurz -> kurzen
  return new RegExp(`(^|[^\\p{L}])${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\p{L}{0,3}($|[^\\p{L}])`, "u").test(fold(brief));
}

/** "#ABC" / "abcdef" / "#AbCdEf" -> "#abcdef"; anything else -> null (left for SpecSchema to reject if used). */
export function norm(c: string | null | undefined): string | null {
  if (!c) return null;
  let s = c.trim().toLowerCase();
  if (!s.startsWith("#")) s = "#" + s;
  if (/^#[0-9a-f]{3}$/.test(s)) s = "#" + [...s.slice(1)].map((ch) => ch + ch).join("");
  return /^#[0-9a-f]{6}$/.test(s) ? s : null;
}
