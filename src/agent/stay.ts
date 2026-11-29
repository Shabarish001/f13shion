// Where a plan step runs: the rule that keeps the user on the screen they work on.
//   On /studio or /pattern an edit (recolor, print, graphic, redraw, comment, size, version restore) applies right
//   there; the sketch updates in the background and the card says "Sketch updated · View". Only a step that exists on
//   one screen alone (sketch_view, compare_versions, simulate, ...) or an explicit navigate moves the user.
// Pure: src/voice/context.check.ts tests it.
import { TOOL_META, type Call, type Screen } from "../voice/tools";

const WORK: readonly Screen[] = ["studio", "pattern"];
/** Steps that change the design (or its history): they never take the user away from studio or pattern. */
const STAYS = new Set<Call["name"]>(["use_version", "comment"]);

/** The screen to switch to before the step, or null to stay where the user is. */
export function screenFor(c: Call, current: Screen, stayOn?: Screen): Screen | null {
  const meta = TOOL_META[c.name];
  if (!meta?.shows || meta.shows.includes(current) || current === stayOn) return null;
  if (WORK.includes(current) && c.name !== "new_design" && (meta.kind === "edit" || meta.kind === "slow" || STAYS.has(c.name))) return null;
  return meta.shows[0];
}

/** Steps whose result also (or only) shows on the sketch: off the sketch they leave a "Sketch updated · View" notice. */
export const SKETCH_NOTICE = new Set<string>(["recolor", "set_print", "place_graphic", "resize_graphic", "move_graphic", "rotate_graphic", "remove_graphic", "change_design", "comment", "use_version"]);

const ASKS_SCREEN = /\b(show|go|open|take me|switch|back to|see|view|look|navigate|zeig|geh|öffne|wechsle|zurück|mu[eé]stra|ve a|abre|vuelve|ir a|ver)\b/i;
/** The router's plan, minus a navigate the user never asked for while they work on the studio or the pattern. */
export function keepScreen(text: string, calls: Call[], current: Screen | undefined): Call[] {
  if (!current || !WORK.includes(current) || ASKS_SCREEN.test(text)) return calls;
  const kept = calls.filter((c) => !(c.name === "navigate" && c.args.screen !== current));
  return kept.length ? kept : calls;
}
