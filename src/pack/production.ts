// The pack's production pages, pure logic: what one garment costs, the production calendar and the factory's place
// on a map. Every number comes from the pattern (fabric metres, buttons) or from what the user types; the starting
// values are shown as "example" until the user changes them, and a part with no data is left out.
import { pieceMarks } from "../pattern/marks";
import { closureOfInput, mainLayout } from "./build";
import type { PackInput } from "./snapshot";

// ---------- the words (English source; translated by /api/pack/text, apart from the rest of the pack) ----------

export const WORDS = {
  costTitle: "Cost of one garment", scheduleTitle: "Production schedule", mapTitle: "Factory location",
  item: "Item", basis: "Basis", cost: "Cost", total: "Total",
  fabric: "Fabric", trims: "Trims (buttons)", labour: "Labour", packaging: "Packaging", shipping: "Shipping",
  perMetre: "per metre", perButton: "per button", example: "example",
  phase: "Phase", week: "Week", quantity: "Quantity", startWeek: "Start week",
  sampling: "Sampling", fabricOrder: "Fabric order", cutting: "Cutting", sewing: "Sewing", qualityCheck: "Quality check",
  noCost: "No prices entered, so there is no cost chart.",
} as const;
export type Word = keyof typeof WORDS;
export const WORD_KEYS = Object.keys(WORDS) as Word[];

const PLURAL: Record<string, string> = { dress: "dresses", trousers: "pairs of trousers", shorts: "pairs of shorts" };
export const plural = (garment: string) => PLURAL[garment] ?? `${garment}s`;

// ---------- what the user types ----------

export type CostField = "perMetre" | "perButton" | "labour" | "packaging" | "shipping";
export const PHASES = ["sampling", "fabricOrder", "cutting", "sewing", "qualityCheck", "shipping"] as const;
export type Phase = (typeof PHASES)[number];
export type Field = CostField | "quantity" | "startWeek" | `weeks:${Phase}` | "city" | "country";

/** Starting values, only so the pages show something: printed as "example" until the user changes them. The
 *  factory's city and country start empty: they are never guessed (not from the language either). */
export const EXAMPLE: Record<Field, string> = {
  perMetre: "9", perButton: "0.15", labour: "12", packaging: "0.8", shipping: "2.5",
  quantity: "500", startWeek: "1",
  "weeks:sampling": "2", "weeks:fabricOrder": "3", "weeks:cutting": "1", "weeks:sewing": "3", "weeks:qualityCheck": "1", "weeks:shipping": "2",
  city: "", country: "",
};

/** Only what the user typed; a field typed empty stays empty. */
export type Typed = Partial<Record<Field, string>>;
const KEY = "f13shion.production";

export function loadTyped(): Typed {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(j).filter(([k, v]) => k in EXAMPLE && typeof v === "string")) as Typed;
  } catch { return {}; }
}
export function saveTyped(typed: Typed) {
  try { localStorage.setItem(KEY, JSON.stringify(typed)); } catch { /* private browsing: kept for this page only */ }
}

export const valueOf = (t: Typed, f: Field) => t[f] ?? EXAMPLE[f];
export const isExample = (t: Typed, f: Field) => t[f] === undefined && EXAMPLE[f] !== "";

/** A typed number ("12", "12.5", "12,5"), or null when the field holds none. */
export function numberOf(text: string): number | null {
  const s = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n <= 1e9 ? n : null;
}
const whole = (text: string, min: number, max: number) => {
  const n = numberOf(text);
  return n !== null && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

// ---------- cost of one garment ----------

export interface CostPart {
  key: "fabric" | "trims" | "labour" | "packaging" | "shipping";
  euros: number;
  amount?: { value: number; unit: "m" | "buttons"; price: number };
  example: boolean;                 // the price behind it is still the starting value
}

/** Buttons the pattern itself marks (src/pattern/marks.ts). */
export function markedButtons(input: PackInput): number {
  const marks = pieceMarks(input.pieces, input.seams, input.spec.collar, closureOfInput(input), input.spec.cuff);
  return [...marks.values()].flat().filter((m) => m.kind === "button").length;
}

export function costParts(input: PackInput, typed: Typed): CostPart[] {
  const out: CostPart[] = [];
  const price = (f: CostField) => numberOf(valueOf(typed, f));
  const add = (key: CostPart["key"], euros: number | null, f: CostField, amount?: CostPart["amount"]) => {
    const cents = euros === null ? 0 : Math.round(euros * 100) / 100;
    if (cents > 0) out.push({ key, euros: cents, amount, example: isExample(typed, f) });
  };
  const layout = mainLayout(input);
  const metres = layout ? Math.round(layout.lengthCm) / 100 : 0;
  const perMetre = price("perMetre"), perButton = price("perButton");
  if (metres && perMetre !== null) add("fabric", metres * perMetre, "perMetre", { value: metres, unit: "m", price: perMetre });
  const buttons = input.pieces.length ? markedButtons(input) : 0;
  if (buttons && perButton !== null) add("trims", buttons * perButton, "perButton", { value: buttons, unit: "buttons", price: perButton });
  for (const key of ["labour", "packaging", "shipping"] as const) add(key, price(key), key);
  return out;
}

export const totalOf = (parts: CostPart[]) => Math.round(parts.reduce((a, p) => a + p.euros, 0) * 100) / 100;

// ---------- production calendar ----------

export interface Step { key: Phase; from: number; to: number; example: boolean }

/** Weeks per phase, laid out as factories overlap them: the fabric is ordered in the last sampling week, sewing
 *  starts with cutting, and shipping starts in the last week of the quality check. null when a number is missing. */
export function schedule(typed: Typed): { quantity: number; steps: Step[] } | null {
  const quantity = whole(valueOf(typed, "quantity"), 1, 10_000_000);
  const start = whole(valueOf(typed, "startWeek"), 1, 53);
  const weeks = PHASES.map((p) => whole(valueOf(typed, `weeks:${p}`), 1, 52));
  if (quantity === null || start === null || weeks.some((w) => w === null)) return null;
  const [sampling, fabric, cutting, sewing, quality, shipping] = weeks as number[];
  const at = (key: Phase, from: number, length: number): Step => ({ key, from, to: from + length - 1, example: isExample(typed, `weeks:${key}`) });
  const a = at("sampling", start, sampling), b = at("fabricOrder", a.to, fabric), c = at("cutting", b.to + 1, cutting);
  const d = at("sewing", c.from, sewing), e = at("qualityCheck", Math.max(c.to, d.to) + 1, quality), f = at("shipping", e.to, shipping);
  return { quantity, steps: [a, b, c, d, e, f] };
}

// ---------- F13 requests (F13 does not translate charts, so the words arrive translated) ----------

const quote = (s: string) => s.replace(/["\n\r]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

export function costRequest(title: string, garment: string, parts: CostPart[], name: (key: CostPart["key"]) => string) {
  return `donut chart titled "${quote(title)}" of the cost of one ${quote(garment)}: ` +
    parts.map((p) => `${quote(name(p.key))} ${p.euros.toFixed(2)} euros`).join(", ");
}

export function ganttRequest(title: string, quantity: number, garments: string, steps: Step[], name: (key: Phase) => string) {
  return `Gantt chart titled "${quote(title)}" for producing ${quantity} ${quote(garments)}: ` +
    steps.map((s) => `${quote(name(s.key))} week ${s.from}${s.to > s.from ? ` to ${s.to}` : ""}`).join(", ");
}

export function mapRequest(typed: Typed): string | null {
  const city = quote(valueOf(typed, "city")), country = quote(valueOf(typed, "country"));
  return city && country ? `map of ${country} with ${city} marked` : null;
}
