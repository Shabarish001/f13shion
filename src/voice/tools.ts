// The edit loop's command vocabulary, shared by the server (Gemini tool definitions) and the browser (dispatch).
// One tool per `Commands` entry (src/contract.ts), plus three router-only tools:
//   set_print (Sketch's setPartPrint), new_design (the text is a new garment, not an edit), reply (nothing fits).
import { z } from "zod";
import type { Commands, PartName, Size, StoreState } from "../contract";

export const PARTS = [
  "body", "collar", "sleeve", "cuff", "pocket", "placket",
  "bodice", "skirt", "waistband", "leg", "hood", "lapel", "strap", "belt", "yoke", "hem", "lining",
] as const satisfies readonly PartName[];
export const SIZES = ["XS", "S", "M", "L", "XL"] as const satisfies readonly Size[];
export const MEASUREMENTS = ["chest", "neck", "backLength", "shoulder", "sleeve", "wrist"] as const;
export const ADDABLE = ["pocket", "flap", "loop", "patch"] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** zod validation for each tool's arguments. Anything that fails is dropped, never dispatched. */
export const ArgSchemas = {
  change_design: z.object({ change: z.string().min(1) }),
  recolor: z.object({ part: z.enum([...PARTS, "all"]), color: hex, colorName: z.string().default("") }),
  set_print: z.object({ part: z.enum([...PARTS, "all"]), type: z.enum(["stripes", "check", "dots", "none"]) }),
  place_graphic: z.object({ prompt: z.string().min(1), pieceId: z.string().min(1) }),
  set_size: z.object({ size: z.enum(SIZES) }),
  set_measurement: z.object({ name: z.enum(MEASUREMENTS), cm: z.number().positive().max(250) }),
  add_piece: z.object({ type: z.enum(ADDABLE) }),
  remove_piece: z.object({ id: z.string().min(1) }),
  factory_pack: z.object({ language: z.string().min(2).max(10) }),
  render: z.object({}),
  undo: z.object({ steps: z.number().int().min(1).max(20).default(1) }),
  new_design: z.object({ brief: z.string().min(1) }),
  reply: z.object({ message: z.string().min(1) }),
} as const;

export type ToolName = keyof typeof ArgSchemas;
export type Call = { [K in ToolName]: { name: K; args: z.infer<(typeof ArgSchemas)[K]> } }[ToolName];

// Every Commands entry must have a tool (compile-time check).
type Missing = Exclude<keyof Commands, ToolName>;
const _allCommandsHaveTools: Missing extends never ? true : Missing = true;
void _allCommandsHaveTools;

const str = (description: string, extra: object = {}) => ({ type: "string", description, ...extra });
const obj = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: "object", properties, required });

/** OpenAI-style tool definitions (Gemini's OpenAI-compatible endpoint). */
export const TOOL_DEFS: { name: ToolName; description: string; parameters: Record<string, unknown> }[] = [
  {
    name: "change_design",
    description:
      "Change the garment's design or construction: collar or neckline, sleeve length or style, cuffs, pocket style, " +
      "fit, length, silhouette, closure, fabric, lapels, hood, pleats, buttons. Redraws the sketch (slow). Not for colour " +
      "only (recolor), prints (set_print) or sizes (set_size / set_measurement).",
    parameters: obj({ change: str("The change in plain English, e.g. 'mandarin collar' or 'short sleeves, no pocket'.") }),
  },
  {
    name: "recolor",
    description:
      "Colour one part, or the whole garment with part 'all' (\"make it navy\"). Only parts listed in state.parts " +
      "exist; map near-synonyms (\"sleeves\" -> sleeve, \"Kragen\" -> collar, \"pants legs\" -> leg).",
    parameters: obj({
      part: str("Part name, or 'all' for the whole garment.", { enum: [...PARTS, "all"] }),
      color: str("Hex colour #rrggbb that matches the named colour (navy #1f2a44, red #c8102e, emerald #046307...)."),
      colorName: str("The colour as the user named it, in English, e.g. 'navy'."),
    }),
  },
  {
    name: "set_print",
    description: "Put a print on a part (or 'all'): stripes, check (plaid, gingham, Karo, cuadros) or dots (polka). 'none' removes it.",
    parameters: obj({
      part: str("Part name, or 'all'.", { enum: [...PARTS, "all"] }),
      type: str("Print type.", { enum: ["stripes", "check", "dots", "none"] }),
    }),
  },
  {
    name: "place_graphic",
    description:
      "Put a motif, logo, embroidery or graphic on a pattern piece (\"put a bee on the chest\"). Pick pieceId from " +
      "state.pieceIds: chest/front -> front_left, back -> back, sleeve -> sleeve_left, pocket -> pocket.",
    parameters: obj({
      prompt: str("What to draw, in English, e.g. 'a small embroidered bee'."),
      pieceId: str("One of state.pieceIds."),
    }),
  },
  {
    name: "set_size",
    description: "Change the garment size (\"size L\", \"Größe M\", \"talla S\").",
    parameters: obj({ size: str("Size.", { enum: [...SIZES] }) }),
  },
  {
    name: "set_measurement",
    description:
      "Set one body measurement in cm. For relative changes (\"sleeves 2 cm longer\") add to the current value in " +
      "state.measurements. Inches: multiply by 2.54.",
    parameters: obj({
      name: str("Measurement.", { enum: [...MEASUREMENTS] }),
      cm: { type: "number", description: "New absolute value in cm." },
    }),
  },
  {
    name: "add_piece",
    description: "Add a pattern piece: pocket, flap, loop (hanger or belt loop) or patch.",
    parameters: obj({ type: str("Piece type.", { enum: [...ADDABLE] }) }),
  },
  {
    name: "remove_piece",
    description: "Remove a pattern piece by id (one of state.pieceIds), e.g. 'remove the pocket' -> pocket.",
    parameters: obj({ id: str("Piece id from state.pieceIds.") }),
  },
  {
    name: "factory_pack",
    description: "Make the factory pack / tech pack, in the factory's language (\"for a factory in Portugal\" -> pt).",
    parameters: obj({ language: str("ISO 639-1 language code, e.g. pt, tr, zh, es, de, en.") }),
  },
  {
    name: "render",
    description: "Make a realistic 3D render (\"make it real\", \"render it\", \"show it in 3D\").",
    parameters: obj({}),
  },
  {
    name: "undo",
    description: "Undo the last change(s) (\"undo that\", \"go back\", \"rückgängig\", \"deshacer\").",
    parameters: obj({ steps: { type: "integer", description: "How many steps, usually 1." } }),
  },
  {
    name: "new_design",
    description:
      "The text describes a different garment from scratch (\"a black wool coat with peak lapels\") rather than an " +
      "edit of the current one. Never combine with other tools.",
    parameters: obj({ brief: str("The text, unchanged.") }),
  },
  {
    name: "reply",
    description: "Nothing above fits, or the request is unclear: answer briefly in the user's language.",
    parameters: obj({ message: str("A short answer or question back.") }),
  },
];

/** What the browser sends as `state`: a short summary of the current design. */
export interface CommandState {
  garment: string;
  brief: string;
  size: StoreState["measurements"]["size"];
  measurements: Omit<StoreState["measurements"], "size">;
  parts: PartName[];
  pieceIds: string[];
  spec: { collar: string; pocket: string; cuff: string; sleeve: string; fit: string; fabric: string; colors: object; prints: string[]; features: object };
  canUndo: boolean;
}

/** Validate raw tool calls from the model. Unknown tools and bad args are dropped (and reported). */
export function validateCalls(raw: { name: string; args: unknown }[]): { calls: Call[]; dropped: string[] } {
  const calls: Call[] = [];
  const dropped: string[] = [];
  for (const r of raw) {
    const schema = (ArgSchemas as Record<string, z.ZodType>)[r.name];
    const parsed = schema?.safeParse(r.args ?? {});
    if (parsed?.success) calls.push({ name: r.name, args: parsed.data } as Call);
    else dropped.push(`${r.name}(${JSON.stringify(r.args)})`);
  }
  // new_design only stands alone; next to edits it is a misread, so the edits win.
  const edits = calls.filter((c) => c.name !== "new_design" && c.name !== "reply");
  if (edits.length) return { calls: edits, dropped };
  return { calls: calls.slice(0, 1), dropped };
}

/** A short label for toasts and logs: "recolor · all navy", "set_size · L". */
export function describeCall(c: Call): string {
  const a = c.args as Record<string, unknown>;
  switch (c.name) {
    case "recolor": return `recolor · ${c.args.part} ${c.args.colorName || c.args.color}`;
    case "set_print": return `set_print · ${c.args.part} ${c.args.type}`;
    case "set_measurement": return `set_measurement · ${c.args.name} ${c.args.cm} cm`;
    case "change_design": return `change_design · ${c.args.change}`;
    case "place_graphic": return `place_graphic · ${c.args.prompt} → ${c.args.pieceId}`;
    case "undo": return c.args.steps > 1 ? `undo · ${c.args.steps} steps` : "undo";
    case "reply": return "reply";
    default: {
      const v = Object.values(a);
      return v.length ? `${c.name} · ${v.join(" ")}` : c.name;
    }
  }
}

// Speech-to-text writes "a B" for "a bee". For graphics, a lone letter that sounds like a word means the word,
// unless the user said "letter" (Buchstabe, letra).
const HOMOPHONES: Record<string, string> = { b: "bee", c: "sea wave", i: "eye", t: "cup of tea" };
const SAYS_LETTER = /\b(letter|buchstaben?|letra|initial|monogram)\b/i;

export function fixHomophones(text: string, calls: Call[]): Call[] {
  if (SAYS_LETTER.test(text)) return calls;
  const lone = text.match(/(?:^|\s)(?:a|an|ein(?:e|en)?|un|una)\s+([bcit])(?=[\s.,!?]|$)/i);
  if (!lone) return calls;
  const word = HOMOPHONES[lone[1].toLowerCase()];
  return calls.map((c) => {
    if (c.name !== "place_graphic") return c;
    const L = lone[1].toUpperCase();
    const prompt = /\bletter\b/i.test(c.args.prompt) || new RegExp(`(^|\\s)${L}(\\s|$)`).test(c.args.prompt)
      ? `a small embroidered ${word}`
      : c.args.prompt;
    return { ...c, args: { ...c.args, prompt } };
  });
}

// ---- place_graphic: one canonical F13 request per motif, so a repeat always hits the F13 cache (CACHE_ONLY demos) ----
const MOTIFS: [string, RegExp][] = [
  ["bee", /\b(bees?|bumble ?bees?|biene|abejas?)\b/i],
  ["heart", /\b(hearts?|herz|corazón|corazon)\b/i],
  ["star", /\b(stars?|stern|estrellas?)\b/i],
  ["flower", /\b(flowers?|blumen?|blüten?|flor(es)?|rose|daisy)\b/i],
  ["anchor", /\b(anchors?|anker|ancla)\b/i],
  ["logo", /\b(logo)\b/i],
  ["smiley", /\b(smiley|smile|happy face)\b/i],
  ["lightning bolt", /\b(lightning|bolt|blitz)\b/i],
  ["skull", /\b(skull|totenkopf|calavera)\b/i],
  ["sun", /\b(sun|sonne|sol)\b/i],
  ["moon", /\b(moon|mond|luna)\b/i],
  ["leaf", /\b(leaf|leaves|blatt|hoja)\b/i],
];
const FILLER = /\b(a|an|the|one|small|little|tiny|cute|embroidered|embroidery|patch|motif|graphic|icon|print(ed)?|on|of|the|chest|back|sleeve|pocket|front|left|right|please)\b/gi;

// Lettering ("the word PARIS", "text 'Hello'", "Schriftzug BERLIN", "las letras AMOR"): F13 must get the user's exact
// characters, casing and all, so lettering is never lowercased or reduced to filler-free words.
const LETTER_WORDS = "word|words|text|letters?|lettering|writing|slogan|saying|says|initials?|monogram|name|schriftzug|wort|text|buchstaben?|palabra|palabras|texto|letras?";
const LETTERING = new RegExp(`\\b(${LETTER_WORDS})\\b`, "i");
const PLACE_TAIL = /\s+(?:on|onto|across|over|at|to|auf|am|an|in|en|sobre|a|al)\s+(?:the|die|der|den|dem|el|la|los|las)?\s*(?:chest|back|front|sleeves?|pocket|brust|rücken|ärmel|tasche|pecho|espalda|manga|bolsillo)\b.*$/i;

/** The exact text to letter, or null when the motif is not lettering. Keeps casing and inner punctuation. */
export function letteringText(prompt: string): string | null {
  const quoted = prompt.match(/["“”„«»‘’']([^"“”„«»‘’']{1,40})["“”„«»‘’']/);
  if (quoted) return quoted[1].trim();
  const kw = prompt.match(new RegExp(`\\b(?:${LETTER_WORDS})\\b[:\\s]+(.+)$`, "i"));
  if (kw) {
    const t = kw[1].replace(PLACE_TAIL, "").replace(/^(?:the|a|an|of)\s+/i, "").replace(/[.,!?]+$/, "").trim();
    if (t) return t;
  }
  const caps = prompt.match(/(?:^|\s)([A-ZÄÖÜÉÑ][A-ZÄÖÜÉÑ0-9&'-]{2,}(?:\s+[A-ZÄÖÜÉÑ0-9&'-]{2,})*)(?=[\s.,!?]|$)/);
  return caps ? caps[1] : null;
}

/** The motif in canonical words: "a small embroidered Bee on the chest" -> "bee". */
export function canonicalMotif(prompt: string): string {
  const text = letteringText(prompt);
  if (text) return `"${text}"`;
  for (const [name, re] of MOTIFS) if (re.test(prompt)) return name;
  const core = prompt.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(FILLER, " ").replace(/\s+/g, " ").trim();
  return core || prompt.toLowerCase().trim();
}

/** The F13 drawing request for a graphic. Deterministic: same motif, same request, same cache key. */
export function motifRequest(prompt: string): string {
  const text = letteringText(prompt);
  if (text) return `the text "${text}" as embroidered lettering, exactly these characters and capitals, flat vector, centred, plain background`;
  return `a small embroidered ${canonicalMotif(prompt)}, flat vector, centred, plain background`;
}
