// The one send handler for the command bar. Phase 3 (edit loop) routes edit commands through here.
import { runDesign } from "../pipeline";
import { store } from "../store";

export async function submitText(text: string): Promise<void> {
  const t = text.trim();
  if (!t) return;
  const { busy } = store();
  if (busy.sketch || busy.spec) return; // one design at a time
  await runDesign(t);
}
