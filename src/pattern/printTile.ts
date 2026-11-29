// F13 print on one part ("navy floral print on the collar"): F13 draws a small seamless repeat tile as a vector,
// and it becomes that part's print (contract v2.4, Print type "f13"). pieceLook gives it only to the part's own
// pieces (collar = collar + collar stand); the 2D tiles it as vector, the 3D through pieceTexture, the sketch through
// its print fill, and the factory pack lists those pieces as a contrast fabric.
import type { PartName, Print } from "../contract";
import { store } from "../store";
import { colorName } from "../spec/colors";
import { skinChoice, skinOf, skinRequest } from "../spec/skins";
import { codedSkin } from "../spec/skinTile";

/** The animals themselves as a print: many small ones in a staggered grid on the garment's colour (measured: "small
 *  cartoon zebras scattered evenly" gave one big zebra on white). */
export const animalRequest = (plural: string, ground: string) =>
  `a textile repeat pattern: many small cartoon ${plural} arranged in a staggered grid on a solid ${ground} background, the ${ground} covering the whole square, flat vector`;

/** How often each motif was asked for again in this session (a new variation each time). */
const asked = new Map<string, number>();

/** Tile width on the fabric, cm: a small all-over repeat, about 1 cm per motif on F13's busy tiles. */
export const TILE_CM = 10;
/** Tile width for the coded leopard / cheetah (src/spec/skinTile.ts): about 5 rosettes across, each ~4-5 cm. */
export const SKIN_TILE_CM = 26;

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
/** A change to the print on the garment ("make the print thicker"): applied to the tile, never a redraw of the garment. */
export interface PrintLook {
  /** Tile size on the fabric (×): bigger / larger markings 1.5, smaller / finer 0.67. */ scale?: number;
  /** Stroke and marking weight (×): thicker / bolder. */ weight?: number;
  /** Space between markings (×): denser < 1, sparser > 1. */ spacing?: number;
  /** "brighter" | "darker" | "contrast". */ tone?: string;
  /** Words for F13 ("bigger, bolder markings with thicker strokes, fewer of them"). */ words?: string;
}

/** The look each part's print has now (weights and spacing build up: "thicker" twice is thicker still). */
const looks = new Map<string, { weight: number; spacing: number; tone?: string; words?: string }>();

/** Ask F13 for the tile (through /api/draw, cached in cache/) and put it on `part`, or on every fabric part for
 *  "all" (one tile, drawn on the garment's ground colour). Leopard and cheetah are drawn in code (src/spec/skinTile.ts).
 *  `look`: a change to the print that is on ("thicker", "denser"). Throws a readable error. */
export async function putF13Print(part: PartName | "all", motif: string, look?: PrintLook): Promise<void> {
  const parts = part === "all" ? fabricParts() : [part];
  const before = store().spec.prints[parts[0]];
  // asked again for the print that is already on ("try a different zebra look"), or a change to it: a new drawing
  const key = motif.trim().toLowerCase();
  const again = parts.some((p) => store().spec.prints[p]?.type === "f13" && store().spec.prints[p]?.motif?.trim().toLowerCase() === key);
  // a new arrangement when asked again; a change to the look ("thicker") keeps the arrangement
  const variant = !again ? 0 : look ? (asked.get(key) ?? 0) : (asked.get(key) ?? 0) + 1;
  asked.set(key, variant);
  const prev = again ? looks.get(key) : undefined;
  const cur = { weight: (prev?.weight ?? 1) * (look?.weight ?? 1), spacing: (prev?.spacing ?? 1) * (look?.spacing ?? 1), tone: look?.tone ?? prev?.tone, words: look?.words ?? prev?.words };
  looks.set(key, cur);
  // an animal skin brings its own colours and is described by its markings (src/spec/skins.ts): F13 draws the animal
  // whenever the request names it
  const skin = skinOf(motif);
  // coded spots (leopard, cheetah) start at a size that reads as the animal's coat: rosettes about 4 cm
  const startCm = skin && codedSkin(skin.name) ? SKIN_TILE_CM : TILE_CM;
  const widthCm = Math.min(40, Math.max(3, (again && before?.widthCm ? before.widthCm : startCm) * (look?.scale ?? 1)));
  const ground = part === "all" && !skin ? groundName() : null;
  const shade = (hex: string, k: number) => "#" + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, "0")).join("");
  const skinGround = skin ? (cur.tone === "darker" ? shade(skin.groundHex, 0.78) : cur.tone === "brighter" ? shade(skin.groundHex, 1.12) : skin.groundHex) : null;
  let svg: string | null = skin ? codedSkin(skin.name, { ground: skinGround!, seed: 7 + variant * 13, weight: cur.weight, spacing: cur.spacing, ink: cur.tone === "contrast" ? "#000000" : undefined }) : null;
  if (!svg) {
    // the animals themselves ("little zebras"): small and scattered, on the garment's colour
    const animal = !skin ? skinChoice(motif) : null;
    const base0 = skin ? skinRequest(skin, variant)
      : animal ? animalRequest(animal.kind.plural, ground ?? colorName(store().spec.colors[parts[0]] ?? store().spec.colors.body ?? "#ffffff", "en"))
      : ground ? `${tileRequest(motif).replace(/ print, flat vector$/, " print")} on a ${ground} background, flat vector` : tileRequest(motif);
    const words = cur.words ? `, ${cur.words}` : "";
    const request0 = (!skin && variant > 0 ? `${base0}, variation ${variant + 1}` : base0).replace(/, flat vector(, variation \d+)?$/, (m) => `${words}${m}`);
    store().setBusy("sketch", true);
    try {
      // a change must show: when F13 answers the same tile as before, ask once more for another variation
      for (let tryN = 0; tryN < 3; tryN++) {
        const request = tryN ? `${request0}, variation ${variant + 2 + tryN}` : request0;
        let res: Response;
        try {
          res = await fetch("/api/draw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request }) });
        } catch {
          throw new Error("Can't reach the server to draw the print.");
        }
        const j = (await res.json().catch(() => ({}))) as { svg?: string; error?: string };
        if (!res.ok || !j.svg) throw new Error(j.error ?? `F13 couldn't draw the ${motif} print (${res.status}).`);
        svg = j.svg;
        if (!again || svg !== before?.svg || (look?.scale && !look.words && !look.tone && look.weight == null && look.spacing == null)) break;   // a pure size change shows anyway
      }
    } finally {
      store().setBusy("sketch", false);
    }
  }
  const { spec, setSpec } = store();
  const prints = { ...spec.prints }, colors = { ...spec.colors };
  for (const p of parts) {
    const base = skinGround ?? spec.colors[p] ?? spec.colors.body ?? "#ffffff";
    prints[p] = { type: "f13", colors: [base], widthCm, svg: svg!, motif: motif.trim() } as Print;
    // a skin's ground is the garment's colour now: the title, the fabric panel and the render say so
    if (skinGround) colors[p] = skinGround;
  }
  setSpec({ ...spec, prints, colors });
}

/** The garment's main colour in words, for the tile's ground ("black"). */
function groundName(): string | null {
  const { spec } = store();
  const hex = spec.colors.body ?? spec.colors.skirt ?? spec.colors.bodice ?? Object.values(spec.colors)[0];
  return hex ? colorName(hex, "en") : null;
}
