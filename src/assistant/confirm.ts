// What the assistant says after a command: built deterministically from the calls that ran (no AI call, so the same
// edit always gives the same words and hits the speech cache). Short, in the user's language (en, de, es, pt):
//   recolor sleeve red + set_size L   ->  "Sleeves red. Size L."  /  "Ärmel rot. Größe L."  /  "Mangas rojas. Talla L."
// Honest about what didn't happen: errors and commands whose owner hasn't landed ("not wired") are said as such.
import type { Spec } from "../contract";
import { colorName, nearestColor, PALETTE, type Gender } from "../spec/colors";
import { describeSpec } from "../spec/describe";
import { canonicalMotif } from "../voice/tools";
import type { Lang } from "./lang";

/** A command as it ran: the router's Call, or one parsed back from its toast label. */
export interface Act { name: string; args: Record<string, unknown> }

/** One phrase in every language the assistant speaks: [en, de, es, pt]. */
type Tri = [string, string, string, string];
const IDX: Record<Lang, number> = { en: 0, de: 1, es: 2, pt: 3 };
const L = (lang: Lang, t: Tri) => t[IDX[lang] ?? 0];
const same = (w: string): Tri => [w, w, w, w];
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Text spliced into the middle of a sentence: "On the collar: …" -> "on the collar: …". Keeps acronyms and
 *  letter-words ("V-neck", "OK", "A-line") and lowercases only a capital followed by a lowercase letter. */
export const midSentence = (s: string) => (/^\p{Lu}\p{Ll}/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

// Parts as spoken: [en, de, es, pt], es gender (g) and plural (pl), pt gender (ptG; plural follows pl).
const PARTS: Record<string, { w: Tri; g: Gender; pl?: boolean; deG?: Gender; dePl?: boolean; ptG?: Gender }> = {
  body: { w: ["body", "Körper", "cuerpo", "corpo"], g: "m", deG: "m", ptG: "m" },
  collar: { w: ["collar", "Kragen", "cuello", "gola"], g: "m", deG: "m", ptG: "f" },
  sleeve: { w: ["sleeves", "Ärmel", "mangas", "mangas"], g: "f", pl: true, deG: "m", dePl: true, ptG: "f" },
  cuff: { w: ["cuffs", "Manschetten", "puños", "punhos"], g: "m", pl: true, deG: "f", dePl: true, ptG: "m" },
  pocket: { w: ["pocket", "Tasche", "bolsillo", "bolso"], g: "m", deG: "f", ptG: "m" },
  placket: { w: ["placket", "Knopfleiste", "tapeta", "carcela"], g: "f", deG: "f", ptG: "f" },
  bodice: { w: ["bodice", "Oberteil", "cuerpo", "corpete"], g: "m", deG: "n", ptG: "m" },
  skirt: { w: ["skirt", "Rock", "falda", "saia"], g: "f", deG: "m", ptG: "f" },
  waistband: { w: ["waistband", "Bund", "cinturilla", "cós"], g: "f", deG: "m", ptG: "m" },
  leg: { w: ["legs", "Beine", "perneras", "pernas"], g: "f", pl: true, deG: "n", dePl: true, ptG: "f" },
  hood: { w: ["hood", "Kapuze", "capucha", "capuz"], g: "f", deG: "f", ptG: "m" },
  lapel: { w: ["lapels", "Revers", "solapas", "lapelas"], g: "f", pl: true, deG: "n", dePl: true, ptG: "f" },
  strap: { w: ["straps", "Träger", "tirantes", "alças"], g: "m", pl: true, deG: "m", dePl: true, ptG: "f" },
  belt: { w: ["belt", "Gürtel", "cinturón", "cinto"], g: "m", deG: "m", ptG: "m" },
  yoke: { w: ["yoke", "Passe", "canesú", "pala"], g: "m", deG: "f", ptG: "f" },
  hem: { w: ["hem", "Saum", "bajo", "barra"], g: "m", deG: "m", ptG: "f" },
  lining: { w: ["lining", "Futter", "forro", "forro"], g: "m", deG: "n", ptG: "m" },
};
const MEASURE: Record<string, Tri> = {
  chest: ["Chest", "Brustumfang", "Pecho", "Peito"],
  waist: ["Waist", "Taillenumfang", "Cintura", "Cintura"],
  hip: ["Hip", "Hüftumfang", "Cadera", "Quadril"],
  neck: ["Neck", "Halsweite", "Cuello", "Pescoço"],
  backLength: ["Back length", "Rückenlänge", "Largo de espalda", "Comprimento das costas"], shoulder: ["Shoulder", "Schulter", "Hombro", "Ombro"],
  sleeve: ["Sleeve length", "Ärmellänge", "Largo de manga", "Comprimento da manga"], wrist: ["Wrist", "Handgelenk", "Muñeca", "Pulso"],
};
const PRINT: Record<string, Tri> = { stripes: ["stripes", "Streifen", "rayas", "listras"], check: ["check", "Karo", "cuadros", "xadrez"], dots: ["dots", "Punkte", "lunares", "bolinhas"] };
const PIECE: Record<string, Tri> = {
  pocket: ["pocket", "Tasche", "bolsillo", "bolso"], flap: ["flap", "Patte", "cartera", "aba"], loop: ["loop", "Schlaufe", "presilla", "passante"],
  patch: ["patch", "Aufnäher", "parche", "aplique"], front_left: ["front", "Vorderteil", "delantero", "frente"], back: ["back", "Rücken", "espalda", "costas"],
  sleeve_left: ["sleeve", "Ärmel", "manga", "manga"],
};
// place_graphic: where the graphic went (by piece id: front pieces = the chest), and the motif in each language.
type Spot = "chest" | "back" | "sleeve" | "pocket" | "piece";
const graphicSpot = (id: string): Spot =>
  /pocket/.test(id) ? "pocket" : /sleeve|cuff/.test(id) ? "sleeve" : /back|yoke/.test(id) ? "back" : /front|bodice/.test(id) ? "chest" : "piece";
const GRAPHIC_WHERE: Record<Spot, Tri> = {
  chest: ["on the chest", "auf der Brust", "en el pecho", "no peito"],
  back: ["on the back", "auf dem Rücken", "en la espalda", "nas costas"],
  sleeve: ["on the sleeve", "auf dem Ärmel", "en la manga", "na manga"],
  pocket: ["on the pocket", "auf der Tasche", "en el bolsillo", "no bolso"],
  piece: ["placed", "platziert", "colocado", "colocado"],
};
const MOTIF: Record<string, Tri> = {
  bee: ["bee", "Biene", "abeja", "abelha"], heart: ["heart", "Herz", "corazón", "coração"], star: ["star", "Stern", "estrella", "estrela"],
  flower: ["flower", "Blume", "flor", "flor"], anchor: ["anchor", "Anker", "ancla", "âncora"], logo: ["logo", "Logo", "logo", "logo"],
  smiley: ["smiley", "Smiley", "carita sonriente", "carinha sorridente"], "lightning bolt": ["lightning bolt", "Blitz", "rayo", "raio"],
  skull: ["skull", "Totenkopf", "calavera", "caveira"], sun: ["sun", "Sonne", "sol", "sol"], moon: ["moon", "Mond", "luna", "lua"], leaf: ["leaf", "Blatt", "hoja", "folha"],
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

// Portuguese colour names by the palette's English name (src/spec/colors.ts has en/de/es only). Notation as there:
// "m/f" agrees in gender, a leading "+" inflects in the plural (azul -> azuis), anything else is invariable.
const PT_COLOR: Record<string, string> = {
  white: "branco/branca", cream: "creme", natural: "natural", beige: "bege", sand: "areia", khaki: "cáqui", stone: "pedra",
  taupe: "taupe", camel: "camelo", tan: "caramelo", brown: "+marrom", chocolate: "chocolate", black: "preto/preta",
  charcoal: "cinza-chumbo", grey: "cinza", "light grey": "cinza-claro", silver: "prateado/prateada", navy: "azul-marinho",
  "denim blue": "azul jeans", blue: "+azul", cobalt: "azul-cobalto", "light blue": "azul-claro", "powder blue": "azul-bebê",
  "sky blue": "azul-celeste", teal: "verde-azulado", turquoise: "turquesa", mint: "verde-menta", sage: "verde-sálvia",
  olive: "verde-oliva", "forest green": "verde-floresta", emerald: "verde-esmeralda", green: "+verde", lime: "verde-limão",
  yellow: "amarelo/amarela", "butter yellow": "amarelo-manteiga", mustard: "mostarda", gold: "dourado/dourada",
  orange: "laranja", peach: "pêssego", coral: "coral", terracotta: "terracota", rust: "ferrugem", red: "vermelho/vermelha",
  burgundy: "bordô", pink: "rosa", "pastel pink": "rosa-pastel", blush: "rosa-claro", "dusty rose": "rosa antigo",
  fuchsia: "fúcsia", lilac: "lilás", lavender: "lavanda", purple: "roxo/roxa", plum: "ameixa",
};
export function ptColor(hex: string, g: Gender, plural: boolean): string {
  const c = nearestColor(hex);
  const form = PT_COLOR[c.en] ?? c.en;
  if (form.includes("/")) { const [m, f] = form.split("/"); const w = g === "f" ? f : m; return plural ? w + "s" : w; }
  if (!form.startsWith("+")) return form;
  const w = form.slice(1);
  if (!plural) return w;
  return w.endsWith("l") ? w.slice(0, -1) + "is" : w.endsWith("m") ? w.slice(0, -1) + "ns" : w + "s";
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
  if (lang === "pt") return ptColor(hex, g, plural);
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
        return L(lang, [`All ${c}.`, `Alles ${c}.`, `Todo ${c}.`, `Tudo ${c}.`]);
      }
      const p = PARTS[part] ?? { w: same(part), g: "m" as Gender, ptG: "m" as Gender };
      const c = colourWord(args, lang, lang === "pt" ? p.ptG ?? p.g : p.g, !!p.pl);
      return `${cap(L(lang, p.w))} ${c}.`;
    }
    case "set_print": {
      const part = String(args.part ?? "all");
      const type = String(args.type ?? "none");
      const motif = String(args.motif ?? "");
      const pr = type === "motif" ? L(lang, [`${motif} print`, `${motif}-Muster`, `estampado ${motif}`, `estampa ${motif}`]) : L(lang, PRINT[type] ?? same(type));
      // a print on only part of the garment (src/region/spot.ts zones): never "all over"
      if (typeof args.zone === "string" && args.zone) return L(lang, [`${cap(pr)}, only where you said.`, `${cap(pr)}, nur dort.`, `${cap(pr)}, solo ahí.`, `${cap(pr)}, só ali.`]);
      if (part === "all") {
        return type === "none"
          ? L(lang, ["No print.", "Kein Muster mehr.", "Sin estampado.", "Sem estampa."])
          : L(lang, [`${cap(pr)} all over.`, `Alles mit ${pr}.`, `Todo con ${pr}.`, `Tudo com ${pr}.`]);
      }
      const where = L(lang, PARTS[part]?.w ?? same(part));
      if (type === "none") return L(lang, [`No print on the ${where}.`, `Kein Muster mehr: ${where}.`, `Sin estampado: ${where}.`, `Sem estampa: ${where}.`]);
      return L(lang, [`${cap(pr)} on the ${where}.`, `${cap(where)} mit ${pr}.`, `${cap(where)} con ${pr}.`, `${cap(where)} com ${pr}.`]);
    }
    case "set_size": return L(lang, [`Size ${args.size}.`, `Größe ${args.size}.`, `Talla ${args.size}.`, `Tamanho ${args.size}.`]);
    case "set_measurement": {
      const m = L(lang, MEASURE[String(args.name)] ?? same(String(args.name)));
      const cm = Number(args.cm);
      const v = Number.isInteger(cm) ? String(cm) : lang === "en" ? cm.toFixed(1) : cm.toFixed(1).replace(".", ",");
      return L(lang, [`${m} ${v} centimetres.`, `${m} ${v} Zentimeter.`, `${m}, ${v} centímetros.`, `${m}: ${v} centímetros.`]);
    }
    case "change_design": {
      const change = typeof args.change === "string" ? args.change.trim().replace(/[.!]+$/, "") : "";
      const onPart = /^on the ([^:]+):\s*(.+)$/i.exec(change);
      if (onPart) {
        return L(lang, [`${cap(onPart[1].trim())} redrawn: ${midSentence(onPart[2].trim())}.`, "Neu gezeichnet.", "Redibujado.", "Redesenhado."]);
      }
      return L(lang, [change ? `Redrawn with ${midSentence(change)}.` : "Redrawn.", "Neu gezeichnet.", "Redibujado.", "Redesenhado."]);
    }
    case "place_graphic": {
      // A placed graphic shows on the sketch (src/sketch/graphics.ts), on the pattern piece and in 3D, for every
      // garment (all 11 have patterns and 3D). Say where it went and where it shows.
      const en = canonicalMotif(String(args.prompt ?? ""));
      const m = MOTIF[en];
      const motif = m ? L(lang, m) : lang === "en" ? en : L(lang, ["", "Motiv", "Motivo", "Motivo"]);
      const where = L(lang, GRAPHIC_WHERE[graphicSpot(String(args.pieceId ?? ""))]);
      return L(lang, [`${cap(motif)} ${where}: sketch, pattern and 3D.`, `${cap(motif)} ${where}: Skizze, Schnitt und 3D.`, `${cap(motif)} ${where}: boceto, patrón y 3D.`, `${cap(motif)} ${where}: esboço, molde e 3D.`]);
    }
    case "undo": {
      const n = Number(args.steps ?? 1);
      return n > 1
        ? L(lang, [`Undid ${n} steps.`, `${n} Schritte rückgängig gemacht.`, `Deshechos ${n} pasos.`, `${n} passos desfeitos.`])
        : L(lang, ["Undone.", "Rückgängig gemacht.", "Deshecho.", "Desfeito."]);
    }
    case "add_piece": return L(lang, [`${cap(pieceWord(String(args.type), "en"))} added.`, `${pieceWord(String(args.type), "de")} hinzugefügt.`, `${cap(pieceWord(String(args.type), "es"))} añadido.`, `${cap(pieceWord(String(args.type), "pt"))} adicionado.`]);
    case "remove_piece": return L(lang, [`${cap(pieceWord(String(args.id), "en"))} removed.`, `${pieceWord(String(args.id), "de")} entfernt.`, `${cap(pieceWord(String(args.id), "es"))} quitado.`, `${cap(pieceWord(String(args.id), "pt"))} removido.`]);
    case "factory_pack": return L(lang, ["Factory pack is ready.", "Das Fabrikpaket ist fertig.", "El paquete de fábrica está listo.", "O pacote de fábrica está pronto."]);
    case "render": return L(lang, ["Here's the render.", "Hier ist das Rendering.", "Aquí está el renderizado.", "Aqui está a renderização."]);
    default: return "";
  }
}

// Who owns a command that is still a stub, as the router reports it ("set_size (B)").
const OWNER_WHAT: Record<string, Tri> = {
  set_size: ["The size change", "Die Größenänderung", "El cambio de talla", "A mudança de tamanho"],
  set_measurement: ["The measurement change", "Die Maßänderung", "El cambio de medida", "A mudança de medida"],
  add_piece: ["Adding pieces", "Teile hinzufügen", "Añadir piezas", "Adicionar peças"],
  remove_piece: ["Removing pieces", "Teile entfernen", "Quitar piezas", "Remover peças"],
  render: ["The 3D render", "Das 3D-Rendering", "El renderizado 3D", "A renderização 3D"],
  factory_pack: ["The factory pack", "Das Fabrikpaket", "El paquete de fábrica", "O pacote de fábrica"],
};
const OWNER_NEEDS: Record<string, Tri> = {
  B: ["Person B's pattern", "das Schnittmuster von Person B", "el patrón de la persona B", "o molde da pessoa B"],
  C: ["Person C's 3D view", "die 3D-Ansicht von Person C", "la vista 3D de la persona C", "a vista 3D da pessoa C"],
};

/** Portuguese "de" + article: "o molde" -> "do molde", "a vista" -> "da vista". */
const ptDe = (s: string) => s.replace(/^(o|a|os|as) /, (_m, art: string) => `d${art} `).replace(/^(?!d[oa]s? )/, "de ");

/** "set_size (B)" -> "The size change needs Person B's pattern, it's not ready yet." */
export function notWiredPhrase(item: string, lang: Lang): string {
  const m = /^(\w+)\s*\(([^)]+)\)$/.exec(item.trim());
  const name = m?.[1] ?? item, owner = m?.[2] ?? "";
  const what = L(lang, OWNER_WHAT[name] ?? same(name));
  const needs = OWNER_NEEDS[owner];
  if (needs) return L(lang, [`${what} needs ${needs[0]}, it's not ready yet.`, `${what} braucht ${needs[1]}, das ist noch nicht fertig.`, `${what} necesita ${needs[2]}, todavía no está listo.`, `${what} precisa ${ptDe(needs[3])}, ainda não está disponível.`]);
  return L(lang, [`${what} isn't ready yet.`, `${what} ist noch nicht fertig.`, `${what} todavía no está listo.`, `${what} ainda não está disponível.`]);
}

/** First sentence of an error, without technical tails. */
export function errorPhrase(error: string, lang: Lang): string {
  const first = error.replace(/\s*\(.*?\)\s*/g, " ").split(/(?<=[.!?])\s/)[0].trim().replace(/`/g, "");
  const lead = L(lang, ["That didn't work.", "Das hat nicht geklappt.", "Eso no funcionó.", "Isso não funcionou."]);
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
    out.push(L(lang, ["Nothing to undo yet.", "Es gibt noch nichts rückgängig zu machen.", "Todavía no hay nada que deshacer.", "Ainda não há nada para desfazer."]));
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
  // describeSpec knows en/de/es; for pt it falls back to English, so the pt sentence names the design in English.
  const line = describeSpec(spec, lang).split(" · ").join(", ");
  return L(lang, [`Here it is: ${line}.`, `Hier ist der Entwurf: ${line}.`, `Aquí está: ${line}.`, `Aqui está: ${line}.`]);
}

export const WORKING: Tri = ["One moment, I'm drawing it.", "Einen Moment, ich zeichne es.", "Un momento, lo estoy dibujando.", "Um momento, estou desenhando."];
export const BUSY: Tri = ["Still working on the last one.", "Ich bin noch mit dem letzten beschäftigt.", "Todavía estoy con lo anterior.", "Ainda estou trabalhando no anterior."];
export type { Tri as Phrase };
export const pick = L;

/** Ends hands-free Talk mode (the whole utterance, any of en/de/es/pt). */
export const STOP_TALK = /^\s*(please\s+)?(stop listening|stop talking|that's all|that is all|goodbye|bye|hör auf( zuzuhören)?|hör jetzt auf|stopp|aufhören|tschüss|deja de escuchar|para( ya)?|basta|adiós|adios|pare de (ouvir|escutar)|para de (ouvir|escutar)|chega|tchau)[\s.!]*$/i;

/** Commands that apply at once in the browser (no F13 wait): their confirmation can be spoken before they run. */
export const INSTANT = new Set(["recolor", "set_print", "set_size", "set_measurement", "undo", "add_piece", "remove_piece"]);
/** Undo said on its own: no model needed. */
export const UNDO_ONLY = /^\s*(undo( that| it| this)?|go back|back|take that back|revert( that)?|rückgängig( machen)?|mach(e)? das rückgängig|zurück|deshacer|deshaz(lo)?|atrás|desfazer|desfaz|desfaça( isso)?|volta|annuler)\s*[.!]*\s*$/i;
