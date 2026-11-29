// F13 print on one part ("navy floral print on the collar"): F13 draws a small seamless repeat tile as a vector,
// and it becomes that part's print (contract v2.4, Print type "f13"). pieceLook gives it only to the part's own
// pieces (collar = collar + collar stand); the 2D tiles it as vector, the 3D through pieceTexture, the sketch through
// its print fill, and the factory pack lists those pieces as a contrast fabric.
import type { PartName, Print } from "../contract";
import { store } from "../store";
import { colorName } from "../spec/colors";
import { skinChoice, skinOf, skinRequest } from "../spec/skins";

/** The animals themselves as a print: many small ones in a staggered grid on the garment's colour (measured: "small
 *  cartoon zebras scattered evenly" gave one big zebra on white). */
export const animalRequest = (plural: string, ground: string) =>
  `a textile repeat pattern: many small cartoon ${plural} arranged in a staggered grid on a solid ${ground} background, the ${ground} covering the whole square, flat vector`;

/** How often each motif was asked for again in this session (a new variation each time). */
const asked = new Map<string, number>();

/** Tile width on the fabric, cm: a small all-over repeat, about 1 cm per motif on F13's busy tiles. */
export const TILE_CM = 10;

/** The exact F13 request for a motif. Fixed wording, so the demo's tile is one cached answer. */
export function tileRequest(motif: string): string {
  const m = motif.trim().replace(/\s+/g, " ").replace(/\s+(print|pattern)$/i, "").toLowerCase();
  return `a seamless repeating pattern tile of a small ${m} print, flat vector`;
}

/** The fabric parts a whole-garment print covers (not trims like buttons or zips). */
const TRIMS = new Set(["buttons", "button", "zip", "zipper", "lining", "drawcord", "eyelets", "label"]);
export function fabricParts(): PartName[] {
  const { spec, sketch } = store();
  const parts = new Set<string>([...Object.keys(spec.colors), ...Object.keys(sketch?.parts ?? {})]);
  if (!parts.size) parts.add("body");
  return [...parts].filter((p) => !TRIMS.has(p)) as PartName[];
}

/** Ask F13 for the tile (through /api/draw, cached in cache/) and put it on `part`, or on every fabric part for
 *  "all" (one tile, drawn on the garment's ground colour). Throws a readable error. */
export async function putF13Print(part: PartName | "all", motif: string): Promise<void> {
  const parts = part === "all" ? fabricParts() : [part];
  // asked again for the print that is already on ("try a different zebra look"): a new drawing, not the cached one
  const key = motif.trim().toLowerCase();
  const again = parts.some((p) => store().spec.prints[p]?.type === "f13" && store().spec.prints[p]?.motif?.trim().toLowerCase() === key);
  const variant = again ? (asked.get(key) ?? 0) + 1 : 0;
  asked.set(key, variant);
  // an animal skin brings its own colours and is described by its markings (src/spec/skins.ts): F13 draws the animal
  // whenever the request names it
  const skin = skinOf(motif);
  const ground = part === "all" && !skin ? groundName() : null;
  // the animals themselves ("little zebras"): small and scattered, on the garment's colour
  const animal = !skin ? skinChoice(motif) : null;
  const base0 = skin ? skinRequest(skin, variant)
    : animal ? animalRequest(animal.kind.plural, ground ?? colorName(store().spec.colors[parts[0]] ?? store().spec.colors.body ?? "#ffffff", "en"))
    : ground ? `${tileRequest(motif).replace(/ print, flat vector$/, " print")} on a ${ground} background, flat vector` : tileRequest(motif);
  const request = !skin && variant > 0 ? `${base0}, variation ${variant + 1}` : base0;
  store().setBusy("sketch", true);
  try {
    let res: Response;
    try {
      res = await fetch("/api/draw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request }) });
    } catch {
      throw new Error("Can't reach the server to draw the print.");
    }
    const j = (await res.json().catch(() => ({}))) as { svg?: string; error?: string };
    if (!res.ok || !j.svg) throw new Error(j.error ?? `F13 couldn't draw the ${motif} print (${res.status}).`);
    const { spec, setSpec } = store();
    const prints = { ...spec.prints };
    for (const p of parts) {
      const base = skin?.groundHex ?? spec.colors[p] ?? spec.colors.body ?? "#ffffff";
      prints[p] = { type: "f13", colors: [base], widthCm: TILE_CM, svg: j.svg, motif: motif.trim() } as Print;
    }
    setSpec({ ...spec, prints });
  } finally {
    store().setBusy("sketch", false);
  }
}

/** The garment's main colour in words, for the tile's ground ("black"). */
function groundName(): string | null {
  const { spec } = store();
  const hex = spec.colors.body ?? spec.colors.skirt ?? spec.colors.bodice ?? Object.values(spec.colors)[0];
  return hex ? colorName(hex, "en") : null;
}
