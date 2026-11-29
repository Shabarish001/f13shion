// The co-pilot's vocabulary, shared by the server (Gemini tool definitions, /api/command, /api/talk, Live) and the
// browser (src/agent/runner.ts runs them as a visible plan).
//   Edit tools: one per `Commands` entry (src/contract.ts) plus set_print and new_design.
//   UI tools (agent): navigate, open_pack, select_piece/select_part, sketch_view, simulate, shading, compare_size,
//     avatar, pose, comment, compare_versions, use_version, describe_screen. They drive the app like a person would.
//   say: an answer or a question back. It can never claim an action: only tools act, and the app reports results.
// Legacy names still accepted (old cache entries): reply -> say, factory_pack -> open_pack.
import { z } from "zod";
import type { Look, Turn } from "./context";
import type { Commands, PartName, Size, StoreState } from "../contract";
import { colorsNamedIn, PALETTE } from "../spec/colors";
const PALETTE_EN: Record<string, string> = Object.fromEntries(PALETTE.map((c) => [c.hex, c.en.toLowerCase()]));

export const PARTS = [
  "body", "collar", "sleeve", "cuff", "pocket", "placket",
  "bodice", "skirt", "waistband", "leg", "hood", "lapel", "strap", "belt", "yoke", "hem", "lining",
] as const satisfies readonly PartName[];
export const SIZES = ["XS", "S", "M", "L", "XL"] as const satisfies readonly Size[];
export const MEASUREMENTS = ["chest", "neck", "backLength", "shoulder", "sleeve", "wrist"] as const;
export const ADDABLE = ["pocket", "flap", "loop", "patch"] as const;
export const SCREENS = ["start", "sketch", "pattern", "studio"] as const;
export type Screen = (typeof SCREENS)[number];
export const POSES = ["a", "down", "turn"] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** zod validation for each tool's arguments. Anything that fails is dropped, never dispatched. */
export const ArgSchemas = {
  change_design: z.object({ change: z.string().min(1) }),
  recolor: z.object({ part: z.enum([...PARTS, "all"]), color: hex, colorName: z.string().default("") }),
  // "motif" (contract v2.4 print type "f13"): F13 draws a seamless repeat tile of `motif` (flowers, leopard, stars…),
  // on one part or the whole garment. In TOOL_DEFS too, so the router and Gemini Live can offer it (Luc, 29 Nov:
  // "add flower print please" was answered "I can add stripes, checks, or dots, but not floral prints").
  set_print: z.object({ part: z.enum([...PARTS, "all"]), type: z.enum(["stripes", "check", "dots", "none", "motif"]), motif: z.string().min(1).max(60).optional(),
    // v2.5: only part of the garment, in the user's words ("bottom half of the skirt", "border along the hem", "left side", "fading up from the hem")
    zone: z.string().max(120).optional(),
    // a change to the print that is on ("make the print thicker"), planned locally (src/voice/context.ts printTweakPlan): not in TOOL_DEFS
    look: z.object({ scale: z.number().positive().max(4).optional(), weight: z.number().positive().max(4).optional(), spacing: z.number().positive().max(4).optional(),
      tone: z.enum(["brighter", "darker", "contrast"]).optional(), words: z.string().max(120).optional() }).optional() }),
  // x, y, widthCm (cm on the piece): from a box drawn on the sketch (src/region). Not in TOOL_DEFS: the model never sends them.
  // where / count / size (src/region/spot.ts): "bottom left of the dress", 2, "small" -> that many, there, that big.
  // artwork: one large engineered placement artwork ("flowers blooming up from the bottom left") instead of a motif.
  place_graphic: z.object({ prompt: z.string().min(1), pieceId: z.string().min(1).optional(), x: z.number().optional(), y: z.number().optional(), widthCm: z.number().positive().max(80).optional(),
    where: z.string().max(120).optional(), count: z.number().int().min(1).max(20).optional(), size: z.enum(["tiny", "small", "medium", "large", "huge"]).optional(), artwork: z.boolean().optional() }),
  // ---- graphics already placed (src/region): "make the logo bigger", "8 cm wide", "move it up 2 cm", "remove the bee".
  // target: a graphic's label ("logo", "bee") or id; empty = the selected or last placed one. dx/dy are cm on screen
  // (+dx = viewer's right, +dy = down). Planned locally (src/region/intent.ts), so not in TOOL_DEFS either.
  resize_graphic: z.object({ target: z.string().optional(), factor: z.number().positive().max(10).optional(), widthCm: z.number().positive().max(80).optional() }),
  move_graphic: z.object({ target: z.string().optional(), dx: z.number().min(-80).max(80).optional(), dy: z.number().min(-80).max(80).optional(), steps: z.boolean().optional(),
    to: z.enum(["chest", "left chest", "right chest", "back", "left sleeve", "right sleeve", "pocket"]).optional(), centre: z.boolean().optional(),
    region: z.object({ pieceId: z.string(), x: z.number(), y: z.number(), widthCm: z.number().positive().optional() }).optional() }),
  rotate_graphic: z.object({ target: z.string().optional(), deg: z.number().min(-360).max(360), absolute: z.boolean().optional() }),
  remove_graphic: z.object({ target: z.string().optional() }),
  set_size: z.object({ size: z.enum(SIZES) }),
  set_measurement: z.object({ name: z.enum([...MEASUREMENTS, "waist", "hip"]), cm: z.number().positive().max(250) }),
  add_piece: z.object({ type: z.enum(ADDABLE) }),
  remove_piece: z.object({ id: z.string().min(1) }),
  factory_pack: z.object({ language: z.string().min(2).max(10) }),
  render: z.object({}),
  undo: z.object({ steps: z.number().int().min(1).max(20).default(1) }),
  new_design: z.object({ brief: z.string().min(1) }),
  reply: z.object({ message: z.string().min(1) }),
  // ---- agent: drive the UI ----
  navigate: z.object({ screen: z.enum(SCREENS) }),
  open_pack: z.object({ language: z.string().min(2).max(10) }),
  select_piece: z.object({ id: z.string().min(1) }),
  select_part: z.object({ part: z.enum(PARTS) }),
  sketch_view: z.object({ view: z.enum(["front", "back"]) }),
  simulate: z.object({ on: z.boolean().default(true) }),
  shading: z.object({ mode: z.enum(["fabric", "strain"]) }),
  compare_size: z.object({ size: z.enum([...SIZES, "none"]) }),
  avatar: z.object({ body: z.enum(["auto", "man", "woman"]) }),
  pose: z.object({ pose: z.enum(POSES) }),
  // fx / fy: where on the part (fraction of its box) the pin goes, e.g. from a click on the 3D garment (src/agent/comments3dState.ts)
  comment: z.object({ part: z.enum(PARTS), text: z.string().min(1), fx: z.number().min(0).max(1).optional(), fy: z.number().min(0).max(1).optional() }),
  compare_versions: z.object({ a: z.number().int().min(0), b: z.number().int().min(0) }),   // 0 = "no such version": the runner says so
  use_version: z.object({ n: z.number().int().min(0) }),
  describe_screen: z.object({}),
  say: z.object({ message: z.string().min(1), options: z.array(z.string().min(1)).max(4).optional() }),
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
    description: "Put a print on a part, or on the whole garment with part 'all': stripes, check (plaid, gingham, tartan, Karo, " +
      "cuadros), dots (polka), or ANY other motif print (floral, flowers, roses, leopard, paisley, stars, cherries, Blumen, " +
      "flores...): type 'motif' with the motif in English; F13 draws it as a seamless repeat. 'none' removes the print. " +
      "\"add a flower print\", \"the whole dress in a floral print\" -> part all, type motif, motif 'flower'.",
    parameters: obj({
      part: str("Part name, or 'all' for the whole garment.", { enum: [...PARTS, "all"] }),
      type: str("Print type.", { enum: ["stripes", "check", "dots", "motif", "none"] }),
      motif: str("For type 'motif' only: what the print shows, in English, e.g. 'flower', 'red rose', 'leopard'."),
      zone: str("Only when the print covers PART of the garment: the user's words for where, e.g. 'bottom half of the skirt', " +
        "'border along the hem', 'left side', 'fading up from the hem', 'top third'. Omit for an all-over print."),
    }, ["part", "type"]),
  },
  {
    name: "place_graphic",
    description:
      "Put one or more motifs, a logo, embroidery or a graphic on the garment (\"put a bee on the chest\", \"two flowers in " +
      "the bottom left corner of the dress\", \"scatter stars across the skirt\"). Copy the user's place words into `where` " +
      "and the number into `count`; the app finds the exact spot on the drawing. pieceId only when no place is said " +
      "(chest/front -> front_left, back -> back, sleeve -> sleeve_left). artwork: true for one large engineered placement " +
      "artwork (\"flowers blooming up from the bottom left\", \"a placement print on the front\").",
    parameters: obj({
      prompt: str("What to draw, in English, singular, e.g. 'flower', 'small embroidered bee', 'cluster of blooming roses'."),
      where: str("The user's words for where, in English, e.g. 'bottom left corner of the dress', 'left hip', 'along the hem', 'scattered across the skirt'."),
      count: { type: "integer", description: "How many (\"two flowers\" -> 2). Omit for one." },
      size: str("Size word if said.", { enum: ["tiny", "small", "medium", "large", "huge"] }),
      artwork: { type: "boolean", description: "One large engineered placement artwork instead of a small motif." },
      pieceId: str("One of state.pieceIds, only when no place is said."),
    }, ["prompt"]),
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
    name: "open_pack",
    description:
      "Open the factory pack / tech pack in a new tab, in the factory's language (\"for a factory in Portugal\" -> pt, " +
      "\"in Turkish\" -> tr). Takes 5-60 s; the app shows progress.",
    parameters: obj({ language: str("ISO 639-1 language code, e.g. pt, tr, zh, es, de, en.") }),
  },
  {
    name: "render",
    description: "Make a photoreal render image (\"make it real\", \"render it\", \"photo\"). Slow (20-30 s), runs in the " +
      "background. Not for \"show me in 3D\" or \"simulate\" (navigate studio / simulate).",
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
    name: "navigate",
    description:
      "Switch screen, as a person clicking the tabs: start (new design), sketch (the drawing, chat, versions, comments), " +
      "pattern (2D pattern pieces, size bar, measurements, photoreal image), studio (3D: drape simulation, strain map). " +
      "\"show me the pattern\" -> pattern; \"show me in 3D\", \"go to the 3D studio\" -> studio. Only when the user asks to see or go somewhere.",
    parameters: obj({ screen: str("Screen.", { enum: [...SCREENS] }) }),
  },
  {
    name: "select_part",
    description: "Select a part of the garment (\"select the sleeve\"): it lights up in the sketch, the pattern and the 3D. One of state.parts.",
    parameters: obj({ part: str("Part name.", { enum: [...PARTS] }) }),
  },
  {
    name: "select_piece",
    description: "Select one pattern piece by id (one of state.pieceIds), e.g. \"select the yoke\" -> yoke, \"the left cuff\" -> cuff_left.",
    parameters: obj({ id: str("Piece id from state.pieceIds.") }),
  },
  {
    name: "sketch_view",
    description: "Show the front or the back of the sketch (\"show me the back\").",
    parameters: obj({ view: str("View.", { enum: ["front", "back"] }) }),
  },
  {
    name: "simulate",
    description: "Run (on) or stop (off) the 3D drape simulation (\"simulate\", \"drape it\", \"run the simulation\", \"let it fall\").",
    parameters: obj({ on: { type: "boolean", description: "true to run, false to stop." } }),
  },
  {
    name: "shading",
    description: "3D shading: strain (fit map: where it is tight or loose) or fabric (normal look).",
    parameters: obj({ mode: str("Mode.", { enum: ["fabric", "strain"] }) }),
  },
  {
    name: "compare_size",
    description: "Overlay another size on the 3D garment to compare (\"compare with size S\"); none ends it.",
    parameters: obj({ size: str("Size, or none.", { enum: [...SIZES, "none"] }) }),
  },
  {
    name: "avatar",
    description: "Which body the 3D shows: man, woman, or auto (by garment).",
    parameters: obj({ body: str("Body.", { enum: ["auto", "man", "woman"] }) }),
  },
  {
    name: "pose",
    description: "Avatar pose in 3D: a (A-pose, arms out), down (arms down), turn (turned).",
    parameters: obj({ pose: str("Pose.", { enum: [...POSES] }) }),
  },
  {
    name: "comment",
    description:
      "Pin a comment on a part of the sketch (\"comment on the collar: too wide\", \"note on the pocket: ...\"). The app " +
      "redraws a new version with it (slow). part from state.parts; text in the user's words.",
    parameters: obj({ part: str("Part name.", { enum: [...PARTS] }), text: str("The comment.") }),
  },
  {
    name: "compare_versions",
    description: "Show two versions of the drawing side by side (state.versions). \"compare with the previous version\" -> a = current-1, b = current.",
    parameters: obj({ a: { type: "integer", description: "Version number." }, b: { type: "integer", description: "Version number." } }),
  },
  {
    name: "use_version",
    description: "Make an older version the live design again (\"go back to version 1\").",
    parameters: obj({ n: { type: "integer", description: "Version number." } }),
  },
  {
    name: "describe_screen",
    description: "Look at the screen: which screen, what is selected, size, simulation, versions, errors. For \"what's on screen\", \"where am I\", \"what is selected\".",
    parameters: obj({}),
  },
  {
    name: "say",
    description:
      "Answer a question or ask one back, in the user's language, one short sentence. NEVER say that anything was done, " +
      "opened, shown, selected, added or changed: only the other tools act. If nothing can do what they ask, say so plainly.",
    parameters: obj({ message: str("One short sentence."), options: { type: "array", items: { type: "string" }, description: "Up to 4 short answer buttons, optional." } }, ["message"]),
  },
];

/** What the browser sends as `state`: a short summary of the current design and of the screen. */
export interface CommandState {
  /** The screen the user is looking at, and what is selected there. */
  screen?: Screen;
  selection?: { part: PartName | null; piece: string | null };
  sketchView?: "front" | "back";
  physics?: { on: boolean; status: string };
  shading?: "fabric" | "strain";
  versions?: { current: number | null; count: number };
  busy?: string[];
  garment: string;
  brief: string;
  size: StoreState["measurements"]["size"];
  measurements: Omit<StoreState["measurements"], "size">;
  parts: PartName[];
  pieceIds: string[];
  spec: { collar: string; pocket: string; cuff: string; sleeve: string; fit: string; fabric: string; colors: object; prints: string[]; features: object };
  canUndo: boolean;
  /** The last few edit turns, oldest first (src/voice/memory.ts records them, src/voice/context.ts reads them). */
  recent?: Turn[];
  /** The motif of each part's F13 print ("leopard skin"), so "make the print thicker" knows what is on. */
  printMotifs?: Record<string, string>;
  /** Where the user looks and points (src/agent/look.ts): targets "here", "this" and edits that name no place. */
  look?: Look;
}

/** Old names (cached answers, the Commands contract) -> the tool the co-pilot uses now. */
const RENAMED: Record<string, string> = { reply: "say", factory_pack: "open_pack" };

// say may not claim an action happened (the reviewer's "Here is the pattern view" while the screen stayed put).
const CLAIM_VERBS = "(opened|selected|added|changed|made|switched|set|turned|started|moved|applied|ran|run|created|put|shown|done|removed|updated|redrawn|placed|resized|rotated|simulated|undone)";
const CLAIM = new RegExp([
  String.raw`\b(here (is|are|it is|you go)|i('ve| have)? ${CLAIM_VERBS}|i('m| am) (opening|selecting|adding|changing|switching|setting|turning|starting|moving|applying|showing|creating|putting|removing|updating|redrawing|placing|resizing|rotating|simulating)|(has|have|was|were) been ${CLAIM_VERBS}|(is|are) (opened|selected|added|changed|switched|turned|started|moved|applied|created|removed|updated|redrawn|placed|simulated|undone)|it('s| is) (done|open|showing|updated|changed|selected|added|applied|switched)|done\b|all set|switched (to|on|off)|comment added|now (showing|open)|showing (you|the)|is now|are now)`,
  String.raw`^\s*(opening|selecting|adding|changing|switching|turning|starting|moving|applying|showing|creating|removing|updating|redrawing|placing|simulating|opened|selected|added|changed|switched|turned|started|moved|applied|created|removed|updated|redrawn|placed|undone)\b`,
  String.raw`\b(hier ist|hier sind|ich habe|ich (öffne|wähle|füge|ändere|wechsle|setze|starte|verschiebe|entferne|zeige)|wurde[n]? (geöffnet|ausgewählt|hinzugefügt|geändert|gewechselt|gesetzt|gestartet|verschoben|angewendet|entfernt|aktualisiert|neu gezeichnet)|erledigt|ist jetzt|sind jetzt)`,
  String.raw`(aquí (está|tienes)|\bhe (abierto|seleccionado|añadido|agregado|cambiado|puesto|hecho|movido|aplicado|eliminado|quitado|actualizado)|\bse (ha[n]? )?(abierto|seleccionado|añadido|agregado|cambiado|puesto|hecho|activado|desactivado|iniciado|movido|aplicado|eliminado|quitado|actualizado)|\b(estoy|está[n]?) (abriendo|seleccionando|añadiendo|cambiando|mostrando)|\blisto\b|ya está)`,
  String.raw`(aqui (está|estão)|\b(eu )?(abri|selecionei|adicionei|mudei|alterei|coloquei|fiz|troquei|ativei|desativei|iniciei|movi|apliquei|removi|mostrei)|\bfoi (aberto|selecionado|adicionado|mudado|alterado|colocado|feito|trocado|ativado|desativado|iniciado|movido|aplicado|removido|atualizado)|(está|estão) (aberto|pronto|mostrando)|\bpronto\b|tudo certo)`,
].join("|"), "i");
const QUESTION = /\?|^(what|which|who|where|when|why|how|would|could|should|do|does|did|is|are|can|will|shall|may|was|were|have|has|had|wie|was|wo|wer|wann|warum|welche[rsm]?|möchtest?|soll|kann|darf|qué|cuál|quién|dónde|cuándo|por qué|cómo|quieres|puedo|debo|qual|quem|onde|quando|por que|como|quer|posso|devo)\b/i;
export const claimsAction = (message: string) => CLAIM.test(message);
export const CANNOT: Record<"en" | "de" | "es" | "pt", string> = {
  en: "I can't do that from here yet.",
  de: "Das kann ich von hier aus noch nicht.",
  es: "Eso todavía no lo puedo hacer desde aquí.",
  pt: "Ainda não consigo fazer isso daqui.",
};

/** Validate raw tool calls from the model. Unknown tools and bad args are dropped (and reported). */
export function validateCalls(raw: { name: string; args: unknown }[]): { calls: Call[]; dropped: string[] } {
  const calls: Call[] = [];
  const dropped: string[] = [];
  for (const r0 of raw) {
    const r = { name: RENAMED[r0.name] ?? r0.name, args: r0.args };
    const schema = (ArgSchemas as Record<string, z.ZodType>)[r.name];
    const parsed = schema?.safeParse(r.args ?? {});
    if (parsed?.success) calls.push({ name: r.name, args: parsed.data } as Call);
    else dropped.push(`${r.name}(${JSON.stringify(r.args)})`);
  }
  // new_design only stands alone; next to actions it is a misread, so the actions win. say next to actions is
  // dropped too: the app speaks the plan and the results itself.
  const acts = calls.filter((c) => c.name !== "new_design" && c.name !== "say" && c.name !== "reply");
  if (acts.length) return { calls: acts, dropped };
  return { calls: calls.slice(0, 1), dropped };
}

/** Deterministic touches on the model's plan: "show me in 3D" also drapes it (the user wants to see the cloth fall). */
export function planFixups(text: string, calls0: Call[]): Call[] {
  // A pocket or flap the user adds to the design must be drawn too, not only cut: add_piece changes the pattern alone,
  // so the sketch would never show it. It becomes change_design (sketch, spec and pattern), unless the user speaks
  // of the pattern ("add a pocket piece to the pattern").
  const patternTalk = /\b(pattern|piece|schnitt\w*|teil|patr[oó]n|pieza)\b/i.test(text);
  const whole = wholePrintMotif(text);
  if (whole) calls0 = calls0.map((c): Call => (c.name === "change_design" || (c.name === "set_print" && c.args.type === "motif")
    ? { name: "set_print", args: { part: "all", type: "motif", motif: whole } } : c));
  const calls = calls0.map((c): Call => (c.name === "add_piece" && (c.args.type === "pocket" || c.args.type === "flap" || (c.args.type === "patch" && /pocket|tasche|bolsillo/i.test(text))) && !patternTalk
    ? { name: "change_design", args: { change: text.trim() } } : c));
  const toStudio = calls.findIndex((c) => c.name === "navigate" && c.args.screen === "studio");
  const wants3d = /\b(3d|3-d|drape|simulat|drei ?d|tres d)/i.test(text);
  if (toStudio >= 0 && wants3d && !calls.some((c) => c.name === "simulate" || c.name === "render")) {
    return [...calls.slice(0, toStudio + 1), { name: "simulate", args: { on: true } }, ...calls.slice(toStudio + 1)];
  }
  return calls;
}

/** A say that claims an action becomes an honest "can't" (questions are left alone). */
export function honestSay(calls: Call[], lang: string = "en"): Call[] {
  const cannot = CANNOT[lang as keyof typeof CANNOT] ?? CANNOT.en;
  return calls.map((c) => {
    if (c.name !== "say") return c;
    const msg = c.args.message.trim();
    if (QUESTION.test(msg) || !claimsAction(msg)) return c;
    return { ...c, args: { ...c.args, message: cannot } };
  });
}

/** Where each tool's result is visible (Boris: stay put when the change shows where you are; a print, colour, graphic
 *  or length shows on the 3D and the pattern too, so from /studio or /pattern the runner stays and the sketch redraws
 *  in the background, with a "Sketch updated · View" note). When the current screen isn't listed, the runner goes to
 *  the first one. Was: the runner always switches there first, so the user watches every change happen
 *  (Luc: "it should automatically switch to the tab where it's working"); a tool listing several screens (selection,
 *  which lights up everywhere) stays when the user is already on one of them.
 *  kind: ui = instant UI change, edit = instant store edit, slow = waits on F13 (blocks the next step),
 *  bg = long job that runs in the background (render, pack), talk = no action. */
export const TOOL_META: Record<ToolName, { shows?: readonly Screen[]; kind: "ui" | "edit" | "slow" | "bg" | "talk" }> = {
  recolor: { shows: ["sketch", "pattern", "studio"], kind: "edit" },
  set_print: { shows: ["sketch", "pattern", "studio"], kind: "edit" },
  change_design: { shows: ["sketch"], kind: "slow" },
  place_graphic: { shows: ["sketch", "pattern", "studio"], kind: "slow" },
  resize_graphic: { shows: ["sketch", "pattern", "studio"], kind: "edit" },
  move_graphic: { shows: ["sketch", "pattern", "studio"], kind: "edit" },
  rotate_graphic: { shows: ["sketch", "pattern", "studio"], kind: "edit" },
  remove_graphic: { shows: ["sketch", "pattern", "studio"], kind: "edit" },
  set_size: { shows: ["pattern", "studio"], kind: "edit" },
  set_measurement: { shows: ["pattern", "studio"], kind: "edit" },
  add_piece: { shows: ["pattern", "studio"], kind: "edit" },
  remove_piece: { shows: ["pattern", "studio"], kind: "edit" },
  factory_pack: { kind: "bg" },
  open_pack: { kind: "bg" },
  render: { shows: ["pattern"], kind: "bg" },
  undo: { kind: "edit" },
  new_design: { shows: ["sketch"], kind: "slow" },
  reply: { kind: "talk" },
  say: { kind: "talk" },
  navigate: { kind: "ui" },
  select_piece: { shows: ["pattern", "studio"], kind: "ui" },
  select_part: { shows: ["sketch", "pattern", "studio"], kind: "ui" },
  sketch_view: { shows: ["sketch"], kind: "ui" },
  simulate: { shows: ["studio"], kind: "ui" },
  shading: { shows: ["studio"], kind: "ui" },
  compare_size: { shows: ["studio"], kind: "ui" },
  avatar: { shows: ["studio"], kind: "ui" },
  pose: { shows: ["studio"], kind: "ui" },
  comment: { shows: ["sketch"], kind: "slow" },
  compare_versions: { shows: ["sketch"], kind: "ui" },
  use_version: { shows: ["sketch"], kind: "edit" },
  describe_screen: { kind: "talk" },
};

/** A short label for toasts and logs: "recolor · all navy", "set_size · L". */
export function describeCall(c: Call): string {
  const a = c.args as Record<string, unknown>;
  switch (c.name) {
    case "recolor": return `recolor · ${c.args.part} ${c.args.colorName || c.args.color}`;
    case "set_print": {
      const l = c.args.look, how = l ? [l.scale && `×${l.scale} size`, l.weight && `×${l.weight} weight`, l.spacing && `×${l.spacing} spacing`, l.tone].filter(Boolean).join(", ") : "";
      return `set_print · ${c.args.part} ${c.args.type === "motif" && c.args.motif ? c.args.motif : c.args.type}${how ? ` (${how})` : ""}`;
    }
    case "set_measurement": return `set_measurement · ${c.args.name} ${c.args.cm} cm`;
    case "change_design": return `change_design · ${c.args.change}`;
    case "place_graphic": return `place_graphic · ${c.args.count && c.args.count > 1 ? `${c.args.count} × ` : ""}${c.args.prompt} → ${c.args.where ?? c.args.pieceId ?? "default spot"}`;
    case "undo": return c.args.steps > 1 ? `undo · ${c.args.steps} steps` : "undo";
    case "reply": case "say": return "say";
    case "navigate": return `navigate · ${c.args.screen}`;
    case "comment": return `comment · ${c.args.part}: ${c.args.text}`;
    case "resize_graphic": return `resize_graphic · ${c.args.target ?? "graphic"} ${c.args.widthCm ? `${c.args.widthCm} cm wide` : `×${c.args.factor ?? 1.25}`}`;
    case "move_graphic": return `move_graphic · ${c.args.target ?? "graphic"} ${c.args.region ? `to the box on ${c.args.region.pieceId}` : c.args.to ? `to ${c.args.to}` : `${c.args.centre ? "centre " : ""}${c.args.dx ?? 0},${c.args.dy ?? 0} cm`}`;
    case "rotate_graphic": return `rotate_graphic · ${c.args.target ?? "graphic"} ${c.args.absolute ? "to " : ""}${c.args.deg}°`;
    case "remove_graphic": return `remove_graphic · ${c.args.target ?? "graphic"}`;
    case "simulate": return `simulate · ${c.args.on ? "on" : "off"}`;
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
  ["flame", /\b(flames?|flaming|fire|feuer|flammen?|llamas?|fuego)\b/i],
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

const cleanCore = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(FILLER, " ").replace(/\s+/g, " ").trim();
const oneMotif = (s: string) => MOTIFS.find(([, re]) => re.test(s))?.[0] ?? cleanCore(s);
// "a skull with flames", "sun and moon", "Totenkopf mit Flammen", "calavera con llamas": every element reaches F13.
const COMPOUND = /^(.+?)\s+(with|and|&|plus|surrounded by|wrapped in|in|mit|und|con|y)\s+(.+)$/i;
const CONNECTOR: Record<string, string> = { mit: "with", con: "with", und: "and", y: "and", "&": "and", plus: "and" };
const TAIL_EN: Record<string, string> = {
  flammen: "flames", flamme: "flame", feuer: "fire", llamas: "flames", llama: "flame", fuego: "fire",
  sterne: "stars", stern: "star", estrellas: "stars", estrella: "star", herzen: "hearts", herz: "heart", corazones: "hearts",
  blumen: "flowers", blume: "flower", flores: "flowers", flor: "flower", rosen: "roses", rosas: "roses",
  blitz: "lightning", blätter: "leaves", hojas: "leaves", sonne: "sun", mond: "moon", luna: "moon", sol: "sun",
  bienen: "bees", biene: "bee", abejas: "bees", abeja: "bee", flügel: "wings", flügeln: "wings", alas: "wings",
};
/** The part after "with": English words as said, motif words in German or Spanish in English. */
const englishTail = (s: string) => cleanCore(s).split(" ").map((w) => TAIL_EN[w] ?? w).join(" ");
const colourWord = (s: string) => { const hex = colorsNamedIn(s)[0]; return hex ? PALETTE_EN[hex] ?? null : null; };
const ONLY_COLOUR = (s: string) => { const c = colourWord(s); return !!c && cleanCore(s).replace(new RegExp(`\\b${c}\\b`, "i"), "").trim().split(/\s+/).filter((w) => w.length > 2).length === 0; };

/** The motif in canonical words: "a small embroidered Bee on the chest" -> "bee", "a skull with flames here" ->
 *  "skull with flames" (no element dropped), "a red logo" -> "red logo". Single plain motifs are unchanged. */
export function canonicalMotif(prompt: string): string {
  const text = letteringText(prompt);
  if (text) return `"${text}"`;
  const p = prompt.replace(PLACE_TAIL, "").trim();
  const colour = colourWord(p);
  let base: string;
  const m = COMPOUND.exec(p);
  if (m && cleanCore(m[3]) && !ONLY_COLOUR(m[3]) && cleanCore(m[1])) {
    base = `${oneMotif(m[1])} ${CONNECTOR[m[2].toLowerCase()] ?? m[2].toLowerCase()} ${englishTail(m[3])}`;
  } else {
    const hits = MOTIFS.filter(([, re]) => re.test(p));
    // two motifs in one phrase ("flaming skull"): keep the words, not only the first one
    base = hits.length > 1 ? cleanCore(p) : hits[0]?.[0] ?? cleanCore(p);
  }
  if (colour && !new RegExp(`\\b${colour}\\b`, "i").test(base)) base = `${colour} ${base.replace(new RegExp(`\\b(${colour})\\b`, "i"), "").trim()}`;
  base = base.replace(/\s+/g, " ").trim();
  return base || prompt.toLowerCase().trim();
}

/** Every motif element a sentence names ("a skull with flames here" -> ["skull", "flames"]), for the edit memory. */
export function motifElements(text: string): string[] {
  const p = text.replace(PLACE_TAIL, "");
  const out: string[] = [];
  for (const [name, re] of MOTIFS) { const m = re.exec(p); if (m) out.push(name === "flame" ? m[0].toLowerCase() : name); }
  const tail = COMPOUND.exec(p)?.[3];
  if (tail) for (const w of cleanCore(tail).split(/\s+/)) if (w.length > 2 && !out.some((o) => o.includes(w) || w.includes(o)) && !colourWord(w)) out.push(w);
  return [...new Set(out)];
}

/** The F13 drawing request for a graphic. Deterministic: same motif, same request, same cache key. */
export function motifRequest(prompt: string): string {
  const text = letteringText(prompt);
  if (text) return `the text "${text}" as embroidered lettering, exactly these characters and capitals, flat vector, centred, plain background`;
  // "the logo" with no brand named: the app's own simple round logo, so the demo always gets the same clean badge.
  const logo = /^(?:(\w+) )?logo$/.exec(canonicalMotif(prompt));
  if (logo?.[1] && colourWord(logo[1])) return `a simple round ${logo[1]} logo badge with the letters "F13" in the middle, flat vector, centred, plain background`;
  if (canonicalMotif(prompt) === "logo") return `a simple round logo badge with the letters "F13" in the middle, flat vector, centred, plain background`;
  return `a small embroidered ${canonicalMotif(prompt)}, flat vector, centred, plain background`;
}

/** The F13 request for one large engineered placement artwork ("flowers blooming up from the bottom left"): the
 *  user's own words for the picture, drawn alone on a clear ground so it can be cut by the piece edge. Deterministic. */
export function artworkRequest(prompt: string): string {
  const what = prompt.trim().replace(/[.!?]+$/, "")
    .replace(/\b(on|onto|across|over)\s+(the\s+)?(dress|shirt|skirt|garment|front|back|bodice|top)\b.*$/i, "")
    .replace(/\b(placement print|engineered print|artwork)\s+(of|with)\s+/i, "")
    .replace(/\s+/g, " ").trim() || "a cluster of blooming flowers";
  return `a large engineered placement print for a garment: ${what}, flat vector illustration, rich detail, no background, no frame, no garment`;
}

// ---- local plans shared by browser router and checks ----
const MOTIF_PRINT = /^(?:please\s+)?(?:(?:put|add|give(?:\s+it)?|use|make)\s+)?(?:an?\s+)?(.{2,40}?)\s+print\s+(?:on|to|for)\s+(?:the\s+|its\s+)?(collar|sleeves?|cuffs?|pockets?|body|yoke|hood|skirt|waistband|placket|bodice|lapels?|legs?|straps?|belt|hem|lining)(?:\s+please)?\s*[.!]?$/i;
const SIMPLE_PRINT = /^(striped?|stripes|pinstripe|check(ed)?|plaid|gingham|tartan|dots?|dotted|polka(\s+dots?)?)$/i;

// A print on the whole garment: "add a flower print to it", "floral print please", "make it floral", "leopard print".
const WHOLE_PRINT = /^(?:please\s+)?(?:(?:can you\s+)?(?:put|add|give(?:\s+it)?|use|make(?:\s+it)?|change\s+(?:it\s+)?to|in|with)\s+)?(?:an?\s+)?(.{2,40}?)\s+print(?:ed)?(?:\s+all\s+over)?(?:\s+(?:to|on|onto|for|all\s+over)\s+(?:it|the\s+(?:whole\s+)?(?:garment|dress|shirt|skirt|fabric|design|top|piece)|everything))?(?:\s*,?\s*please)?\s*[.!]?$/i;
const MOTIF_WORD = /^(?:please\s+)?make\s+it\s+(floral|flowery|flowered|paisley|leopard|zebra|tropical|botanical|camo|camouflage)(?:\s+please)?\s*[.!]?$/i;
/** Motif words that mean a figurative print (an F13 tile), as opposed to stripes/checks/dots. */
const MOTIF_IN_BRIEF = /\b(floral|flowery|flowered|flowers?|paisley|leopard|zebra|tropical|botanical|camo(?:uflage)?|toile|ditsy|animal)\b(?:\s+print)?|\b([a-z]+(?:\s+[a-z]+)?)\s+print\b/i;

/** Speech-to-text and typing slips in motif words ("add a flowe print"). */
const fixMotif = (m: string) => m.trim().replace(/\b(?:flowe|flowr|flowers|flouwer)\b/gi, "flower");

// Longer spoken forms: "make the full dress with a flower print", "flower print on the whole dress",
// "I'd like a leopard print all over", "give the dress a paisley pattern".
const WHOLE_LOOSE = /^(?:(?:please|can you|could you|i(?:'d| would)? like(?: to)?|i want(?: to)?)\s+)?(?:make|give|do|put|add)?\s*(?:it|the\s+(?:whole\s+|full\s+|entire\s+)?\w+)?\s*(?:with|in|on)?\s*(?:an?\s+|some\s+)?([a-z]+(?:\s+[a-z]+)?)\s+(?:print|pattern)(?:\s+(?:on|over|for|to)\s+(?:it|the\s+(?:whole\s+|full\s+|entire\s+)?\w+|everything)|\s+all\s+over|\s+everywhere)?(?:\s*,?\s*please)?\s*[.!]?$/i;
function wholePrintLoose(text: string): string | null {
  const m = WHOLE_LOOSE.exec(text.trim());
  if (!m) return null;
  const motif = m[1].trim();
  if (SIMPLE_PRINT.test(motif) || /^(a|an|the|add|make|give|put|do|it|with|in)$/i.test(motif) || /\b(stripe|check|plaid|dot|polka)/i.test(motif)) return null;
  return motif;
}

/** The motif of a whole-garment print request, or null ("add a flower print to it" -> "flower"). */
export function wholePrintMotif(text: string): string | null {
  const t = text.trim();
  const m = WHOLE_PRINT.exec(t) ?? MOTIF_WORD.exec(t);
  if (!m) return null;
  const motif = m[1].trim().replace(/^(?:a|an|the)\s+/i, "");
  if (!motif || SIMPLE_PRINT.test(motif) || /\b(on|to)\s+the\b/i.test(motif)) return null;
  return motif;
}

/** A figurative print named in a new design's brief ("black floral crepe dress" -> "floral"), or null. */
export function briefPrintMotif(brief: string): string | null {
  const m = MOTIF_IN_BRIEF.exec(brief);
  if (!m) return null;
  const motif = (m[1] ?? m[2] ?? "").trim();
  if (!motif || SIMPLE_PRINT.test(motif) || /^(no|without|plain|solid)$/i.test(motif)) return null;
  if (/\b(no|without)\s+(\w+\s+)?(print|floral|flowers?)\b/i.test(brief)) return null;
  if (/\bprint\s+(?:on|at)\s+(?:the\s+)?(?:back|front|chest|sleeves?|pocket|collar|hood|left|right)\b/i.test(brief)) return null;   // a placed graphic, not the fabric
  return motif;
}

/** "<motif> print on the <part>" -> F13 repeat tile on that part, without a router round-trip. A whole-garment print
 *  ("add a flower print to it") -> the tile on every fabric part. */
export function motifPrintPlan(text: string, state?: Pick<CommandState, "parts">): Call[] | null {
  const m = MOTIF_PRINT.exec(text.trim());
  if (!m) {
    // a "motif" that still holds the sentence ("full dress with a flower", "add a") is not one: try the loose form
    const first = wholePrintMotif(text);
    const junk = (x: string | null) => !x || /\b(with|full|whole|entire|dress|garment|add|make|give|put|do)\b/i.test(x) || /^(a|an|some)$/i.test(x.trim());
    const whole = junk(first) ? wholePrintLoose(text) : first;
    return whole ? [{ name: "set_print", args: { part: "all", type: "motif", motif: fixMotif(whole) } }] : null;
  }
  if (SIMPLE_PRINT.test(m[1].trim())) return null;
  let part = m[2].toLowerCase().replace(/s$/, "") as PartName;
  if (state?.parts?.length && !state.parts.includes(part)) {
    if (part === "body" && state.parts.includes("bodice")) part = "bodice";
    else return null;
  }
  return [{ name: "set_print", args: { part, type: "motif", motif: m[1].trim() } }];
}

const FABRIC_ALIAS: Record<string, string> = {
  oxford: "oxford", poplin: "poplin", popeline: "poplin", popelina: "poplin",
  linen: "linen", leinen: "linen", lino: "linen", linho: "linen",
  silk: "silk", seide: "silk", seda: "silk", satin: "satin", "satén": "satin", cetim: "satin",
  denim: "denim", chambray: "chambray",
  cotton: "cotton", baumwolle: "cotton", "algodón": "cotton", algodao: "cotton", "algodão": "cotton",
  "cotton jersey": "cotton jersey", baumwolljersey: "cotton jersey", "punto de algodón": "cotton jersey",
  jersey: "jersey", "cotton fleece": "cotton fleece", baumwollfleece: "cotton fleece", "felpa de algodón": "cotton fleece",
  fleece: "fleece", wool: "wool", wolle: "wool", lana: "wool", "lã": "wool",
  tweed: "tweed", flannel: "flannel", flanell: "flannel", franela: "flannel",
  cashmere: "cashmere", kaschmir: "cashmere", cachemir: "cashmere",
  corduroy: "corduroy", cord: "corduroy", pana: "corduroy",
  velvet: "velvet", samt: "velvet", terciopelo: "velvet",
  suede: "suede", wildleder: "suede", ante: "suede",
  leather: "leather", leder: "leather", cuero: "leather",
  chiffon: "chiffon", gasa: "chiffon", crepe: "crepe", "crêpe": "crepe", "crepé": "crepe",
  twill: "twill", sarga: "twill", "cotton twill": "cotton twill", baumwolltwill: "cotton twill",
  chino: "chino", knit: "knit", strick: "knit", punto: "knit",
  canvas: "canvas", lona: "canvas", "cotton canvas": "cotton canvas",
  nylon: "nylon", nailon: "nylon", gabardine: "gabardine", gabardina: "gabardine", "cotton gabardine": "cotton gabardine",
  organza: "organza", seersucker: "seersucker", sirsaca: "seersucker",
  viscose: "viscose", viskose: "viscose", viscosa: "viscose",
};
const FABRIC_WORDS = Object.keys(FABRIC_ALIAS).sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
const FABRIC_ONLY = new RegExp(
  `^(?:please\\s+)?(?:(?:make|do|have|switch|change|turn|use|try|mach\\w*|wähle|nimm|haz|cambia|usa|troca|muda)\\s+(?:it\\s+|es\\s+|lo\\s+|isso\\s+|the\\s+(?:fabric|material|cloth|garment|shirt|blouse|dress|skirt|coat|jacket|trousers|pants|hoodie|jumpsuit)\\s+)?(?:to|in|into|of|for|from|with|auf|aus|zu|in|en|a|de|para|em)?\\s*|(?:in|to|aus|en|em)\\s+)?(?:a\\s+|an\\s+|the\\s+)?(${FABRIC_WORDS})(?:\\s+(?:fabric|material|stoff|tela|tecido))?(?:\\s+(?:instead|please|bitte|por favor))?\\s*[.!]?$`,
  "i",
);

/** Explicit standalone fabric swap ("make it in denim", "switch to linen") without colours, prints or other edits. */
export function fabricOnlyPlan(text: string): Call[] | null {
  const t = text.trim();
  if (!t || /\?|,/.test(t) || colorsNamedIn(t).length > 0 || /#[0-9a-f]{6}\b/i.test(t)) return null;
  if (/\b(and|und|y|e|print|stripe[sd]?|check|dots?|polka|plaid|floral|collar|sleeves?|cuffs?|pockets?|size|fit|length|hem|hood|lapel|zip|button|pleat|slit)\b/i.test(t)) return null;
  const m = FABRIC_ONLY.exec(t);
  if (!m) return null;
  const fabric = FABRIC_ALIAS[m[1].toLowerCase()];
  return fabric ? [{ name: "change_design", args: { change: `${fabric} fabric` } }] : null;
}
