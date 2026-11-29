// A's edit actions (the store's change_design, recolor, place_graphic call these). They never reject: a failure
// goes to store.error (and the router's toast), so buttons and voice leave the app usable.
import { PATTERN_GARMENTS, type Garment, type Graphic, type PartName } from "../contract";
import { canonicalMotif, motifRequest } from "./tools";
import { mergeSpec, specFacts } from "./merge";
import { store } from "../store";
import { recolorPart } from "../sketch/actions";
import { briefToRequest } from "../sketch/generate";
import { indexParts } from "../sketch/indexParts";
import { cropToContent } from "../sketch/graphics";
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
    const rev = await post<{ brief: string; request: string; changed: string[]; keepColors: boolean }>(
      "/api/command/revise",
      { brief: s.brief || s.spec.brief, request: currentRequest(), change, garment: s.spec.garment, spec: specFacts(s.spec) },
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
    else store().setSpec(mergeSpec(prevSpec, spec, rev.changed ?? [], rev.keepColors, Object.keys(parts) as PartName[]));
  } catch (e) {
    store().setError(message(e));
  } finally {
    store().setBusy("sketch", false);
    store().setBusy("spec", false);
    store().endStep();
  }
}

function recolor(part: PartName, color: string): void {
  recolorPart(part, color);
}

const garmentPlural = (g: Garment) =>
  ({ dress: "dress", skirt: "skirt", trousers: "trouser", shorts: "shorts", "t-shirt": "t-shirt", jumpsuit: "jumpsuit" } as Record<string, string>)[g] ?? g;

/** place_graphic: F13 draws the motif alone, then B's addGraphic puts it on the piece. `place`: where and how big (cm),
 *  from a box drawn on the sketch (src/region); else B's default for the piece. */
async function place_graphic(prompt: string, pieceId: string, place?: Partial<Omit<Graphic, "id" | "svg">>): Promise<void> {
  const s = store();
  if (!PATTERN_GARMENTS.includes(s.spec.garment)) {
    s.setError(`Graphics go on pattern pieces, and ${garmentPlural(s.spec.garment)} patterns aren't ready yet. Try it on a shirt.`);
    return;
  }
  if (!s.pieces.some((p) => p.id === pieceId)) {
    s.setError(`Couldn't find where to put the ${canonicalMotif(prompt)}. Try "on the chest", "on the back" or "on the sleeve".`);
    return;
  }
  try {
    const request = motifRequest(prompt);
    const { svg } = await post<{ svg: string }>("/api/draw", { request }, "drawing the graphic");
    store().beginStep(true);
    try {
      store().addGraphic(pieceId, cropToContent(svg), place);   // sized by what is drawn, not F13's margins
    } finally {
      store().endStep();
    }
  } catch (e) {
    store().setError(message(e));
  }
}

export const editActions = { change_design, recolor, place_graphic };
