// Spec schemas (Spec subchat). Shared by the server route and the browser.
//   SpecSchema  - zod, matches `Spec` in src/contract.ts exactly (checked at compile time below).
//   ModelSpec   - the shape we ask OpenAI for. Strict structured outputs allow no optional keys,
//                 so the partial `colors` / `prints` records become one nullable field per part.
//   toSpec()    - ModelSpec -> Spec, applying defaults and the "parts win" rules.
import { z } from "zod";
import type { PartName, Sketch, Spec } from "../contract";

// ORCHESTRATOR v2 PATCH (minimal, to keep the build green): full PartName list, garment enum, "none" options,
// features. The Spec subchat owns the real multi-garment logic.
export const PART_NAMES = [
  "body", "collar", "sleeve", "cuff", "pocket", "placket",
  "bodice", "skirt", "waistband", "leg", "hood", "lapel", "strap", "belt", "yoke", "hem", "lining",
] as const satisfies readonly PartName[];
export const GARMENTS = [
  "shirt", "blouse", "t-shirt", "dress", "skirt", "trousers", "shorts", "jacket", "coat", "hoodie", "jumpsuit",
] as const;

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
});

// Compile-time proof that SpecSchema and Spec are the same type, both ways.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const _specMatchesContract: Same<z.infer<typeof SpecSchema>, Spec> = true;
void _specMatchesContract;

// ---- What OpenAI returns (strict: every key required, nulls instead of optional) ----
// No regex/min here: validation happens afterwards with SpecSchema, so a bad value fails loudly.
const ModelPrint = z.object({
  type: z.enum(PRINT_TYPES),
  colors: z.array(z.string()).describe("hex colours, e.g. [\"#ffffff\", \"#3b5ba5\"]"),
  widthCm: z.number().describe("stripe / check repeat or dot spacing in cm"),
});
const perPart = <T extends z.ZodType>(v: T) =>
  z.object(Object.fromEntries(PART_NAMES.map((p) => [p, v.nullable()])) as Record<PartName, z.ZodNullable<T>>);

export const ModelSpecSchema = z.object({
  collar: z.enum(COLLARS),
  pocket: z.enum(POCKETS),
  cuff: z.enum(CUFFS),
  sleeve: z.enum(SLEEVES),
  fit: z.enum(FITS),
  fabric: z.string().describe("one or two words, lower case, e.g. oxford, linen, poplin, denim"),
  colors: perPart(z.string()).describe("hex #rrggbb per part, null when the brief gives no colour"),
  prints: perPart(ModelPrint).describe("print per part, null for a plain part"),
});
export type ModelSpec = z.infer<typeof ModelSpecSchema>;

/** JSON Schema for OpenAI `response_format: { type: "json_schema", strict: true }`. */
export function modelJsonSchema(): Record<string, unknown> {
  const { $schema: _drop, ...schema } = z.toJSONSchema(ModelSpecSchema) as Record<string, unknown>;
  return schema;
}
/** JSON Schema of the contract `Spec` itself, for anyone who wants it. */
export const specJsonSchema = () => z.toJSONSchema(SpecSchema);

// ---- Defaults ----
export const DEFAULT_COLOR = "#f5f5f2";
export const DEFAULTS = {
  collar: "button-down", pocket: "none", cuff: "barrel-2", sleeve: "long", fit: "regular", fabric: "oxford",
} as const satisfies Partial<Spec>;

export function defaultSpec(brief = ""): Spec {
  return {
    brief, garment: "shirt", ...DEFAULTS, features: {},
    colors: { body: DEFAULT_COLOR, collar: DEFAULT_COLOR, sleeve: DEFAULT_COLOR, cuff: DEFAULT_COLOR, placket: DEFAULT_COLOR },
    prints: {},
  };
}

/**
 * Model answer -> contract Spec. Deterministic rules on top of the prompt, so they hold even if the model slips:
 *  - parts win: a sketch with parts but no pocket means pocket "none";
 *  - short sleeves have no cuff;
 *  - every part the garment has gets a colour (the body's colour, else the default white).
 */
export function toSpec(brief: string, m: ModelSpec, parts: Sketch["parts"]): Spec {
  const known = Object.keys(parts ?? {}).length > 0;
  const pocket = known && !parts.pocket ? "none" : m.pocket;
  const cuff = m.sleeve === "short" ? "none" : m.cuff;

  const has: Partial<Record<PartName, boolean>> = {
    body: true, collar: true, sleeve: true, placket: true, cuff: cuff !== "none", pocket: pocket !== "none",
  };
  const base = norm(m.colors.body) ?? DEFAULT_COLOR;
  const colors: Spec["colors"] = {};
  const prints: Spec["prints"] = {};
  for (const p of PART_NAMES) {
    if (!has[p]) continue;
    colors[p] = norm(m.colors[p]) ?? base;
    const pr = m.prints[p];
    if (pr) prints[p] = { type: pr.type, colors: pr.colors.map((c) => norm(c) ?? c), widthCm: pr.widthCm };
  }
  return {
    brief, garment: "shirt",
    collar: m.collar, pocket, cuff, sleeve: m.sleeve, fit: m.fit,
    fabric: m.fabric.trim().toLowerCase() || DEFAULTS.fabric,
    colors, prints, features: {},
  };
}

/** "#ABC" / "abcdef" / "#AbCdEf" -> "#abcdef"; anything else -> null (left for SpecSchema to reject if used). */
function norm(c: string | null | undefined): string | null {
  if (!c) return null;
  let s = c.trim().toLowerCase();
  if (!s.startsWith("#")) s = "#" + s;
  if (/^#[0-9a-f]{3}$/.test(s)) s = "#" + [...s.slice(1)].map((ch) => ch + ch).join("");
  return /^#[0-9a-f]{6}$/.test(s) ? s : null;
}
