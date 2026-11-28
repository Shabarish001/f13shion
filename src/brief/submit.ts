// The one send handler for the command bar. Before a design exists every text is a new design; after that
// the edit loop's router decides: an edit is applied there ("handled"), a new garment goes to runDesign.
import { runDesign, runImport } from "../pipeline";
import { store } from "../store";
import { routeText } from "../voice/router";
import { briefUi } from "./ui";

/** True while a design, an edit or an import is running: the bar takes no new input then. */
export function isBusy(): boolean {
  const { busy } = store();
  return busy.sketch || busy.spec || briefUi().task !== null;
}

export async function submitText(text: string): Promise<void> {
  const t = text.trim();
  if (!t || isBusy()) return;
  if (!store().brief) return runDesign(t);
  briefUi().setTask("routing");
  store().setError(null);
  let route: Awaited<ReturnType<typeof routeText>>;
  try {
    route = await routeText(t);
  } catch (e) {
    store().setError(`Couldn't apply that: ${e instanceof Error ? e.message : String(e)}`);
    return;
  } finally {
    briefUi().setTask(null);
  }
  if (route === "new-design") await runDesign(t);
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
