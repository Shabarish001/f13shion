// Which part, colour and print each pattern piece shows. Pure (no store, no DOM), so the factory pack and the checks
// can use it as well as the textures (texture.ts re-exports all of it).
import type { PartName, Piece, Print, Spec } from "../contract";

// Sketch parts each pattern piece shows, most specific first: a yoke takes spec.colors.yoke when the design
// gives it one (contract v2), else the body colour. Binding strips are cut from the body fabric.
export const PARTS_OF_PATTERN: Record<string, PartName[]> = {
  front: ["body"], back: ["body"], yoke: ["yoke", "body"], loop: ["body"], neck_binding: ["body"], armhole_binding: ["body"],
  sleeve: ["sleeve", "body"], patch: ["sleeve", "body"], cuff: ["cuff", "sleeve", "body"],
  collar: ["collar", "body"], collar_stand: ["collar", "body"], pocket: ["pocket", "body"], pocket_flap: ["pocket", "body"],
  sleeve_placket: ["placket", "sleeve", "body"],
  // other garments (engine/garments.ts): a dress's bodice and skirt, trouser legs, bands, hood, facings
  bodice_front: ["bodice", "body"], bodice_back: ["bodice", "body"], skirt_front: ["skirt", "body"], skirt_back: ["skirt", "body"],
  leg_front: ["leg", "body"], leg_back: ["leg", "body"], waistband: ["waistband", "belt", "body"], neckband: ["collar", "body"],
  hood: ["hood", "body"], facing: ["lapel", "body"],
  fly_facing: ["leg", "body"], fly_shield: ["leg", "body"], pocket_facing: ["leg", "body"], pocket_bag: ["lining", "pocket", "body"],
  hem_band: ["hem", "waistband", "body"], under_collar: ["collar", "body"],
  lining_front: ["lining", "body"], lining_back: ["lining", "body"], lining_sleeve: ["lining", "sleeve", "body"],
  tie: ["belt", "waistband", "body"],
};
export const FALLBACK = "#f5f5f2";

export const partsOf = (piece: Pick<Piece, "pattern">): PartName[] => PARTS_OF_PATTERN[piece.pattern] ?? ["body"];
export const partOf = (piece: Pick<Piece, "pattern">): PartName => partsOf(piece)[0];

export function pieceLook(piece: Piece, spec: Spec): { color: string; print?: Print } {
  // The whole garment is cut from one fabric: a piece takes the look of its most specific part that the design gives
  // a colour or a print, so a striped body stripes the sleeves, pocket, cuffs and collar too, while a contrast part
  // (a white collar, a plain cuff colour) stays plain in its own colour.
  const parts = partsOf(piece);
  const own = parts.find((part) => spec.colors?.[part] || spec.prints?.[part]);
  if (!own) return { color: FALLBACK };
  const color = spec.colors?.[own] ?? parts.slice(parts.indexOf(own) + 1).map((part) => spec.colors?.[part]).find(Boolean) ?? FALLBACK;
  return { color, print: spec.prints?.[own] };
}

/** Parts whose own print is an F13 tile, with the pieces that show it (collar: collar + collar stand). For the BOM. */
export function printedParts(pieces: Piece[], spec: Spec): { part: PartName; print: Print; pieceIds: string[] }[] {
  const out: { part: PartName; print: Print; pieceIds: string[] }[] = [];
  for (const [part, print] of Object.entries(spec.prints ?? {}) as [PartName, Print][]) {
    if (print?.type !== "f13") continue;
    const ids = pieces.filter((p) => pieceLook(p, spec).print === print).map((p) => p.id);
    if (ids.length) out.push({ part, print, pieceIds: ids });
  }
  return out;
}

/** Width / height of an SVG, from its viewBox or width and height attributes (1 when unknown). */
export function svgAspect(svg: string): number {
  const vb = svg.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (vb && +vb[1] > 0 && +vb[2] > 0) return +vb[1] / +vb[2];
  const w = svg.match(/<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i), h = svg.match(/<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i);
  return w && h && +w[1] > 0 && +h[1] > 0 ? +w[1] / +h[1] : 1;
}

/** As an image URL: an SVG loaded through <img> or <image> can't run scripts, so F13 output is safe to show. */
export function svgDataUrl(svg: string): string {
  const withNs = /xmlns=/.test(svg) ? svg : svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(withNs);
}
