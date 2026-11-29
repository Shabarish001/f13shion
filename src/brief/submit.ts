// The one send handler for the command bar. Before a design exists every text is a new design; after that
// the edit loop's router decides: an edit is applied there ("handled"), a new garment goes to runDesign.
import { runDesign, runImport } from "../pipeline";
import { store } from "../store";
import { routeText, STOP_PLAN } from "../voice/router";
import { useChat } from "../assistant/chat";
import { briefUi } from "./ui";
import { cancel, enqueue, isAgentBusy } from "../agent/runner";
import { useAgent } from "../agent/state";

/** True while a design, an edit or an import is running: the bar takes no new input then. */
export function isBusy(): boolean {
  const { busy } = store();
  return busy.sketch || busy.spec || briefUi().task !== null;
}

/** Send a line to the co-pilot. While a plan, a redraw or the router is busy it is queued (the plan card shows it as
 *  "Next") and runs when the current work is done: nothing typed or said is dropped. */
export async function submitText(text: string, source: "text" | "voice" = "text"): Promise<void> {
  const t = text.trim();
  if (!t) return;
  // what was typed or said shows at once as the user's line in every chat (the router doesn't log it until the plan ends)
  const chat = useChat.getState();
  chat.setInterim("you", null);
  if (store().brief && !chat.hasRecentYou(t)) chat.add({ who: "you", text: t });
  if (!store().brief) { if (!isBusy()) await runDesign(t); return; }
  if (STOP_PLAN.test(t) && isAgentBusy()) { cancel("said stop"); return; }
  if (isBusy() || isAgentBusy()) { enqueue(t); watchQueue(); return; }
  briefUi().setTask("routing");
  store().setError(null);
  let route: Awaited<ReturnType<typeof routeText>>;
  try {
    route = await routeText(t, { source });
  } catch (e) {
    store().setError(`Couldn't apply that: ${e instanceof Error ? e.message : String(e)}`);
    return;
  } finally {
    briefUi().setTask(null);
  }
  if (route === "new-design") await runDesign(t);
}

// Queued lines run, in order, as soon as nothing is busy (the plan before them, a redraw, the router).
let watching = false;
function watchQueue() {
  if (watching) return;
  watching = true;
  const tick = () => {
    const q = useAgent.getState().queue;
    if (!q.length) { watching = false; return; }
    if (isBusy() || isAgentBusy()) { setTimeout(tick, 150); return; }
    useAgent.setState({ queue: q.slice(1) });
    void submitText(q[0]).finally(() => setTimeout(tick, 0));
  };
  setTimeout(tick, 150);
}

/** Start a brand-new design, skipping the router (example chips). */
export async function newDesign(text: string): Promise<void> {
  if (!text.trim() || isBusy()) return;
  await runDesign(text.trim());
}

/** Import a sketch or photo. The file must already be checked with checkImportFile(). */
export async function importFile(file: File): Promise<void> {
  if (isBusy()) return;
  const before = store().brief;
  briefUi().setTask("importing");
  try {
    await runImport(file);
  } finally {
    briefUi().setTask(null);
  }
  // Show the brief that was read from the image, so the user can see and edit it. (The spec stage may
  // still warn after this; the sketch and brief are already in.)
  const read = store().brief;
  if (read && read !== before) briefUi().setDraft(read);
}
