// The graphic commands on the store, and a box drawn on the sketch turned into a plan.
//   resize / move / rotate / remove a placed graphic (by label, id, the selected or the last placed one), always kept
//   on its piece (place.ts fit) so the pattern, the 3D and the factory pack follow with real sizes in cm.
//   runRegion: "put the logo here" / "make this area navy" / "add a pocket here" for a drawn box, run as a co-pilot plan
//   (one undo step, shown in the chat), with the box kept as a numbered pin.
import type { Graphic, Piece } from "../contract";
import { store } from "../store";
import { editActions } from "../voice/actions";
import { canonicalMotif, type Call } from "../voice/tools";
import { svgAspect } from "../sketch/graphics";
import { sketchUi } from "../sketch/state";
import { areaCentreX, defaultWidth, fit } from "./place";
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
function apply(piece: Piece, g: Graphic, want: { x?: number; y?: number; widthCm?: number; rotateDeg?: number }): string {
  const next = { x: want.x ?? g.x, y: want.y ?? g.y, widthCm: want.widthCm ?? g.widthCm, rotateDeg: want.rotateDeg ?? g.rotateDeg };
  const f = fit(piece, { ...next, aspect: svgAspect(g.svg) });
  store().updateGraphic(piece.id, g.id, { x: f.x, y: f.y, widthCm: f.widthCm, rotateDeg: next.rotateDeg });
  setRegion({ selected: { pieceId: piece.id, graphicId: g.id }, last: g.id });
  const notes: string[] = [];
  if (f.shrunk) notes.push(`${cm(f.widthCm)} is the most that fits there`);
  else if (f.moved) notes.push("kept off the seams");
  return notes.join(", ");
}

/** The view a piece shows on: front pieces +x is the viewer's right on the front view, back pieces mirror it. */
const screenDir = (p: Piece) => (/(^|_)back\b|yoke/.test(p.pattern) ? -1 : 1);

const missing = () => store().pieces.length ? "There is no graphic on the garment yet. Draw a box on the sketch and say “put the logo here”." : "There is no pattern yet.";

export function resizeGraphic(a: { target?: string; factor?: number; widthCm?: number }): { note?: string; error?: string } {
  const hit = resolveGraphic(a.target);
  if (!hit) return { error: missing() };
  const { piece, g } = hit;
  const w = a.widthCm ?? g.widthCm * (a.factor ?? 1.25);
  const extra = apply(piece, g, { widthCm: Math.max(1, w) });
  const now = store().pieces.find((p) => p.id === piece.id)?.graphics.find((x) => x.id === g.id);
  return { note: `${graphicLabel(g.id)} ${cm(g.widthCm)} → ${cm(now?.widthCm ?? w)}${extra ? ` (${extra})` : ""}` };
}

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

export function moveGraphic(a: { target?: string; dx?: number; dy?: number; to?: Placement; centre?: boolean; region?: { pieceId: string; x: number; y: number; widthCm?: number } }): { note?: string; error?: string } {
  const hit = resolveGraphic(a.target);
  if (!hit) return { error: missing() };
  const { piece, g } = hit;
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

/** place_graphic, with a spot from a drawn box: F13 draws the motif, it goes on the piece and is kept on it. */
export async function placeGraphic(a: { prompt: string; pieceId: string; x?: number; y?: number; widthCm?: number }): Promise<{ note?: string; error?: string }> {
  const before = new Set(allGraphics().map((x) => x.g.id));
  const piece0 = store().pieces.find((p) => p.id === a.pieceId);
  const place = a.x != null && a.y != null ? { x: a.x, y: a.y, widthCm: a.widthCm ?? defaultWidth(piece0?.pattern ?? "") }
    : piece0 ? { widthCm: defaultWidth(piece0.pattern) } : undefined;
  await editActions.place_graphic(a.prompt, a.pieceId, place);
  const added = allGraphics().filter((x) => !before.has(x.g.id)).at(-1);
  if (!added) return { error: store().error ?? "The graphic didn't come back." };
  setRegion({ labels: { ...region().labels, [added.g.id]: canonicalMotif(a.prompt).replace(/"/g, "") } });
  const extra = apply(added.piece, added.g, {});
  const now = store().pieces.find((p) => p.id === added.piece.id)?.graphics.find((q) => q.id === added.g.id) ?? added.g;
  return { note: `${graphicLabel(added.g.id)} ${cm(now.widthCm)} on the ${added.piece.name.toLowerCase()}${extra ? ` (${extra})` : ""}` };
}

/** The router's extra tools (src/voice/router.ts dispatch hook). undefined = not ours. */
export async function dispatchGraphic(c: Call): Promise<string | null | undefined> {
  let r: { note?: string; error?: string } | undefined;
  switch (c.name) {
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
    return apply(piece, g, { ...want, rotateDeg: Math.round(want.rotateDeg) });
  } finally {
    store().endStep();
  }
}
