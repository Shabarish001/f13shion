// A's edit actions (the store's change_design, recolor, place_graphic call these). They never reject: a failure
// goes to store.error (and the router's toast), so buttons and voice leave the app usable.
import type { PartName, Spec } from "../contract";
import { store } from "../store";
import { recolorPart } from "../sketch/actions";
import { briefToRequest } from "../sketch/generate";
import { indexParts } from "../sketch/indexParts";
import { requestSpec } from "../spec/generate";

async function post<T>(url: string, body: unknown, what: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error(`Can't reach the server for ${what}. Is \`npm run dev\` running?`);
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `${what} failed (${res.status}).`);
  return j as T;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The F13 request the current sketch was drawn from (older sketches have none: rebuild it from the brief). */
function currentRequest(): string {
  const s = store();
  return s.sketch?.request || briefToRequest(s.brief || s.spec.brief);
}

/** change_design: fold the change into the full brief + F13 request, redraw, re-read the spec. */
async function change_design(change: string): Promise<void> {
  const s = store();
  if (s.busy.sketch || s.busy.spec) {
    s.setError("Still drawing the last change. Try again in a moment.");
    return;
  }
  s.setError(null);
  s.beginStep();
  const prevSpec = s.spec;
  try {
    s.setBusy("sketch", true);
    const rev = await post<{ brief: string; request: string; keepColors: boolean }>(
      "/api/command/revise",
      { brief: s.brief || s.spec.brief, request: currentRequest(), change, garment: s.spec.garment },
      "the design change",
    );
    const { svg } = await post<{ svg: string }>("/api/draw", { request: rev.request }, "drawing");
    const parts = indexParts(svg);
    store().setBrief(rev.brief);
    store().setSketch({ svg, parts, source: "f13", request: rev.request });
    store().setBusy("sketch", false);
    store().setBusy("spec", true);
    const { spec, warning } = await requestSpec(rev.brief, parts);
    if (warning) store().setError(warning);
    else store().setSpec(rev.keepColors ? keepUserColors(spec, prevSpec, Object.keys(parts) as PartName[]) : spec);
  } catch (e) {
    store().setError(message(e));
  } finally {
    store().setBusy("sketch", false);
    store().setBusy("spec", false);
    store().endStep();
  }
}

/** A structural change ("mandarin collar") keeps the colours and prints the user chose for parts that still exist. */
function keepUserColors(next: Spec, prev: Spec, parts: PartName[]): Spec {
  const keep = new Set<PartName>([...parts, ...(Object.keys(next.colors) as PartName[]), "body"]);
  const pick = <T,>(r: Partial<Record<PartName, T>>) =>
    Object.fromEntries(Object.entries(r).filter(([p]) => keep.has(p as PartName))) as Partial<Record<PartName, T>>;
  return { ...next, colors: { ...next.colors, ...pick(prev.colors) }, prints: { ...next.prints, ...pick(prev.prints) } };
}

function recolor(part: PartName, color: string): void {
  recolorPart(part, color);
}

/** place_graphic: F13 draws the motif alone, then B's addGraphic puts it on the piece. */
async function place_graphic(prompt: string, pieceId: string): Promise<void> {
  const s = store();
  if (!s.pieces.some((p) => p.id === pieceId)) {
    s.setError(`There is no pattern piece "${pieceId}" to put ${prompt} on.`);
    return;
  }
  try {
    const request = `${prompt}, a single isolated motif, centered, flat vector graphic, no garment, no background`;
    const { svg } = await post<{ svg: string }>("/api/draw", { request }, "drawing the graphic");
    store().beginStep(true);
    try {
      store().addGraphic(pieceId, svg);
    } finally {
      store().endStep();
    }
  } catch (e) {
    store().setError(message(e));
  }
}

export const editActions = { change_design, recolor, place_graphic };
