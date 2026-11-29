// One drawing, three views: the collar you click in the sketch is the collar piece in the pattern and the
// collar in 3D. This file maps the sketch's PartNames (src/sketch/indexParts.ts) to the pattern's pieces
// (store.pieces, by piece.pattern and piece.side) and back, for every garment B drafts.
// Pure (no DOM, no store), so the unit check (partLink.check.ts) runs it on the real patterns of all 11 garments.
import type { PartName, Piece } from "../contract";

export type Side = "left" | "right" | "center";

/** Whatever the part, the garment's main pieces are the last resort (a coat's "skirt" is its front). */
const MAIN = ["front", "bodice_front", "skirt_front", "leg_front", "back", "bodice_back", "skirt_back", "leg_back"];

/** Part -> pattern names, best first. The first pattern the garment actually has wins. */
const PART_PATTERNS: Record<PartName, string[]> = {
  body: ["front", "back", "bodice_front", "bodice_back", "leg_front", "leg_back"],
  bodice: ["bodice_front", "bodice_back", "front", "back"],
  collar: ["collar", "collar_stand", "neckband", "neck_binding", "hood"],
  sleeve: ["sleeve"],
  cuff: ["cuff", "sleeve_placket", "sleeve"],
  pocket: ["pocket", "pocket_flap", "pocket_facing", "pocket_bag"],
  placket: ["facing", "fly_facing", "fly_shield", "front", "bodice_front", "leg_front"],         // a shirt's button band is part of its front piece
  skirt: ["skirt_front", "skirt_back"],
  waistband: ["waistband", "loop", "leg_front", "skirt_front", "bodice_front"],
  leg: ["leg_front", "leg_back"],
  hood: ["hood", "collar"],
  lapel: ["facing", "collar"],
  strap: ["bodice_front", "front"],
  belt: ["waistband", "tie", "bodice_front", "front"],
  yoke: ["yoke", "back", "bodice_back"],
  hem: ["hem_band", "front", "bodice_front", "skirt_front", "leg_front", "back"],
  lining: ["lining_front", "lining_back", "lining_sleeve", "pocket_bag", "facing", "front", "back"],
};

/** Pattern -> parts it can be in the drawing, best first. The first part the drawing actually has wins. */
const PATTERN_PARTS: Record<string, PartName[]> = {
  front: ["body", "bodice", "placket", "hem", "lining"],
  back: ["body", "bodice", "yoke", "hem", "lining"],
  yoke: ["yoke", "body", "bodice"],
  sleeve: ["sleeve", "cuff"],
  sleeve_placket: ["sleeve", "cuff"],
  cuff: ["cuff", "sleeve"],
  collar: ["collar", "lapel", "hood"],
  under_collar: ["collar"],
  collar_stand: ["collar"],
  neckband: ["collar", "body", "bodice"],
  neck_binding: ["collar", "body", "bodice"],
  pocket: ["pocket"],
  pocket_flap: ["pocket", "body"],
  pocket_facing: ["pocket", "leg", "body"],
  pocket_bag: ["pocket", "lining", "leg", "body"],
  facing: ["lapel", "placket", "lining", "body"],
  fly_facing: ["placket", "leg", "body"],
  fly_shield: ["placket", "leg", "body"],
  hood: ["hood", "collar"],
  bodice_front: ["bodice", "body", "hem"],
  bodice_back: ["bodice", "body", "hem"],
  skirt_front: ["skirt", "bodice", "body", "waistband", "hem"],
  skirt_back: ["skirt", "bodice", "body", "waistband", "hem"],
  waistband: ["waistband", "belt", "hem"],
  tie: ["belt", "waistband", "collar", "body"],
  loop: ["waistband", "belt", "body"],
  hem_band: ["hem", "waistband", "body", "skirt", "leg"],
  leg_front: ["leg", "body", "waistband", "hem"],
  leg_back: ["leg", "body", "waistband", "hem"],
  lining_front: ["lining", "body", "bodice"],
  lining_back: ["lining", "body", "bodice"],
  lining_sleeve: ["lining", "sleeve"],
  patch: ["sleeve", "pocket", "body"],
};

/**
 * Which side of the garment a click at x is on. The drawing is the garment seen from outside: on the front
 * view the wearer's left is on the viewer's right; on the back view it is on the viewer's left. Pieces use the
 * wearer's side (B: "pocket" is on the left, i.e. the right of a front drawing).
 */
export function sideAt(x: number, centre: number, width: number, view: "front" | "back" = "front"): Side {
  if (Math.abs(x - centre) < width * 0.04) return "center";
  const viewerRight = x > centre;
  return (view === "front") === viewerRight ? "left" : "right";
}

/** The piece a click on `part` means: the first pattern the garment has, on the clicked side. */
export function pieceForPart(part: PartName, pieces: Piece[], opts: { side?: Side; view?: "front" | "back" } = {}): string | null {
  // From behind, the back piece is the one you see.
  const backFirst = (list: string[]) => opts.view === "back"
    ? [...list.filter((p) => p.includes("back")), ...list.filter((p) => !p.includes("back"))] : list;
  const patterns = [...backFirst(PART_PATTERNS[part] ?? [part]), ...backFirst(MAIN)];
  for (const pat of patterns) {
    const ofPattern = pieces.filter((p) => p.pattern === pat);
    if (!ofPattern.length) continue;
    const want = opts.side ?? "center";
    return (ofPattern.find((p) => p.side === want)
      ?? ofPattern.find((p) => p.side === "center")
      ?? ofPattern[0]).id;
  }
  return null;
}

/** Every piece a click on `part` lights (B, 29 Nov): the pieces whose own part this is (collar = collar + collar
 *  stand, sleeve = both sleeves, cuff = both cuffs), on both sides. When the garment has none of those, the pieces
 *  of the first pattern pieceForPart would pick (a coat's "skirt" is its fronts). */
export function piecesForPart(part: PartName, pieces: Piece[], opts: { view?: "front" | "back" } = {}): string[] {
  const own = (PART_PATTERNS[part] ?? [part]).filter((pat) => (PATTERN_PARTS[pat] ?? [])[0] === part);
  const ids = pieces.filter((p) => own.includes(p.pattern)).map((p) => p.id);
  if (ids.length) return ids;
  const first = pieceForPart(part, pieces, { view: opts.view });
  const pat = first ? pieces.find((p) => p.id === first)?.pattern : undefined;
  return pat ? pieces.filter((p) => p.pattern === pat).map((p) => p.id) : [];
}

/** The drawing's part for a piece: the first candidate the drawing has (`available`), else the best guess. */
export function partForPiece(piece: Pick<Piece, "pattern">, available?: Iterable<PartName>): PartName | null {
  const have = available ? new Set(available) : null;
  const cands = PATTERN_PARTS[piece.pattern]
    ?? (Object.keys(PART_PATTERNS) as PartName[]).filter((p) => PART_PATTERNS[p].includes(piece.pattern));
  if (!cands.length) return null;
  if (!have) return cands[0];
  return cands.find((c) => have.has(c)) ?? null;
}

/**
 * Which of a part's groups show this piece: on a left/right piece, the groups on that side of the drawing
 * (both if the part is a single group across the middle, like a collar). `centreOf` gives a group's x centre.
 */
export function groupsForPiece(piece: Pick<Piece, "side">, groups: string[], centreOf: (id: string) => number | null,
  centre: number, width: number, view: "front" | "back" = "front"): string[] {
  if (piece.side === "center" || groups.length < 2) return groups;
  const same = groups.filter((id) => {
    const x = centreOf(id);
    if (x == null) return false;
    const s = sideAt(x, centre, width, view);
    return s === piece.side || s === "center";
  });
  return same.length ? same : groups;
}
