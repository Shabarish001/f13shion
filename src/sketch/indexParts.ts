// indexParts(svg): which component groups of an F13 drawing are collar, sleeve, cuff, pocket, body, placket.
// Pure string parsing (no DOM), so it runs in the browser, on the server and in scripts alike.
import type { PartName, Sketch } from "../contract";

// F13 names parts in the request's language, in an HTML comment inside each <g id="component-N">.
// null = a real part we deliberately ignore (buttons, labels).
export const ALIASES: Record<string, PartName | null> = {
  collar: "collar", cuello: "collar", "collar stand": "collar", puente: "collar", "collar band": "collar",
  sleeve: "sleeve", manga: "sleeve", mangas: "sleeve",
  cuff: "cuff", "puño": "cuff", "puños": "cuff", "sleeve cuff": "cuff", "puño de manga": "cuff",
  pocket: "pocket", "chest pocket": "pocket", bolsillo: "pocket", "bolsillo del pecho": "pocket",
  body: "body", cuerpo: "body", "cuerpo de la camisa": "body", "shirt interior": "body", "shirt body": "body",
  front: "body", back: "body", yoke: "body", shirt: "body", camisa: "body", hem: "body", pretina: "body",
  dobladillo: "body", shoulder: "body", "shoulder panel": "body", hombro: "body", "canesú": "body",
  placket: "placket", pala: "placket", "button-down tab": "placket", "button placket": "placket", tapeta: "placket",
  puntera: "placket",
  button: null, buttons: null, "botón": null, botones: null, etiqueta: null, label: null,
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

/** Map a comment to a PartName: exact alias, then the longest alias contained in it. undefined = unknown. */
export function partOf(name: string): PartName | null | undefined {
  const n = name.toLowerCase().replace(/[_-]+/g, (c) => (c === "-" ? "-" : " ")).trim();
  if (n in ALIASES) return ALIASES[n];
  let best: string | null = null;
  for (const alias of Object.keys(ALIASES)) {
    if (new RegExp(`(^|[^\\p{L}])${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}])`, "u").test(n)
      && (!best || alias.length > best.length)) best = alias;
  }
  return best ? ALIASES[best] : undefined;
}

export function indexParts(svg: string): Sketch["parts"] {
  const parts: Sketch["parts"] = {};
  const add = (p: PartName, id: string) => { (parts[p] ??= []).push(id); };
  const [vx, vy, vw, vh] = viewBox(svg);
  const unnamed: Component[] = [];
  const all = components(svg);

  for (const c of all) {
    const p = c.name ? partOf(c.name) : undefined;
    if (p) add(p, c.id);
    else if (p === undefined) unnamed.push(c);   // null = ignored on purpose
  }

  // Fallback by position for groups without a (known) comment, relative to the whole drawing's extent:
  // the top-centre group is the collar, tall groups at the far left or right are sleeves, small ones
  // at their lower ends are cuffs.
  const boxes = all.map((c) => c.bbox).filter(Boolean) as NonNullable<Component["bbox"]>[];
  const [ux0, uy0, ux1, uy1] = boxes.length
    ? [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))]
    : [vx, vy, vx + vw, vy + vh];
  const uw = ux1 - ux0 || 1, uh = uy1 - uy0 || 1;
  for (const c of unnamed) {
    if (!c.bbox) continue;
    const x0 = (c.bbox[0] - ux0) / uw, x1 = (c.bbox[2] - ux0) / uw;
    const y0 = (c.bbox[1] - uy0) / uh, y1 = (c.bbox[3] - uy0) / uh;
    const outer = x0 < 0.15 || x1 > 0.85;
    if (outer && y0 > 0.75 && y1 - y0 < 0.2) add("cuff", c.id);
    else if ((x0 < 0.1 || x1 > 0.9) && y1 - y0 > 0.4) add("sleeve", c.id);
    else if ((x0 + x1) / 2 > 0.35 && (x0 + x1) / 2 < 0.65 && y1 < 0.2 && x1 - x0 < 0.3) add("collar", c.id);
  }
  return parts;
}
