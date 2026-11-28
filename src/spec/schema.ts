// Spec schemas (Spec subchat). Shared by the server route and the browser.
//   SpecSchema      - zod, matches `Spec` in src/contract.ts exactly (checked at compile time below).
//   ModelSpecSchema - what the model returns. Strict structured outputs allow no optional keys, so colours and
//                     prints are lists and every feature is a nullable enum from the vocabulary in vocab.ts.
//   toSpec()        - ModelSpec -> Spec: per-garment rules, defaults, and "the sketch's parts win".
import { z } from "zod";
import type { Garment, PartName, Sketch, Spec } from "../contract";
import { DEFAULT_FABRIC, FEATURES, FEATURE_KEYS, GARMENTS, GARMENT_RULES, PART_NAMES, type FeatureKey } from "./vocab";

export { GARMENTS, PART_NAMES, FEATURES } from "./vocab";

export const COLLARS = ["button-down", "spread", "cutaway", "mandarin", "none"] as const;
export const POCKETS = ["none", "chest", "two-flap"] as const;
export const CUFFS = ["barrel-1", "barrel-2", "french", "none"] as const;
export const SLEEVES = ["long", "short", "three-quarter", "none"] as const;
export const FITS = ["slim", "regular", "oversized"] as const;
export const PRINT_TYPES = ["stripes", "check", "dots"] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "colour must be #rrggbb");

export const PrintSchema = z.object({
  type: z.enum(PRINT_TYPES),
  colors: z.array(hex).min(1),
  widthCm: z.number().positive().max(50),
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
export const ModelSpecSchema = z.object({
  garment: z.enum(GARMENTS),
  collar: z.enum(COLLARS),
  pocket: z.enum(POCKETS),
  cuff: z.enum(CUFFS),
  sleeve: z.enum(SLEEVES),
  fit: z.enum(FITS),
  fabric: z.string().describe("main fabric in English, one or two lowercase words, e.g. oxford, linen, silk, wool, denim"),
  main_color: z.string().describe("hex #rrggbb of the main fabric colour"),
  part_colors: z.array(z.object({ part: PartEnum, color: z.string() }))
    .describe("only parts whose colour differs from main_color"),
  prints: z.array(z.object({
    type: z.enum(PRINT_TYPES),
    colors: z.array(z.string()).describe("hex colours, ground colour first"),
    widthCm: z.number().describe("repeat width in cm"),
    parts: z.array(PartEnum).describe("parts that carry this print"),
  })),
  features: z.object(
    Object.fromEntries(FEATURE_KEYS.map((k) => [k, z.enum(FEATURES[k] as unknown as [string, ...string[]]).nullable()])),
  ).describe("garment-specific details; null when the brief and garment do not call for it"),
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
const UNINFORMATIVE: Record<string, string> = { waist: "natural", hem: "straight", sleeve_style: "set-in", rise: "mid" };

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
  const missing = (p: PartName) => known && !has(p);

  // Shirt-style fields
  let collar = R.collar ? m.collar : "none";
  if (missing("collar")) collar = "none";
  if (garment === "shirt" && has("collar") && collar === "none") collar = "button-down";

  let sleeve = R.sleeves ? m.sleeve : "none";
  if (missing("sleeve")) sleeve = "none";
  if (R.sleeves && has("sleeve") && sleeve === "none") sleeve = "long";

  let cuff = R.cuff ? m.cuff : "none";
  if (sleeve === "none" || sleeve === "short" || missing("cuff")) cuff = "none";
  if (garment === "shirt" && sleeve === "long" && has("cuff") && cuff === "none") cuff = "barrel-2";

  let pocket = R.chestPocket ? m.pocket : "none";
  if (missing("pocket")) pocket = "none";
  if (garment === "shirt" && has("pocket") && pocket === "none") pocket = "chest";

  // Features: vocabulary, garment, parts
  const features: Record<string, string> = {};
  for (const k of R.features) {
    const v = m.features[k];
    if (v && (FEATURES[k] as readonly string[]).includes(v)) features[k] = v;
  }
  const dropIfMissing: [FeatureKey, PartName][] = [["hood", "hood"], ["lapel", "lapel"], ["pocket_style", "pocket"]];
  for (const [k, p] of dropIfMissing) if (missing(p)) delete features[k];
  if (missing("strap") && features.straps && features.straps !== "strapless") delete features.straps;
  if (has("hood") && !features.hood && R.features.includes("hood")) features.hood = "plain";
  if (garment === "hoodie" && !missing("hood") && !features.hood) features.hood = "plain"; // a hoodie has a hood
  if (sleeve === "none") delete features.sleeve_style;
  // Defaults carry no information; keeping them would make every spec (and its summary) noisy.
  for (const [k, v] of Object.entries(UNINFORMATIVE)) if (features[k] === v) delete features[k];
  if (garment === "shirt" && features.closure === "buttons") delete features.closure;
  if (["t-shirt", "hoodie"].includes(garment) && features.closure === "pullover") delete features.closure;
  if (features.breasted && features.closure === "buttons") delete features.closure;
  if (features.rise && (features.waist === "high" || features.waist === "low")) delete features.waist;

  // Which parts exist
  const present = new Set<PartName>(R.core);
  if (collar !== "none") present.add("collar");
  if (sleeve !== "none") present.add("sleeve");
  if (cuff !== "none") present.add("cuff");
  if (pocket !== "none" || features.pocket_style) present.add("pocket");
  if (features.hood) present.add("hood");
  if (features.lapel) present.add("lapel");
  if (features.straps && features.straps !== "strapless") present.add("strap");
  if (features.lining && features.lining !== "none") present.add("lining");
  if (features.waist === "belted") present.add("belt");
  const allowed = new Set<PartName>([...R.core, ...R.optional]);
  for (const pc of m.part_colors) if (allowed.has(pc.part)) present.add(pc.part);
  for (const pr of m.prints) for (const p of pr.parts) if (allowed.has(p)) present.add(p);
  if (known) {
    for (const p of [...present]) if (!R.core.includes(p) && !has(p)) present.delete(p); // parts win
    for (const p of PART_NAMES) if (has(p)) present.add(p);                              // sketch parts get colours
  }
  // a cuff part on a long sleeve (hoodie rib, coat cuff) is real even when the shirt-cuff field is "none"
  if (sleeve === "none") { present.delete("sleeve"); present.delete("cuff"); }

  // Colours and prints
  const main = norm(m.main_color) ?? DEFAULT_COLOR;
  const own = new Map(m.part_colors.map((pc) => [pc.part, norm(pc.color)]));
  const colors: Spec["colors"] = {};
  const prints: Spec["prints"] = {};
  for (const p of PART_NAMES) if (present.has(p)) colors[p] = own.get(p) ?? main;
  for (const pr of m.prints) {
    const targets = pr.parts.length ? pr.parts : MAIN_PARTS;
    for (const p of targets) {
      if (!present.has(p)) continue;
      prints[p] = { type: pr.type, colors: pr.colors.map((c) => norm(c) ?? c), widthCm: pr.widthCm };
    }
  }

  return {
    brief, garment, collar, pocket, cuff, sleeve, fit: m.fit,
    fabric: m.fabric.trim().toLowerCase() || DEFAULT_FABRIC[garment],
    colors, prints, features,
  };
}

/** "#ABC" / "abcdef" / "#AbCdEf" -> "#abcdef"; anything else -> null (left for SpecSchema to reject if used). */
export function norm(c: string | null | undefined): string | null {
  if (!c) return null;
  let s = c.trim().toLowerCase();
  if (!s.startsWith("#")) s = "#" + s;
  if (/^#[0-9a-f]{3}$/.test(s)) s = "#" + [...s.slice(1)].map((ch) => ch + ch).join("");
  return /^#[0-9a-f]{6}$/.test(s) ? s : null;
}
