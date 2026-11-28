// Shared data contract for f13shion. Person A owns this file: subchats and B/C ask A for changes.
// Units are cm. See mocks/README.md. v1 (Phase 0): added brief, busy, error to StoreState.

export type Size = "XS" | "S" | "M" | "L" | "XL";
export type PartName = "body" | "collar" | "sleeve" | "cuff" | "pocket" | "placket";

export interface Print {
  type: "stripes" | "check" | "dots";
  colors: string[];          // hex
  widthCm: number;
}

export interface Spec {
  brief: string;
  garment: "shirt";
  collar: "button-down" | "spread" | "cutaway" | "mandarin";
  pocket: "none" | "chest" | "two-flap";
  cuff: "barrel-1" | "barrel-2" | "french" | "none";
  sleeve: "long" | "short";
  fit: "slim" | "regular" | "oversized";
  fabric: string;
  colors: Partial<Record<PartName, string>>;
  prints: Partial<Record<PartName, Print>>;
}

export interface Measurements {
  size: Size;
  chest: number; neck: number; backLength: number; shoulder: number; sleeve: number; wrist: number;
}

export interface Graphic {
  id: string;
  svg: string;               // F13 SVG
  x: number; y: number;      // centre, in piece coordinates (cm)
  widthCm: number;
  rotateDeg: number;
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
  set_measurement(name: keyof Omit<Measurements, "size">, cm: number): void; // B
  add_piece(type: "pocket" | "flap" | "loop" | "patch"): void; // B
  remove_piece(id: string): void;                             // B
  factory_pack(language: string): Promise<void>;              // A
  render(): Promise<void>;                                    // C
}
