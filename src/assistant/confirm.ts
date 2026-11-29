// What the assistant says after a command: built deterministically from the calls that ran (no AI call, so the same
// edit always gives the same words and hits the speech cache). Short, in the user's language (en, de, es):
//   recolor sleeve red + set_size L   ->  "Sleeves red. Size L."  /  "Ärmel rot. Größe L."  /  "Mangas rojas. Talla L."
// Honest about what didn't happen: errors and commands whose owner hasn't landed ("not wired") are said as such.
import type { Spec } from "../contract";
import { colorName, nearestColor, PALETTE, type Gender } from "../spec/colors";
import { describeSpec } from "../spec/describe";
import { canonicalMotif } from "../voice/tools";
import type { Lang } from "./lang";

/** A command as it ran: the router's Call, or one parsed back from its toast label. */
export interface Act { name: string; args: Record<string, unknown> }

type Tri = [string, string, string];
const L = (lang: Lang, t: Tri) => t[lang === "de" ? 1 : lang === "es" ? 2 : 0];
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Text spliced into the middle of a sentence: "On the collar: …" -> "on the collar: …". Keeps acronyms and
 *  letter-words ("V-neck", "OK", "A-line") and lowercases only a capital followed by a lowercase letter. */
export const midSentence = (s: string) => (/^\p{Lu}\p{Ll}/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

// Parts as spoken: [en, de, es], es gender, es plural.
const PARTS: Record<string, { w: Tri; g: Gender; pl?: boolean; deG?: Gender; dePl?: boolean }> = {
  body: { w: ["body", "Körper", "cuerpo"], g: "m", deG: "m" },
  collar: { w: ["collar", "Kragen", "cuello"], g: "m", deG: "m" },
  sleeve: { w: ["sleeves", "Ärmel", "mangas"], g: "f", pl: true, deG: "m", dePl: true },
  cuff: { w: ["cuffs", "Manschetten", "puños"], g: "m", pl: true, deG: "f", dePl: true },
  pocket: { w: ["pocket", "Tasche", "bolsillo"], g: "m", deG: "f" },
  placket: { w: ["placket", "Knopfleiste", "tapeta"], g: "f", deG: "f" },
  bodice: { w: ["bodice", "Oberteil", "cuerpo"], g: "m", deG: "n" },
  skirt: { w: ["skirt", "Rock", "falda"], g: "f", deG: "m" },
  waistband: { w: ["waistband", "Bund", "cinturilla"], g: "f", deG: "m" },
  leg: { w: ["legs", "Beine", "perneras"], g: "f", pl: true, deG: "n", dePl: true },
  hood: { w: ["hood", "Kapuze", "capucha"], g: "f", deG: "f" },
  lapel: { w: ["lapels", "Revers", "solapas"], g: "f", pl: true, deG: "n", dePl: true },
  strap: { w: ["straps", "Träger", "tirantes"], g: "m", pl: true, deG: "m", dePl: true },
  belt: { w: ["belt", "Gürtel", "cinturón"], g: "m", deG: "m" },
  yoke: { w: ["yoke", "Passe", "canesú"], g: "m", deG: "f" },
  hem: { w: ["hem", "Saum", "bajo"], g: "m", deG: "m" },
  lining: { w: ["lining", "Futter", "forro"], g: "m", deG: "n" },
};
const MEASURE: Record<string, Tri> = {
  chest: ["Chest", "Brustumfang", "Pecho"], neck: ["Neck", "Halsweite", "Cuello"],
  backLength: ["Back length", "Rückenlänge", "Largo de espalda"], shoulder: ["Shoulder", "Schulter", "Hombro"],
  sleeve: ["Sleeve length", "Ärmellänge", "Largo de manga"], wrist: ["Wrist", "Handgelenk", "Muñeca"],
};
const PRINT: Record<string, Tri> = { stripes: ["stripes", "Streifen", "rayas"], check: ["check", "Karo", "cuadros"], dots: ["dots", "Punkte", "lunares"] };
const PIECE: Record<string, Tri> = {
  pocket: ["pocket", "Tasche", "bolsillo"], flap: ["flap", "Patte", "cartera"], loop: ["loop", "Schlaufe", "presilla"],
  patch: ["patch", "Aufnäher", "parche"], front_left: ["front", "Vorderteil", "delantero"], back: ["back", "Rücken", "espalda"],
  sleeve_left: ["sleeve", "Ärmel", "manga"],
};
// place_graphic: where the graphic went (by piece id: front pieces = the chest), and the motif in each language.
type Spot = "chest" | "back" | "sleeve" | "pocket" | "piece";
const graphicSpot = (id: string): Spot =>
  /pocket/.test(id) ? "pocket" : /sleeve|cuff/.test(id) ? "sleeve" : /back|yoke/.test(id) ? "back" : /front|bodice/.test(id) ? "chest" : "piece";
const GRAPHIC_WHERE: Record<Spot, Tri> = {
  chest: ["on the chest", "auf der Brust", "en el pecho"],
  back: ["on the back", "auf dem Rücken", "en la espalda"],
  sleeve: ["on the sleeve", "auf dem Ärmel", "en la manga"],
  pocket: ["on the pocket", "auf der Tasche", "en el bolsillo"],
  piece: ["placed", "platziert", "colocado"],
};
const MOTIF: Record<string, Tri> = {
  bee: ["bee", "Biene", "abeja"], heart: ["heart", "Herz", "corazón"], star: ["star", "Stern", "estrella"],
  flower: ["flower", "Blume", "flor"], anchor: ["anchor", "Anker", "ancla"], logo: ["logo", "Logo", "logo"],
  smiley: ["smiley", "Smiley", "carita sonriente"], "lightning bolt": ["lightning bolt", "Blitz", "rayo"],
  skull: ["skull", "Totenkopf", "calavera"], sun: ["sun", "Sonne", "sol"], moon: ["moon", "Mond", "luna"], leaf: ["leaf", "Blatt", "hoja"],
};

const pieceWord = (id: string, lang: Lang) => {
  // B's ids vary by garment ("front_left", "bodice_front_left", "sleeve_right"): say where, not the id.
  const where = /front/.test(id) ? "front_left" : /back/.test(id) ? "back" : /sleeve/.test(id) ? "sleeve_left" : /pocket/.test(id) ? "pocket" : id;
  const known = PIECE[where] ?? PIECE[id.replace(/_(left|right)$/, "")];
  return known ? L(lang, known) : id.replace(/_/g, " ");
};

function hexOf(args: Record<string, unknown>): string | null {
  if (typeof args.color === "string" && /^#[0-9a-f]{6}$/i.test(args.color)) return args.color;
  const n = typeof args.colorName === "string" ? args.colorName.toLowerCase().trim() : "";
  return PALETTE.find((p) => p.en === n)?.hex ?? null;
}

function colourWord(args: Record<string, unknown>, lang: Lang, g: Gender, plural: boolean): string {
  const hex = hexOf(args);
  if (lang === "en") {
    const named = typeof args.colorName === "string" && args.colorName.trim() && !args.colorName.startsWith("#") ? args.colorName.trim() : null;
    return named ?? (hex ? nearestColor(hex).en : "the new colour");
  }
  if (!hex) return typeof args.colorName === "string" ? args.colorName : "";
  // Predicative German colours are undeclined ("Ärmel rot"), so take the stem, not the adjective.
  if (lang === "de") return nearestColor(hex).de;
  return colorName(hex, "es", g, plural);
}

/** One short sentence (with its full stop) for one command. */
export function phrase(a: Act, lang: Lang): string {
  const args = a.args ?? {};
  switch (a.name) {
    case "recolor": {
      const part = String(args.part ?? "all");
      if (part === "all") {
        const c = colourWord(args, lang, "m", false);
        return L(lang, [`All ${c}.`, `Alles ${c}.`, `Todo ${c}.`]);
      }
      const p = PARTS[part] ?? { w: [part, part, part] as Tri, g: "m" as Gender };
      const c = colourWord(args, lang, p.g, !!p.pl);
      return `${cap(L(lang, p.w))} ${c}.`;
    }
    case "set_print": {
      const part = String(args.part ?? "all");
      const type = String(args.type ?? "none");
      const pr = L(lang, PRINT[type] ?? [type, type, type]);
      if (part === "all") {
        return type === "none"
          ? L(lang, ["No print.", "Kein Muster mehr.", "Sin estampado."])
          : L(lang, [`${cap(pr)} all over.`, `Alles mit ${pr}.`, `Todo con ${pr}.`]);
      }
      const where = L(lang, (PARTS[part]?.w ?? [part, part, part]) as Tri);
      if (type === "none") return L(lang, [`No print on the ${where}.`, `Kein Muster mehr: ${where}.`, `Sin estampado: ${where}.`]);
      return L(lang, [`${cap(pr)} on the ${where}.`, `${cap(where)} mit ${pr}.`, `${cap(where)} con ${pr}.`]);
    }
    case "set_size": return L(lang, [`Size ${args.size}.`, `Größe ${args.size}.`, `Talla ${args.size}.`]);
    case "set_measurement": {
      const m = L(lang, MEASURE[String(args.name)] ?? [String(args.name), String(args.name), String(args.name)]);
      const cm = Number(args.cm);
      const v = Number.isInteger(cm) ? String(cm) : lang === "en" ? cm.toFixed(1) : cm.toFixed(1).replace(".", ",");
      return L(lang, [`${m} ${v} centimetres.`, `${m} ${v} Zentimeter.`, `${m}, ${v} centímetros.`]);
    }
    case "change_design": {
      const change = typeof args.change === "string" ? args.change.trim().replace(/[.!]+$/, "") : "";
      return L(lang, [change ? `Redrawn with ${midSentence(change)}.` : "Redrawn.", "Neu gezeichnet.", "Redibujado."]);
    }
    case "place_graphic": {
      // A placed graphic shows on the sketch (src/sketch/graphics.ts), on the pattern piece and in 3D, for every
      // garment (all 11 have patterns and 3D). Say where it went and where it shows.
      const en = canonicalMotif(String(args.prompt ?? ""));
      const m = MOTIF[en];
      const motif = m ? L(lang, m) : lang === "en" ? en : L(lang, ["", "Motiv", "Motivo"]);
      const where = L(lang, GRAPHIC_WHERE[graphicSpot(String(args.pieceId ?? ""))]);
      return L(lang, [`${cap(motif)} ${where}: sketch, pattern and 3D.`, `${cap(motif)} ${where}: Skizze, Schnitt und 3D.`, `${cap(motif)} ${where}: boceto, patrón y 3D.`]);
    }
    case "undo": {
      const n = Number(args.steps ?? 1);
      return n > 1
        ? L(lang, [`Undid ${n} steps.`, `${n} Schritte rückgängig gemacht.`, `Deshechos ${n} pasos.`])
        : L(lang, ["Undone.", "Rückgängig gemacht.", "Deshecho."]);
    }
    case "add_piece": return L(lang, [`${cap(pieceWord(String(args.type), "en"))} added.`, `${pieceWord(String(args.type), "de")} hinzugefügt.`, `${cap(pieceWord(String(args.type), "es"))} añadido.`]);
    case "remove_piece": return L(lang, [`${cap(pieceWord(String(args.id), "en"))} removed.`, `${pieceWord(String(args.id), "de")} entfernt.`, `${cap(pieceWord(String(args.id), "es"))} quitado.`]);
    case "factory_pack": return L(lang, ["Factory pack is ready.", "Das Fabrikpaket ist fertig.", "El paquete de fábrica está listo."]);
    case "render": return L(lang, ["Here's the render.", "Hier ist das Rendering.", "Aquí está el renderizado."]);
    default: return "";
  }
}

// Who owns a command that is still a stub, as the router reports it ("set_size (B)").
const OWNER_WHAT: Record<string, Tri> = {
  set_size: ["The size change", "Die Größenänderung", "El cambio de talla"],
  set_measurement: ["The measurement change", "Die Maßänderung", "El cambio de medida"],
  add_piece: ["Adding pieces", "Teile hinzufügen", "Añadir piezas"],
  remove_piece: ["Removing pieces", "Teile entfernen", "Quitar piezas"],
  render: ["The 3D render", "Das 3D-Rendering", "El renderizado 3D"],
  factory_pack: ["The factory pack", "Das Fabrikpaket", "El paquete de fábrica"],
};
const OWNER_NEEDS: Record<string, Tri> = {
  B: ["Person B's pattern", "das Schnittmuster von Person B", "el patrón de la persona B"],
  C: ["Person C's 3D view", "die 3D-Ansicht von Person C", "la vista 3D de la persona C"],
};

/** "set_size (B)" -> "The size change needs Person B's pattern, it's not ready yet." */
export function notWiredPhrase(item: string, lang: Lang): string {
  const m = /^(\w+)\s*\(([^)]+)\)$/.exec(item.trim());
  const name = m?.[1] ?? item, owner = m?.[2] ?? "";
  const what = L(lang, OWNER_WHAT[name] ?? [name, name, name]);
  const needs = OWNER_NEEDS[owner];
  if (needs) return L(lang, [`${what} needs ${needs[0]}, it's not ready yet.`, `${what} braucht ${needs[1]}, das ist noch nicht fertig.`, `${what} necesita ${needs[2]}, todavía no está listo.`]);
  return L(lang, [`${what} isn't ready yet.`, `${what} ist noch nicht fertig.`, `${what} todavía no está listo.`]);
}

/** First sentence of an error, without technical tails. */
export function errorPhrase(error: string, lang: Lang): string {
  const first = error.replace(/\s*\(.*?\)\s*/g, " ").split(/(?<=[.!?])\s/)[0].trim().replace(/`/g, "");
  const lead = L(lang, ["That didn't work.", "Das hat nicht geklappt.", "Eso no funcionó."]);
  return first ? `${lead} ${first.endsWith(".") || first.endsWith("!") || first.endsWith("?") ? first : first + "."}` : lead;
}

/** The whole confirmation for one command sentence. */
export function confirmation(
  o: { acts: Act[]; notWired?: string[]; error?: string; nothingToUndo?: boolean }, lang: Lang,
): string {
  const notWired = new Set((o.notWired ?? []).map((x) => x.split(/\s*\(/)[0]));
  const done = o.acts.filter((a) => !notWired.has(a.name) && a.name !== "reply" && a.name !== "new_design");
  const out: string[] = [];
  if (o.nothingToUndo && done.every((a) => a.name === "undo")) {
    out.push(L(lang, ["Nothing to undo yet.", "Es gibt noch nichts rückgängig zu machen.", "Todavía no hay nada que deshacer."]));
  } else if (!o.error) {
    for (const a of done) { const p = phrase(a, lang); if (p) out.push(p); }
  } else {
    // Instant commands may still have applied before a slow one failed; only claim the ones that can't fail on F13.
    for (const a of done) if (["recolor", "set_print", "set_size", "set_measurement", "undo"].includes(a.name)) { const p = phrase(a, lang); if (p) out.push(p); }
    out.push(errorPhrase(o.error, lang));
  }
  for (const n of o.notWired ?? []) out.push(notWiredPhrase(n, lang));
  return out.join(" ");
}

/** Parse a router toast label back into an Act: "recolor · sleeve red" -> { recolor, { part: sleeve, colorName: red } }. */
export function parseLabel(label: string): Act {
  const [name, rest = ""] = label.split(" · ");
  const w = rest.trim();
  switch (name.trim()) {
    case "recolor": { const [part, ...c] = w.split(" "); const colour = c.join(" "); return { name: "recolor", args: { part, ...(colour.startsWith("#") ? { color: colour } : { colorName: colour }) } }; }
    case "set_print": { const [part, type] = w.split(" "); return { name: "set_print", args: { part, type } }; }
    case "set_size": return { name: "set_size", args: { size: w } };
    case "set_measurement": { const m = /^(\w+)\s+([\d.]+)/.exec(w); return { name: "set_measurement", args: { name: m?.[1], cm: Number(m?.[2]) } }; }
    case "change_design": return { name: "change_design", args: { change: w } };
    case "place_graphic": { const [prompt, pieceId] = w.split(" → "); return { name: "place_graphic", args: { prompt, pieceId } }; }
    case "undo": { const m = /(\d+)/.exec(w); return { name: "undo", args: { steps: m ? Number(m[1]) : 1 } }; }
    case "add_piece": return { name: "add_piece", args: { type: w } };
    case "remove_piece": return { name: "remove_piece", args: { id: w } };
    case "factory_pack": return { name: "factory_pack", args: { language: w } };
    default: return { name: name.trim(), args: {} };
  }
}

/** After a new design: "Here it is: emerald silk dress, V-neck, midi." */
export function designReady(spec: Spec, lang: Lang): string {
  const line = describeSpec(spec, lang).split(" · ").join(", ");
  return L(lang, [`Here it is: ${line}.`, `Hier ist der Entwurf: ${line}.`, `Aquí está: ${line}.`]);
}

export const WORKING: Tri = ["One moment, I'm drawing it.", "Einen Moment, ich zeichne es.", "Un momento, lo estoy dibujando."];
export const BUSY: Tri = ["Still working on the last one.", "Ich bin noch mit dem letzten beschäftigt.", "Todavía estoy con lo anterior."];
export const pick = L;

/** Ends hands-free Talk mode (the whole utterance, any of en/de/es). */
export const STOP_TALK = /^\s*(please\s+)?(stop listening|stop talking|that's all|that is all|goodbye|bye|hör auf( zuzuhören)?|hör jetzt auf|stopp|aufhören|tschüss|deja de escuchar|para( ya)?|basta|adiós|adios)[\s.!]*$/i;

/** Commands that apply at once in the browser (no F13 wait): their confirmation can be spoken before they run. */
export const INSTANT = new Set(["recolor", "set_print", "set_size", "set_measurement", "undo", "add_piece", "remove_piece"]);
/** Undo said on its own: no model needed. */
export const UNDO_ONLY = /^\s*(undo( that| it| this)?|go back|back|take that back|revert( that)?|rückgängig( machen)?|mach(e)? das rückgängig|zurück|deshacer|deshaz(lo)?|atrás|annuler)\s*[.!]*\s*$/i;
