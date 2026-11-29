// Plugs the region tool and the graphic commands into the router (src/voice/router.ts hooks) and keeps the region
// state in step with the design. Called once from the app shell.
import { store, useStore } from "../store";
import { provideHooks } from "../voice/router";
import { STOP_PLAN } from "../voice/router";
import type { Call } from "../voice/tools";
import { graphicCommand, type GraphicOp } from "./intent";
import { placementPlan } from "./plan";
import { dispatchGraphic, resolveGraphic, runRegion } from "./ops";
import { region, setRegion } from "./state";
import { useVersions } from "../versions/store";

const UNDO = /^\s*(undo|go back|rückgängig|zurück|deshacer)\b/i;

export function opCall(op: GraphicOp, target: string | null): Call {
  const t = target ?? undefined;
  switch (op.op) {
    case "resize": return { name: "resize_graphic", args: { target: t, factor: op.factor, widthCm: op.widthCm } };
    case "move": return { name: "move_graphic", args: { target: t, dx: op.dx, dy: op.dy, to: op.to, centre: op.centre, steps: op.steps } };
    case "rotate": return { name: "rotate_graphic", args: { target: t, deg: op.deg, absolute: op.absolute } };
    case "remove": return { name: "remove_graphic", args: { target: t } };
  }
}

/** The graphic plan for a sentence, or null (then the model routes it as usual). */
export function graphicPlan(text: string): Call[] | null {
  if (!resolveGraphic(null)) return null;
  // "make the print thicker" is about the fabric print, not a graphic (src/voice/context.ts printTweakPlan)
  if (/\b(print|pattern|stripes|spots|rosettes|markings)\b/i.test(text) && Object.values(store().spec.prints).some((p) => p?.type === "f13")) return null;
  const { labels, selected, last } = region();
  // after a reload the labels are gone: the motifs' own words still name them ("flower")
  const named = [...new Set(Object.values(labels))];
  const cmd = graphicCommand(text, named.length ? named : ["logo", "flower", "bee", "star", "heart", "graphic"], Boolean(selected || last) || /\b(them|they|those|these)\b/i.test(text));
  if (!cmd) return null;
  // name the graphic it acts on ("Resize logo"), so the card and the voice say what moves
  const hit = resolveGraphic(cmd.target);
  const name = cmd.target ?? (hit ? labels[hit.g.id] ?? null : null);
  return cmd.ops.map((o) => opCall(o, name));
}

let installed = false;
export function installRegion() {
  if (installed) return;
  installed = true;
  provideHooks({
    dispatch: dispatchGraphic,
    route: async (text, source) => {
      if (STOP_PLAN.test(text) || UNDO.test(text)) return false;
      const draft = region().draft;
      if (draft) { await runRegion(text, draft, source === "voice" ? "voice" : "text"); return true; }
      // a new motif somewhere named or a print on part of the garment, before "move them right"-style edits
      const calls = placementPlan(text) ?? graphicPlan(text);
      if (!calls) return false;
      const { runPlan } = await import("../agent/runner");
      await runPlan(`“${text}”`, calls, { source, routeMs: 0, model: "local" });
      return true;
    },
  });
  // A new design: its boxes and the selection go; a removed graphic can't stay selected.
  useStore.subscribe((s, prev) => {
    if (s.brief !== prev.brief) setRegion({ draft: null, open: null, selected: null, last: null, regions: region().regions.filter((r) => r.brief === s.brief) });
    if (s.pieces !== prev.pieces) {
      const sel = region().selected;
      if (sel && !s.pieces.some((p) => p.id === sel.pieceId && p.graphics.some((g) => g.id === sel.graphicId))) setRegion({ selected: null });
    }
  });
  // comment mode (key C) and region mode exclude each other
  useVersions.subscribe((s, prev) => { if (s.mode === "comment" && prev.mode !== "comment" && region().mode === "region") setRegion({ mode: "off", draft: null }); });
  (window as unknown as { __region?: unknown }).__region = { state: region, set: setRegion, store };
}
