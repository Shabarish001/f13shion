// Autosave the current design in this browser (localStorage), so a mistaken refresh does not lose it. Saves the brief,
// the F13 drawing and the spec (the pattern is rebuilt from them at the default size; hand edits are not kept).
// A refresh on a work screen (/sketch, /pattern, /studio) brings it back at once; the start page offers "Continue"
// instead, so starting fresh stays fresh (and a new design is not stacked on an old one). Owned by A (Glass UI).
import { useStore } from "../store";

const KEY = "f13shion.design.v1";
interface Saved { brief: string; sketch: NonNullable<ReturnType<typeof useStore.getState>["sketch"]>; spec: ReturnType<typeof useStore.getState>["spec"]; at: number }

export function savedDesign(): Saved | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return d?.brief && d.sketch?.svg && d.spec ? d : null;
  } catch { return null; }
}

export function restoreSaved(): boolean {
  const d = savedDesign();
  if (!d || useStore.getState().brief) return false;
  useStore.setState({ brief: d.brief, sketch: d.sketch });
  useStore.getState().setSpec(d.spec);
  return true;
}

export function installAutosave(): () => void {
  if (location.pathname.replace(/\/$/, "") !== "") restoreSaved();
  let t: ReturnType<typeof setTimeout> | undefined;
  const unsub = useStore.subscribe((s, prev) => {
    if (s.brief === prev.brief && s.sketch === prev.sketch && s.spec === prev.spec) return;
    if (s.busy.sketch || !s.brief || !s.sketch) return;
    clearTimeout(t);
    t = setTimeout(() => {
      const st = useStore.getState();
      try { localStorage.setItem(KEY, JSON.stringify({ brief: st.brief, sketch: st.sketch, spec: st.spec, at: Date.now() })); }
      catch { /* full or blocked: skip */ }
    }, 800);
  });
  return () => { clearTimeout(t); unsub(); };
}
