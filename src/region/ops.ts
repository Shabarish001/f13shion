// The graphic commands on the store, and a box drawn on the sketch turned into a plan.
//   resize / move / rotate / remove a placed graphic (by label, id, the selected or the last placed one), always kept
//   on its piece (place.ts fit) so the pattern, the 3D and the factory pack follow with real sizes in cm.
//   runRegion: "put the logo here" / "make this area navy" / "add a pocket here" for a drawn box, run as a co-pilot plan
//   (one undo step, shown in the chat), with the box kept as a numbered pin.
import { skinOf, skinRequest } from "../spec/skins";
import { PATTERN_GARMENTS, type Graphic, type Piece, type Print } from "../contract";
import { store } from "../store";
import { editActions } from "../voice/actions";
import { artworkRequest, canonicalMotif, motifRequest, type Call } from "../voice/tools";
import { cropToContent, graphicFrame, svgAspect } from "../sketch/graphics";
import { sketchUi } from "../sketch/state";
import { areaCentreX, defaultWidth, fit, SEAM_MARGIN } from "./place";
import { parseSpot, parseZone, resolveSpot, zonesFor, zoneWords, type Spot } from "./spot";
import { colorName } from "../spec/colors";

/** Tile width on the fabric for a zone print (cm): bigger than an all-over ditsy, so the motifs read in a band. */
const ZONE_TILE_CM = 16;
import { colourIn, regionCommand, type Placement } from "./intent";
import { region, setRegion, useRegion, type Target } from "./state";

const r1 = (v: number) => Math.round(v * 10) / 10;
const cm = (v: number) => `${r1(v)} cm`;

/** Every placed graphic, newest last. */
function allGraphics(): { piece: Piece; g: Graphic }[] {
  return store().pieces.flatMap((piece) => piece.graphics.map((g) => ({ piece, g })));
}

/** The graphic a command means: its id, its label ("logo", "bee"), else the selected one, else the last placed. */
export function resolveGraphic(target?: string | null): { piece: Piece; g: Graphic } | null {
  const all = allGraphics();
  if (!all.length) return null;
  const t = target?.trim().toLowerCase();
  if (t) {
    const byId = all.find((x) => x.g.id === t);
    if (byId) return byId;
    const { labels } = region();
    const named = all.filter((x) => (labels[x.g.id] ?? "").toLowerCase().includes(t.replace(/^(the|a|an)\s+/, "")) || t.includes((labels[x.g.id] ?? "\u0000").toLowerCase()));
    if (named.length) return named.find((x) => x.g.id === region().selected?.graphicId) ?? named.at(-1)!;
  }
  const sel = region().selected;
  const s = sel && all.find((x) => x.g.id === sel.graphicId);
  if (s) return s;
  const last = region().last;
  return all.find((x) => x.g.id === last) ?? all.at(-1)!;
}

export const graphicLabel = (id: string) => region().labels[id] ?? "graphic";

/** Apply a change to a graphic and keep it on its piece. Returns what moved / changed, for the plan card. */
function apply(piece: Piece, g: Graphic, want: { x?: number; y?: number; widthCm?: number; rotateDeg?: number }, select = true): string {
  const next = { x: want.x ?? g.x, y: want.y ?? g.y, widthCm: want.widthCm ?? g.widthCm, rotateDeg: want.rotateDeg ?? g.rotateDeg };
  // an engineered artwork (clip) is cut by the piece edge: it keeps its size, its centre stays on the piece
  const f = g.clip
    ? (() => { const [x0, y0, x1, y1] = piece.bbox; const x = r1(Math.max(x0, Math.min(x1, next.x))), y = r1(Math.max(y0, Math.min(y1, next.y))); return { x, y, widthCm: r1(next.widthCm), moved: Math.hypot(x - next.x, y - next.y), shrunk: false }; })()
    : fit(piece, { ...next, aspect: svgAspect(g.svg) });
  store().updateGraphic(piece.id, g.id, { x: f.x, y: f.y, widthCm: f.widthCm, rotateDeg: next.rotateDeg });
  if (select) setRegion({ selected: { pieceId: piece.id, graphicId: g.id }, last: g.id });
  const notes: string[] = [];
  if (f.shrunk) notes.push(`${cm(f.widthCm)} is the largest that fits on the ${piece.name.toLowerCase()}`);
  else if (f.moved > 0.4) notes.push(`kept ${SEAM_MARGIN} cm off the seams`);
  return notes.join(", ");
}

/** The graphics a command acts on: the one named or clicked, or the whole placement it came in ("two flowers"). */
function resolveTargets(target?: string | null): { piece: Piece; g: Graphic }[] {
  const hit = resolveGraphic(target);
  if (!hit) return [];
  const { groups, picked } = region();
  const gid = groups[hit.g.id];
  if (!gid) return [hit];
  const plural = /\b(them|they|those|these|all|both)\b|s$/i.test(target ?? "");
  if (picked === hit.g.id && !plural) return [hit];
  const all = allGraphics().filter((x) => groups[x.g.id] === gid);
  return all.length ? all : [hit];
}

/** One piece-sized step for "move it right" with no distance: 12 % of the piece's width, at least 4 cm. */
const stepCm = (p: Piece) => Math.max(4, Math.round((p.bbox[2] - p.bbox[0]) * 0.12));

/** The view a piece shows on: front pieces +x is the viewer's right on the front view, back pieces mirror it. */
const screenDir = (p: Piece) => (/(^|_)back\b|yoke/.test(p.pattern) ? -1 : 1);

const missing = () => store().pieces.length ? "There is no graphic on the garment yet. Draw a box on the sketch and say “put the logo here”." : "There is no pattern yet.";

export function resizeGraphic(a: { target?: string; factor?: number; widthCm?: number }): { note?: string; error?: string } {
  const hits = resolveTargets(a.target);
  if (!hits.length) return { error: missing() };
  // a group grows round its own centre: each motif scales and so do the gaps between them
  const cx = hits.reduce((s, h) => s + h.g.x, 0) / hits.length, cy = hits.reduce((s, h) => s + h.g.y, 0) / hits.length;
  const extras = new Set<string>();
  const before = hits.map((h) => h.g.widthCm);
  for (const { piece, g } of hits) {
    const k = a.widthCm ? a.widthCm / g.widthCm : a.factor ?? 1.5;
    const w = Math.max(1, g.widthCm * k);
    const multi = hits.length > 1 && hits.every((h) => h.piece.id === piece.id);
    const e = apply(piece, g, { widthCm: w, ...(multi ? { x: cx + (g.x - cx) * k, y: cy + (g.y - cy) * k } : {}) }, hits.length === 1);
    if (e) extras.add(e);
  }
  const after = hits.map((h) => store().pieces.find((p) => p.id === h.piece.id)?.graphics.find((x) => x.id === h.g.id)?.widthCm ?? 0);
  const label = hits.length > 1 ? `${hits.length} ${plural(graphicLabel(hits[0].g.id))}` : graphicLabel(hits[0].g.id);
  const span = (v: number[]) => (Math.min(...v) === Math.max(...v) ? cm(v[0]) : `${r1(Math.min(...v))}–${cm(Math.max(...v))}`);
  return { note: `${label} ${span(before)} → ${span(after)}${extras.size ? ` (${[...extras].join(", ")})` : ""}` };
}

const plural = (w: string) => (/s$/.test(w) ? w : /y$/.test(w) ? w.replace(/y$/, "ies") : `${w}s`);

export function rotateGraphic(a: { target?: string; deg: number; absolute?: boolean }): { note?: string; error?: string } {
  const hit = resolveGraphic(a.target);
  if (!hit) return { error: missing() };
  const { piece, g } = hit;
  const deg = ((((a.absolute ? a.deg : g.rotateDeg + a.deg) + 180) % 360) + 360) % 360 - 180;
  apply(piece, g, { rotateDeg: Math.round(deg) });
  return { note: `${graphicLabel(g.id)} ${Math.round(g.rotateDeg)}° → ${Math.round(deg)}°` };
}

export function removeGraphic(a: { target?: string }): { note?: string; error?: string } {
  const hit = resolveGraphic(a.target);
  if (!hit) return { error: missing() };
  store().removeGraphic(hit.piece.id, hit.g.id);
  const { selected, last } = region();
  setRegion({ selected: selected?.graphicId === hit.g.id ? null : selected, last: last === hit.g.id ? null : last });
  return { note: `${graphicLabel(hit.g.id)} removed from the ${hit.piece.name.toLowerCase()}` };
}

/** The piece a placement names ("left sleeve" -> sleeve_left), on this garment. */
function pieceFor(to: Placement, from: Piece): Piece | null {
  const ps = store().pieces;
  const by = (re: RegExp, side?: string) => ps.find((p) => re.test(p.pattern) && (!side || p.side === side || p.side === "center"));
  switch (to) {
    case "left sleeve": return by(/^sleeve$/, "left") ?? null;
    case "right sleeve": return by(/^sleeve$/, "right") ?? null;
    case "back": return by(/^(back|bodice_back)$/) ?? null;
    case "pocket": return by(/^pocket$/) ?? null;
    case "left chest": return by(/^(front|bodice_front)$/, "left") ?? null;
    case "right chest": return by(/^(front|bodice_front)$/, "right") ?? null;
    case "chest": return /^(front|bodice_front)$/.test(from.pattern) ? from : by(/^(front|bodice_front)$/, "left") ?? null;
  }
}

/** Move a graphic onto another piece: same motif and turn, the new spot's default place and size. */
function moveToPiece(piece: Piece, g: Graphic, to: Piece, at?: { x: number; y: number; widthCm?: number }): string {
  const label = graphicLabel(g.id);
  store().removeGraphic(piece.id, g.id);
  const id = store().addGraphic(to.id, g.svg, { rotateDeg: g.rotateDeg, ...(at ?? { widthCm: Math.min(defaultWidth(to.pattern), g.widthCm * 1.5) }) });
  setRegion({ labels: { ...region().labels, [id]: label } });
  const placed = store().pieces.find((p) => p.id === to.id)!;
  const ng = placed.graphics.find((x) => x.id === id)!;
  const extra = apply(placed, ng, {});
  return `${label} → ${to.name.toLowerCase()}${extra ? ` (${extra})` : ""}`;
}

export function moveGraphic(a: { target?: string; dx?: number; dy?: number; steps?: boolean; to?: Placement; centre?: boolean; region?: { pieceId: string; x: number; y: number; widthCm?: number } }): { note?: string; error?: string } {
  const hits = resolveTargets(a.target);
  if (!hits.length) return { error: missing() };
  if (hits.length > 1 && !a.region && !a.to && !a.centre) {
    // a group moves together, by the same step
    const step = a.steps ? stepCm(hits[0].piece) : 1;
    const dx = (a.dx ?? 0) * step, dy = (a.dy ?? 0) * step;
    const extras = new Set<string>();
    for (const { piece, g } of hits) {
      const e = apply(piece, g, { x: g.x + screenDir(piece) * dx, y: g.y + dy }, false);
      if (e) extras.add(e);
    }
    const dirs = [dy && `${dy < 0 ? "up" : "down"} ${cm(Math.abs(dy))}`, dx && `${dx < 0 ? "left" : "right"} ${cm(Math.abs(dx))}`].filter(Boolean).join(", ");
    return { note: `${hits.length} ${plural(graphicLabel(hits[0].g.id))} ${dirs || "stay"}${extras.size ? ` (${[...extras].join(", ")})` : ""}` };
  }
  const { piece, g } = hits[0];
  if (a.steps) { const k = stepCm(piece); a = { ...a, dx: (a.dx ?? 0) * k, dy: (a.dy ?? 0) * k }; }
  if (a.region) {
    const to = store().pieces.find((p) => p.id === a.region!.pieceId);
    if (!to) return { error: "That box isn't on a pattern piece." };
    if (to.id !== piece.id) return { note: moveToPiece(piece, g, to, a.region) };
    return { note: `${graphicLabel(g.id)} moved${((e) => (e ? ` (${e})` : ""))(apply(piece, g, { x: a.region.x, y: a.region.y, widthCm: a.region.widthCm }))}` };
  }
  if (a.to) {
    const to = pieceFor(a.to, piece);
    if (!to) return { error: `This garment has no ${a.to}.` };
    if (to.id !== piece.id) return { note: moveToPiece(piece, g, to) };
  }
  let x = g.x, y = g.y;
  if (a.centre) x = areaCentreX(piece);
  // sleeves: the graphic runs along the sleeve; only up / down moves it
  const sleeve = /sleeve|cuff/.test(piece.pattern);
  if (a.dx && !sleeve) x += screenDir(piece) * (sketchUi().view === "back" && sleeve ? -1 : 1) * a.dx;
  if (a.dy) y += a.dy;
  const extra = apply(piece, g, { x, y });
  const now = store().pieces.find((p) => p.id === piece.id)?.graphics.find((q) => q.id === g.id) ?? g;
  const parts: string[] = [];
  if (now.y !== g.y) parts.push(`${now.y < g.y ? "up" : "down"} ${cm(Math.abs(now.y - g.y))}`);
  if (now.x !== g.x) parts.push(`${screenDir(piece) * (now.x - g.x) < 0 ? "left" : "right"} ${cm(Math.abs(now.x - g.x))}`);
  return { note: `${graphicLabel(g.id)} ${parts.join(", ") || "stays (it's at the edge)"}${extra ? ` (${extra})` : ""}` };
}

/** F13 draws one motif (or one engineered artwork), cropped to what is drawn. Throws a readable error. */
async function drawMotif(request: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch("/api/draw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request }) });
  } catch {
    throw new Error("Can't reach the server to draw the graphic.");
  }
  const j = (await res.json().catch(() => ({}))) as { svg?: string; error?: string };
  if (!res.ok || !j.svg) throw new Error(j.error ?? `F13 couldn't draw it (${res.status}).`);
  return cropToContent(j.svg);
}

let groupSeq = 0;

/** place_graphic: F13 draws the motif once; it goes where the words say ("two flowers in the bottom left corner of the
 *  dress", "scatter stars across the skirt", "a rose at the waist"), that many times, at a size that reads, every
 *  copy kept on its piece. A drawn box (x, y) or a bare pieceId keep their old meaning. */
export async function placeGraphic(a: { prompt: string; pieceId?: string; x?: number; y?: number; widthCm?: number; where?: string; count?: number; size?: Spot["size"]; artwork?: boolean }): Promise<{ note?: string; error?: string }> {
  const s0 = store();
  const words = `${a.where ?? ""}`.trim();
  const spot0 = a.x == null && words ? parseSpot(words) : null;
  if (spot0 || a.artwork || (a.count ?? 1) > 1) {
    if (!PATTERN_GARMENTS.includes(s0.spec.garment) || !s0.pieces.length) return { error: "There is no pattern to place it on yet." };
    if (!s0.sketch) return { error: "There is no drawing yet." };
    const spot: Spot = { ...(spot0 ?? { count: 1, layout: "single", area: "garment", view: "front" }) } as Spot;
    if (a.count && a.count > 1) { spot.count = a.count; if (spot.layout === "single") spot.layout = "cluster"; }
    if (a.size) spot.size = a.size;
    if (a.widthCm) spot.widthCm = a.widthCm;
    if (a.artwork) { spot.artwork = true; spot.count = 1; spot.layout = "single"; }
    const motif = spot.artwork ? a.prompt : canonicalMotif(a.prompt);
    let svg: string;
    try { svg = await drawMotif(spot.artwork ? artworkRequest(a.prompt) : motifRequest(a.prompt)); }
    catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
    const s = store();
    const r = resolveSpot(spot, s.sketch!, s.pieces, { aspect: svgAspect(svg) });
    if (!r || !r.placements.length) return { error: `This ${s.spec.garment} has no ${spot.area === "garment" ? "piece" : spot.area} there to put it on.` };
    const gid = `pl${Date.now().toString(36)}${groupSeq++}`;
    const ids: string[] = [];
    store().beginStep(true);
    try {
      for (const q of r.placements) ids.push(store().addGraphic(q.pieceId, svg, { x: q.x, y: q.y, widthCm: q.widthCm, rotateDeg: q.rotateDeg, ...(spot.artwork ? { clip: true } : {}) }));
    } finally {
      store().endStep();
    }
    const label = spot.artwork ? "artwork" : motif.replace(/"/g, "");
    setRegion({
      labels: { ...region().labels, ...Object.fromEntries(ids.map((id) => [id, label])) },
      groups: ids.length > 1 ? { ...region().groups, ...Object.fromEntries(ids.map((id) => [id, gid])) } : region().groups,
      last: ids.at(-1) ?? null, selected: ids.length === 1 ? { pieceId: r.placements[0].pieceId, graphicId: ids[0] } : null, picked: null,
    });
    const n = ids.length;
    const what = spot.artwork ? `A placement artwork (${motif.replace(/^(a|an)\s+/i, "")}), ${cm(r.widthCm)} wide, cut by the piece edge,`
      : n > 1 ? `${numberWord(n)} ${plural(label)}, ${sizes(r.placements.map((q) => q.widthCm))},` : `A ${label}, ${cm(r.widthCm)},`;
    const short = spot.count > n ? ` (${n} fit, not ${spot.count})` : "";
    return { note: `${what} ${r.where}${short}${r.shrunk ? " (made smaller to fit the piece)" : ""}` };
  }
  // a drawn box or a named piece: B's default place, as before
  const before = new Set(allGraphics().map((x) => x.g.id));
  const pieceId = a.pieceId ?? s0.pieces.find((p) => /^(front_left|front|bodice_front)$/.test(p.id))?.id ?? s0.pieces[0]?.id ?? "";
  const piece0 = s0.pieces.find((p) => p.id === pieceId);
  const place = a.x != null && a.y != null ? { x: a.x, y: a.y, widthCm: a.widthCm ?? defaultWidth(piece0?.pattern ?? "") }
    : piece0 ? { widthCm: a.widthCm ?? defaultWidth(piece0.pattern) } : undefined;
  await editActions.place_graphic(a.prompt, pieceId, place);
  const added = allGraphics().filter((x) => !before.has(x.g.id)).at(-1);
  if (!added) return { error: store().error ?? "The graphic didn't come back." };
  setRegion({ labels: { ...region().labels, [added.g.id]: canonicalMotif(a.prompt).replace(/"/g, "") }, picked: null });
  const extra = apply(added.piece, added.g, {});
  const now = store().pieces.find((p) => p.id === added.piece.id)?.graphics.find((q) => q.id === added.g.id) ?? added.g;
  return { note: `A ${graphicLabel(added.g.id)}, ${cm(now.widthCm)}, on the ${added.piece.name.toLowerCase()}${extra ? ` (${extra})` : ""}` };
}

const sizes = (ws: number[]) => { const a = Math.round(Math.min(...ws)), b = Math.round(Math.max(...ws)); return a === b ? `${a} cm` : `${a}–${b} cm`; };
const numberWord = (n: number) => ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"][n] ?? String(n);

/** set_print with a zone ("the bottom half of the skirt", "a border along the hem", "only the left side"): F13 draws
 *  the repeat tile and it goes on just that zone of each part it covers (contract v2.5 Print.zone). */
export async function putZonedPrint(motif: string, zoneText: string): Promise<{ note?: string; error?: string }> {
  const s = store();
  if (!s.sketch) return { error: "There is no drawing yet." };
  const ask = parseZone(zoneText) ?? parseZone(`${zoneText} print`);
  if (!ask) return { error: `I couldn't tell which part of the garment "${zoneText}" means. Try "the bottom half of the skirt" or "a border along the hem".` };
  const zones = zonesFor(ask, s.sketch);
  if (!zones.length) return { error: `This ${s.spec.garment} has no ${ask.area} to print.` };
  const m = motif.trim().replace(/\s+(print|pattern)$/i, "");
  // a zone shows a part of the garment: its motifs must read at a glance, so bolder and larger than an all-over ditsy,
  // drawn on the part's own colour so the band sits in the fabric
  const ground = colorName(s.spec.colors[zones[0].part] ?? s.spec.colors.body ?? s.spec.colors.skirt ?? "#ffffff", "en");
  const many = /s$/.test(m) ? m : /y$/.test(m) ? m.replace(/y$/, "ies") : `${m}s`;
  const skin = skinOf(m);
  const request = skin ? skinRequest(skin).replace("all-over textile pattern", ask.border ? "horizontal border band" : "all-over textile pattern")
    : ask.border
    ? `a seamless repeating horizontal border band of ${many} side by side, bold and clearly drawn, on a ${ground} background, flat vector`
    : `a seamless repeating pattern tile of ${many}, bold and clearly drawn, evenly spaced, on a ${ground} background, flat vector`;
  store().setBusy("sketch", true);
  let svg: string;
  try {
    const res = await fetch("/api/draw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request }) }).catch(() => null);
    const j = (await res?.json().catch(() => ({}))) as { svg?: string; error?: string } | undefined;
    if (!res?.ok || !j?.svg) return { error: j?.error ?? `F13 couldn't draw the ${m} print.` };
    svg = j.svg;
  } finally {
    store().setBusy("sketch", false);
  }
  const { spec, setSpec } = store();
  const prints = { ...spec.prints };
  for (const { part, zone } of zones) {
    const ground = skin?.groundHex ?? spec.colors[part] ?? spec.colors.body ?? spec.colors.skirt ?? "#ffffff";
    prints[part] = { type: "f13", colors: [ground], widthCm: ask.border ? ZONE_TILE_CM * 1.4 : ZONE_TILE_CM, svg, motif: m, zone } as Print;
  }
  setSpec({ ...spec, prints });
  const names = zones.map((z) => z.part).join(" and ");
  const how = zones.length === 1 ? zoneWords(zones[0].zone) : zones.map((z) => `${z.part}: ${zoneWords(z.zone)}`).join("; ");
  const side = ask.hView ? ` (the ${ask.hView} side as you look at the front)` : "";
  return { note: `${cap(m)} print on the ${names}, ${how}${side}${ask.border ? ", as a border" : ""}` };
}
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** The router's extra tools (src/voice/router.ts dispatch hook). undefined = not ours. */
export async function dispatchGraphic(c: Call): Promise<string | null | undefined> {
  let r: { note?: string; error?: string } | undefined;
  switch (c.name) {
    case "set_print":
      if (!c.args.zone || c.args.type !== "motif") return undefined;
      r = await putZonedPrint(c.args.motif ?? "flower", c.args.zone);
      break;
    case "place_graphic": r = await placeGraphic(c.args); break;
    case "resize_graphic": r = resizeGraphic(c.args); break;
    case "move_graphic": r = moveGraphic(c.args); break;
    case "rotate_graphic": r = rotateGraphic(c.args); break;
    case "remove_graphic": r = removeGraphic(c.args); break;
    default: return undefined;
  }
  if (r.error) store().setError(r.error);
  lastNote = r.note ?? null;
  return null;
}
/** What the last graphic command did ("logo 9 cm → 11.3 cm"), for the plan card (read once). */
let lastNote: string | null = null;
export function takeGraphicNote(): string | null { const n = lastNote; lastNote = null; return n; }

// ---------- a drawn box ----------
const isPronoun = (p: string) => !p.trim();

/** The calls a sentence for a drawn box means (or a sentence for the model, with "here" made explicit). */
export function regionCalls(text: string, t: Target): { calls: Call[] } | { text: string } {
  const intent = regionCommand(text, t.where);
  if (intent.kind === "recolor") return { calls: [{ name: "recolor", args: { part: t.part, color: intent.hex, colorName: intent.name } }] };
  if (intent.kind === "model") return { text: intent.text };
  const inPlay = resolveGraphic(null);
  if (isPronoun(intent.prompt) && inPlay && (region().selected || region().last)) {
    return { calls: [{ name: "move_graphic", args: { target: region().labels[inPlay.g.id], region: { pieceId: t.pieceId, x: t.x, y: t.y, widthCm: t.widthCm } } }] };
  }
  return { calls: [{ name: "place_graphic", args: { prompt: intent.prompt || "the logo", pieceId: t.pieceId, x: t.x, y: t.y, widthCm: t.widthCm } }] };
}

let nextN = 1;
/** Run a sentence for the drawn box: the plan shows in the chat and the card; the box stays as a numbered pin. */
export async function runRegion(text: string, t: Target, source: "text" | "voice" = "text"): Promise<void> {
  const { runPlan } = await import("../agent/runner");
  const { routeText } = await import("../voice/router");
  const n = nextN++;
  const brief = store().brief;
  setRegion({ draft: null, mode: "off", regions: [...region().regions.filter((r) => r.brief === brief), { n, target: t, text, status: "working", at: Date.now(), brief }], open: null });
  const done = (status: "done" | "failed", note?: string) =>
    useRegion.setState((s) => ({ regions: s.regions.map((r) => (r.n === n ? { ...r, status, note } : r)) }));
  const plan = regionCalls(text, t);
  try {
    if ("calls" in plan) {
      const results = await runPlan(`“${text}” · ${t.where}`, plan.calls, { source });
      const bad = results.find((r) => !r.ok);
      done(bad ? "failed" : "done", bad ? bad.error : results.map((r) => r.note).filter(Boolean).join(" · "));
    } else {
      store().setError(null);
      await routeText(plan.text, { source });
      const e = store().error;
      done(e ? "failed" : "done", e ?? plan.text);
    }
  } catch (e) {
    done("failed", e instanceof Error ? e.message : String(e));
  }
}

/** Colour words are shared with the card's hint. */
export { colourIn };

/** A drag on the sketch's handles: the new place, kept on the piece, as one undo step. */
export function setGraphicPlace(pieceId: string, graphicId: string, want: { x: number; y: number; widthCm: number; rotateDeg: number }): string {
  const piece = store().pieces.find((p) => p.id === pieceId);
  const g = piece?.graphics.find((x) => x.id === graphicId);
  if (!piece || !g) return "";
  store().beginStep(true);
  try {
    // dropped over another piece on this view (the skirt -> the bodice): it moves onto that piece, same size
    // a move never changes size: if it can't fit there at this size, it stops at the seam on its own piece
    const other0 = dropTarget(piece, want.x, want.y);
    const other = other0 && (g.clip || !fit(other0.piece, { x: other0.x, y: other0.y, widthCm: want.widthCm, aspect: svgAspect(g.svg), rotateDeg: want.rotateDeg }).shrunk) ? other0 : null;
    if (other) {
      const label = graphicLabel(g.id);
      store().removeGraphic(piece.id, g.id);
      const id = store().addGraphic(other.piece.id, g.svg, { x: other.x, y: other.y, widthCm: want.widthCm, rotateDeg: Math.round(want.rotateDeg), ...(g.clip ? { clip: true } : {}) });
      const { labels, groups } = region();
      const { [g.id]: _old, ...rest } = groups;
      setRegion({ labels: { ...labels, [id]: label }, groups: groups[g.id] ? { ...rest, [id]: groups[g.id] } : rest, picked: id });
      const placed = store().pieces.find((p) => p.id === other.piece.id)!;
      const e = apply(placed, placed.graphics.find((x) => x.id === id)!, {});
      return `moved onto the ${other.piece.name.toLowerCase()}${e ? `, ${e}` : ""}`;
    }
    // a drag moves; only the corner handles resize (they change want.widthCm on purpose)
    return apply(piece, g, { ...want, rotateDeg: Math.round(want.rotateDeg) });
  } finally {
    store().endStep();
  }
}

/** The piece a graphic dropped at (x, y) on `from` really lands on, when that spot is off `from` and over another
 *  piece on the sketch's current view; with its spot in that piece's cm. null = it stays on `from`. */
function dropTarget(from: Piece, x: number, y: number): { piece: Piece; x: number; y: number } | null {
  const { sketch, pieces } = store();
  if (!sketch) return null;
  const [x0, y0, x1, y1] = from.bbox;
  const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1 && insidePoly(from.outline, x, y);
  if (inside) return null;
  const view = sketchUi().view === "back" ? "back" : "front";
  const f0 = graphicFrame(sketch, pieces, from, view);
  if (!f0) return null;
  const at = f0.toSvg({ x, y, widthCm: 0 });
  for (const p of pieces) {
    if (p.id === from.id || /sleeve|cuff|collar|binding|placket|belt|waistband/.test(p.pattern) !== /sleeve|cuff|collar|binding|placket|belt|waistband/.test(from.pattern)) continue;
    const f = graphicFrame(sketch, pieces, p, view);
    if (!f) continue;
    const c = f.fromSvg(at.cx, at.cy, 0);
    if (c.x >= p.bbox[0] && c.x <= p.bbox[2] && c.y >= p.bbox[1] && c.y <= p.bbox[3] && insidePoly(p.outline, c.x, c.y)) return { piece: p, x: c.x, y: c.y };
  }
  return null;
}
function insidePoly(o: [number, number][], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
    const [xi, yi] = o[i], [xj, yj] = o[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) c = !c;
  }
  return c;
}
