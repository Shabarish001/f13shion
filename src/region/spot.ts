// Where a designer means, on the garment as it is drawn: "two flowers in the bottom left corner of the dress",
// "a bee on the left hip", "scatter small stars across the skirt", "a row of hearts along the hem", "make the bottom
// half of the skirt flower-printed", "flowers blooming up from the bottom left". Pure (no store, no DOM): the check
// script runs it on saved designs.
//
// Left and right. Words about the picture ("bottom left", "the left side", "left corner", "on the left") mean the
// VIEWER's left on the sketch being looked at (the front view unless the sentence says back). Words about the body
// ("left hip", "left chest", "left shoulder", "left sleeve") mean the WEARER's left, as in a tech pack. Piece cm
// run +x towards the wearer's left on every piece, so the viewer's left on the front view is -x.
//
//   parseSpot(text)        -> what the words ask for: how many, laid out how, where, how big (or null: no place named)
//   resolveSpot(spot, ...) -> that many placements in piece cm, kept on their pieces, plus the words for the reply
//   parseZone(text)        -> a print restricted to a zone ("bottom half of the skirt", "border along the hem")
//   zonesFor(zone, ...)    -> the PrintZone of each part it covers (contract Print.zone)
import type { PartName, Piece, PrintZone, Sketch } from "../contract";
import { graphicFrame, type Frame } from "../sketch/graphics";
import { components } from "../sketch/indexParts";
import { partForPiece } from "../sketch/partLink";
import { fit, SEAM_MARGIN } from "./place";

type Draw = Pick<Sketch, "svg" | "parts">;
type Pt = [number, number];
type Box = [number, number, number, number];

export type VWord = "top" | "upper" | "middle" | "lower" | "bottom" | "waist";
export type HWord = "left" | "right" | "centre";
export type Area = "garment" | "skirt" | "bodice" | "hip" | "chest" | "shoulder" | "sleeve" | "leg";
export type SizeWord = "tiny" | "small" | "medium" | "large" | "huge";

export interface Spot {
  count: number;
  layout: "single" | "cluster" | "scatter" | "row";
  area: Area;
  view: "front" | "back";
  v?: VWord;
  h?: HWord;
  /** whose left: the picture's (viewer) or the body's (wearer) */
  hOf?: "viewer" | "wearer";
  size?: SizeWord;
  widthCm?: number;
  /** one big engineered artwork rather than a motif ("flowers blooming up from the bottom left") */
  artwork?: boolean;
}

export interface Placed { pieceId: string; x: number; y: number; widthCm: number; rotateDeg: number }
export interface Resolved { placements: Placed[]; where: string; widthCm: number; shrunk: boolean }

// ---------- words ----------
const NUMS: Record<string, number> = { one: 1, a: 1, an: 1, single: 1, two: 2, both: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12,
  zwei: 2, drei: 3, vier: 4, fünf: 5, dos: 2, tres: 3, cuatro: 4, cinco: 5 };
const COUNT = /\b(\d{1,2}|one|single|two|three|four|five|six|seven|eight|nine|ten|twelve|zwei|drei|vier|fünf|dos|tres|cuatro|cinco)\b(?!\s*(?:cm|centimet|inch|in\b|"|%|degrees?|°))/i;
const PAIR = /\b(a pair of|a couple of|a couple|couple of|pair of|twin)\b/i;
const FEW = /\b(a few|few|some|a handful of|a little group of|a small group of|a cluster of|a bunch of|ein paar|einige|algunas?|unas?\s+pocas?)\b/i;
const SEVERAL = /\b(several|many|lots of|loads of|plenty of|mehrere|viele|varias|muchas)\b/i;
const SCATTER = /\b(scatter(ed)?|sprinkle(d)?|dotted|all over|everywhere|across the (whole )?\w+|over the (whole )?\w+|randomly|verstreut|überall|por todas partes|esparcid\w*)\b/i;
const ROW = /\b(a row of|in a row|along the (hem|bottom|edge|waist|neckline|hemline)|lined up|a line of|around the hem|round the hem|entlang|a lo largo)\b/i;

const BOTTOM = /\b(bottom|lower edge|at the hem|near the hem|by the hem|close to the hem|above the hem|hemline|the hem|unten|unteren|abajo|inferior|bajo)\b/i;
const LOWER = /\b(lower|low on|lower part|lower half|untere[nrs]?)\b/i;
const TOP = /\b(top|upper edge|at the top|oben|arriba|superior)\b/i;
const UPPER = /\b(upper|high on|upper part|obere[nrs]?)\b/i;
const MIDDLE = /\b(middle|halfway|mitte|medio|centre of the|center of the)\b/i;
const WAIST = /\b(waist|waistline|taille|cintura)\b/i;
const LEFT = /\b(left|links|linke[nrms]?|izquierd[ao])\b/i;
const RIGHT = /\b(right|rechts|rechte[nrms]?|derech[ao])\b/i;
const CENTRE = /\b(cent(er|re)(d)?|middle|mitte|centro)\b/i;
const BACK = /\b(on the back|the back of|at the back|back of the|rücken|espalda|back view)\b/i;

const TINY = /\b(tiny|teeny|mini|winzig\w*|diminut\w*)\b/i;
const SMALL = /\b(small|little|petite|klein\w*|pequeñ\w*|chiquit\w*)\b/i;
const LARGE = /\b(big|large|bold|statement|groß\w*|gross\w*|grande)\b/i;
const HUGE = /\b(huge|giant|enormous|oversized|massive|riesig\w*|enorme|gigante)\b/i;
const CM = /(\d+(?:[.,]\d+)?)\s*(cm|centimet(?:er|re)s?|zentimeter|cent[ií]metros?)\b/i;
const INCH = /(\d+(?:[.,]\d+)?)\s*(inch(?:es)?|in\b|"|zoll|pulgadas?)/i;

// body words: the wearer's side
const BODY_SIDE = /\b(left|right|linke[nrms]?|rechte[nrms]?|izquierd[ao]|derech[ao])\s+(hip|chest|breast|shoulder|sleeve|thigh|leg|waist|side seam|hüfte|brust|schulter|ärmel|bein|cadera|pecho|hombro|manga|pierna)\b|\b(cadera|pecho|hombro|manga|pierna)\s+(izquierd[ao]|derech[ao])\b/i;

const AREAS: [RegExp, Area][] = [
  [/\b(hips?|hüfte|cadera)\b/i, "hip"],
  [/\b(chest|breast|brust|pecho)\b/i, "chest"],
  [/\b(shoulders?|schulter|hombro)\b/i, "shoulder"],
  [/\b(sleeves?|ärmel|mangas?)\b/i, "sleeve"],
  [/\b(skirt|rock|falda)\b/i, "skirt"],
  [/\b(bodice|top half|the top part|oberteil|cuerpo)\b/i, "bodice"],
  [/\b(legs?|thigh|trouser leg|pant leg|bein|pierna)\b/i, "leg"],
];

/** Words that place something on the garment at all (else the sentence names no spot). */
const PLACE_WORDS = /\b(corner|bottom|top|upper|lower|left|right|middle|cent(er|re)|hem|hemline|waist|hips?|chest|shoulder|sleeves?|side|scatter(ed)?|sprinkle(d)?|all over|across|along|row of|around|near|edge|front|back|links|rechts|unten|oben|izquierd\w*|derech\w*|abajo|arriba)\b/i;

const ARTWORK = /\b(bloom(ing|s)?|rising|growing|climbing|cascad(e|ing)|trailing|winding|sprawling|spray of|bouquet|wreath|garland|vine|branch(es)?|placement print|engineered( print)?|artwork|illustration|mural|scene)\b/i;

export function sizeWord(t: string): SizeWord | undefined {
  if (HUGE.test(t)) return "huge";
  if (TINY.test(t)) return "tiny";
  if (LARGE.test(t)) return "large";
  if (SMALL.test(t)) return "small";
  return undefined;
}
const SIZE_FACTOR: Record<SizeWord, number> = { tiny: 0.45, small: 0.7, medium: 1, large: 1.55, huge: 2.2 };

export function explicitCm(t: string): number | undefined {
  const c = CM.exec(t);
  if (c) return parseFloat(c[1].replace(",", "."));
  const i = INCH.exec(t);
  return i ? Math.round(parseFloat(i[1].replace(",", ".")) * 2.54 * 10) / 10 : undefined;
}

/** How many motifs the words ask for (1 when they name none), and whether the noun is plural. */
export function countOf(t: string): { n: number; named: boolean } {
  if (PAIR.test(t)) return { n: 2, named: true };
  const m = COUNT.exec(t);
  if (m && !/^(a|an)$/i.test(m[1])) return { n: Math.min(20, NUMS[m[1].toLowerCase()] ?? parseInt(m[1], 10)), named: true };
  if (SEVERAL.test(t)) return { n: 6, named: true };
  if (FEW.test(t)) return { n: 3, named: true };
  return { n: 1, named: false };
}

/** What a sentence says about where a motif goes, or null when it names no spot on the garment. */
export function parseSpot(text: string): Spot | null {
  const t = ` ${text.toLowerCase()} `;
  const scatter = SCATTER.test(t);
  const row = ROW.test(t);
  if (!PLACE_WORDS.test(t) && !scatter && !row) return null;
  const { n, named } = countOf(t);
  const plural = /\b(flowers|stars|hearts|bees|dots|leaves|roses|daisies|butterflies|birds|motifs|logos|cherries|lemons|shells|blooms|petals|moons|suns|blumen|sterne|herzen|flores|estrellas|corazones)\b/i.test(t);
  // "flowers blooming up from the bottom left", "a placement print of roses": one engineered artwork, unless a number
  // is said ("three blooming roses" is three motifs)
  const artwork = ARTWORK.test(t) && !named && !scatter && !row;
  let count = n;
  if (artwork) count = 1;
  else if (!named && plural) count = scatter ? 8 : row ? 7 : 3;
  else if (!named && (scatter || row)) count = scatter ? 8 : 7;
  const layout: Spot["layout"] = artwork ? "single" : row ? "row" : scatter ? "scatter" : count > 1 ? "cluster" : "single";

  const body = BODY_SIDE.exec(t);
  let area: Area = "garment";
  for (const [re, a] of AREAS) if (re.test(t)) { area = a; break; }
  // "front" alone is not an area: it is the view
  const view: "front" | "back" = BACK.test(t) || /\b(back|rücken|espalda)\b/.test(t) && !/\b(front|vorne|delante)\b/.test(t) && area !== "sleeve" && !/\bback (to|up|down|left|right)\b/.test(t) ? "back" : "front";

  let v: VWord | undefined;
  if (WAIST.test(t) && !/\bwaistband\b/.test(t)) v = "waist";
  else if (ROW.test(t) && /\b(hem|bottom|hemline)\b/.test(t)) v = "bottom";
  else if (/\b(lower half|lower part)\b/.test(t)) v = "lower";
  else if (BOTTOM.test(t)) v = "bottom";
  else if (LOWER.test(t)) v = "lower";
  else if (/\b(top of|at the top|upper edge|top (left|right)|top corner)\b/.test(t) || (TOP.test(t) && !/\btop half\b/.test(t) && area !== "bodice")) v = "top";
  else if (UPPER.test(t)) v = "upper";
  else if (MIDDLE.test(t)) v = "middle";

  let h: HWord | undefined;
  let hOf: Spot["hOf"];
  const sideText = body ? t.replace(body[0], " ") : t;
  if (body) { h = /left|link|izquierd/.test(body[0]) ? "left" : "right"; hOf = "wearer"; }
  else if (LEFT.test(sideText) && !RIGHT.test(sideText)) { h = "left"; hOf = "viewer"; }
  else if (RIGHT.test(sideText) && !LEFT.test(sideText)) { h = "right"; hOf = "viewer"; }
  else if (/\b(centre front|center front|centre back|center back|in the cent(er|re)|in the middle|cent(er|re)d)\b/.test(t) || CENTRE.test(t) && !v) h = "centre";

  return { count, layout, area, view, v, h, hOf, size: sizeWord(t), widthCm: explicitCm(t), artwork: artwork || undefined };
}

/** The motif named in a placement sentence, without the count, size and place words ("two flowers in the bottom
 *  left corner of the dress" -> "flower"). */
export function motifWords(text: string): string {
  let t = ` ${text.toLowerCase()} `;
  t = t.replace(/[.,!?]/g, " ")
    .replace(/\b(i want|i'd like|i would like|can you|could you|please|put|add|place|give( it| me)?|draw|embroider|stick|set|let'?s have|we need|make|there should be|have)\b/g, " ")
    .replace(/\b(in|on|at|to|onto|near|by|along|across|over|around|of|the|a|an|its|it|this|that|some|with|and|just|only|corner|side|edge|part|area|half|whole|entire|garment|dress|shirt|skirt|top|bottom|upper|lower|left|right|middle|cent(er|re)|front|back|hem|hemline|waist|waistline|hip|hips|chest|shoulder|sleeve|sleeves|row|line|scatter(ed)?|sprinkle(d)?|all|everywhere|randomly|pair|couple|few|several|many|lots|cluster|bunch|group|handful|little|small|tiny|big|large|huge|giant|bold|mini)\b/g, " ")
    .replace(/\b(\d+(\.\d+)?\s*(cm|in|inch(es)?)?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|single|both)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  // plural -> singular for the drawing request ("flowers" -> "flower")
  t = t.split(" ").map((w) => (/(ss|us|is)$/.test(w) ? w : w.replace(/ies$/, "y").replace(/(ch|sh|x)es$/, "$1").replace(/s$/, ""))).join(" ");
  return t || "flower";
}

// ---------- the garment as drawn ----------
const NOT_BODY = /sleeve|cuff|collar|binding|placket|pocket|belt|waistband|facing|loop|strap|flap|lining|stand|tab|patch|hood|yoke|tie|drawcord|band|frill|ruffle/;

interface Drawn { piece: Piece; frame: Frame; poly: Pt[]; box: Box; part: PartName | null }

function drawnPieces(sketch: Draw, pieces: Piece[], view: "front" | "back", filter: (p: Piece) => boolean): Drawn[] {
  const out: Drawn[] = [];
  const maxArea = Math.max(1, ...pieces.map((p) => p.areaCm2 || 0));
  for (const p of pieces) {
    if (!filter(p)) continue;
    if ((p.areaCm2 || 0) < maxArea * 0.08) continue;
    const frame = graphicFrame(sketch, pieces, p, view);
    if (!frame) continue;
    const poly = (p.outline as Pt[]).map(([x, y]) => { const s = frame.toSvg({ x, y, widthCm: 0 }); return [s.cx, s.cy] as Pt; });
    if (poly.length < 3) continue;
    const xs = poly.map((q) => q[0]), ys = poly.map((q) => q[1]);
    out.push({ piece: p, frame, poly, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], part: partForPiece(p, Object.keys(sketch.parts) as PartName[]) });
  }
  return out;
}

const isSkirtish = (p: Piece) => /skirt|leg|peplum/.test(p.pattern);
const isTopish = (p: Piece) => /^(front|back|bodice_front|bodice_back)$/.test(p.pattern);

function areaFilter(area: Area): (p: Piece) => boolean {
  switch (area) {
    case "skirt": case "hip": case "leg": return (p) => isSkirtish(p) && !NOT_BODY.test(p.pattern);
    case "bodice": case "chest": case "shoulder": return (p) => isTopish(p) && !NOT_BODY.test(p.pattern);
    case "sleeve": return (p) => /^sleeve$/.test(p.pattern);
    default: return (p) => !NOT_BODY.test(p.pattern);
  }
}

function inPoly(pt: Pt, poly: Pt[]): boolean {
  let on = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi || 1e-9) + xi) on = !on;
  }
  return on;
}
function spanOf(polys: Pt[][], y: number): [number, number] | null {
  const xs: number[] = [];
  for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i];
    if ((ay > y) !== (by > y)) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay || 1e-9));
  }
  return xs.length >= 2 ? [Math.min(...xs), Math.max(...xs)] : null;
}
const union = (bs: Box[]): Box => [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))];

const AREA_NAME: Record<Area, string> = { garment: "", skirt: "skirt", bodice: "bodice", hip: "hip", chest: "chest", shoulder: "shoulder", sleeve: "sleeve", leg: "leg" };

/** Default width (cm) for one motif on an area this wide (cm), before the size word. Never microscopic. */
export function defaultMotifCm(areaWidthCm: number, layout: Spot["layout"], artwork = false): number {
  if (artwork) return Math.max(18, Math.min(45, areaWidthCm * 0.55));
  const base = Math.max(5, Math.min(20, areaWidthCm * 0.17));
  return layout === "scatter" ? base * 0.75 : layout === "cluster" ? base * 0.9 : base;
}

/** The pieces, spots and sizes a Spot means on this garment, kept on their pieces. null when the garment has no
 *  drawn piece for that area (the caller says so). */
export function resolveSpot(spot: Spot, sketch: Draw, pieces: Piece[], opts: { aspect?: number } = {}): Resolved | null {
  const aspect = opts.aspect && opts.aspect > 0 ? opts.aspect : 1;
  const view = spot.view;
  let drawn = drawnPieces(sketch, pieces, view, areaFilter(spot.area));
  if (!drawn.length && spot.area !== "garment") drawn = drawnPieces(sketch, pieces, view, areaFilter("garment"));
  if (!drawn.length) return null;

  // sleeves: one sleeve (the wearer's side asked, else the viewer's side asked, else the left), along its length
  if (spot.area === "sleeve") return sleeveSpot(spot, drawn, aspect);

  // the wearer's side of a body word: on the front view the wearer's left is the viewer's right
  let h = spot.h;
  if (h && h !== "centre" && spot.hOf === "wearer") h = (h === "left") === (view === "front") ? "right" : "left";

  // hip / chest / shoulder: the top of the skirt / the upper bodice, on that side
  let v = spot.v;
  if (!v && spot.area === "hip") v = "top";
  if (!v && spot.area === "chest") v = "upper";
  // "on the chest" with no side: the wearer's left chest, where a logo goes (the viewer's right on the front)
  if (!h && spot.area === "chest") h = view === "front" ? "right" : "left";
  if (!v && spot.area === "shoulder") v = "top";

  const polys = drawn.map((d) => d.poly);
  const B = union(drawn.map((d) => d.box));
  const upc = drawn.reduce((s, d) => s + d.frame.unitsPerCm, 0) / drawn.length || 1;
  const widestCm = (B[2] - B[0]) / upc;
  const skirtBoxes = drawn.filter((d) => isSkirtish(d.piece)).map((d) => d.box);

  // size: explicit cm > size word x the area's default
  const artBase = spot.artwork ? Math.max(18, Math.min(50, ((spanOf(polys, B[3] - 2 * upc) ?? [B[0], B[2]])[1] - (spanOf(polys, B[3] - 2 * upc) ?? [B[0], B[2]])[0]) / upc * (h === "centre" || !h ? 0.7 : 0.62))) : 0;
  const base = spot.widthCm ?? (spot.artwork ? artBase : spot.area === "chest" ? 8 : defaultMotifCm(widestCm, spot.layout)) * SIZE_FACTOR[spot.size ?? "medium"];
  const w = Math.max(spot.widthCm ? 1 : 3, base);
  const hCm = w / aspect;
  const gap = SEAM_MARGIN + 1;   // cm between the motif and the edge it sits by

  // the anchor's height on the drawing
  const yFor = (vw: VWord | undefined, half: number): number => {
    const H = B[3] - B[1];
    switch (vw) {
      case "top": return B[1] + (gap + half) * upc + H * 0.02;
      case "upper": return B[1] + H * 0.28;
      case "middle": return B[1] + H * 0.5;
      case "lower": return B[1] + H * 0.72;
      case "bottom": return B[3] - (gap + half) * upc - H * 0.01;
      case "waist": {
        if (skirtBoxes.length && drawn.some((d) => !isSkirtish(d.piece))) return union(skirtBoxes)[1] + (gap + half) * upc;
        if (skirtBoxes.length) return union(skirtBoxes)[1] + (gap + half) * upc;
        return B[1] + H * 0.6;
      }
      default: return B[1] + H * (h ? 0.5 : 0.45);
    }
  };
  const xFor = (y: number, hw: HWord | undefined, half: number): number => {
    const sp = spanOf(polys, y) ?? [B[0], B[2]];
    const inset = (gap + half) * upc + (sp[1] - sp[0]) * 0.04;
    if (hw === "left") return sp[0] + inset;
    if (hw === "right") return sp[1] - inset;
    return (sp[0] + sp[1]) / 2;
  };

  const toPiece = (sx: number, sy: number, width: number, rot: number): Placed & { shrunk: boolean } => {
    const hit = drawn.find((d) => inPoly([sx, sy], d.poly))
      ?? drawn.reduce((a, d) => (Math.hypot(sx - (d.box[0] + d.box[2]) / 2, sy - (d.box[1] + d.box[3]) / 2) < Math.hypot(sx - (a.box[0] + a.box[2]) / 2, sy - (a.box[1] + a.box[3]) / 2) ? d : a));
    const c = hit.frame.fromSvg(sx, sy, 0);
    const f = fit(hit.piece, { x: c.x, y: c.y, widthCm: width, aspect, rotateDeg: rot });
    return { pieceId: hit.piece.id, x: f.x, y: f.y, widthCm: f.widthCm, rotateDeg: rot, shrunk: f.shrunk };
  };

  const out: (Placed & { shrunk: boolean })[] = [];
  if (spot.artwork) {
    // one engineered artwork, cut by the piece edge (Graphic.clip): it grows from the corner or edge named, so its
    // box sits on that corner and may run off the piece; with no place named it is centred on the area
    const art = w, artH = art / aspect;
    const vy = v ?? "middle";
    const sy = vy === "bottom" || vy === "lower" ? B[3] - (artH / 2) * upc * 0.92
      : vy === "top" || vy === "upper" ? B[1] + (artH / 2) * upc * 0.92 : (B[1] + B[3]) / 2;
    const sp = spanOf(polys, Math.min(B[3] - 1, Math.max(B[1] + 1, vy === "bottom" || vy === "lower" ? B[3] - 2 * upc : sy))) ?? [B[0], B[2]];
    const sx = h === "left" ? sp[0] + (art / 2) * upc * 0.85 : h === "right" ? sp[1] - (art / 2) * upc * 0.85 : (sp[0] + sp[1]) / 2;
    const hit = drawn.find((d) => inPoly([sx, Math.min(sy, B[3] - 2 * upc)], d.poly)) ?? drawn.find((d) => inPoly([(sp[0] + sp[1]) / 2, sy], d.poly)) ?? drawn[0];
    const c = hit.frame.fromSvg(sx, sy, 0);
    const [px0, py0, px1, py1] = hit.piece.bbox;
    out.push({ pieceId: hit.piece.id, x: Math.round(Math.max(px0, Math.min(px1, c.x)) * 10) / 10, y: Math.round(Math.max(py0, Math.min(py1, c.y)) * 10) / 10, widthCm: Math.round(art * 10) / 10, rotateDeg: 0, shrunk: false });
  } else if (spot.layout === "single" || spot.count <= 1) {
    const y = yFor(v, hCm / 2);
    out.push(toPiece(xFor(y, h, w / 2), y, w, 0));
  } else if (spot.layout === "cluster") {
    // a small bunch round the anchor, stepping inward from the edge it names: sizes and turns vary a little
    const sizes = [1, 0.8, 0.9, 0.7, 0.85, 0.75];
    const turns = [-8, 12, -15, 6, 18, -4];
    const inX = h === "right" ? -1 : 1, inY = v === "top" || v === "upper" || v === "waist" ? 1 : -1;
    const y0 = yFor(v, hCm / 2), x0 = xFor(y0, h, w / 2);
    const steps: Pt[] = [[0, 0], [1.0, 0.55], [0.35, 1.1], [1.45, 1.35], [0.9, 2.0], [-0.1, 2.1]];
    for (let i = 0; i < spot.count; i++) {
      const [a, b] = steps[i % steps.length];
      const wi = w * sizes[i % sizes.length];
      const ring = Math.floor(i / steps.length);
      const dx = (h === "centre" || !h ? (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.95 : (a + ring * 0.5) * inX) * w * upc;
      const dy = (h === "centre" || !h ? (i % 2 ? 0.35 : 0) : (b + ring * 0.5) * 0.55) * inY * w * upc;
      out.push(toPiece(x0 + dx, y0 + dy, wi, turns[i % turns.length]));
    }
  } else if (spot.layout === "row") {
    // evenly along the hem (or the band named), each sized to the span
    const y = yFor(v ?? "bottom", hCm / 2);
    const sp = spanOf(polys, y) ?? [B[0], B[2]];
    const usable = (sp[1] - sp[0]) / upc - 2 * gap;
    const wi = spot.widthCm ?? Math.max(3, Math.min(w, (usable / spot.count) * 0.7));
    for (let i = 0; i < spot.count; i++) {
      const sx = sp[0] + (gap + wi / 2) * upc + ((usable - wi) * upc * i) / Math.max(1, spot.count - 1);
      out.push(toPiece(sx, y, wi, 0));
    }
  } else {
    // scatter: a jittered grid over the area (or the part of it named), each spot inside a piece
    const rand = mulberry(spot.count * 7919 + Math.round(B[2]));
    const sub: Box = [B[0], B[1], B[2], B[3]];
    if (v === "bottom" || v === "lower") sub[1] = B[1] + (B[3] - B[1]) * 0.5;
    if (v === "top" || v === "upper") sub[3] = B[1] + (B[3] - B[1]) * 0.5;
    if (h === "left") sub[2] = (B[0] + B[2]) / 2;
    if (h === "right") sub[0] = (B[0] + B[2]) / 2;
    const cols = Math.max(2, Math.round(Math.sqrt(spot.count * ((sub[2] - sub[0]) / (sub[3] - sub[1] || 1)))));
    // a spare row: cells that fall off the garment's outline still leave enough for the count asked
    const rows = Math.max(1, Math.ceil(spot.count / cols)) + 1;
    const cells: Pt[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const sx = sub[0] + ((c + 0.5 + (r % 2 ? 0.25 : -0.15) + (rand() - 0.5) * 0.35) / cols) * (sub[2] - sub[0]);
      const sy = sub[1] + ((r + 0.5 + (rand() - 0.5) * 0.35) / rows) * (sub[3] - sub[1]);
      if (drawn.some((d) => inPoly([sx, sy], d.poly))) cells.push([sx, sy]);
    }
    const pickEvery = cells.length / Math.max(1, spot.count);
    for (let i = 0; i < Math.min(spot.count, cells.length); i++) {
      const [sx, sy] = cells[Math.floor(i * pickEvery)];
      out.push(toPiece(sx, sy, w * (0.75 + rand() * 0.4), Math.round((rand() - 0.5) * 40)));
    }
  }

  const first = out[0];
  const piece = pieces.find((p) => p.id === first?.pieceId);
  return {
    placements: out.map(({ shrunk: _s, ...p }) => p),
    where: describeSpot(spot, h, v, piece),
    widthCm: Math.round(Math.max(...out.map((p) => p.widthCm)) * 10) / 10,
    shrunk: out.some((p) => p.shrunk),
  };
}

function sleeveSpot(spot: Spot, drawn: Drawn[], aspect: number): Resolved {
  const side = spot.h === "centre" || !spot.h ? "left" : spot.hOf === "viewer" ? (spot.h === "left") === (spot.view === "front") ? "right" : "left" : spot.h;
  const d = drawn.find((x) => x.piece.side === side) ?? drawn[0];
  const p = d.piece;
  const [x0, y0, x1, y1] = p.bbox;
  const len = y1 - y0;
  const t = spot.v === "bottom" || spot.v === "lower" ? 0.8 : spot.v === "middle" ? 0.5 : 0.25;
  const w = spot.widthCm ?? Math.max(3, 6 * SIZE_FACTOR[spot.size ?? "medium"]);
  const out: Placed[] = [];
  for (let i = 0; i < Math.max(1, spot.count); i++) {
    const f = fit(p, { x: (x0 + x1) / 2, y: y0 + len * Math.min(0.9, t + i * (w / len) * 1.2), widthCm: w, aspect });
    out.push({ pieceId: p.id, x: f.x, y: f.y, widthCm: f.widthCm, rotateDeg: 0 });
  }
  return { placements: out, where: `${p.side} sleeve${spot.v ? `, ${spot.v === "bottom" || spot.v === "lower" ? "near the cuff" : spot.v === "middle" ? "halfway down" : "near the shoulder"}` : ""}`, widthCm: w, shrunk: false };
}

/** What a piece is called in a sentence: its part ("skirt", "bodice", "front", "back"), not its pattern name. */
function partWord(p: Piece | undefined): string {
  if (!p) return "garment";
  if (/skirt/.test(p.pattern)) return "skirt";
  if (/bodice/.test(p.pattern)) return "bodice";
  if (/leg/.test(p.pattern)) return /back/.test(p.pattern) ? "back of the leg" : "leg";
  if (/^back$/.test(p.pattern)) return "back";
  if (/^front$/.test(p.pattern)) return "front";
  return p.name.toLowerCase().replace(/\s*\((left|right)\)$/, "");
}

function describeSpot(spot: Spot, h: HWord | undefined, v: VWord | undefined, piece: Piece | undefined): string {
  const pieceName = partWord(piece);
  if (spot.layout === "scatter") return `scattered across the ${pieceName}${v === "bottom" || v === "lower" ? " (lower half)" : ""}`;
  if (spot.layout === "row") return `in a row along the hem of the ${pieceName}`;
  if (spot.area === "hip" || spot.area === "chest" || spot.area === "shoulder") return `on the ${spot.hOf === "wearer" && spot.h ? `${spot.h} ` : ""}${spot.area} (${pieceName})`;
  const vs = v === "bottom" ? "bottom" : v === "top" ? "top" : v === "waist" ? "waist" : v === "upper" ? "upper" : v === "lower" ? "lower" : v === "middle" ? "middle" : "";
  const viewerNote = h && h !== "centre" && spot.hOf !== "wearer" ? ` (as you look at the ${spot.view})` : "";
  const hs = h === "centre" ? "centre" : spot.hOf === "wearer" && spot.h ? `wearer's ${spot.h}` : h ?? "";
  const pos = [vs, hs].filter(Boolean).join(" ");
  if (v === "waist") return `at the waist${hs ? `, ${hs}` : ""} of the ${pieceName}${viewerNote}`;
  return pos ? `at the ${pos} of the ${pieceName}${viewerNote}` : `on the ${pieceName}`;
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => { a += 0x6d2b79f5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- zone prints ----------
export interface ZoneAsk {
  /** the band, as fractions of the area's height on the drawing (0 top, 1 bottom), or null = the whole height */
  y0: number; y1: number;
  /** the viewer's side on the front view, if one side only */
  hView?: "left" | "right";
  fade?: "up" | "down";
  area: Area;
  /** a border along the hem: the F13 tile is asked for as a border */
  border?: boolean;
}

const FRACTION: [RegExp, number][] = [[/\bhalf\b|hälfte|mitad/i, 0.5], [/\bthird\b|drittel|tercio/i, 1 / 3], [/\bquarter\b|viertel|cuarto/i, 0.25], [/\btwo[- ]thirds\b/i, 2 / 3]];
const PRINTISH = /\b(print(ed|s)?|pattern(ed)?|floral|flowery|flowered|leopard|paisley|polka|tile|repeat|border|band|fabric|motif|bedruckt|muster|estampad\w*)\b|-print(ed)?\b/i;
const ZONEISH = /\b(half|third|quarter|bottom|top|lower|upper|border|band|hem|hemline|left side|right side|only the left|only the right|left half|right half|one side|fad(e|ing)|gradient|ombr[eé]|thinning|hälfte|drittel|mitad|tercio)\b/i;

/** A print asked for only on part of the garment, or null (a whole-garment or part print, or not a print at all). */
export function parseZone(text: string): ZoneAsk | null {
  const t = ` ${text.toLowerCase()} `;
  const fading = /\b(fad(e|es|ing)|gradient|ombr[eé]|thinning)\b/.test(t);
  if ((!PRINTISH.test(t) && !fading) || !ZONEISH.test(t)) return null;
  if (ARTWORK.test(t) && !/\bprint(ed)?\b/.test(t.replace(/placement print/, ""))) return null;
  let area: Area = "garment";
  for (const [re, a] of AREAS) if (re.test(t)) { area = a; break; }
  if (area === "hip" || area === "chest" || area === "shoulder") area = area === "hip" ? "skirt" : "bodice";
  const border = /\b(border|band|trim|edging)\b/.test(t) || /\balong the hem\b/.test(t);
  let frac = 0.5;
  for (const [re, f] of FRACTION) if (re.test(t)) { frac = f; break; }
  const fade = /\b(fad(e|es|ing)|gradient|ombr[eé]|thinning|dissolv\w*)\b/.test(t)
    ? (/\b(fad(e|es|ing)|thinning)\s+(out\s+)?(up|upwards|towards the top|as it goes up)|from the (bottom|hem)|rising|up from/.test(t) || !/\bdown\b/.test(t) ? "up" : "down") : undefined;
  let y0 = 0, y1 = 1;
  if (border) { y0 = 0.8; y1 = 1; if (area === "garment") area = "skirt"; }
  else if (/\b(bottom|lower|hem|hemline|unten|untere\w*|inferior)\b/.test(t)) { y0 = 1 - frac; y1 = 1; }
  else if (/\b(top|upper|oben|obere\w*|superior)\b/.test(t)) { y0 = 0; y1 = frac; }
  if (fade && y0 === 0 && y1 === 1 && /\b(from the (bottom|hem)|up from|fading up|fades up|rising)\b/.test(t)) { y0 = 0.15; }
  let hView: ZoneAsk["hView"];
  const side = /\b(left side|left half|only the left|the left|links|izquierd\w*)\b/.test(t) ? "left" : /\b(right side|right half|only the right|the right|rechts|derech\w*)\b/.test(t) ? "right" : undefined;
  if (side) hView = side;
  if (y0 === 0 && y1 === 1 && !hView && !fade) return null;
  return { y0, y1, hView, fade, area, border: border || undefined };
}

/** Which drawn parts a zone covers and the PrintZone for each (in each part's own height on the drawing). */
export function zonesFor(ask: ZoneAsk, sketch: Draw): { part: PartName; zone: PrintZone }[] {
  const boxes = new Map(components(sketch.svg).map((c) => [c.id, c.bbox as Box]));
  const boxOf = (part: PartName) => {
    const bs = (sketch.parts[part] ?? []).map((id) => boxes.get(id)).filter(Boolean) as Box[];
    return bs.length ? union(bs) : null;
  };
  const all = Object.keys(sketch.parts) as PartName[];
  const bodyParts = all.filter((p) => !/^(sleeve|cuff|collar|belt|waistband|placket|pocket|buttons?|hood|strap|lining|hem)$/.test(p));
  let parts: PartName[];
  switch (ask.area) {
    case "skirt": parts = all.filter((p) => p === "skirt" || p === "leg"); break;
    case "leg": parts = all.filter((p) => p === "leg"); break;
    case "bodice": parts = all.filter((p) => p === "bodice" || p === "body"); break;
    case "sleeve": parts = all.filter((p) => p === "sleeve"); break;
    default: parts = bodyParts.length ? bodyParts : all;
  }
  // one side of the garment: that side's sleeve too (zoneRect gives a sleeve wholly to its side)
  if (ask.hView && ask.area === "garment" && all.includes("sleeve" as PartName)) parts = [...parts, "sleeve" as PartName];
  if (!parts.length) parts = bodyParts.length ? bodyParts : all;
  // the zone's band is in the area's height on the drawing: map it onto each part's own height
  const pb = parts.map((p) => [p, boxOf(p)] as const).filter(([, b]) => b) as [PartName, Box][];
  if (!pb.length) return [];
  const A = ask.area === "garment" && pb.length > 1 ? union(pb.map(([, b]) => b)) : null;
  const side = ask.hView ? (ask.hView === "left" ? "right" : "left") as "left" | "right" : undefined;   // viewer's left on the front = wearer's right
  const out: { part: PartName; zone: PrintZone }[] = [];
  for (const [part, b] of pb) {
    let y0 = ask.y0, y1 = ask.y1;
    if (A) {
      const g0 = A[1] + (A[3] - A[1]) * ask.y0, g1 = A[1] + (A[3] - A[1]) * ask.y1;
      if (g1 <= b[1] || g0 >= b[3]) continue;
      y0 = Math.max(0, (g0 - b[1]) / (b[3] - b[1] || 1));
      y1 = Math.min(1, (g1 - b[1]) / (b[3] - b[1] || 1));
    }
    const r2 = (v: number) => Math.round(v * 100) / 100;
    out.push({ part, zone: { y0: r2(y0), y1: r2(y1), ...(side ? { side } : {}), ...(ask.fade ? { fade: ask.fade } : {}) } });
  }
  return out;
}

/** The zone in words, for the reply and the factory pack: "bottom 50 %", "left side (wearer's right)". */
export function zoneWords(z: PrintZone): string {
  const parts: string[] = [];
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  if (z.y0 > 0 && z.y1 >= 1) parts.push(`bottom ${pct(1 - z.y0)}`);
  else if (z.y0 <= 0 && z.y1 < 1) parts.push(`top ${pct(z.y1)}`);
  else if (z.y0 > 0 || z.y1 < 1) parts.push(`${pct(z.y0)} to ${pct(z.y1)} down`);
  if (z.side) parts.push(`wearer's ${z.side} side`);
  if (z.fade) parts.push(`fading ${z.fade}`);
  return parts.join(", ") || "all over";
}
