// Pure pack logic, no React: what the pack says, before translation. Runs in the browser and in check.ts.
//   packModel(input) -> English strings to translate, spec rows, bill of materials, sewing steps, size table
//   chartRequest / flowRequest -> F13 requests written in the factory's language (F13's `language` only
//   translates drawing labels, not chart or flowchart text)
import { PATTERN_GARMENTS, type Layout, type Measurements, type Piece, type Seam, type Size } from "../contract";
import { briefToRequest } from "../sketch/generate";
import { zoneWords } from "../region/spot";
import { closureOf } from "../pattern/engine/draft";
import { bodyOf } from "../pattern/engine/garments";
import { computeLayout, copiesOf, hasNap } from "../pattern/engine/layout";
import { buttonCount as marksButtonCount, pieceMarks } from "../pattern/marks";
import { printedParts } from "../pattern/look";
import { SIZES, type PackInput } from "./snapshot";

// ---------- the words of the pack (English source; /api/pack/text translates them) ----------

export const UI = {
  packTitle: "Factory pack", techPack: "Tech pack", style: "Style", garment: "Garment", baseSize: "Base size",
  sizeRange: "Size range", date: "Date", language: "Language", units: "All measurements in cm",
  cover: "Cover", coverRender: "Render", coverSketch: "Sketch",
  aiImage: "AI image of the design (Gemini), not a photo of a sample",
  sketch: "Technical sketch", front: "Front", back: "Back",
  spec: "Design spec", field: "Field", value: "Value",
  fit: "Fit", fabric: "Fabric", collar: "Collar", cuff: "Cuff", sleeve: "Sleeve", pocket: "Pocket",
  colours: "Colours", prints: "Prints", features: "Features",
  bom: "Bill of materials", item: "Item", quantity: "Quantity", notes: "Notes",
  mainFabric: "Main fabric", interfacing: "Fusible interfacing", buttons: "Buttons", thread: "Sewing thread",
  mainLabel: "Main label", sizeLabel: "Size label", careLabel: "Care label", zip: "Zip", drawcord: "Drawcord",
  markerNote: "Marker length for size", usageNote: "usage", widthNote: "wide",
  interfacingNote: "Collar, collar stand and cuffs, one layer each, +20% waste, 90 cm wide",
  buttonsNote: "front, collar stand, collar points, cuffs, sleeve plackets, 2 spare",
  threadNote: "From the pattern's seam lengths ×8 (lockstitch and chainstitch), topstitching ×2.5, buttonholes, +15%; hem and edge stitching not included",
  cufflinks: "French cuffs: cufflinks, no cuff buttons",
  zipNote: "Front zip: closure seam length + 2 cm",
  estimate: "Estimate", toConfirm: "To confirm once the pattern exists",
  sizeChart: "Size chart", measurement: "Measurement", sizeChartTitle: "Size chart",
  chest: "Chest", neck: "Neck", backLength: "Back length", shoulder: "Shoulder", sleeveLength: "Sleeve length", wrist: "Wrist",
  sewingOrder: "Sewing order", step: "Step",
  construction: "Construction", care: "Care", quality: "Quality checks", careSymbols: "Care symbols",
  pieces: "Pattern pieces", piece: "Piece", cut: "Cut", grain: "Grain", seamAllowance: "Seam allowance",
  area: "Area", vertical: "Vertical", horizontal: "Horizontal", trueScale: "True scale SVG (sewing line)",
  noPattern: "No pattern for this garment yet: size chart, pattern pieces, sewing order and fabric metres are left out. Sketch, spec, trims and construction notes are complete.",
  patternOnly: "Pattern sections",
  fromCache: "from cache",
} as const;
export type UIKey = keyof typeof UI;
export type Strings = Record<UIKey, string>;

// ---------- spec as words ----------

const COLLAR: Record<string, string> = {
  "button-down": "Button-down collar", spread: "Spread collar", cutaway: "Cutaway collar", mandarin: "Mandarin collar", none: "No collar",
};
const CUFF: Record<string, string> = {
  "barrel-1": "Barrel cuff, 1 button", "barrel-2": "Barrel cuff, 2 buttons", french: "French cuff (cufflinks)", none: "No cuff",
};
const SLEEVE: Record<string, string> = { long: "Long sleeve", short: "Short sleeve", "three-quarter": "Three-quarter sleeve", none: "Sleeveless" };
const POCKET: Record<string, string> = { none: "No pocket", chest: "One chest pocket", "two-flap": "Two flap pockets" };
const FIT: Record<string, string> = { slim: "Slim fit", regular: "Regular fit", oversized: "Oversized fit" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface SpecRow { label: string; value: string; swatches?: { part: string; hex: string }[] }

// ---------- the model ----------

export interface BomRow { item: string; quantity: string; notes: string; estimate?: boolean }
export interface SizeRow { key: keyof Omit<Measurements, "size">; label: string; values: Record<Size, number> }

export interface PackModel {
  hasPattern: boolean;
  garment: string;
  closure: "buttons" | "zip" | "pullover";
  frontRequest: string;
  baseSize: Size;
  /** English source of every translatable string: UI labels first, then design values. Same order as `keys`. */
  source: string[];
  keys: string[];
  specRows: { labelKey: UIKey | string; valueKey: string; swatches?: { partKey: string; hex: string }[] }[];
  bom: { itemKey: string; quantity: string; noteKeys: string[]; noteRaw?: string; estimate?: boolean }[];
  sizeRows: SizeRow[];
  /** English sewing steps from the seams' `order`, one per order number. */
  steps: string[];
  seamNotes: string[];
  seamAllowanceCm: number[];
}

/** Collects every string the pack shows so one translation call covers the page. */
class Words {
  keys: string[] = [];
  source: string[] = [];
  add(key: string, text: string) {
    if (!this.keys.includes(key)) { this.keys.push(key); this.source.push(text); }
    return key;
  }
}

type MeasKey = keyof Omit<Measurements, "size">;
const MEAS: { key: MeasKey; ui: UIKey }[] = [
  { key: "chest", ui: "chest" }, { key: "neck", ui: "neck" }, { key: "backLength", ui: "backLength" },
  { key: "shoulder", ui: "shoulder" }, { key: "sleeve", ui: "sleeveLength" }, { key: "wrist", ui: "wrist" },
];
/** The measurements a garment is cut from, in chart order. Tops keep the shirt's six (the saved size charts still
 *  hit); lower and full-length garments show waist, hip, rise and inseam (labels in patternWords, "pw:" keys). */
const MEAS_OF: Partial<Record<string, MeasKey[]>> = {
  dress: ["chest", "waist", "hip", "backLength", "shoulder", "sleeve"],
  skirt: ["waist", "hip", "hipDepth"],
  trousers: ["waist", "hip", "rise", "inseam"],
  shorts: ["waist", "hip", "rise", "inseam"],
  jumpsuit: ["chest", "waist", "hip", "shoulder", "rise", "inseam"],
};
const labelOf = (k: MeasKey) => MEAS.find((m) => m.key === k)?.ui ?? `pw:${k}`;
const half = (n: number | undefined) => (n == null ? n : Math.round(n * 2) / 2);
/** Size rows of the garment: the grading's values, else B's derived body measurements (bodyOf). */
function sizeRowsOf(input: PackInput): SizeRow[] {
  const { spec } = input;
  let keys = MEAS_OF[spec.garment] ?? MEAS.map((m) => m.key);
  if (spec.sleeve === "none") keys = keys.filter((k) => k !== "sleeve" && k !== "wrist");
  return keys.map((key) => ({
    key, label: labelOf(key),
    values: Object.fromEntries(SIZES.map((s) => {
      const m = input.grading[s];
      return [s, m ? (m as Measurements)[key] ?? half((bodyOf(m) as unknown as Record<string, number>)[key]) : undefined];
    })) as Record<Size, number>,
  }));
}

export function packModel(input: PackInput): PackModel {
  const { spec } = input;
  const w = new Words();
  for (const [k, v] of Object.entries(UI)) w.add(k, v);
  const hasPattern = PATTERN_GARMENTS.includes(spec.garment) && input.pieces.length > 0 && input.seams.length > 0;
  const garmentKey = w.add("v:garment", cap(spec.garment));
  w.add("v:style", (input.brief || spec.brief).trim());   // the designer's own words, for the cover and footer

  // Spec rows: shirt fields only where they mean something for this garment.
  const specRows: PackModel["specRows"] = [{ labelKey: "garment", valueKey: garmentKey }];
  const val = (field: string, text: string) => w.add(`v:${field}:${text}`, text);
  specRows.push({ labelKey: "fit", valueKey: val("fit", FIT[spec.fit] ?? cap(spec.fit)) });
  specRows.push({ labelKey: "fabric", valueKey: val("fabric", cap(spec.fabric)) });
  if (spec.collar !== "none" || spec.garment === "shirt") specRows.push({ labelKey: "collar", valueKey: val("collar", COLLAR[spec.collar] ?? spec.collar) });
  if (spec.cuff !== "none" || spec.garment === "shirt") specRows.push({ labelKey: "cuff", valueKey: val("cuff", CUFF[spec.cuff] ?? spec.cuff) });
  specRows.push({ labelKey: "sleeve", valueKey: val("sleeve", SLEEVE[spec.sleeve] ?? spec.sleeve) });
  if (spec.pocket !== "none" || spec.garment === "shirt") specRows.push({ labelKey: "pocket", valueKey: val("pocket", POCKET[spec.pocket] ?? spec.pocket) });
  for (const [k, v] of Object.entries(spec.features ?? {})) {
    specRows.push({ labelKey: w.add(`f:${k}`, cap(k)), valueKey: val(`feature-${k}`, cap(v)) });
  }
  const colours = Object.entries(spec.colors ?? {}).filter(([, hex]) => typeof hex === "string");
  if (colours.length) {
    specRows.push({
      labelKey: "colours", valueKey: w.add("v:colours", ""),
      swatches: colours.map(([part, hex]) => ({ partKey: w.add(`p:${part}`, cap(part)), hex: hex as string })),
    });
  }
  for (const [part, pr] of Object.entries(spec.prints ?? {})) {
    if (!pr) continue;
    specRows.push({
      labelKey: "prints",
      valueKey: val(`print-${part}`, (pr.type === "f13" ? `${cap(part)}: ${pr.motif ?? "F13"} print (F13 vector repeat, ${pr.widthCm} cm)` : `${cap(part)}: ${pr.type}, ${pr.widthCm} cm, ${pr.colors.join(" / ")}`)
        + (pr.zone ? ` · ${zoneWords(pr.zone)} only` : "")),
    });
  }

  // placed graphics and engineered artworks: where each one goes on its piece, in cm, for the print / embroidery room
  for (const p of input.pieces ?? []) for (const g of p.graphics ?? []) {
    const r1 = (v: number) => Math.round(v * 10) / 10;
    const across = g.x === 0 ? "on the centre line" : `${r1(Math.abs(g.x))} cm ${g.x > 0 ? "to the wearer's left of" : "to the wearer's right of"} the centre line`;
    specRows.push({
      labelKey: w.add("graphics", "Graphics"),
      valueKey: val(`graphic-${g.id}`, `${p.name}: ${g.clip ? "placement artwork (cut by the piece edge)" : "motif"} ${r1(g.widthCm)} cm wide, centre ${r1(g.y - p.bbox[1])} cm down, ${/sleeve|cuff/.test(p.pattern) ? "centred on the sleeve" : across}${g.rotateDeg ? `, turned ${Math.round(g.rotateDeg)}°` : ""}`),
    });
  }

  const baseSize = input.measurements.size ?? "M";
  const bom = hasPattern ? patternBom(input, w, baseSize) : trimsBom(input, w);
  const sizeRows: SizeRow[] = hasPattern ? sizeRowsOf(input) : [];
  const steps = hasPattern ? sewingSteps(input.seams, input.pieces, closureOfInput(input)) : [];
  const seamNotes = hasPattern ? [...new Set(input.seams.map((s) => s.note).filter((n): n is string => Boolean(n)))] : [];
  const seamAllowanceCm = [...new Set(input.pieces.map((p) => p.seamAllowanceCm))].sort();
  if (hasPattern) for (const p of input.pieces) w.add(`piece:${p.id}`, p.name);

  return {
    hasPattern, garment: spec.garment, frontRequest: frontRequest(input), baseSize, closure: closureOfInput(input),
    source: w.source, keys: w.keys, specRows, bom, sizeRows, steps, seamNotes, seamAllowanceCm,
  };
}

/** The drawing request of the sketch the designer sees, so the labelled pack sketch is the same design. */
export function frontRequest(input: PackInput): string {
  if (input.sketch?.request) return input.sketch.request;
  const brief = (input.brief || input.spec.brief).trim();
  if (input.spec.garment === "shirt") return briefToRequest(brief);
  // Not a shirt: keep the brief's own garment words (the v1 briefToRequest would append "shirt").
  return `a ${brief.replace(/[.!?\s]+$/, "").toLowerCase()}, front view, laid flat`;
}

// ---------- bill of materials ----------

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function perimeter(outline: [number, number][], skipLast = false) {
  let p = 0;
  const n = outline.length;
  for (let i = 0; i < n - (skipLast ? 1 : 0); i++) {
    const [x0, y0] = outline[i], [x1, y1] = outline[(i + 1) % n];
    p += Math.hypot(x1 - x0, y1 - y0);
  }
  return p;
}

/** Knit garments: the fabric stretches, so cuffs and bands are rib and nothing is interfaced. */
export const isKnit = (input: PackInput) =>
  /jersey|knit|fleece|sweat|rib|terry|french terry|moletom|interlock|piqu/.test(input.spec.fabric.toLowerCase()) ||
  ["t-shirt", "hoodie"].includes(input.spec.garment);

/** Pieces backed with fusible interfacing: collars, stands and woven cuffs, and what B's seam notes say to interface. */
export function interfacedIds(input: PackInput): Set<string> {
  const noted = notedTrims(input.seams);
  // a tailored jacket or coat fuses its fronts and facings too (never lining pieces)
  const tailored = tailoredOf(input);
  return new Set(input.pieces.filter((p) => (/collar|stand|cuff/.test(p.id) && !isRib(input, p)) || noted.interfaced.has(p.id) ||
    (tailored && /front|facing/.test(p.id) && !/pocket/.test(p.id) && !isLining(p))).map((p) => p.id));
}

const tailoredOf = (input: PackInput) => ["jacket", "coat"].includes(input.spec.garment) && !isKnit(input);

/** A knit's cuffs and bands: cut from rib knit, not from the main fabric. */
export const isRib = (input: PackInput, p: Piece) => isKnit(input) && /cuff|band|rib/.test(p.id);

/** Lining and pocketing pieces: cut from lining/pocketing fabric, not from the main fabric. */
export const isLining = (p: Piece) => /^pocket_bag|^lining/.test(p.id);

/** The main-fabric marker: B's layout, or (when rib or lining pieces must come out of it) B's computeLayout without them. */
export function mainLayout(input: PackInput): Layout | null {
  const excluded = input.pieces.some((p) => isRib(input, p) || isLining(p));
  if (!excluded) return input.layout;
  const width = input.layout?.fabricWidthCm ?? 150;
  const mk = computeLayout(
    input.pieces.filter((p) => !isRib(input, p) && !isLining(p)),
    width,
    input.moves ?? {},
    { allowFlip: !hasNap(input.spec.fabric, input.spec.prints) },
  );
  return { fabricWidthCm: width, lengthCm: mk.lengthCm, usage: mk.usage };
}

/** The pattern's front closure: closure seam note first, else spec.features.closure. */
export const closureOfInput = (input: PackInput) => {
  const cl = input.seams.find((s) => s.type === "closure");
  if (cl?.note) {
    if (/^Zipped|^Zip:/i.test(cl.note)) return "zip" as const;
    if (/^Buttoned/i.test(cl.note)) return "buttons" as const;
  }
  return closureOf(input.spec.features?.closure);
};
const closureSeam = (input: PackInput) => input.seams.find((s) => s.type === "closure");

/** Buttons follow the pattern's actual button marks (from pieceMarks), falling back to seam notes when 0 marks exist. */
export function buttonCount(input: PackInput) {
  const { spec, pieces, seams } = input;
  const marks = pieceMarks(pieces, seams, spec.collar, closureOfInput(input), spec.cuff);
  const count = (idRe: RegExp) =>
    [...marks.entries()].reduce((n, [id, list]) => (idRe.test(id) ? n + list.filter((m) => m.kind === "button").length : n), 0);
  const markTotal = marksButtonCount(marks);
  const stand = count(/collar_stand/);
  const cuffs = count(/^cuff/);
  const plackets = count(/sleeve_placket/);
  const points = spec.collar === "button-down" ? Math.min(2, count(/^(front|bodice_front)/)) : 0;
  const frontButtons = Math.max(0, count(/^(front|bodice_front)/) - points);
  const noted = notedTrims(seams);
  const used = markTotal > 0 ? markTotal : noted.buttons;
  const spare = used >= 5 ? 2 : used >= 1 ? 1 : 0;
  return { frontButtons, stand, points, cuffs, plackets, spare, total: used + spare };
}

/** Front zip length: the closure seam plus 2 cm. null when the pattern has no zip closure. */
export function zipLengthCm(input: PackInput): number | null {
  const seam = closureSeam(input);
  if (closureOfInput(input) !== "zip" || !seam || !("lengthCm" in seam.a)) return null;
  return Math.round(seam.a.lengthCm + 2);
}

function patternBom(input: PackInput, w: Words, size: Size): PackModel["bom"] {
  const { spec, pieces, seams } = input;
  const layout = mainLayout(input);
  const rows: PackModel["bom"] = [];
  const fabricName = w.add(`v:fabric:${cap(spec.fabric)}`, cap(spec.fabric));
  if (layout) {
    rows.push({
      itemKey: "mainFabric",
      quantity: `${round(layout.lengthCm / 100)} m × ${layout.fabricWidthCm} cm`,
      noteKeys: [fabricName, "markerNote"], noteRaw: `${size} · ${Math.round(layout.usage * 100)}% ·`,
    });
  }
  // An F13 print on one part ("navy floral print on the collar", B): those pieces are cut from a printed contrast
  // fabric. Their area with seam allowance, every copy, +30 % to match the repeat; at least 0.25 m. Words are only
  // added when there is such a print, so other packs (and their cached translations) are unchanged.
  for (const { part, print, pieceIds } of printedParts(pieces, spec)) {
    const ps = pieces.filter((p) => pieceIds.includes(p.id));
    const width = layout?.fabricWidthCm ?? 150;
    const area = ps.reduce((a, p) => a + (p.areaCm2 + perimeter(p.outline) * p.seamAllowanceCm) * copiesOf(p, pieces), 0);
    rows.push({
      itemKey: w.add("v:contrastFabric", "Contrast fabric, F13 print"),
      quantity: `${round(Math.max(0.25, (area * 1.3) / width / 100))} m × ${width} cm`,
      noteKeys: [w.add(`v:print:${part}`, `${cap(print.motif ?? "F13")} print, printed from F13's vector repeat (${print.widthCm} cm)`),
        ...ps.map((p) => w.add(`piece:${p.id}`, p.name))],
    });
  }
  // Knits (hoodie, t-shirt, jersey, fleece) take rib at the cuffs, not fusible interfacing.
  const knit = isKnit(input);
  // B writes some trims only in seam notes (trousers: "Sew the fly zip into the top 18 cm", "interface it",
  // "close with a button"): read them so the BOM has them too.
  const noted = notedTrims(seams);
  const ids = interfacedIds(input);
  const interfaced = pieces.filter((p) => ids.has(p.id));
  if (interfaced.length) {
    // areaCm2 is the sewing area; add the seam allowance strip, one layer per pair of cut pieces.
    const area = interfaced.reduce((a, p) => a + (p.areaCm2 + perimeter(p.outline) * p.seamAllowanceCm) * Math.max(1, p.cutInFabric / 2), 0);
    const onlyNoted = interfaced.every((p) => noted.interfaced.has(p.id));
    rows.push({ itemKey: "interfacing", quantity: `${round((area * 1.2) / 90 / 100)} m × 90 cm`, noteKeys: [tailoredOf(input) ? "pw:interfacingTailored" : onlyNoted ? "pw:interfacingNoted" : "interfacingNote"] });
  }
  const b = buttonCount(input);
  const zip = zipLengthCm(input);
  if (zip !== null) rows.push({ itemKey: "zip", quantity: `1 × ${zip} cm`, noteKeys: ["zipNote"] });
  else if (noted.zipCm) rows.push({ itemKey: "zip", quantity: `1 × ${noted.zipCm} cm`, noteKeys: [noted.invisible ? "pw:invisibleZipNote" : "pw:flyZipNote"] });
  if (b.total) {
    const detailed = b.frontButtons + b.stand + b.points + b.cuffs + b.plackets === b.total - b.spare && b.spare === 2;
    rows.push({
      itemKey: "buttons", quantity: `${b.total}`,
      noteKeys: detailed ? ["buttonsNote", ...(spec.cuff === "french" ? ["cufflinks"] : [])] : ["pw:notedButtonsNote"],
      ...(detailed ? { noteRaw: `${b.frontButtons} + ${b.stand} + ${b.points} + ${b.cuffs} + ${b.plackets} + ${b.spare}` } : {}),
    });
  } else if (spec.cuff === "french") {
    rows.push({ itemKey: "buttons", quantity: "0", noteKeys: ["cufflinks"] });
  }
  const liningPieces = pieces.filter(isLining);
  if (liningPieces.length) {
    const area = liningPieces.reduce((a, p) => a + (p.areaCm2 + perimeter(p.outline) * p.seamAllowanceCm) * copiesOf(p, pieces), 0);
    rows.push({
      itemKey: w.add("v:lining", "Lining / pocketing"),
      quantity: `${round((area * 1.15) / 140 / 100)} m × 140 cm`,
      noteKeys: liningPieces.map((p) => w.add(`piece:${p.id}`, p.name)),
    });
  }
  const ribbed = knit ? pieces.filter((p) => /cuff|band|rib/.test(p.id)) : [];
  if (ribbed.length) {
    const area = ribbed.reduce((a, p) => a + (p.areaCm2 + perimeter(p.outline) * p.seamAllowanceCm) * copiesOf(p, pieces), 0);
    rows.push({ itemKey: "pw:rib", quantity: `${round((area * 1.15) / 100 / 100)} m × 100 cm`, noteKeys: ["pw:ribNote"], estimate: true });
  }
  const said = `${spec.brief} ${JSON.stringify(spec.features ?? {})}`.toLowerCase();
  const hood = pieces.filter((p) => /hood/.test(p.id));
  if (hood.length && /drawcord|drawstring|kordel|cord[oó]n|cordão|cordon|cord\b|抽绳|büzgü/.test(said)) {
    const h = Math.max(...hood.map((p) => p.bbox[3] - p.bbox[1]));
    rows.push({ itemKey: "drawcord", quantity: `1 × ${Math.round((2 * h + 30) / 5) * 5} cm`, noteKeys: ["pw:drawcordNote"], estimate: true });
    rows.push({ itemKey: "pw:eyelets", quantity: "2", noteKeys: ["pw:eyeletsNote"] });
  }
  // What the spec asks for but the pattern doesn't draw: the factory must not guess, so the pack says so.
  const f = spec.features ?? {};
  const pocketWords = `${f.pocket_style ?? ""} ${f.pockets ?? ""} ${f.pocket ?? ""}`.toLowerCase();
  if (/side|slant|welt|seam|kangaroo|patch|flap|jet/.test(pocketWords) && !pieces.some((p) => /pocket|bag/.test(p.id))) {
    rows.push({ itemKey: "pw:pocketBags", quantity: "—", noteKeys: ["pw:notInPattern"], estimate: true });
  }
  const lower = ["trousers", "shorts", "skirt"].includes(spec.garment);
  if (lower && !rows.some((r) => r.itemKey === "zip" || r.itemKey === "buttons")) {
    rows.push({ itemKey: "pw:closure", quantity: "—", noteKeys: ["pw:notInPattern"], estimate: true });
  }
  // Thread: a seam sewn and topstitched / chainstitched ≈ 8× its length; single topstitching ≈ 2.5×.
  let seamCm = 0, topCm = 0;
  for (const s of seams) {
    if (s.type === "closure") continue;
    if ("lengthCm" in s.a) seamCm += s.a.lengthCm;
    else {
      const p = pieces.find((x) => x.id === s.a.piece);
      if (p) topCm += perimeter(p.outline, true);
    }
  }
  const holes = b.total - b.spare;
  const threadM = ((seamCm * 8 + topCm * 2.5) / 100 + holes * 0.9) * 1.15;
  rows.push({ itemKey: "thread", quantity: `≈ ${Math.ceil(threadM / 10) * 10} m`, noteKeys: ["threadNote"], estimate: true });
  for (const k of ["mainLabel", "sizeLabel", "careLabel"]) rows.push({ itemKey: k, quantity: "1", noteKeys: [] });
  return rows;
}

function trimsBom(input: PackInput, w: Words): PackModel["bom"] {
  const { spec } = input;
  const f = spec.features ?? {};
  const rows: PackModel["bom"] = [{
    itemKey: "mainFabric", quantity: "—", noteKeys: [w.add(`v:fabric:${cap(spec.fabric)}`, cap(spec.fabric)), "toConfirm"],
  }];
  const closure = `${f.closure ?? ""} ${spec.brief}`.toLowerCase();
  if (/zip|reißverschluss|cremallera/.test(closure)) rows.push({ itemKey: "zip", quantity: "1", noteKeys: [w.add("v:closure", cap(f.closure ?? "zip"))], estimate: true });
  if (/button|knopf|botón|double-breasted|zweireih/.test(closure)) rows.push({ itemKey: "buttons", quantity: "—", noteKeys: [w.add("v:closure", cap(f.closure ?? "buttons")), "toConfirm"], estimate: true });
  if (/drawcord|drawstring|kordel|cord[oó]n/.test(closure + JSON.stringify(f))) rows.push({ itemKey: "drawcord", quantity: "1", noteKeys: [], estimate: true });
  if (spec.collar !== "none" || spec.cuff !== "none" || /lapel|collar|kragen|revers/.test(closure)) rows.push({ itemKey: "interfacing", quantity: "—", noteKeys: ["toConfirm"], estimate: true });
  rows.push({ itemKey: "thread", quantity: "—", noteKeys: ["toConfirm"] });
  for (const k of ["mainLabel", "sizeLabel", "careLabel"]) rows.push({ itemKey: k, quantity: "1", noteKeys: [] });
  return rows;
}

/** Trims B names only in seam notes: a zip with its length, buttons, pieces to interface. */
export function notedTrims(seams: Seam[]) {
  let zipTop = 0, zipDown = 0, buttons = 0, invisible = false;
  const interfaced = new Set<string>();
  const words: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4 };
  for (const s of seams) {
    const n = (s.note ?? "").toLowerCase();
    if (!n || s.type === "closure") continue;
    if (/zip/.test(n)) {
      invisible ||= /invisible/.test(n);
      const z = /(\d+(?:\.\d+)?)\s*cm/.exec(n);
      // "open from the neck down for the zip": the whole seam; "the top 20 cm": that much more below it
      if (/from the neck down|whole seam/.test(n) && "lengthCm" in s.a) zipDown += s.a.lengthCm;
      else if (z) zipTop = Math.max(zipTop, Number(z[1]));
    }
    const b = /\b(a|one|two|three|four|\d+)\s+buttons?\b/.exec(n);
    if (b) buttons = Math.max(buttons, words[b[1]] ?? Number(b[1]));
    if (/interface/.test(n)) {
      // the band or facing of the seam, not the body piece it is sewn to
      const ids = [s.a.piece, s.b?.piece].filter((x): x is string => Boolean(x));
      const bands = ids.filter((id) => /waistband|band|facing|collar|stand|cuff/.test(id));
      for (const id of bands.length ? bands : ids.slice(0, 1)) interfaced.add(id);
    }
  }
  const zipCm = zipDown || zipTop ? Math.round(zipDown + zipTop) : 0;
  return { zipCm, buttons, interfaced, invisible };
}

// ---------- sewing order from the seams ----------

const sideless = (name: string) => name.replace(/\s*\((left|right)\)\s*/i, "").trim();

/** One English step per seam `order`, e.g. "Sew Yoke to Front; both sides". Gemini rewrites them per language. */
export function sewingSteps(seams: Seam[], pieces: Piece[], closure: string = "buttons"): string[] {
  const name = (id: string) => sideless(pieces.find((p) => p.id === id)?.name ?? id.replace(/_/g, " "));
  const byOrder = new Map<number, Seam[]>();
  for (const s of seams) byOrder.set(s.order, [...(byOrder.get(s.order) ?? []), s]);
  return [...byOrder.keys()].sort((a, b) => a - b).map((order) => {
    const group = byOrder.get(order)!;
    const parts = new Set<string>();
    for (const s of group) {
      const a = name(s.a.piece);
      if (s.type === "topstitch") parts.add("placeOn" in s.a ? `Topstitch ${a} onto ${name(s.a.placeOn)}` : `Topstitch ${a}`);
      else if (s.type === "closure" && (/^Zip/i.test(s.note ?? "") || closure === "zip")) parts.add(`Set the zip between ${a} and ${s.b ? name(s.b.piece) : ""}`.trim());
      else if (s.type === "closure") parts.add(`Buttonholes and buttons: ${a} over ${s.b ? name(s.b.piece) : ""}`.trim());
      else if (!s.b) parts.add(`Prepare and attach ${a}`);
      else if (s.b.piece === s.a.piece) parts.add(/dart/.test(s.id) ? `Sew dart on ${a}` : /underarm/.test(s.id) ? `Close ${a} (underarm)` : `Join ${a} ends`);
      else parts.add(`Sew ${a} to ${name(s.b.piece)}`);
    }
    const sides = group.some((s) => /left/.test(s.id)) && group.some((s) => /right/.test(s.id));
    const notes = [...new Set(group.map((s) => s.note).filter((n): n is string => Boolean(n)))];
    const note = notes.join(" ");
    return `${[...parts].join("; ")}${sides ? " (both sides)" : ""}${note ? `. Note: ${note}` : ""}`;
  });
}

// ---------- F13 requests in the factory's language ----------

const quote = (s: string) => s.replace(/["\n]/g, " ").trim();

export function chartRequest(title: string, rows: { label: string; values: number[] }[]) {
  return `grouped bar chart titled "${quote(title)} (cm)" by size ${SIZES.join(", ")}: ` +
    rows.map((r) => `${quote(r.label)} ${r.values.join(", ")}`).join("; ");
}

export function flowRequest(title: string, steps: string[]) {
  return `flowchart titled "${quote(title)}": ` + steps.map((s, i) => `${i + 1} ${quote(s)}`).join(" → ");
}
