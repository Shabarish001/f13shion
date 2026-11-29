// Animal-skin prints ("zebra print", "leopard skin", "like a leopard pattern but zebra"): the coat's pattern, never the
// animal. F13 draws the animal whenever the request names it, even with "skin texture, no animals" (measured 29 Nov
// 2026: "zebra skin texture" -> a whole zebra), so the request describes the markings in plain shapes instead, and the
// print brings its own colours (a zebra print on a red dress is black and white, unless the user names a colour).
// Pure: shared by src/pattern/printTile.ts (all-over and per-part prints) and src/region/ops.ts (zone prints).
import { colorsNamedIn, colorName } from "./colors";

export interface Skin { name: string; markings: string; ground: string; groundHex: string }

const SKINS: [RegExp, Omit<Skin, "groundHex"> & { groundHex: string }][] = [
  [/\b(zebra|zebras|cebra|zebrafell)\b/i, { name: "zebra", markings: "bold irregular black wavy stripes that fork and taper", ground: "off-white", groundHex: "#f4f1ea" }],
  [/\b(leopard|leo|leopardo)\b/i, { name: "leopard", markings: "organic irregular black blotchy spots and broken rings of different sizes, randomly scattered", ground: "warm golden tan", groundHex: "#d9a95b" }],
  [/\b(cheetah|gepard|guepardo)\b/i, { name: "cheetah", markings: "small solid round black spots scattered evenly", ground: "golden tan", groundHex: "#d8ad62" }],
  [/\b(tiger|tigre)\b/i, { name: "tiger", markings: "long black tapering stripes", ground: "bright orange", groundHex: "#e07a1f" }],
  [/\b(giraffe|jirafa)\b/i, { name: "giraffe", markings: "large irregular rounded brown polygon patches separated by thin lines", ground: "cream", groundHex: "#efe2c4" }],
  [/\b(snake|snakeskin|python|schlange|serpiente|pit[oó]n)\b/i, { name: "snakeskin", markings: "overlapping rounded scales in grey and brown with darker diamond blotches", ground: "beige", groundHex: "#cbbca4" }],
  [/\b(croc(odile)?|alligator|kroko\w*|cocodrilo)\b/i, { name: "crocodile", markings: "rectangular and square raised scales in a grid with deep grooves", ground: "dark olive", groundHex: "#4a4a32" }],
  [/\b(cow|kuh|vaca)\b/i, { name: "cow", markings: "large irregular rounded black blotches", ground: "white", groundHex: "#ffffff" }],
  [/\b(dalmatian|dalmatiner|d[aá]lmata)\b/i, { name: "dalmatian", markings: "small irregular round black spots", ground: "white", groundHex: "#ffffff" }],
];

/** The animal skin a motif means ("zebra", "zebra skin", "leopard print"), or null for a figurative motif. */
export function skinOf(motif: string): Skin | null {
  for (const [re, s] of SKINS) if (re.test(motif)) {
    // a colour the user names is the ground ("pink zebra" -> black stripes on pink)
    const hex = colorsNamedIn(motif.replace(re, " ")).find((h) => h.toLowerCase() !== "#000000");
    return hex ? { ...s, ground: colorName(hex, "en"), groundHex: hex } : { ...s };
  }
  return null;
}

/** The F13 request for an animal skin: shapes and colours only, edge to edge. */
export function skinRequest(skin: Skin, variant = 0): string {
  return `a seamless all-over textile pattern of ${skin.markings}, on ${/^[aeiou]/i.test(skin.ground) ? "an" : "a"} ${skin.ground} ground, abstract, edge to edge, flat vector`
    + (variant > 0 ? `, variation ${variant + 1}` : "");
}
