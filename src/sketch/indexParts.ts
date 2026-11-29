// indexParts(svg, garment?): which component groups of a drawing are which PartName, for any garment.
// Pure string parsing (no DOM), so it runs in the browser, on the server and in scripts alike.
// Names come from the HTML comment F13 puts in each <g id="component-N"> (in the request's language), or, for
// imported SVGs, from the group's id / label / <title> (src/sketch/import.ts turns those into comments).
import type { Garment, PartName, Sketch } from "../contract";

// Lower-case name -> part. null = a real element we deliberately leave unindexed (buttons, labels, buttonholes).
// Matching: exact name, then the longest alias found as a whole word, then a German compound ending in an alias
// ("Kängurutasche" -> tasche -> pocket). Names seen in real F13 answers are marked (F13).
export const ALIASES: Record<string, PartName | null> = {
  // English
  body: "body", "body panel": "body", "shirt body": "body", "coat body": "body", "jacket body": "body",
  "shirt interior": "body", front: "body", back: "body", "front panel": "body", "back panel": "body", torso: "body",
  collar: "collar", "collar stand": "collar", "collar band": "collar", "collar point": "collar", "collar interior": "collar",
  "inner collar": "collar", "under collar": "collar", neckband: "collar", "neck band": "collar", "neck rib": "collar",
  sleeve: "sleeve", "sleeve interior": "sleeve", "sleeve hem": "sleeve", "sleeve lining": "sleeve",
  // Armhole trims on sleeveless garments are NOT sleeves (a tank top must not come back with "Sleeves").
  armhole: "body", "armhole trim": "body", "armhole binding": "body", "armhole facing": "body", "armhole edge": "body",
  "bias binding": "body", binding: "body", "arm opening": "body",
  cuff: "cuff", "sleeve cuff": "cuff", "ribbed cuff": "cuff", "leg cuff": "cuff", "trouser cuff": "cuff",
  pocket: "pocket", "chest pocket": "pocket", "pocket flap": "pocket", "pocket trim": "pocket", "kangaroo pocket": "pocket",
  "patch pocket": "pocket", "welt pocket": "pocket", "side pocket": "pocket", "back pocket": "pocket",
  placket: "placket", "button placket": "placket", "button-down tab": "placket", fly: "placket", "zip fly": "placket",
  zipper: "placket", zip: "placket", "front closure": "placket", "wrap overlap": "bodice",
  bodice: "bodice", "dress top": "bodice",
  skirt: "skirt", underskirt: "skirt", "skirt panel": "skirt", ruffle: "skirt", flounce: "skirt", tier: "skirt",
  waistband: "waistband", "waist band": "waistband", waist: "waistband", "belt loop": "waistband", "belt loops": "waistband",
  leg: "leg", "pant leg": "leg", "trouser leg": "leg", "pants leg": "leg", "shorts leg": "leg",
  hood: "hood", "hood lining": "hood", "hoodie exterior": "hood", "hoodie interior": "hood", drawstring: "hood",
  "drawstring tip": "hood", "draw cord": "hood", aglet: "hood",
  lapel: "lapel", lapels: "lapel", revers: "lapel", "notch lapel": "lapel", "peak lapel": "lapel",
  strap: "strap", straps: "strap", "shoulder strap": "strap", "spaghetti strap": "strap", halter: "strap",
  belt: "belt", sash: "belt", "waist tie": "belt", tie: "belt", "tie end": "belt", "tie loop": "belt", "bow knot": "belt",
  bow: "belt", buckle: "belt",
  yoke: "yoke", shoulder: "yoke", "shoulder panel": "yoke", "back yoke": "yoke",
  hem: "hem", "hem band": "hem", hemline: "hem", "bottom band": "hem", "rib hem": "hem",
  lining: "lining", "coat lining": "lining", "jacket lining": "lining",
  "bust cup": "bodice", cup: "bodice", bust: "bodice", hoodie: "hood",
  // Names seen in the sketch loop (docs/sketch-loop.md, round 1)
  bib: "bodice", "bib panel": "bodice", "side bib panel": "bodice", "neck insert": "bodice", "modesty panel": "bodice",
  panel: "body", "side panel": "body", "underarm panel": "body", "side body": "body", "centre front panel": "body",
  "wrap panel": "body", "inner wrap panel": "body", "inner flap": "body", "front flap": "body", "storm flap": "yoke",
  "back storm flap": "yoke", neckline: "collar", "neck opening": "collar", "neckline trim": "collar",
  crotch: "leg", "trouser panel": "leg", "inner trouser panel": "leg", "outer trouser panel": "leg", "leg panel": "leg",
  "short leg": "leg", "short leg panel": "leg",
  embroidery: "body", "bee embroidery": "body", "crest embroidery": "body", crest: "body", smiley: "body", "smiley face": "body",
  smile: "body", "smiley eye": "body", "smiley mouth": "body", badge: "body", patch: "body", applique: "body",
  print: "body", "chest print": "body", graphic: "body", logo: "body", motif: "body", star: "body", "star print": "body",
  pleat: "skirt", "pleat panel": "skirt", "front pleat": "skirt", "box pleat": "skirt", "pleated skirt panel": "skirt",
  vent: "skirt", "back vent": "skirt", "centre back vent": "skirt", "center back vent": "skirt", slit: "skirt",
  "side slit": "skirt", "back slit": "skirt", "sleeve vent": "sleeve", "sleeve placket": "sleeve", "cuff placket": "sleeve",
  "pocket lining": "pocket", "pocket bag": "pocket", "cuff strap": "cuff", "cuff tab": "cuff", "cuff buckle": "cuff",
  "ribbed hem": "hem", "ribbed collar": "collar", epaulette: "strap", "shoulder epaulette": "strap",
  "shoulder tab": "strap", "crossed back strap": "strap",
  inseam: null, outseam: null, "outer seam": null, "inner seam": null, "side edge": null, edge: null, "hem corner": null,
  seam: null, "side seam": null, "vertical seam": null, "seam binding": null, topstitching: null,
  button: null, buttons: null, "ruled out": null, buttonhole: null, "button hole": null, label: null, rivet: null, stitching: null,
  // Spanish (F13 es: cuerpo, manga, puño, cuello, puente, pala, bolsillo del pecho, botón, etiqueta, ...)
  cuerpo: "body", "cuerpo de la camisa": "body", delantero: "body", espalda: "body", "panel delantero": "body",
  cuello: "collar", puente: "collar", "interior del cuello": "collar", "pie de cuello": "collar",
  manga: "sleeve", mangas: "sleeve", "puño": "cuff", "puños": "cuff", "puño de manga": "cuff",
  bolsillo: "pocket", "bolsillo del pecho": "pocket", "bolsillo de pecho": "pocket", "solapa del bolsillo": "pocket",
  pala: "placket", tapeta: "placket", puntera: "placket", bragueta: "placket", cremallera: "placket",
  corpiño: "bodice", falda: "skirt", enagua: "skirt", volante: "skirt",
  cintura: "waistband", cinturilla: "waistband", pretina: "waistband", trabilla: "waistband",
  pierna: "leg", pernera: "leg", "pierna del pantalón": "leg",
  capucha: "hood", cordón: "hood", cordon: "hood",
  solapa: "lapel", tirante: "strap", tirantes: "strap", cinturón: "belt", lazo: "belt", cinta: "belt",
  "canesú": "yoke", hombro: "yoke", "paneño de hombro": "yoke", "panel de hombro": "yoke",
  dobladillo: "hem", forro: "lining",
  sisa: "body", ribete: "body", "ribete de sisa": "body", vivo: "body",
  "botón": null, botones: null, ojal: null, etiqueta: null,
  // German
  "körper": "body", rumpf: "body", vorderteil: "body", "rückenteil": "body", korpus: "body",
  kragen: "collar", kragensteg: "collar", "halsausschnitt": "collar", halsbündchen: "collar",
  "ärmel": "sleeve", manschette: "cuff", "bündchen": "cuff", "ärmelbündchen": "cuff", "aufschlag": "cuff",
  tasche: "pocket", taschen: "pocket", brusttasche: "pocket", taschenklappe: "pocket", pattentasche: "pocket",
  knopfleiste: "placket", leiste: "placket", "reißverschluss": "placket", hosenschlitz: "placket", schlitz: "placket",
  oberteil: "bodice", mieder: "bodice", rock: "skirt", rockteil: "skirt", volant: "skirt",
  bund: "waistband", taillenbund: "waistband", "gürtelschlaufe": "waistband", "gürtelschlaufen": "waistband",
  hosenbein: "leg", bein: "leg", "beine": "leg",
  kapuze: "hood", kordel: "hood", kordelzug: "hood",
  "träger": "strap", "gürtel": "belt", schleife: "belt", passe: "yoke", schulter: "yoke",
  saum: "hem", saumbündchen: "hem", futter: "lining",
  armloch: "body", armausschnitt: "body", einfassung: "body", paspel: "body", schrägband: "body",
  knopf: null, "knöpfe": null, knopfloch: null, etikett: null,
};

export interface Component {
  id: string;                  // "component-N"
  name: string | null;         // the comment, lower-cased, or null
  bbox: [number, number, number, number] | null;   // minX, minY, maxX, maxY from path coordinates
}

function viewBox(svg: string): [number, number, number, number] {
  const vb = svg.match(/viewBox="([^"]+)"/)?.[1].trim().split(/[\s,]+/).map(Number);
  if (vb?.length === 4 && vb.every(Number.isFinite)) return vb as [number, number, number, number];
  const w = Number(svg.match(/<svg[^>]*\bwidth="([\d.]+)/)?.[1] ?? 1024);
  const h = Number(svg.match(/<svg[^>]*\bheight="([\d.]+)/)?.[1] ?? 1024);
  return [0, 0, w, h];
}

/** Rough bounding box from the numbers in path data and circle/rect attributes (F13 uses absolute coordinates). */
function bboxOf(fragment: string): Component["bbox"] {
  const xs: number[] = [], ys: number[] = [];
  for (const d of fragment.matchAll(/\sd="([^"]+)"/g)) {
    const nums = d[1].match(/-?\d*\.?\d+(?:e-?\d+)?/gi)?.map(Number) ?? [];
    for (let i = 0; i + 1 < nums.length; i += 2) { xs.push(nums[i]); ys.push(nums[i + 1]); }
  }
  for (const c of fragment.matchAll(/<circle[^>]*\bcx="([-\d.]+)"[^>]*\bcy="([-\d.]+)"/g)) {
    xs.push(Number(c[1])); ys.push(Number(c[2]));
  }
  for (const r of fragment.matchAll(/<rect[^>]*\bx="([-\d.]+)"[^>]*\by="([-\d.]+)"[^>]*\bwidth="([\d.]+)"[^>]*\bheight="([\d.]+)"/g)) {
    xs.push(Number(r[1]), Number(r[1]) + Number(r[3])); ys.push(Number(r[2]), Number(r[2]) + Number(r[4]));
  }
  if (!xs.length) return null;
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Every top-level component group, in document order, with its comment name and rough bbox. */
export function components(svg: string): Component[] {
  const out: Component[] = [];
  const starts = [...svg.matchAll(/<g\b[^>]*\bid="(component-\d+)"/g)];
  starts.forEach((m, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].index! : svg.length;
    const frag = svg.slice(m.index!, end);
    const name = frag.match(/<!--\s*([\s\S]*?)\s*-->/)?.[1].trim().toLowerCase() || null;
    out.push({ id: m[1], name, bbox: bboxOf(frag) });
  });
  return out;
}

/**
 * F13 sometimes names the buttons on a placket "placket". A button-sized group with that name is a button, so
 * we rename it in the drawing itself: the part chips, the "no buttons" safety net and every later stage then
 * read the same thing.
 */
export function nameButtons(svg: string): string {
  const all = components(svg);
  const xs = all.flatMap((c) => (c.bbox ? [c.bbox[0], c.bbox[2]] : []));
  const width = xs.length ? Math.max(...xs) - Math.min(...xs) : 1024;
  const small = new Set(all.filter((c) => c.name && /\b(button )?placket\b/.test(c.name) && c.bbox
    && Math.max(c.bbox[2] - c.bbox[0], c.bbox[3] - c.bbox[1]) < width * 0.04).map((c) => c.id));
  if (!small.size) return svg;
  const starts = [...svg.matchAll(/<g\b[^>]*\bid="(component-\d+)"/g)];
  let out = svg.slice(0, starts[0]?.index ?? svg.length);
  starts.forEach((m, i) => {
    const frag = svg.slice(m.index!, i + 1 < starts.length ? starts[i + 1].index! : svg.length);
    out += small.has(m[1]) ? frag.replace(/<!--[\s\S]*?-->/, "<!-- button -->") : frag;
  });
  return out;
}

const GARMENT_BODY = /^(?:[\p{L}-]+ )?(?:hoodie|sweatshirt|shirt|t-shirt|tee|blouse|top|jacket|coat|blazer|dress|jumpsuit|bomber)(?: (?:body|back|front))*(?: panel)?$/u;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ALIAS_KEYS = Object.keys(ALIASES).sort((a, b) => b.length - a.length);

/** Map a name to a PartName. null = ignore on purpose, undefined = unknown. */
export function partOf(name: string): PartName | null | undefined {
  const n = name.toLowerCase().replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  if (n in ALIASES) return ALIASES[n];
  // "hoodie body", "jacket back", "coat back panel": the garment itself, not its hood ("hoodie" alone is the hood).
  if (GARMENT_BODY.test(n)) return "body";
  // Longest alias that appears as a whole word ("left pant leg" -> pant leg).
  for (const alias of ALIAS_KEYS) {
    if (new RegExp(`(^|[^\\p{L}])${escape(alias)}($|[^\\p{L}])`, "u").test(n)) return ALIASES[alias];
  }
  // A print or motif of any kind sits on the body ("lightning bolt print", "palm tree graphic").
  if (/\b(print|graphic|logo|motif|embroidery|appliqu[eé]|patch|decal|lightning bolt|smiley|crest|emblem|lettering)\b/.test(n)) return "body";
  // German compounds put the head noun last: "kängurutasche" -> tasche, "hosenbein" -> bein.
  const last = n.split(/[\s-]+/).at(-1) ?? n;
  for (const alias of ALIAS_KEYS) {
    if (alias.length >= 4 && !alias.includes(" ") && last.endsWith(alias)) return ALIASES[alias];
  }
  return undefined;
}

const BOTTOMS: Garment[] = ["trousers", "shorts", "skirt"];

// Neckline trims (a band or binding, not a collar). On a collarless garment they belong to the bodice / body,
// so a "collar: none" spec and the sketch agree.
const NECK_TRIM = /\b(neck ?band|neck ?rib|neckline|neck binding|neck trim|crew neck|v-?neck|halsbündchen|halsausschnitt|ribete|escote)\b/;

/** The same name means a different part on different garments. */
function forGarment(p: PartName, garment: Garment | null | undefined, name = ""): PartName {
  if (!garment) return p;
  if (p === "collar" && NECK_TRIM.test(name)) {
    if (garment === "dress" || garment === "jumpsuit") return "bodice";
    if (garment === "t-shirt" || garment === "hoodie" || garment === "blouse") return "body";
  }
  if (garment === "dress" && p === "body") return "bodice";
  // Only dresses and jumpsuits have a bodice; elsewhere it is the body ("upper bodice" of a blouse).
  if (p === "bodice" && garment !== "dress" && garment !== "jumpsuit") return BOTTOMS.includes(garment) ? "waistband" : "body";
  // A "skirt" on anything but a skirt or dress: a coat's or peplum's lower body, a trouser's pleat, a ruffle on a blouse.
  if (p === "skirt" && garment !== "skirt" && garment !== "dress") {
    if (garment === "trousers" || garment === "shorts" || garment === "jumpsuit") return "leg";
    return "body";
  }
  // On a top, a "waistband" (es: pretina) is the hem band.
  if (!BOTTOMS.includes(garment) && garment !== "dress" && garment !== "jumpsuit" && p === "waistband") return "hem";
  // A skirt's "body" or "side panel" is the skirt.
  if (garment === "skirt" && (p === "body" || p === "bodice")) return "skirt";
  // Trousers: "body" means the legs.
  if ((garment === "trousers" || garment === "shorts") && p === "body") return "leg";
  return p;
}

/** Where an unnamed group probably belongs, from its position in the whole drawing (0..1 both ways). */
function byPosition(garment: Garment | null | undefined, x0: number, y0: number, x1: number, y1: number): PartName | null {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = x1 - x0, h = y1 - y0;
  const outer = x0 < 0.15 || x1 > 0.85;
  const topCentre = cx > 0.35 && cx < 0.65 && y1 < 0.2 && w < 0.35;
  switch (garment) {
    case "trousers": case "shorts":
      if (y1 < 0.15) return "waistband";
      if (h > 0.5) return "leg";
      return null;
    case "skirt":
      if (y1 < 0.15) return "waistband";
      if (h > 0.4) return "skirt";
      return null;
    case "dress": case "jumpsuit":
      if (outer && h > 0.3 && cy < 0.6) return "sleeve";
      if (topCentre) return garment === "dress" ? "bodice" : "collar";
      if (w > 0.25 && h > 0.25) return garment === "dress" ? (cy < 0.45 ? "bodice" : "skirt") : (cy < 0.45 ? "body" : "leg");
      return null;
    default: // shirt, blouse, t-shirt, jacket, coat, hoodie, unknown
      // A group spanning most of the drawing is the garment itself ("shirt"), not a sleeve at the edge.
      if (w > 0.6 && h > 0.5) return "body";
      if (outer && y0 > 0.75 && h < 0.2) return "cuff";
      if ((x0 < 0.1 || x1 > 0.9) && h > 0.4) return "sleeve";
      if (topCentre) return garment === "hoodie" ? "hood" : "collar";
      return null;
  }
}

export function indexParts(svg: string, garment?: Garment | null): Sketch["parts"] {
  const parts: Sketch["parts"] = {};
  const add = (p: PartName, id: string) => { (parts[p] ??= []).push(id); };
  const [vx, vy, vw, vh] = viewBox(svg);
  const unnamed: Component[] = [];
  const all = components(svg);

  for (const c of all) {
    const p = c.name ? partOf(c.name) : undefined;
    if (p) add(forGarment(p, garment, c.name ?? ""), c.id);
    else if (p === undefined) unnamed.push(c);   // null = ignored on purpose
  }

  // Guard: a "sleeve" that never leaves the body's outline is armhole trim, not a sleeve. Real sleeves stick
  // out past the body's side by a good margin; trims hug its edge.
  const boxOf = (ids: string[] = []) => {
    const bs = ids.map((id) => all.find((c) => c.id === id)?.bbox).filter(Boolean) as NonNullable<Component["bbox"]>[];
    return bs.length ? [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))] : null;
  };
  const torso = boxOf([...(parts.body ?? []), ...(parts.bodice ?? [])]);
  if (torso && parts.sleeve?.length) {
    const tw = torso[2] - torso[0];
    const keep: string[] = [];
    for (const id of parts.sleeve) {
      const b = all.find((c) => c.id === id)?.bbox;
      const sticksOut = b ? Math.max(torso[0] - b[0], b[2] - torso[2]) : 0;
      if (b && sticksOut < tw * 0.06) add(garment === "dress" ? "bodice" : "body", id);
      else keep.push(id);
    }
    if (keep.length) parts.sleeve = keep; else delete parts.sleeve;
  }

  // A drawstring on trousers, shorts, skirts, dresses or jumpsuits is not a hood: it ties the waist or the hem.
  if (garment && parts.hood?.length && !["hoodie", "jacket", "coat", "t-shirt", "shirt", "blouse"].includes(garment)) {
    const ys = all.map((c) => c.bbox).filter(Boolean) as NonNullable<Component["bbox"]>[];
    const top = Math.min(...ys.map((b) => b[1])), bottom = Math.max(...ys.map((b) => b[3]));
    for (const id of parts.hood) {
      const b = all.find((c) => c.id === id)?.bbox;
      const low = b ? (b[1] + b[3]) / 2 > top + (bottom - top) * 0.5 : false;
      add(low ? (garment === "dress" || garment === "skirt" ? "hem" : "cuff") : (garment === "dress" || garment === "jumpsuit" ? "belt" : "waistband"), id);
    }
    delete parts.hood;
  }

  // A "placket" wider than a fifth of the drawing is a front panel (F13 named an oxford's two fronts "button placket").
  if (parts.placket?.length) {
    const xs = all.flatMap((c) => (c.bbox ? [c.bbox[0], c.bbox[2]] : []));
    const width = xs.length ? Math.max(...xs) - Math.min(...xs) : 0;
    const keep: string[] = [];
    for (const id of parts.placket) {
      const b = all.find((c) => c.id === id)?.bbox;
      if (b && width && b[2] - b[0] > width * 0.2) add(garment === "dress" ? "bodice" : BOTTOMS.includes(garment as Garment) ? (garment === "skirt" ? "skirt" : "leg") : "body", id);
      else keep.push(id);
    }
    if (keep.length) parts.placket = keep; else delete parts.placket;
  }

  // Fallback by position for groups without a (known) name, relative to the whole drawing's extent.
  const boxes = all.map((c) => c.bbox).filter(Boolean) as NonNullable<Component["bbox"]>[];
  const [ux0, uy0, ux1, uy1] = boxes.length
    ? [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))]
    : [vx, vy, vx + vw, vy + vh];
  const uw = ux1 - ux0 || 1, uh = uy1 - uy0 || 1;
  for (const c of unnamed) {
    if (!c.bbox) continue;
    const p = byPosition(garment, (c.bbox[0] - ux0) / uw, (c.bbox[1] - uy0) / uh, (c.bbox[2] - ux0) / uw, (c.bbox[3] - uy0) / uh);
    if (p) add(p, c.id);
  }
  return parts;
}
