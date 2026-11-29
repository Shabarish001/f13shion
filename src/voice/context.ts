// Edit memory: what the last few edits did, so a follow-up means what the user means.
//   "add a skull with flames here" (box on the chest) then "add flames"  -> the flames go on THAT skull, not all over.
//   "red logo on the chest" then "make it bigger"                        -> resize that logo.
//   "stripes on the sleeves" then "now on the hem too"                   -> the same stripes on the hem as well.
//   "a flower here" (box on the front) then "also the back"             -> the same flower on the back.
//   "no, only on the sleeve" / "instead on the collar"                   -> undo, then the same edit there.
// Pure (no store, no network): the browser records turns (src/voice/memory.ts), sends them as state.recent, and the
// server (server/routes/command.ts) plans the clear follow-ups here before any model, so /api/command, /api/talk and
// the checks (src/voice/context.check.ts) all get the same answer. Ambiguous follow-ups go to the router model with the
// recent turns in its prompt (FOLLOWUP_RULES).
import type { PartName } from "../contract";
import { canonicalMotif, describeCall, motifElements, type Call } from "./tools";
import { colourIn, graphicCommand, placementOf, type GraphicOp } from "../region/intent";
import { skinChoice, switchSkin } from "../spec/skins";

/** One remembered edit turn: what was said, where it landed, what ran, what came of it. */
export interface Turn {
  /** What the user said or typed ("add a skull with flames here"). */
  text: string;
  /** Where it acted: a drawn box ("chest"), a part ("sleeve"), a piece, or a placed graphic. */
  where?: string;
  part?: PartName | "all";
  pieceId?: string;
  graphic?: { label: string; prompt: string; x?: number; y?: number; widthCm?: number };
  /** The calls that ran, as tool + args (describeCall shows them to the model). */
  calls: Call[];
  /** One line: "added skull with flames on the front (9 cm)". */
  result: string;
  ok: boolean;
  /** Elements the user asked for that the edit did not deliver ("flames"): a follow-up can complete them. */
  missing?: string[];
  /** Where the user was looking when they said it (coarse, src/agent/look.ts). */
  look?: Look;
}

export const RECENT_MAX = 8;

// ---------- what a sentence refers to ----------
const PART_WORDS: [RegExp, PartName][] = [
  [/\b(sleeves?|ärmel|mangas?)\b/i, "sleeve"], [/\b(cuffs?|manschetten?|puños?)\b/i, "cuff"], [/\b(collars?|kragen|cuellos?)\b/i, "collar"],
  [/\b(hoods?|kapuzen?|capuchas?)\b/i, "hood"], [/\b(pockets?|taschen?|bolsillos?)\b/i, "pocket"], [/\b(hems?|saum|bajos?|dobladillo)\b/i, "hem"],
  [/\b(waistbands?|bund|cinturillas?)\b/i, "waistband"], [/\b(yokes?|passe)\b/i, "yoke"], [/\b(plackets?|knopfleiste)\b/i, "placket"],
  [/\b(skirts?|rock|faldas?)\b/i, "skirt"], [/\b(bodice|oberteil|corpiño)\b/i, "bodice"], [/\b(legs?|beine?|perneras?)\b/i, "leg"],
  [/\b(lapels?|revers|solapas?)\b/i, "lapel"], [/\b(straps?|träger|tirantes?)\b/i, "strap"], [/\b(belt|gürtel|cinturón)\b/i, "belt"],
  [/\b(lining|futter|forro)\b/i, "lining"], [/\b(body)\b/i, "body"],
];
/** The part a sentence names, or null. */
export function partIn(text: string): PartName | null {
  for (const [re, p] of PART_WORDS) if (re.test(text)) return p;
  return null;
}
const WHOLE = /\b(all over|allover|everywhere|whole|entire|full|everything|the garment|the (shirt|dress|hoodie|skirt|jacket|coat|top|trousers|pants)|überall|ganze[nmrs]?|komplett|todo|toda|entero|entera|por todas partes)\b/i;
const PLACEWORD = /\b(chest|front|back|left|right|sleeves?|pocket|collar|cuffs?|hood|hem|waistband|yoke|skirt|bodice|leg|lapel|shoulder|brust|rücken|vorne|pecho|espalda|delante|here|there|hier|da|aquí|ahí)\b/i;
const PRINTWORD = /\b(print|pattern|muster|estampado|druck)\b/i;
const SIMPLE = /\b(stripe[sd]?|striped|pinstripes?|checks?|checked|plaid|gingham|tartan|dots?|dotted|polka)\b/i;
const FEATURE = /\b(pocket|flap|zip(per)?|button|slit|pleat|dart|vent|seam|hood|loop|drawstring|length|longer|shorter|tasche|reißverschluss|knöpfe|schlitz|kapuze|bolsillo|cremallera|botone|capucha)(e?s|n)?\b/i;
const ALSO = /\b(too|also|as well|aswell|additionally|auch|ebenfalls|también|tambien)\b/i;
const ONLY = /^\s*(no[,.!]?\s+|not there[,.!]?\s+|nein[,.!]?\s+)?(only|just|nur|solo|sólo|instead)\b|\binstead\b|\bstattdessen\b|\ben su lugar\b/i;
const ANAPHORA = /\b(too|also|as well|again|instead|the rest|missing|same|them|those|that one|there|bigger|smaller|larger|more|less|only|now on|it too|auch|nochmal|wieder|stattdessen|größer|kleiner|también|otra vez|más grande|más pequeño)\b|^\s*(no|not|nein)\b[,.!]?|^\s*undo (that|it) and\b/i;
/** "add flames", "with flames", "plus some stars": a bare motif, no place, no fabric print. */
const BARE_ADD = /^\s*(?:(?:and|also|now|please|ok|okay)\s+)?(?:add|put|with|plus|include|give it|and)\s+(?:the\s+|some\s+|a\s+|an\s+|more\s+)?(?:missing\s+)?(.{2,32}?)(?:\s+(?:too|as well|please|again))?\s*[.!]?\s*$/i;

/** The motif of a bare "add X" follow-up ("add flames" -> "flames"), or null. */
export function bareMotif(text: string): string | null {
  const t = text.trim();
  const m = BARE_ADD.exec(t);
  if (!m) return null;
  if (WHOLE.test(t) || PLACEWORD.test(t) || PRINTWORD.test(t) || SIMPLE.test(t) || FEATURE.test(t)) return null;
  const motif = m[1].replace(/^(the|some|a|an|more|missing)\s+/i, "").trim();
  if (!motif || colourIn(motif) && motif.split(/\s+/).length <= 2 || /^(it|that|this|them|those)$/i.test(motif)) return null;
  return motif;
}

/** A sentence that continues the last edit rather than standing alone (then the recent turns count). */
export function isFollowUp(text: string): boolean {
  const t = text.trim();
  return ANAPHORA.test(t) || bareMotif(t) != null;
}

// ---------- the prompt and the cache key ----------
/** The recent turns for the router model, oldest first, one line each. */
export function recentLines(recent: Turn[]): string {
  return recent.slice(-RECENT_MAX).map((r, i) => {
    const where = r.graphic ? `graphic "${r.graphic.label}" on ${r.where ?? r.pieceId}` : r.where ?? (r.part ? `part ${r.part}` : "");
    const missing = r.missing?.length ? ` · NOT delivered yet: ${r.missing.join(", ")}` : "";
    const look = r.look ? ` (looking at ${[r.look.screen, r.look.view, r.look.pointing?.part && `${r.look.pointing.side ?? ""} ${r.look.pointing.part}`.trim()].filter(Boolean).join(", ")})` : "";
    return `${i + 1}. "${r.text}"${look}${where ? ` -> target ${where}` : ""} -> ${r.calls.map(describeCall).join(" + ") || "(no edit)"} -> ${r.ok ? r.result : `failed: ${r.result}`}${missing}`;
  }).join("\n");
}

/** What a follow-up's answer depends on: the turns' words, targets and tools. Not coordinates or notes (they vary). */
export function recentKey(recent: Turn[]) {
  return recent.slice(-RECENT_MAX).map((r) => ({ t: r.text.trim().toLowerCase(), w: r.where, p: r.part, g: r.graphic?.label, c: r.calls.map(describeCall), m: r.missing, ok: r.ok, l: r.look ? [r.look.screen, r.look.view, r.look.pointing?.part, r.look.pointing?.side] : undefined }));
}

export const FOLLOWUP_RULES = `Recent edits (oldest first) are listed under "recent". The new text may continue them:
resolve it against the LAST edit unless it names something else.
- Default target = the last touched graphic, region or part. Use part "all" ONLY when the user says all over, whole,
  entire, everywhere or names the whole garment.
- "add X" / "with X" with no place = add X to the last graphic or part. If an edit lists "NOT delivered yet: X", a
  follow-up naming X completes that edit: redraw that graphic with every element (place_graphic on the same pieceId,
  prompt naming all elements, e.g. "skull with flames"), never a print on the whole garment.
- "there too", "also the back", "now on the hem too" = the same edit again on the new place; the old one stays.
- "no, only on the sleeve", "instead on the collar" = undo, then the same edit on that place only.
- "undo that and ..." = undo, then the rest.
- "bigger", "smaller", "more", "less", "again" = the last edit, stronger or weaker.`;

// ---------- deterministic follow-ups (no model) ----------
const lastEdit = (recent: Turn[]) => [...recent].reverse().find((r) => r.ok && r.calls.some((c) => c.name !== "say" && c.name !== "undo" && c.name !== "navigate"));

const TO_ANIMAL = /\b(actual|real|the animals?|whole animals?|the (little|cartoon) \w+|echte\w*|die tiere|reales|los animales)\b/i;
const TO_SKIN = /\b(just|only|nur|solo)\b[^.]*\b(stripes?|spots?|pattern|skin|print|markings|streifen|muster|rayas|manchas)\b|\b(not|no|without|keine?|sin)\s+(the\s+)?(actual\s+)?(animals?|tiere|animales)\b/i;
/** A switch between an animal's markings and the animal itself, for the last animal print in the recent turns. */
function skinSwitch(text: string, recent: Turn[]): Call[] | null {
  const said = skinChoice(text);
  const to = TO_SKIN.test(text) ? "skin" : TO_ANIMAL.test(text) || (said?.mode === "animal" && /^\s*(no|nope|nein|not|i mean|i meant|actually|nah)\b/i.test(text)) ? "animal" : null;
  if (!to) return null;
  for (const r of [...recent].reverse()) {
    if (!r.ok) continue;
    const print = [...r.calls].reverse().find((c) => c.name === "set_print" && c.args.type === "motif" && c.args.motif && skinChoice(c.args.motif)) as Extract<Call, { name: "set_print" }> | undefined;
    if (!print) continue;
    const motif = switchSkin(print.args.motif!, to);
    if (!motif || motif === print.args.motif) return null;
    return [{ name: "set_print", args: { ...print.args, motif } }];
  }
  return null;
}

/** The piece a placement word means, from this garment's piece ids ("back" -> "back" or "bodice_back"). */
function pieceForPlace(text: string, pieceIds: string[], from?: string): string | null {
  const find = (re: RegExp) => pieceIds.find((id) => re.test(id)) ?? null;
  const p = placementOf(text) ?? (/\bback\b|rücken|espalda/i.test(text) ? "back" : /\bsleeve|ärmel|manga/i.test(text) ? (/\bright|rechte|derech/i.test(text) ? "right sleeve" : "left sleeve")
    : /\b(chest|front|brust|vorne|pecho|delante)\b/i.test(text) ? "chest" : /\bhood|kapuze|capucha/i.test(text) ? "hood" as const : null);
  switch (p) {
    case "back": return find(/^back$/) ?? find(/^bodice_back$/) ?? find(/back/);
    case "left sleeve": return find(/^sleeve_left$/) ?? find(/sleeve/);
    case "right sleeve": return find(/^sleeve_right$/) ?? find(/sleeve/);
    case "pocket": return find(/^pocket/);
    case "left chest": return find(/^front_left$/) ?? find(/^bodice_front_left$/) ?? find(/^front$/);
    case "right chest": return find(/^front_right$/) ?? find(/^bodice_front_right$/) ?? find(/^front$/);
    case "chest": return from && /front/.test(from) ? from : find(/^front$/) ?? find(/^front_left$/) ?? find(/^bodice_front_left$/);
    case "hood": return find(/^hood/);
    default: return null;
  }
}

const opCall = (op: GraphicOp, target: string): Call => {
  switch (op.op) {
    case "resize": return { name: "resize_graphic", args: { target, factor: op.factor, widthCm: op.widthCm } };
    case "move": return { name: "move_graphic", args: { target, dx: op.dx, dy: op.dy, to: op.to, centre: op.centre } };
    case "rotate": return { name: "rotate_graphic", args: { target, deg: op.deg, absolute: op.absolute } };
    case "remove": return { name: "remove_graphic", args: { target } };
  }
};

/** The last graphic redrawn with one more element, at the same spot: remove it, place the whole motif there. */
function completeGraphic(g: NonNullable<Turn["graphic"]>, pieceId: string, motif: string): Call[] {
  const have = canonicalMotif(g.prompt);
  const add = motif.replace(/^(the|some|a|an)\s+/i, "").trim();
  // already in the motif (F13 drew it too faintly): ask for it big and clear
  const prompt = new RegExp(`\\b${add.replace(/s$/, "")}`, "i").test(have) ? have.replace(new RegExp(`\\b(${add.replace(/s$/, "")}\\w*)`, "i"), "big $1") : `${have} with ${add}`;
  return [
    { name: "remove_graphic", args: { target: g.label } },
    { name: "place_graphic", args: { prompt, pieceId, ...(g.x != null && g.y != null ? { x: g.x, y: g.y } : {}), ...(g.widthCm ? { widthCm: g.widthCm } : {}) } },
  ];
}

/** Same edit, on another part or piece. */
function sameEditOn(call: Call, part: PartName | null, pieceId: string | null): Call | null {
  if ((call.name === "set_print" || call.name === "recolor") && part) return { ...call, args: { ...call.args, part } } as Call;
  if (call.name === "place_graphic" && pieceId) {
    const { prompt, widthCm } = call.args;
    return { name: "place_graphic", args: { prompt, pieceId, ...(widthCm ? { widthCm } : {}) } };
  }
  return null;
}

/**
 * The plan a clear follow-up means, from the recent turns, or null (then the router model decides, with the turns in
 * its prompt). `state`: the garment's parts and pieces, so a new place maps onto this garment.
 */
export function followUpPlan(text: string, recent: Turn[] | undefined, state: { parts?: string[]; pieceIds?: string[] } = {}): Call[] | null {
  if (!recent?.length) return null;
  const last = lastEdit(recent);
  if (!last) return null;
  const t = text.trim();
  const g = last.graphic;
  const pieceIds = state.pieceIds ?? [];

  // "no, I mean actual zebras" / "no, just the stripes": the animal print on the garment switches reading
  const sw = skinSwitch(t, recent);
  if (sw) return sw;

  // "add flames" right after "a skull with flames here" (or a skull that came back without its flames)
  const motif = bareMotif(t);
  if (motif && g && last.pieceId) return completeGraphic(g, last.pieceId, motif);
  if (motif && last.part && last.part !== "all") {
    const print = last.calls.find((c) => c.name === "set_print");
    if (print) return [{ name: "set_print", args: { part: last.part, type: "motif", motif } }];
  }

  // "make it bigger", "move it up 2 cm", "rotate it", "remove it": the last graphic
  if (g) {
    const cmd = graphicCommand(t, [g.label], true);
    if (cmd && !ALSO.test(t)) return cmd.ops.map((o) => opCall(o, cmd.target ?? g.label));
  }

  const edit = last.calls.find((c) => ["set_print", "recolor", "place_graphic"].includes(c.name));
  if (!edit) return null;
  const part = partIn(t);
  const knownPart = part && (!state.parts?.length || state.parts.includes(part)) ? part : null;
  const piece = edit.name === "place_graphic" ? pieceForPlace(t, pieceIds, last.pieceId) : null;
  // "no, only on the sleeve" / "on the collar instead"
  if (ONLY.test(t) && (knownPart || piece)) {
    const again = sameEditOn(edit, knownPart, piece);
    if (again) return [{ name: "undo", args: { steps: 1 } }, again];
  }
  // "now on the hem too", "also the back", "there too"
  if (ALSO.test(t) && t.split(/\s+/).length <= 8) {
    if (!knownPart && !piece && edit.name === "place_graphic" && /\b(there|here|da|dort|ahí|allí)\b/i.test(t)) return null;   // a new box: the region tool
    const again = sameEditOn(edit, knownPart, piece);
    if (again) return [again];
  }
  return null;
}

/**
 * A guard on any plan: a bare motif ("add flames") with no place, right after a localized edit, never becomes a print
 * on the whole garment. It goes to the last graphic or part instead.
 */
export function keepLocal(text: string, calls: Call[], recent: Turn[] | undefined): Call[] {
  if (!recent?.length || WHOLE.test(text) || PLACEWORD.test(text)) return calls;
  const last = lastEdit(recent);
  if (!last) return calls;
  const localized = last.graphic || (last.part && last.part !== "all");
  if (!localized) return calls;
  const i = calls.findIndex((c) => c.name === "set_print" && c.args.part === "all" && c.args.type === "motif");
  if (i < 0) return calls;
  const c = calls[i] as Extract<Call, { name: "set_print" }>;
  const motif = c.args.motif ?? bareMotif(text) ?? text;
  const instead: Call[] = last.graphic && last.pieceId ? completeGraphic(last.graphic, last.pieceId, motif)
    : [{ name: "set_print", args: { ...c.args, part: last.part as PartName } }];
  return [...calls.slice(0, i), ...instead, ...calls.slice(i + 1)];
}

/** Elements the user asked for that the placed motif does not name ("skull with flames" placed as "skull" -> ["flames"]). */
export function missingElements(userText: string, prompt: string): string[] {
  const have = canonicalMotif(prompt).toLowerCase();
  return motifElements(userText).filter((e) => !have.includes(e.replace(/s$/, "")));
}

const NOT_EDITS = new Set(["say", "reply", "navigate", "describe_screen", "select_part", "select_piece", "sketch_view", "shading", "avatar", "pose", "compare_size", "compare_versions"]);

/**
 * One turn from a finished plan: the user's words, the calls that ran and where they acted. Shared by the browser
 * memory (src/voice/memory.ts adds spots and the steps' notes) and the check. null for UI-only plans.
 * `where`: a drawn box's words ("chest"); `lastGraphic`: what resize / move / rotate acted on.
 */
export function turnFromCalls(text: string, calls: Call[], o: { where?: string; ok?: boolean; pieceName?: (id: string) => string; lastGraphic?: Turn["graphic"] & { pieceId: string } } = {}): Turn | null {
  const edits = calls.filter((c) => !NOT_EDITS.has(c.name));
  if (!edits.length) return null;
  const turn: Turn = { text, calls: edits, ok: o.ok ?? true, result: "" };
  if (o.where) turn.where = o.where;
  const name = o.pieceName ?? ((id: string) => id.replace(/_/g, " "));
  const notes: string[] = [];
  for (const c of edits) {
    switch (c.name) {
      case "place_graphic": {
        const label = canonicalMotif(c.args.prompt).replace(/"/g, "");
        turn.pieceId = c.args.pieceId;
        // a place said in words (src/region/spot.ts: "bottom left corner of the dress") has no pieceId
        turn.where ??= c.args.pieceId ? name(c.args.pieceId) : c.args.where ?? "the garment";
        turn.graphic = { label, prompt: c.args.prompt, x: c.args.x, y: c.args.y, widthCm: c.args.widthCm };
        const missing = missingElements(text, c.args.prompt);
        turn.missing = missing.length ? missing : undefined;
        notes.push(`added ${label} on the ${turn.where}`);
        break;
      }
      case "resize_graphic": case "move_graphic": case "rotate_graphic": {
        const g = o.lastGraphic;
        if (g) { turn.pieceId = g.pieceId; turn.where ??= name(g.pieceId); turn.graphic = { label: g.label, prompt: g.prompt, x: g.x, y: g.y, widthCm: g.widthCm }; }
        notes.push(`${({ resize_graphic: "resized", move_graphic: "moved", rotate_graphic: "rotated" } as Record<string, string>)[c.name]} ${c.args.target ?? g?.label ?? "graphic"}`);
        break;
      }
      case "remove_graphic": break;   // the remove of a remove + place (a completed graphic) reads as the place
      case "set_print": case "recolor": {
        turn.part = c.args.part as PartName | "all";
        turn.where ??= c.args.part === "all" ? "whole garment" : c.args.part;
        notes.push(c.name === "set_print" ? `${c.args.type === "motif" ? c.args.motif : c.args.type} print on ${turn.where}` : `${c.args.colorName || c.args.color} on ${turn.where}`);
        break;
      }
      default: notes.push(c.name);
    }
  }
  if (!turn.missing) delete turn.missing;
  turn.result = (notes.join("; ") || "removed graphic").slice(0, 200);
  return turn;
}

// ---------- where the user is looking (src/agent/look.ts fills state.look) ----------
/** What the user looks at or points to, coarse: the screen, the side of the garment in view, the part pointed at. */
export interface Look {
  screen?: "start" | "sketch" | "pattern" | "studio";
  /** The side in view: the 3D camera (from its azimuth, the wearer's left/right) or the sketch's front/back. */
  view?: "front" | "back" | "left" | "right" | "front-left" | "front-right" | "back-left" | "back-right";
  /** Under the cursor (or hovered a moment ago), else last clicked: a part, its side, and on the 3D/pattern the piece. */
  pointing?: { part?: PartName; side?: "left" | "right"; pieceId?: string; how: "hover" | "click" };
  /** 3D: the parts that face the camera. */
  facing?: PartName[];
  /** Sketch: the box drawn and waiting ("chest"). */
  region?: string;
  /** Pattern: the selected piece. */
  piece?: string;
}

const DEICTIC = /\b(here|this|these|that one|there|this (part|piece|area|side|spot)|right here|hier|das hier|dies(e[nrs]?)?|da|aquí|aqui|esto|esta|este|ahí|ahi)\b/i;
const PLACING = /\b(add|put|place|stick|embroider|print|give|draw|make|paint|colou?r|turn|füg|setz|mach|pon|añad|haz|pinta)\w*\b/i;
/** A sentence whose target is "what I'm looking at": deictic, or a placing edit that names no place. */
export function aimsAtLook(text: string): boolean {
  const t = text.trim();
  if (DEICTIC.test(t)) return true;
  if (PLACEWORD.test(t) || WHOLE.test(t)) return false;
  return PLACING.test(t) && /\b(logo|graphic|motif|patch|badge|emblem|embroidery|text|word|letters?|bee|star|heart|flower|skull|flame|sun|moon|anchor|smiley)\b/i.test(t);
}

/** The look worth sending: only what would change a target (the sketch's front, nothing pointed, is the default). */
export function coarseLook(look: Look | undefined): Look | null {
  if (!look) return null;
  const out: Look = {};
  if (look.pointing && (look.pointing.part || look.pointing.pieceId)) out.pointing = look.pointing;
  if (look.region) out.region = look.region;
  if (look.view && look.view !== "front") out.view = look.view;
  if (look.screen === "pattern" && look.piece) out.piece = look.piece;
  if (!Object.keys(out).length) return null;
  return { screen: look.screen, ...out };
}

export const LOOK_RULES = `"look" says where the user is looking: the screen, the side of the garment in view (3D camera or
sketch view), the part or piece under the cursor or last clicked, the parts facing the camera, a drawn box.
With no explicit placement, "here", "this", "there" and bare edits ("add a logo", "make this red") target what the user
points at; failing that, the side in view (looking at the back + "add a logo" -> a back piece). The pointed part beats
the default. An explicit placement in the text always wins.`;

const SIDE_VIEW: Record<string, "left" | "right" | undefined> = { left: "left", right: "right", "front-left": "left", "front-right": "right", "back-left": "left", "back-right": "right" };

/** The piece the look points at, on this garment: the pointed piece, the pointed part's piece on its side, else the side in view. */
export function lookPiece(look: Look, pieceIds: string[]): string | null {
  const find = (re: RegExp) => pieceIds.find((id) => re.test(id)) ?? null;
  const p = look.pointing;
  if (p?.pieceId && pieceIds.includes(p.pieceId)) return p.pieceId;
  if (look.screen === "pattern" && look.piece && pieceIds.includes(look.piece)) return look.piece;
  const back = /^back/.test(look.view ?? "");
  if (p?.part) {
    const side = p.side ?? SIDE_VIEW[look.view ?? ""];
    const base = p.part === "body" ? (back ? "back" : "front") : p.part === "bodice" ? (back ? "bodice_back" : "bodice_front") : p.part;
    return (side && find(new RegExp(`^${base}_${side}$`))) || find(new RegExp(`^${base}$`)) || find(new RegExp(`^${base}`));
  }
  if (back) return find(/^back$/) ?? find(/^bodice_back$/) ?? find(/back/);
  const side = SIDE_VIEW[look.view ?? ""];
  if (look.view === "left" || look.view === "right") return find(new RegExp(`^sleeve_${side}$`));
  return null;
}

/** The part the look points at, or null. */
export function lookPart(look: Look, parts: string[] = []): PartName | null {
  const p = look.pointing?.part;
  if (p && (!parts.length || parts.includes(p))) return p;
  return null;
}

/**
 * Aim a plan at what the user looks at, when the sentence names no place ("put a big logo" while the 3D shows the
 * back -> the back; "make this red" over the left sleeve -> the sleeve). An explicit place in the text always wins.
 */
export function aimAtLook(text: string, calls: Call[], look: Look | undefined, state: { parts?: string[]; pieceIds?: string[] } = {}): Call[] {
  const l = coarseLook(look);
  if (!l || !aimsAtLook(text) || PLACEWORD.test(text.replace(DEICTIC, " ")) || WHOLE.test(text)) return calls;
  const piece = lookPiece(l, state.pieceIds ?? []);
  const part = lookPart(l, state.parts ?? []);
  const deictic = DEICTIC.test(text);
  return calls.map((c): Call => {
    if (c.name === "place_graphic" && piece && c.args.x == null && !(c.args as { where?: string }).where) return { ...c, args: { ...c.args, pieceId: piece } };
    if ((c.name === "recolor" || c.name === "set_print") && part && deictic) return { ...c, args: { ...c.args, part } } as Call;
    return c;
  });
}

/** The side of the body the camera sees, from its azimuth relative to the body's turn (0 = front, + = wearer's left). */
export function viewOfAzimuth(deg: number): NonNullable<Look["view"]> {
  const a = ((deg % 360) + 540) % 360 - 180;
  const abs = Math.abs(a), side = a > 0 ? "left" : "right";
  if (abs <= 22.5) return "front";
  if (abs >= 157.5) return "back";
  if (abs < 67.5) return `front-${side}` as NonNullable<Look["view"]>;
  if (abs > 112.5) return `back-${side}` as NonNullable<Look["view"]>;
  return side;
}



// ---------- a change to the print that is on ("make the print thicker"): the tile, never a redraw ----------
const TWEAKS: [RegExp, NonNullable<Extract<Call, { name: "set_print" }>["args"]["look"]>][] = [
  [/\b(thicker|bolder|heavier|stronger|fatter|dicker|kräftiger|más grueso|más gruesas?)\b/i, { weight: 1.4, words: "bolder markings with thicker strokes" }],
  [/\b(bigger|larger|enlarge|größer|grösser|más grandes?)\b/i, { scale: 1.5, words: "bigger markings, fewer of them" }],
  [/\b(smaller|tinier|kleiner|más pequeñ[oa]s?)\b/i, { scale: 0.67, words: "smaller markings, more of them" }],
  [/\b(thinner|finer|lighter strokes|more delicate|feiner|dünner|más fin[oa]s?)\b/i, { weight: 0.7, words: "finer markings with thinner strokes" }],
  [/\b(denser|busier|closer together|more of them|tighter|dichter|más dens[oa])\b/i, { spacing: 0.75, words: "denser, more markings packed closer together" }],
  [/\b(sparser|fewer|more spaced( out)?|more space|less busy|spread out|lockerer|weniger|más espaciad[oa])\b/i, { spacing: 1.35, words: "sparser markings with more space between them" }],
  [/\b(brighter|lighter|more vivid|heller|leuchtender|más clar[oa]|más brillante)\b/i, { tone: "brighter", words: "brighter, more saturated colours" }],
  [/\b(darker|deeper|dunkler|más oscur[oa])\b/i, { tone: "darker", words: "darker, deeper colours" }],
  [/\b(more contrast|higher contrast|contrastier|mehr kontrast|más contraste)\b/i, { tone: "contrast", words: "stronger contrast between the markings and the ground" }],
];
const PRINT_NOUN = /\b(print|pattern|prints|stripes|spots|rosettes|markings|motif|motifs|tile|muster|druck|estampado|rayas|manchas)\b/i;
const OTHER_TARGET = /\b(logo|graphic|badge|patch|text|lettering|sleeves?|collar|cuffs?|pocket|hem|length|skirt|dress|shirt|hood|fit|size)\b/i;

/** The look a sentence asks of the print ("thicker and bigger" -> weight 1.4, scale 1.5, both sets of words), or null. */
export function printTweak(text: string): NonNullable<Extract<Call, { name: "set_print" }>["args"]["look"]> | null {
  const hits = TWEAKS.filter(([re]) => re.test(text)).map(([, l]) => l);
  if (!hits.length) return null;
  const out: NonNullable<Extract<Call, { name: "set_print" }>["args"]["look"]> = {};
  for (const l of hits) {
    if (l.scale) out.scale = (out.scale ?? 1) * l.scale;
    if (l.weight) out.weight = (out.weight ?? 1) * l.weight;
    if (l.spacing) out.spacing = (out.spacing ?? 1) * l.spacing;
    if (l.tone) out.tone = l.tone;
  }
  out.words = hits.map((l) => l.words).join(", ");
  return out;
}

/**
 * "make the print thicker", "bigger markings", "the leopard denser", "darker": a change to the F13 print on the garment,
 * planned without a model. It names the print ("print", "pattern", "spots", its motif) or is a bare tweak right after a
 * print edit. Never a redraw of the garment. `state.printMotifs`: what is on each part.
 */
export function printTweakPlan(text: string, state: { printMotifs?: Record<string, string>; parts?: string[] }, recent?: Turn[]): Call[] | null {
  const look = printTweak(text);
  if (!look) return null;
  const on = Object.entries(state.printMotifs ?? {});
  const lastPrint = [...(recent ?? [])].reverse().flatMap((r) => r.calls).find((c) => c.name === "set_print" && c.args.type === "motif" && c.args.motif) as Extract<Call, { name: "set_print" }> | undefined;
  if (!on.length && !lastPrint) return null;
  const t = text.trim();
  const motifs = [...new Set(on.map(([, m]) => m.toLowerCase()))];
  const names = PRINT_NOUN.test(t) || motifs.some((m) => m.split(/\s+/).some((w) => w.length > 3 && new RegExp(`\\b${w}`, "i").test(t)));
  const bareAfterPrint = !names && t.split(/\s+/).length <= 4 && !OTHER_TARGET.test(t) && lastPrint != null && recent?.at(-1)?.calls.some((c) => c.name === "set_print");
  if (!names && !bareAfterPrint) return null;
  if (OTHER_TARGET.test(t.replace(PRINT_NOUN, " ")) && !PRINT_NOUN.test(t)) return null;
  // the print the words mean: one named by its motif, else the one on most parts, else the last one set
  const named = on.find(([, m]) => m.split(/\s+/).some((w) => w.length > 3 && new RegExp(`\\b${w}`, "i").test(t)));
  const motif = named?.[1] ?? (motifs.length ? on.map(([, m]) => m).sort((a, b) => on.filter(([, x]) => x === b).length - on.filter(([, x]) => x === a).length)[0] : lastPrint!.args.motif!);
  const partsWith = on.filter(([, m]) => m === motif).map(([p]) => p);
  const part = partsWith.length === 0 ? (lastPrint?.args.part ?? "all") : partsWith.length > 1 || (state.parts && partsWith.length >= state.parts.filter((p) => p !== "strap").length) ? "all" : partsWith[0];
  return [{ name: "set_print", args: { part: part as PartName | "all", type: "motif", motif, look } }];
}
