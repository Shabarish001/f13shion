// Shared data contract for f13shion. Person A owns this file: subchats and B/C ask A for changes.
// Units are cm. See mocks/README.md.
// v1 (Phase 0): added brief, busy, error to StoreState.
// v2: any garment (Garment, more PartNames, Spec.features, "none" options), Sketch.source/request,
//     Commands.undo. All additions: a shirt spec from v1 is still a valid v2 spec.
//     B and C: build patterns / drape only for garments in PATTERN_GARMENTS; show a "coming soon" state otherwise.
// v2.1: Spec.assumed (optional): which values the spec inferred rather than read from the brief.
// v2.2: PATTERN_GARMENTS = every garment (B drafts all 11); optional Measurements waist/hip/hipDepth/rise/inseam.
//       The 3D's exact-drape list moved to src/three/drapeGarments.ts (C owns it).
// v2.3: StoreState.selectedPieceIds and selectedPart: a part clicked in the drawing lights all its pieces
//       (collar = collar + collar stand, sleeve = both sleeves). selectedPieceId stays (the first of them).
// v2.4: Print.type "f13" with Print.svg / Print.motif: F13 draws a seamless repeat tile for one part's print
//       ("navy floral print on the collar"); it shows only on that part's pieces, in the sketch, 2D and 3D.
// v2.4: Piece.edgeSaCm (optional): seam allowance per outline segment (segment i = outline[i] -> outline[i+1]),
//       e.g. a 3 cm hem on a skirt. Absent = seamAllowanceCm everywhere. Cut line: src/pattern/allowance.ts cutLine().
// v2.5: Print.zone (optional): the print covers only part of each of that part's pieces ("the bottom half of the
//       skirt", "a border along the hem", "only the left side", "fading up from the hem"). Absent = all over, as
//       before. Every surface reads it through src/pattern/look.ts zoneRect / zoneFade: the sketch fill, the 2D
//       pattern, the 3D texture and the factory pack.
// v2.5: Graphic.clip (optional): a graphic cut by its piece's outline (an engineered placement artwork).

export type Size = "XS" | "S" | "M" | "L" | "XL";
export type Garment =
  | "shirt" | "blouse" | "t-shirt" | "dress" | "skirt" | "trousers" | "shorts"
  | "jacket" | "coat" | "hoodie" | "jumpsuit";

/** Garments B drafts an exact sewing pattern for (all of them since 28 Nov, docs/handoffs/b-all-garments.md).
 *  The 3D keeps its own list of what it drapes exactly: src/three/drapeGarments.ts (C). */
export const PATTERN_GARMENTS: readonly Garment[] = [
  "shirt", "blouse", "t-shirt", "dress", "skirt", "trousers", "shorts", "jacket", "coat", "hoodie", "jumpsuit",
];

export type PartName =
  | "body" | "collar" | "sleeve" | "cuff" | "pocket" | "placket"           // v1, shirts
  | "bodice" | "skirt" | "waistband" | "leg" | "hood" | "lapel"             // v2, other garments
  | "strap" | "belt" | "yoke" | "hem" | "lining";

export interface Print {
  type: "stripes" | "check" | "dots" | "f13";   // v2.4 "f13": a repeat tile F13 drew as a vector (svg)
  colors: string[];          // hex
  widthCm: number;           // stripe width / dot size; "f13": the tile's width on the fabric
  svg?: string;              // v2.4, "f13" only: F13's seamless repeat tile
  motif?: string;            // v2.4, "f13" only: what was asked for, e.g. "navy floral"
  zone?: PrintZone;          // v2.5: only part of each piece (absent = all over)
}

/** v2.5: where on each of its part's pieces a print goes. */
export interface PrintZone {
  /** The band, as fractions of the piece's height: 0 = its top edge, 1 = its hem. The print covers y0..y1. */
  y0: number; y1: number;
  /** One side of the centre line only, the WEARER's side ("left" = +x in piece cm). Absent = both sides. */
  side?: "left" | "right";
  /** The print thins out going up (from y1 towards y0) or down. Absent = even. */
  fade?: "up" | "down";
}

export interface Spec {
  brief: string;
  garment: Garment;
  collar: "button-down" | "spread" | "cutaway" | "mandarin" | "none";   // "none": neckline lives in features
  pocket: "none" | "chest" | "two-flap";
  cuff: "barrel-1" | "barrel-2" | "french" | "none";
  sleeve: "long" | "short" | "three-quarter" | "none";                  // "none" = sleeveless
  fit: "slim" | "regular" | "oversized";
  fabric: string;
  colors: Partial<Record<PartName, string>>;
  prints: Partial<Record<PartName, Print>>;
  /** Garment-specific design facts, lowercase keys and values, e.g. neckline: "v-neck", length: "midi",
   *  silhouette: "a-line", closure: "back zip", waist: "empire", rise: "high", leg: "wide". {} for a plain shirt. */
  features: Record<string, string>;
  /** Values the brief did not state and the spec filled in, as paths: "fabric", "fit", "features.lining",
   *  "colors.body", "collar"... The UI shows them as "assumed" so the user can correct them. Absent = unknown. */
  assumed?: string[];
}

/** The six measurements every garment has (the optional v2.2 ones are not settable by command yet). */
export type CoreMeasurement = "chest" | "neck" | "backLength" | "shoulder" | "sleeve" | "wrist";

export interface Measurements {
  size: Size;
  chest: number; neck: number; backLength: number; shoulder: number; sleeve: number; wrist: number;
  /** v2.2, optional (B derives them from chest and back length when absent). */
  waist?: number; hip?: number; hipDepth?: number; rise?: number; inseam?: number;
}

export interface Graphic {
  id: string;
  svg: string;               // F13 SVG
  x: number; y: number;      // centre, in piece coordinates (cm)
  widthCm: number;
  rotateDeg: number;
  /** v2.5: cut by the piece's outline, so it may run off the edges (a large engineered placement artwork:
   *  "flowers blooming up from the bottom left"). Absent = kept whole inside the piece, off the seams. */
  clip?: boolean;
}

export interface Piece {
  id: string;                // e.g. "front_left"
  name: string;
  pattern: string;           // pattern piece it comes from, e.g. "front"
  side: "left" | "right" | "center";
  drape: boolean;            // false = pattern-only (pocket, sleeve plackets)
  cutInFabric: number;
  grain: "vertical" | "horizontal";
  seamAllowanceCm: number;
  /** v2.4: allowance per outline segment (cm), where an edge differs from seamAllowanceCm (hems). */
  edgeSaCm?: number[];
  bbox: [number, number, number, number];   // minX, minY, maxX, maxY: the texture covers exactly this
  areaCm2: number;
  outline: [number, number][];              // sewing line, y down, positive shoelace area
  notches: [number, number][];
  graphics: Graphic[];
}

// Walk the outline from `start` to `end`, stepping `dir`, wrapping. a.start meets b.start.
export interface SeamSide {
  piece: string; start: number; end: number; dir: 1 | -1; lengthCm: number;
}

export interface Seam {
  id: string;
  type: "seam" | "closure" | "topstitch";
  order: number;             // sewing sequence
  a: SeamSide | { piece: string; placeOn: string; at: [number, number] };
  b?: SeamSide;
  note?: string;
}

export interface Sketch {
  svg: string;
  parts: Partial<Record<PartName, string[]>>;   // part -> component group ids in the SVG
  source?: "f13" | "import";                    // drawn by F13, or imported by the user (SVG or image)
  request?: string;                             // the F13 drawing request, so edits can resend it in full
}

export interface Layout { fabricWidthCm: number; lengthCm: number; usage: number }

export interface Busy { sketch: boolean; spec: boolean; transcribe: boolean }

export interface StoreState {
  brief: string;
  busy: Busy;
  error: string | null;
  sketch: Sketch | null;
  spec: Spec;
  measurements: Measurements;
  pieces: Piece[];
  seams: Seam[];
  version: number;           // +1 on every pattern change
  changedPieceIds: string[];
  selectedPieceId: string | null;
  /** v2.3: every piece lit by the current selection. A drawing part: all its pieces; a piece clicked in 2D or 3D:
   *  just that piece. [] when nothing is selected. Always contains selectedPieceId when that is set. */
  selectedPieceIds: string[];
  /** v2.3: the drawing part picked, when the selection came from a click in the drawing; null otherwise. */
  selectedPart: PartName | null;
  grading: Record<Size, Omit<Measurements, "size">>;
  layout: Layout | null;
  renderImage: string | null;   // PNG data URL
}

// One action per command. The voice router, buttons and typed text all call these.
export interface Commands {
  change_design(text: string): Promise<void>;                 // A
  recolor(part: PartName, color: string): void;               // A
  place_graphic(prompt: string, pieceId: string): Promise<void>; // A asks F13, B places
  set_size(size: Size): void;                                 // B
  set_measurement(name: CoreMeasurement, cm: number): void; // B
  add_piece(type: "pocket" | "flap" | "loop" | "patch"): void; // B
  remove_piece(id: string): void;                             // B
  factory_pack(language: string): Promise<void>;              // A
  render(): Promise<void>;                                    // C
  undo(): void;                                               // A: back to the previous sketch + spec
}
