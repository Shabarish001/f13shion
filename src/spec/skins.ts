// Animal skins and animals. "zebra print", "zebra skin", "like a zebra" mean the coat's markings; "little zebras",
// "cartoon zebras", "zebras running" mean the animal. F13 draws the animal whenever the request names it, even with
// "skin texture, no animals" (measured 29 Nov 2026: "zebra skin texture" -> a whole zebra), so a skin is described by
// its markings in plain shapes and brings its own colours (a zebra print on a red dress is black and white, unless the
// user names a colour: "pink zebra" -> black stripes on pink).
// The choice travels in the print's motif: "zebra skin" = the markings, "little zebras" = the animal, a bare "zebra" =
// not said (the markings, and the app says how to get the animals). skinFix sets it from the user's words on any plan.
// Pure: src/pattern/printTile.ts, src/region/ops.ts, server/routes/command.ts, src/voice/router.ts, src/voice/context.ts.
import { colorsNamedIn, colorName } from "./colors";
import type { Call } from "../voice/tools";

export interface Skin { name: string; animal: string; markings: string; ground: string; groundHex: string }
interface Kind extends Skin { re: RegExp; plural: string }

const KINDS: Kind[] = [
  { re: /\b(zebras?|cebras?|zebrafell)\b/i, name: "zebra", animal: "zebra", plural: "zebras", markings: "bold irregular black wavy stripes that fork and taper", ground: "off-white", groundHex: "#f4f1ea" },
  { re: /\b(leopards?|leopardos?|leo)\b/i, name: "leopard", animal: "leopard", plural: "leopards", markings: "organic irregular black blotchy spots and broken rings of different sizes, randomly scattered", ground: "warm golden tan", groundHex: "#d9a95b" },
  { re: /\b(cheetahs?|geparde?n?|guepardos?)\b/i, name: "cheetah", animal: "cheetah", plural: "cheetahs", markings: "small solid round black spots scattered evenly", ground: "golden tan", groundHex: "#d8ad62" },
  { re: /\b(tigers?|tigres?)\b/i, name: "tiger", animal: "tiger", plural: "tigers", markings: "long black tapering stripes", ground: "bright orange", groundHex: "#e07a1f" },
  { re: /\b(giraffes?|jirafas?)\b/i, name: "giraffe", animal: "giraffe", plural: "giraffes", markings: "large irregular rounded brown polygon patches separated by thin lines", ground: "cream", groundHex: "#efe2c4" },
  { re: /\b(snakes?|snakeskin|pythons?|schlangen?|serpientes?|pit[oó]n)\b/i, name: "snakeskin", animal: "snake", plural: "snakes", markings: "overlapping rounded scales in grey and brown with darker diamond blotches", ground: "beige", groundHex: "#cbbca4" },
  { re: /\b(crocs?|crocodiles?|alligators?|kroko\w*|cocodrilos?)\b/i, name: "crocodile", animal: "crocodile", plural: "crocodiles", markings: "rectangular and square raised scales in a grid with deep grooves", ground: "dark olive", groundHex: "#4a4a32" },
  { re: /\b(cows?|kühe|kuh|vacas?)\b/i, name: "cow", animal: "cow", plural: "cows", markings: "large irregular rounded black blotches", ground: "white", groundHex: "#ffffff" },
  { re: /\b(dalmatians?|dalmatiner|d[aá]lmatas?)\b/i, name: "dalmatian", animal: "dalmatian dog", plural: "dalmatian dogs", markings: "small irregular round black spots", ground: "white", groundHex: "#ffffff" },
];

/** Words that mean the markings: "print", "skin", "pattern", "stripes", "like a zebra", "animal print". */
const SKIN_WORDS = /\b(print|printed|skin|pattern|stripes?|striped|spots?|spotted|markings?|coat|hide|fur|texture|animal print|muster|fell|estampado|piel|rayas|manchas)\b|\blike an? \w+\b/i;
/** Words that mean the animal itself: little, cute, cartoon, the animal(s), actual, real, running... */
const ANIMAL_WORDS = /\b(little|small|tiny|cute|cartoon|kawaii|illustrat\w*|drawings? of|pictures? of|running|walking|grazing|playing|jumping|animals?|actual|real|whole|full|kleine?n?|süße?n?|tiere?|peque[ñn]\w*|animal(es)?|dibujos?)\b/i;
const ANIMAL_PRINT = /\banimal print\b/i;
const COUNT = /\b(two|three|four|five|six|several|some|many|lots of|a few|herd of|\d+|zwei|drei|dos|tres|varios|muchos)\s+/i;

export type SkinMode = "skin" | "animal" | "unclear";
export interface SkinChoice { kind: Kind; mode: SkinMode }

/**
 * Which animal the words name, and whether they mean its markings or the animal. Plural, a count, "little", "cartoon",
 * "the animal" -> the animal; "print", "skin", "pattern", "stripes", "like a zebra" -> the markings; else unclear.
 */
export function skinChoice(text: string): SkinChoice | null {
  const kind = KINDS.find((k) => k.re.test(text));
  if (!kind) return null;
  const word = kind.re.exec(text)![0].toLowerCase();
  const plural = word !== kind.name && /(s|en)$/.test(word) && !/^(snakeskin|zebrafell)$/.test(word);
  // "animal print", "zebra skin", "zebra stripes": the markings, whatever else is said ("little zebra stripes")
  const skinSaid = ANIMAL_PRINT.test(text) || /\b(skin|stripes?|striped|spots?|spotted|markings?|coat|hide|fur|texture|fell|piel|rayas|manchas)\b/i.test(text) || new RegExp(`\\blike (an? |the )?${word}\\b`, "i").test(text);
  const animalSaid = plural || COUNT.test(text.slice(0, Math.max(0, text.toLowerCase().indexOf(word)) + word.length)) || ANIMAL_WORDS.test(text.replace(ANIMAL_PRINT, " "));
  // "not actual zebras", "no animals": the markings
  const notAnimal = new RegExp(`\\b(not|no|without|nicht|keine?|sin)\\s+(the\\s+|any\\s+)?(actual\\s+|real\\s+|echten?\\s+)?(${kind.re.source.replace(/\\b/g, "")}|animals?|tiere|animales)`, "i").test(text);
  if (notAnimal) return { kind, mode: "skin" };
  if (skinSaid && !(/\b(not|no|without|nicht|kein\w*|sin)\s+(the\s+)?(skin|stripes|pattern|print)\b/i.test(text))) return { kind, mode: "skin" };
  if (animalSaid) return { kind, mode: "animal" };
  if (SKIN_WORDS.test(text)) return { kind, mode: "skin" };
  return { kind, mode: "unclear" };
}

/** The print motif that carries the choice: "zebra skin", "little zebras", or the bare "zebra" (not said). */
export function skinMotif(c: SkinChoice): string {
  return c.mode === "skin" ? `${c.kind.name === "snakeskin" ? "snake" : c.kind.name} skin` : c.mode === "animal" ? `little ${c.kind.plural}` : c.kind.name;
}

/** The skin a print motif means ("zebra", "zebra skin", "leopard print", "pink zebra"), or null: not an animal, or the
 *  animal itself ("little zebras"). */
export function skinOf(motif: string): Skin | null {
  const c = skinChoice(motif);
  if (!c || c.mode === "animal") return null;
  const { re, plural: _p, ...s } = c.kind;
  // a colour the user names is the ground ("pink zebra" -> black stripes on pink)
  const hex = colorsNamedIn(motif.replace(re, " ")).find((h) => h.toLowerCase() !== "#000000");
  return hex ? { ...s, ground: colorName(hex, "en"), groundHex: hex } : { ...s };
}

/** The one line the app adds when the words didn't say skin or animal: how to get the other one. */
export function skinHint(motif: string): string | null {
  const c = skinChoice(motif);
  if (!c || c.mode !== "unclear") return null;
  const name = c.kind.name === "snakeskin" ? "Snakeskin" : `${c.kind.name[0].toUpperCase()}${c.kind.name.slice(1)} skin`;
  return `${name} pattern — say "little ${c.kind.plural}" for the animals.`;
}

/** The F13 request for an animal skin: shapes and colours only, edge to edge. */
export function skinRequest(skin: Skin, variant = 0): string {
  return `a seamless all-over textile pattern of ${skin.markings}, on ${/^[aeiou]/i.test(skin.ground) ? "an" : "a"} ${skin.ground} ground, abstract, edge to edge, flat vector`
    + (variant > 0 ? `, variation ${variant + 1}` : "");
}

/**
 * A plan's animal prints, set from the user's own words: the router often shortens "little zebras running" or "zebra
 * skin" to "zebra". A colour in the model's motif stays ("pink zebra skin").
 */
export function skinFix(text: string, calls: Call[]): Call[] {
  const said = skinChoice(text);
  return calls.map((c): Call => {
    if (c.name !== "set_print" || c.args.type === "none") return c;
    // "zebra print" routed as plain stripes (or "leopard" as dots): the animal's own print, as the user said it
    if (c.args.type !== "motif" || !c.args.motif) return said ? { ...c, args: { ...c.args, type: "motif", motif: skinMotif(said.mode === "unclear" ? { ...said, mode: "skin" } : said) } } : c;
    const inMotif = skinChoice(c.args.motif);
    if (!inMotif) return c;
    const choice = said && said.kind.name === inMotif.kind.name ? (said.mode === "unclear" ? inMotif : said) : inMotif;
    const colour = colorsNamedIn(c.args.motif.replace(inMotif.kind.re, " ")).length ? c.args.motif.replace(inMotif.kind.re, "").replace(/\b(skin|print|pattern|little)\b/gi, "").replace(/\s+/g, " ").trim() : "";
    const motif = `${colour ? `${colour} ` : ""}${skinMotif(choice)}`;
    return motif === c.args.motif ? c : { ...c, args: { ...c.args, motif } };
  });
}

/** The same print as the other reading: "zebra skin" <-> "little zebras" (for "no, I mean actual zebras"). */
export function switchSkin(motif: string, to: "skin" | "animal"): string | null {
  const c = skinChoice(motif);
  return c ? skinMotif({ kind: c.kind, mode: to }) : null;
}
