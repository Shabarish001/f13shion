// "Only this part": a version changes just the commented part of the drawing. F13 draws the whole garment again with
// the comment, and only that part's groups are taken from the new drawing into the previous one. The drawing's
// lines are gaps cut into the neighbouring pieces, so the new part gets a white edge of its own, and the old part's
// little pieces (buttons, buttonholes) go away together with the holes they left.
// geometry() changes one part's size without asking F13.
import type { Garment, PartName, Sketch } from "../contract";
import { indexParts } from "../sketch/indexParts";

/** Parts that change together: short sleeves take their cuffs with them. */
const TOGETHER: Partial<Record<PartName, PartName[]>> = { sleeve: ["sleeve", "cuff"] };
/** Parts hung from the neckline or the waist: their top centre stays where the old one was. */
const FROM_THE_TOP: PartName[] = ["collar", "hood", "lapel", "skirt", "leg"];
const SHAPES = "path, polygon, rect, circle, ellipse, polyline, line";
const EDGE = 6;                 // canvas px of white around a new part (half of it shows)

interface Box { x: number; y: number; w: number; h: number }
/** Scale and shift; with `tip`, only what lies below `from` is drawn out (the points of a collar), by `k`. */
interface Move { sx: number; sy: number; tx: number; ty: number; tip?: { from: number; k: number } }
const downOf = (m: Move, y: number) => (m.tip ? (y > m.tip.from ? m.tip.from + (y - m.tip.from) * m.tip.k : y) : m.ty + m.sy * y);

/** The SVG laid out off screen, so its boxes can be measured. */
function mount(svg: string): { svg: SVGSVGElement; remove(): void } {
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;left:-99999px;top:0;width:1024px;visibility:hidden";
  host.append(document.importNode(new DOMParser().parseFromString(svg, "image/svg+xml").documentElement, true));
  document.body.append(host);
  return { svg: host.querySelector("svg") as SVGSVGElement, remove: () => host.remove() };
}

const groups = (svg: SVGSVGElement) => [...svg.querySelectorAll<SVGGElement>('g[id^="component-"]')];

function union(list: Element[]): Box | null {
  const boxes = list.flatMap((e) => {
    try {
      const b = (e as SVGGraphicsElement).getBBox();
      return b.width || b.height ? [b] : [];
    } catch {
      return [];
    }
  });
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.width)) - x, h: Math.max(...boxes.map((b) => b.y + b.height)) - y };
}

const centre = (b: Box) => [b.x + b.w / 2, b.y + b.h / 2] as const;
const inside = (b: Box, around: Box, margin: number) => {
  const [x, y] = centre(b);
  return x > around.x - margin && x < around.x + around.w + margin && y > around.y - margin && y < around.y + around.h + margin;
};

/** The groups of a part, and the tiny pieces sitting on it (its buttons and buttonholes, whatever F13 named them). */
function pick(svg: SVGSVGElement, ids: Set<string>) {
  const all = groups(svg);
  const part = all.filter((g) => ids.has(g.id));
  const box = union(part);
  if (!box) return null;
  const tiny = svg.viewBox.baseVal.width * 0.016 || 16;
  const small = all.filter((g) => {
    if (ids.has(g.id)) return false;
    const b = union([g]);
    return !!b && b.w <= tiny && b.h <= tiny && inside(b, box, box.h * 0.18);
  });
  return { part, small, box };
}

const idsOf = (sketch: Sketch, part: PartName) => new Set((TOGETHER[part] ?? [part]).flatMap((p) => sketch.parts[p] ?? []));

/** Applies a move to the shapes themselves (F13 writes absolute M, L, C, Z paths); else leaves a transform. */
function bake(g: SVGGElement, m: Move) {
  const paths = [...g.querySelectorAll<SVGElement>(SHAPES)];
  if (paths.every((p) => p.tagName === "path" && /^[MLCQSTZ\d\s.,eE+-]*$/.test(p.getAttribute("d") ?? "?"))) {
    for (const p of paths) {
      let odd = false;
      p.setAttribute("d", p.getAttribute("d")!.replace(/-?\d*\.?\d+(?:e-?\d+)?/gi, (n) => {
        odd = !odd;
        return (odd ? m.tx + m.sx * Number(n) : downOf(m, Number(n))).toFixed(2);
      }));
    }
  } else g.setAttribute("transform", `translate(${m.tx} ${m.ty}) scale(${m.sx} ${m.sy}) ${g.getAttribute("transform") ?? ""}`.trim());
}

function edge(g: SVGGElement) {
  for (const p of g.querySelectorAll(SHAPES)) {
    p.setAttribute("stroke", "#ffffff");
    p.setAttribute("stroke-width", String(EDGE));
    p.setAttribute("stroke-linejoin", "round");
    p.setAttribute("paint-order", "stroke");
  }
}

/** Closes the holes the removed pieces left in their neighbours: those small inner outlines are taken out. */
function closeHoles(svg: SVGSVGElement, gone: Box[]) {
  if (!gone.length) return;
  for (const path of svg.querySelectorAll("path")) {
    const d = path.getAttribute("d") ?? "";
    const subpaths = d.split(/(?=M)/).filter((s) => s.trim());
    if (subpaths.length < 2) continue;
    const kept = subpaths.filter((s, i) => {
      if (i === 0) return true;
      const n = s.match(/-?\d*\.?\d+(?:e-?\d+)?/gi)?.map(Number) ?? [];
      const xs = n.filter((_, k) => k % 2 === 0), ys = n.filter((_, k) => k % 2 === 1);
      const hole = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      return !gone.some((b) => hole.w < 3 * b.w + 12 && hole.h < 3 * b.h + 12 && inside(hole, b, 7));
    });
    if (kept.length < subpaths.length) path.setAttribute("d", kept.join(""));
  }
}

/**
 * A small piece drawn over the changed part shows the gaps in its own shape as lines (the ring round a button, say).
 * With something new behind it those would take that colour: a white copy of its outline goes right under it. Only
 * small ones: under a long belt tie the same would paint white blobs.
 */
function backing(svg: SVGSVGElement, changed: SVGGElement[]) {
  const area = union(changed);
  if (!area) return;
  const all = groups(svg);
  const first = Math.min(...changed.map((g) => all.indexOf(g)));
  for (const g of all.slice(first + 1)) {
    if (changed.includes(g)) continue;
    const b = union([g]);
    const small = svg.viewBox.baseVal.width * 0.035 || 36;
    if (!b || b.w > small || b.h > small || b.x > area.x + area.w || b.x + b.w < area.x || b.y > area.y + area.h || b.y + b.h < area.y) continue;
    const under = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "g");
    for (const path of g.querySelectorAll("path")) {
      const copy = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "path");
      copy.setAttribute("d", (path.getAttribute("d") ?? "").split(/(?=M)/).filter((x) => x.trim())[0] ?? "");
      copy.setAttribute("fill", "#ffffff");
      under.append(copy);
    }
    g.before(under);
  }
}

const colourOf = (list: SVGGElement[]) => {
  const shapes = list.flatMap((g) => [...g.querySelectorAll<SVGElement>(SHAPES)]);
  const area = (e: SVGElement) => { try { const b = (e as unknown as SVGGraphicsElement).getBBox(); return b.width * b.height; } catch { return 0; } };
  return shapes.sort((a, b) => area(b) - area(a))[0]?.getAttribute("fill") ?? null;
};
const far = (a: string | null, b: string | null) => {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  return !a || !b || !/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b) ? false : Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i])) > 40;
};

function rebuilt(svg: SVGSVGElement, base: Sketch, garment: Garment): Sketch {
  const text = new XMLSerializer().serializeToString(svg);
  return { ...base, svg: text, parts: indexParts(text, garment) };
}

/**
 * The previous drawing with only `part` taken from the new one. null when the new drawing does not have that part
 * (or the old one does not): then nothing may change.
 */
export function onlyPart(before: Sketch, after: Sketch, part: PartName, garment: Garment): Sketch | null {
  const a = mount(before.svg), b = mount(after.svg);
  try {
    const old = pick(a.svg, idsOf(before, part)), fresh = pick(b.svg, idsOf(after, part));
    if (!old || !fresh) return null;
    // both drawings are lined up on what did not change: the body (or the bodice, or whatever else there is)
    const rest = (svg: SVGSVGElement, sketch: Sketch) => {
      const taken = idsOf(sketch, part);
      for (const p of ["body", "bodice"] as PartName[]) {
        const box = p === part ? null : union(groups(svg).filter((g) => sketch.parts[p]?.includes(g.id)));
        if (box) return { name: p, box };
      }
      return { name: "rest", box: union(groups(svg).filter((g) => !taken.has(g.id)))! };
    };
    const from = rest(b.svg, after), to = rest(a.svg, before);
    const same = from.name === to.name && from.box && to.box;
    const s = same ? to.box.w / from.box.w : old.box.w / fresh.box.w;
    let move: Move = same
      ? { sx: s, sy: s, tx: to.box.x + to.box.w / 2 - s * (from.box.x + from.box.w / 2), ty: to.box.y - s * from.box.y }
      : { sx: s, sy: s, tx: old.box.x + old.box.w / 2 - s * (fresh.box.x + fresh.box.w / 2), ty: old.box.y - s * fresh.box.y };
    if (FROM_THE_TOP.includes(part)) {
      move = { ...move, tx: old.box.x + old.box.w / 2 - s * (fresh.box.x + fresh.box.w / 2), ty: old.box.y - s * fresh.box.y };
    }
    const keepColour = colourOf(old.part), newColour = colourOf(fresh.part);
    let next = Math.max(...groups(a.svg).map((g) => Number(g.id.split("-")[1]) || 0));
    // the old part and its little pieces go first, with the holes they leave; the new part takes their place
    const place = a.svg.ownerDocument.createComment("part");
    old.part[0].before(place);
    const gone = old.small.map((g) => union([g])!);
    for (const g of [...old.part, ...old.small]) g.remove();
    closeHoles(a.svg, gone);
    const added: SVGGElement[] = [];
    for (const g of [...fresh.part, ...fresh.small]) {
      const copy = a.svg.ownerDocument.importNode(g, true) as SVGGElement;
      copy.setAttribute("id", `component-${++next}`);
      copy.setAttribute("data-component-id", String(next));
      place.before(copy);
      if (fresh.part.includes(g)) {
        // the same colour as before, unless the comment changed it
        if (keepColour && !far(keepColour, newColour)) for (const p of copy.querySelectorAll(SHAPES)) p.setAttribute("fill", keepColour);
        bake(copy, move);
        edge(copy);
        added.push(copy);
      } else bake(copy, move);
    }
    place.remove();
    backing(a.svg, added);
    return { ...rebuilt(a.svg, before, garment), request: after.request };
  } finally {
    a.remove();
    b.remove();
  }
}

// ---------- size changes, without F13 ----------

export interface Resize { sx: number; sy: number; words: string }

const MORE = /\b(longer|deeper|taller|wider|broader|bigger|larger|m[aá]s larg[oa]s?|m[aá]s anch[oa]s?|m[aá]s grandes?|l[aä]nger|breiter|gr[oö]ßer)\b/i;
const LESS = /\b(shorter|narrower|smaller|m[aá]s cort[oa]s?|m[aá]s estrech[oa]s?|m[aá]s pequeñ[oa]s?|k[uü]rzer|schmaler|kleiner)\b/i;
const FILLER = /\b(make|them|it|the|a|an|little|bit|slightly|much|lot|points?|more|please|by|cm|puntas?|del|el|la|los|las|un|poco|mucho|etwas|viel|die|der|das|spitzen|collar|cuello|kragen|pockets?|bolsillos?|cuffs?|puños?)\b/gi;
/** Parts a plain stretch from their joining edge draws well. Sleeves, bodies and skirts carry other parts along. */
const STRETCHES: PartName[] = ["collar", "pocket", "cuff", "lapel", "belt", "strap"];

/**
 * "Points a little longer", "2 cm wider", "más cortas": a size change and nothing else, or null (F13 draws it).
 * `partCm` is how tall and wide the part is, for requests in centimetres.
 */
export function resizeOf(part: PartName, text: string, partCm: { w: number; h: number } | null): Resize | null {
  const t = text.trim().toLowerCase().replace(/[.!]+$/, "");
  const grow = MORE.exec(t), shrink = LESS.exec(t);
  if (!STRETCHES.includes(part) || Boolean(grow) === Boolean(shrink)) return null;
  const word = (grow ?? shrink)![0];
  const cm = /(\d+(?:[.,]\d+)?)\s*cm\b/.exec(t);
  // anything else in the comment ("longer with a button") is a design change
  if (t.replace(word, " ").replace(/\d+(?:[.,]\d+)?/g, " ").replace(FILLER, " ").replace(/[^\p{L}]+/gu, "")) return null;
  const wide = /wid|broad|anch|estrech|breit|schmal|narrow/.test(word);
  const both = /big|larg(er)?\b|grande|gr[oö]ß|small|pequeñ|klein/.test(word) && !/larg[oa]/.test(word);
  const amount = /much|lot|mucho|viel/.test(t) ? 0.4 : /little|bit|slightly|poco|etwas/.test(t) ? 0.18 : 0.28;
  const factor = (dim: number) => {
    const change = cm && dim > 0 ? Number(cm[1].replace(",", ".")) / dim : amount;
    return grow ? 1 + change : Math.max(0.4, 1 - change);
  };
  if (cm && !partCm) return null;
  return {
    sx: wide || both ? factor(partCm?.w ?? 0) : 1,
    sy: !wide || both ? factor(partCm?.h ?? 0) : 1,
    words: t,
  };
}

/** How wide and tall the part is, in cm: the body of the drawing is taken to be as tall as the back length. */
export function partCm(sketch: Sketch, part: PartName, backLengthCm: number): { w: number; h: number } | null {
  const a = mount(sketch.svg);
  try {
    const body = union(groups(a.svg).filter((g) => (sketch.parts.body ?? sketch.parts.bodice)?.includes(g.id)));
    const one = union(groups(a.svg).filter((g) => sketch.parts[part]?.includes(g.id)).slice(0, 1));
    if (!body || !one || !backLengthCm) return null;
    const cm = backLengthCm / body.h;
    return { w: one.w * cm, h: one.h * cm };
  } finally {
    a.remove();
  }
}

/** The part stretched from its joining edge (its top; for collars the neckline), everything else untouched. */
export function resize(before: Sketch, part: PartName, change: Resize, garment: Garment): Sketch | null {
  const a = mount(before.svg);
  try {
    const old = pick(a.svg, idsOf(before, part));
    if (!old) return null;
    const gone: Box[] = [];
    // the two cuffs (or pockets) each grow about their own middle, with all their pieces; a collar about the neckline
    const middle = a.svg.viewBox.baseVal.x + a.svg.viewBox.baseVal.width / 2;
    const sides = [old.part.filter((g) => centre(union([g])!)[0] < middle), old.part.filter((g) => centre(union([g])!)[0] >= middle)];
    let sets = FROM_THE_TOP.includes(part) ? [old.part] : sides.filter((set) => set.length);
    if (/point|punta|spitze/.test(change.words)) {
      // the points are the pieces that reach furthest down; the band and the stand stay as they are
      const low = old.part.filter((g) => { const b = union([g])!; return b.y + b.h > old.box.y + 0.8 * old.box.h; });
      if (low.length) sets = low.map((g) => [g]);
    }
    for (const set of sets) {
      const box = union(set)!;
      const from = old.box.y + 0.72 * old.box.h;      // below the neckline: where a collar's points begin
      const points = /point|punta|spitze/.test(change.words)
        ? { from, k: 1 + ((change.sy - 1) * old.box.h) / (old.box.y + old.box.h - from) } : undefined;
      const move: Move = points
        ? { sx: 1, sy: 1, tx: 0, ty: 0, tip: points }
        : { sx: change.sx, sy: change.sy, tx: (box.x + box.w / 2) * (1 - change.sx), ty: box.y * (1 - change.sy) };
      for (const g of set) { bake(g, move); edge(g); }
      for (const g of old.small) {
        const s = union([g]);
        if (!s || !inside(s, box, box.h * 0.18)) continue;
        // buttons keep their size and move with the point they sit on
        const [x, y] = centre(s);
        gone.push(s);
        // a chip of fabric in a gap goes with the gap; only the button itself travels
        if (!far(colourOf([g]), colourOf(set))) { g.remove(); continue; }
        bake(g, { sx: 1, sy: 1, tx: move.tx + move.sx * x - x, ty: downOf(move, y) - y });
        g.parentNode!.append(g);
      }
    }
    closeHoles(a.svg, gone);
    backing(a.svg, sets.flat());
    return { ...rebuilt(a.svg, before, garment), request: before.request };
  } finally {
    a.remove();
  }
}
