// Surgical edits: a design change touches exactly what was asked, in the drawing request, the spec and the pattern.
// Pure (no network), shared by server/routes/command.ts (revise), src/voice/actions.ts (change_design) and the
// fidelity check (src/integration/fidelity.check.ts).
//
// Why: the old revise asked the model to rewrite the WHOLE F13 request and brief, and the spec was re-read from the
// new brief. Every edit paraphrased the design a little (dropped "a long skirt longer than it is wide", added "no
// pockets, regular fit"), F13 drew a different garment, and assumed spec fields flipped, so the pattern changed in
// pieces nobody touched. Now the model only names the phrases to replace and the spec fields to set; this file
// applies them, keeps every other word verbatim, and writes lengths in the concrete wording F13 follows.
import type { Garment, PartName, Spec } from "../contract";
import { COLLARS, CUFFS, FITS, POCKETS, SLEEVES } from "../spec/schema";
import { FEATURES, GARMENT_RULES } from "../spec/vocab";
import { positivePhrasing } from "../sketch/request";

export interface TextEdit { find: string; replace: string }

/** The view suffix F13 requests end with. Added phrases go before it. */
const VIEW = /,?\s*\b(front|back) view\b.*$/i;

const squash = (s: string) => s.replace(/\s+/g, " ").replace(/\s+,/g, ",").replace(/,\s*,+/g, ",").replace(/^\s*,\s*|\s*,\s*$/g, "").replace(/\b(with|and)\s*,/gi, ",").replace(/\s+(with|and)\s*$/i, "").trim();

/** Applies find/replace edits to `text`, keeping every other character. A `find` that isn't in the text (or is
 *  empty) means "add": the replacement is appended (before the view words of a request). Returns what was missed. */
export function applyEdits(text: string, edits: TextEdit[]): { text: string; added: string[] } {
  let out = text;
  const added: string[] = [];
  for (const e of edits) {
    const find = (e.find ?? "").trim();
    const rep = positivePhrasing((e.replace ?? "").trim());
    const at = find ? out.toLowerCase().indexOf(find.toLowerCase()) : -1;
    if (at >= 0) { out = out.slice(0, at) + rep + out.slice(at + find.length); continue; }
    if (rep) added.push(rep);
  }
  if (added.length) {
    const m = out.match(VIEW);
    const head = m ? out.slice(0, m.index) : out;
    out = `${squash(head.replace(/[.\s]+$/, ""))}, ${added.join(", ")}${m ? m[0].startsWith(",") ? m[0] : `, ${m[0].trim()}` : ""}`;
  }
  const m = out.match(VIEW);
  out = m ? `${squash(out.slice(0, m.index))}, ${m[0].replace(/^,?\s*/, "")}` : squash(out);
  return { text: out, added };
}

// ---------- lengths ----------
// F13 draws skirts short whatever the length word (docs/sketch-loop.md). Body landmarks plus a proportion work.
type Kind = "skirt" | "legs" | "top";
export const kindOf = (g: Garment | string | undefined): Kind =>
  g === "skirt" || g === "dress" ? "skirt" : g === "trousers" || g === "shorts" || g === "jumpsuit" ? "legs" : "top";

/** Spec length (FEATURES.length) -> one class. */
export function lengthClass(v: string | undefined): string | null {
  const t = (v ?? "").toLowerCase();
  if (!t) return null;
  if (/ankle|floor|maxi|full/.test(t)) return "ankle";
  if (/midi|calf|tea/.test(t)) return "midi";
  if (/knee/.test(t)) return "knee";
  if (/mini|thigh/.test(t)) return "mini";
  if (/crop|waist/.test(t)) return "cropped";
  if (/hip/.test(t)) return "hip";
  return null;
}

/** The wording F13 follows for each length: an adjective that goes right before the garment noun, and a clause
 *  after it, [normal, stronger for the one retry]. Measured on F13 (docs/proof/fidelity/README.md): F13 scales every
 *  drawing to fill its canvas, and a skirt comes back about 0.8 as tall as wide for every length up to midi. Plain
 *  "ankle length" drew it shorter than before; "a grey school skirt, ankle-length maxi skirt, ..." stayed short;
 *  "a grey ankle-length maxi skirt, tall and narrow, its length twice its width, the hem at the ankles" came back
 *  1.5-1.6 as tall as wide. So the length lives in the noun phrase itself. */
type Words = { adj: string; tail: string };
const LENGTH_WORDS: Record<Kind, Record<string, [Words, Words]>> = {
  skirt: {
    mini: [{ adj: "short mini", tail: "the hem at mid-thigh" }, { adj: "very short mini", tail: "short and wide, the hem at mid-thigh" }],
    knee: [{ adj: "knee-length", tail: "the hem just below the knee" }, { adj: "knee-length", tail: "as long as it is wide, the hem at the knee" }],
    midi: [{ adj: "mid-calf midi", tail: "longer than it is wide, the hem at mid-calf" }, { adj: "long mid-calf midi", tail: "tall, the hem at mid-calf" }],
    ankle: [{ adj: "ankle-length maxi", tail: "tall and narrow, its length twice its width, the hem at the ankles" },
      { adj: "floor-length maxi", tail: "tall and narrow, its length three times its width, the hem at the ankles" }],
  },
  legs: {
    mini: [{ adj: "very short", tail: "legs ending at the upper thigh" }, { adj: "very short", tail: "legs ending at the upper thigh" }],
    knee: [{ adj: "knee-length", tail: "legs with the hem at the knee" }, { adj: "knee-length", tail: "legs ending exactly at the knee" }],
    midi: [{ adj: "cropped", tail: "legs ending at mid-calf" }, { adj: "cropped", tail: "legs ending at mid-calf" }],
    ankle: [{ adj: "full-length", tail: "legs reaching the ankles" }, { adj: "full-length", tail: "long legs reaching down to the ankles" }],
    cropped: [{ adj: "cropped", tail: "ankle-length cropped legs" }, { adj: "cropped", tail: "legs ending just above the ankle" }],
  },
  top: {
    cropped: [{ adj: "cropped", tail: "ending at the waist" }, { adj: "cropped", tail: "short, ending above the waist" }],
    hip: [{ adj: "hip-length", tail: "the hem at the hips" }, { adj: "hip-length", tail: "the hem at the hips" }],
    mini: [{ adj: "long", tail: "the hem at mid-thigh" }, { adj: "long", tail: "tall and narrow, the hem at mid-thigh" }],
    knee: [{ adj: "knee-length", tail: "the hem at the knee" }, { adj: "knee-length", tail: "tall and narrow, the hem at the knee" }],
    midi: [{ adj: "long mid-calf", tail: "the hem at mid-calf" }, { adj: "long mid-calf", tail: "tall and narrow, the hem at mid-calf" }],
    ankle: [{ adj: "full-length", tail: "the hem at the ankles" }, { adj: "full-length", tail: "tall and narrow, its length three times its width, the hem at the ankles" }],
  },
};

/** The request words for a length, or null when there is no concrete wording for it. */
export function lengthWords(garment: Garment | string | undefined, length: string | undefined, strong = false): Words | null {
  const c = lengthClass(length);
  const w = c ? LENGTH_WORDS[kindOf(garment)][c] : undefined;
  return w ? w[strong ? 1 : 0] : null;
}

// Phrases about the garment's length (not the sleeves'), in any of the forms the describe step and old revisions
// wrote. Removed before the new length is written, so a request never says "mini" and "ankle" at once.
const LENGTH_PHRASE = new RegExp([
  String.raw`(?:much |about |nearly |more than )?(?:as long|longer|wider|shorter) (?:as|than) it is (?:wide|long)`,
  String.raw`its length (?:a little more than |one and a half times |twice |three times |half |equal to )?its width`,
  String.raw`(?:tall|short) and (?:narrow|wide)`,
  String.raw`(?:with )?(?:the |a )?hem (?:just |exactly )?(?:at|below|above|reaching|falling to) (?:the )?(?:ankle bone|ankles?|knee|mid-calf|calf|mid-thigh|thigh|floor|hips?|waist)`,
  String.raw`(?:reaching|falling|ending) (?:down |exactly |just )?(?:to|at|above) (?:the )?(?:ankles?|floor|knee|mid-calf|mid-thigh|upper thigh|waist|hips?)`,
  String.raw`\b(?:full-length|floor-length|floor-sweeping|ankle-length|knee-length|mid-calf|mid-thigh|thigh-length|hip-length|above-the-knee|calf-length|tea-length)\b`,
  String.raw`\b(?:ankle|knee|calf|thigh|floor) length\b`,
  String.raw`\b(?:maxi|midi|mini)\b`,
  String.raw`\b(?:very |slightly )?(?:long|short)(?= (?:skirt|dress|body|legs?)\b)`,
  String.raw`\blength\b`,
].join("|"), "gi");

/** What is left of a clause once its length words are gone, when nothing real is left. */
const FILLER = /^(?:(?:a|an|the|with|and|very|slightly|tall|skirt|dress|body|legs?|cropped)\s*)*$/i;

/** A comma clause about sleeves keeps its words ("three-quarter length sleeves"). */
const SLEEVE_CLAUSE = /\bsleeves?\b|\bärmel|\bmangas?\b/i;

/** Removes every length phrase from a request (outside sleeve clauses) and writes `words` right after the garment's
 *  own clause, e.g. "a navy pleated skirt, <words>, knife pleats, front view, laid flat". */
export function setLength(request: string, words: Words, garment?: Garment | string): string {
  const m = request.match(VIEW);
  const head = m ? request.slice(0, m.index) : request;
  const clauses = head.split(/,\s*/).map((c, i) => {
    // "midi length and three-quarter sleeves": the sleeve words stay, the length words go
    if (SLEEVE_CLAUSE.test(c)) return c.split(/\s+and\s+/).map((p) => (SLEEVE_CLAUSE.test(p) ? p : squash(p.replace(LENGTH_PHRASE, " ")))).filter((p) => p && !FILLER.test(p)).join(" and ");
    const left = squash(c.replace(LENGTH_PHRASE, " "));
    return i > 0 && FILLER.test(left) ? "" : left;
  }).filter(Boolean);
  // The adjective goes right before the garment's noun in the first clause: "a grey ankle-length maxi skirt".
  let first = clauses[0] ?? "";
  const nouns = [...first.matchAll(GARMENT_NOUN)];
  const n = nouns.at(-1);
  if (n?.index != null && words.adj) first = `${first.slice(0, n.index)}${words.adj} ${first.slice(n.index)}`;
  else if (words.adj) first = `${first}, ${words.adj} ${kindOf(garment) === "skirt" ? (garment === "dress" ? "dress" : "skirt") : "length"}`;
  const out = [first, words.tail, ...clauses.slice(1)].filter(Boolean).join(", ");
  return m ? `${squash(out)}, ${m[0].replace(/^,?\s*/, "")}` : squash(out);
}

/** The garment's own noun in a request ("skirt", "wrap dress" -> "dress", "trousers"...). */
const GARMENT_NOUN = /\b(?:skirt|dress|gown|trousers|pants|jeans|chinos|shorts|jumpsuit|overalls?|shirt|blouse|t-shirt|tee|jacket|blazer|coat|trench|parka|hoodie)\b/gi;

// ---------- the spec patch ----------
export interface SpecPatch {
  /** Top-level Spec fields (garment, collar, pocket, cuff, sleeve, fit, fabric). */
  fields: Partial<Pick<Spec, "garment" | "collar" | "pocket" | "cuff" | "sleeve" | "fit" | "fabric">>;
  /** Feature keys to set (a value) or remove (null). */
  features: Record<string, string | null>;
  /** Part colours to set; "all" = every part the design has. */
  colors: Partial<Record<PartName | "all", string>>;
}

const TOP_ENUMS: Record<string, readonly string[]> = { collar: COLLARS, pocket: POCKETS, cuff: CUFFS, sleeve: SLEEVES, fit: FITS };

/** The model's `set` list -> a validated patch. Unknown fields and values outside the vocabulary are dropped. */
export function toPatch(garment: Garment, set: { field: string; value: string }[], colors: { part: string; hex: string }[] = []): { patch: SpecPatch; dropped: string[] } {
  const patch: SpecPatch = { fields: {}, features: {}, colors: {} };
  const dropped: string[] = [];
  const g0 = set.find((s) => s.field === "garment")?.value as Garment | undefined;
  const g = g0 && g0 in GARMENT_RULES ? g0 : garment;
  for (const { field, value } of set) {
    const f = field.trim().toLowerCase().replace(/^features\./, ""), v = (value ?? "").trim().toLowerCase();
    if (f === "garment") { if (v in GARMENT_RULES) patch.fields.garment = v as Garment; else dropped.push(`${f}=${v}`); continue; }
    if (f === "fabric") { if (v) patch.fields.fabric = v; continue; }
    if (f in TOP_ENUMS) { if (TOP_ENUMS[f].includes(v)) (patch.fields as Record<string, string>)[f] = v; else dropped.push(`${f}=${v}`); continue; }
    const vocab = (FEATURES as Record<string, readonly string[]>)[f];
    const allowed = (GARMENT_RULES[g].features as readonly string[]).includes(f);
    if (!vocab || !allowed) { dropped.push(`${f}=${v}`); continue; }
    if (!v || v === "none" || v === "null") patch.features[f] = null;
    else if (vocab.includes(v)) patch.features[f] = v;
    else dropped.push(`${f}=${v}`);
  }
  for (const c of colors) if (/^#[0-9a-f]{6}$/i.test(c.hex)) patch.colors[c.part.toLowerCase() as PartName] = c.hex.toLowerCase();
  // Skirts and trousers have no chest pocket: pockets live in features.pocket_style, and the pattern draws a
  // pair of patch pockets for pocket "two-flap" (src/pattern/engine/garments.ts).
  const ps = patch.features.pocket_style;
  if (ps !== undefined && !GARMENT_RULES[g].chestPocket && patch.fields.pocket === undefined) patch.fields.pocket = ps ? "two-flap" : "none";
  return { patch, dropped };
}

/** The main colour of a design (for parts a redraw adds, e.g. new pockets in the garment's own colour). */
const mainColor = (s: Spec) => s.colors.body ?? s.colors.skirt ?? s.colors.bodice ?? s.colors.leg ?? Object.values(s.colors)[0];

/** The parts a patch adds to the garment (they need a colour when the drawing has them). */
function partsAdded(patch: SpecPatch): PartName[] {
  const out: PartName[] = [];
  const f = patch.fields, ft = patch.features;
  if (f.pocket && f.pocket !== "none") out.push("pocket");
  if (ft.pocket_style) out.push("pocket");
  if (f.collar && f.collar !== "none") out.push("collar");
  if (f.sleeve && f.sleeve !== "none") out.push("sleeve");
  if (f.cuff && f.cuff !== "none") out.push("cuff");
  if (ft.hood) out.push("hood");
  if (ft.waist === "belted") out.push("belt");
  if (ft.straps) out.push("strap");
  if (ft.lapel) out.push("lapel");
  return out;
}

/** prev + patch: exactly the patched fields change; nothing is re-read or re-inferred. A field the user now set is
 *  no longer "assumed". A part the patch adds (pockets, a hood) and the new drawing has gets the main colour unless
 *  the patch names one; parts F13 happens to index differently in the redraw are left alone. */
export function applyPatch(prev: Spec, patch: SpecPatch, brief: string, parts: PartName[]): Spec {
  const out: Spec = { ...prev, ...patch.fields, brief, colors: { ...prev.colors }, prints: { ...prev.prints }, features: { ...prev.features } };
  for (const [k, v] of Object.entries(patch.features)) { if (v == null) delete out.features[k]; else out.features[k] = v; }
  // Straps replace sleeves: a strap edit on a sleeved dress drops the sleeves (unless the patch sets them itself),
  // so the pattern can draft the strapped bodice instead of silently keeping the old one.
  const st = patch.features.straps;
  if (st && st !== "strapless" && !patch.fields.sleeve && GARMENT_RULES[out.garment].features.includes("straps")) {
    out.sleeve = "none"; out.cuff = "none"; delete out.features.sleeve_style; delete out.features.cuff_style;
  }
  const all = patch.colors.all;
  if (all) for (const p of Object.keys(out.colors) as PartName[]) out.colors[p] = all;
  for (const [p, hex] of Object.entries(patch.colors)) if (p !== "all" && hex) out.colors[p as PartName] = hex;
  const main = mainColor(out);
  const drawn = new Set(parts);
  if (main) for (const p of partsAdded(patch)) if (drawn.has(p) && !out.colors[p]) out.colors[p] = main;
  if (out.pocket === "none" && GARMENT_RULES[out.garment].chestPocket) { delete out.colors.pocket; delete out.prints.pocket; }
  if (prev.assumed) {
    const set = new Set([...Object.keys(patch.fields), ...Object.keys(patch.features).map((k) => `features.${k}`), ...Object.keys(patch.colors).map((p) => `colors.${p}`)]);
    out.assumed = prev.assumed.filter((a) => !set.has(a));
  }
  return out;
}

/** The spec paths that differ between two specs (for logs and the fidelity check). */
export function specDiff(a: Spec, b: Spec): string[] {
  const out: string[] = [];
  for (const k of ["garment", "collar", "pocket", "cuff", "sleeve", "fit", "fabric"] as const) if (a[k] !== b[k]) out.push(k);
  for (const k of new Set([...Object.keys(a.features), ...Object.keys(b.features)])) if (a.features[k] !== b.features[k]) out.push(`features.${k}`);
  for (const k of new Set([...Object.keys(a.colors), ...Object.keys(b.colors)])) if (a.colors[k as PartName] !== b.colors[k as PartName]) out.push(`colors.${k}`);
  for (const k of new Set([...Object.keys(a.prints), ...Object.keys(b.prints)])) if (JSON.stringify(a.prints[k as PartName]) !== JSON.stringify(b.prints[k as PartName])) out.push(`prints.${k}`);
  return out;
}

// ---------- keep what the change doesn't name ----------
/** Words that name each feature or field in a request phrase or a change sentence. */
const DETAIL_WORDS: Record<string, RegExp> = {
  slit: /\bslits?\b|\bschlitz|\babertura/i, pocket: /\bpockets?\b|tasche|bolsillo/i, pocket_style: /\bpockets?\b|tasche|bolsillo/i,
  pleats: /\bpleat/i, collar: /\bcollar|kragen|cuello/i, sleeve: /\bsleeve|ärmel|manga/i, cuff: /\bcuffs?\b|manschette|puño/i,
  hood: /\bhood|kapuze|capucha/i, belt: /\bbelt|gürtel|cinturón/i, lapel: /\blapel/i, neckline: /\bneck/i, closure: /\bbutton|zip|closure/i,
};

/** The model must not undo details the change doesn't name: removing a feature the sentence never mentions is
 *  dropped from the patch, and an edit that would delete or rewrite a phrase about such a detail becomes an addition
 *  (the old phrase stays). E.g. "change the pleats to box pleats" once replaced "a slit along the left side seam". */
export function keepUnnamed(change: string, edits: TextEdit[], patch: SpecPatch): { edits: TextEdit[]; patch: SpecPatch; kept: string[] } {
  const kept: string[] = [];
  const named = (k: string) => (DETAIL_WORDS[k] ? DETAIL_WORDS[k].test(change) : true);
  const features = { ...patch.features };
  for (const [k, v] of Object.entries(features)) if (v === null && !named(k)) { delete features[k]; kept.push(`features.${k}`); }
  const fields = { ...patch.fields } as Record<string, string>;
  for (const k of ["pocket", "collar", "sleeve", "cuff"]) if (fields[k] === "none" && !named(k)) { delete fields[k]; kept.push(k); }
  const out = edits.map((e) => {
    if (!e.find) return e;
    const touches = Object.entries(DETAIL_WORDS).filter(([k, re]) => re.test(e.find) && !re.test(e.replace) && !named(k));
    if (!touches.length) return e;
    kept.push(`"${e.find}"`);
    return { find: "", replace: e.replace };
  });
  return { edits: out, patch: { ...patch, features, fields: fields as SpecPatch["fields"] }, kept };
}
