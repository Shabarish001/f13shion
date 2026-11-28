// The audience's requests on the presenter's laptop. They wait in the relay (server/live.ts); nothing reaches the
// garment until the presenter approves. Approving calls the app's own place_graphic: F13 draws the motif, the
// pattern places it, the 3D shows it, and the live relay sends it to every phone.
import { create } from "zustand";
import { useStore } from "../store";
import { drapeSource } from "../three/sync";

export const RELAY = `http://127.0.0.1:${import.meta.env.VITE_LIVE_UPLOAD_PORT ?? 8798}`;

export interface AudienceRequest { id: string; text: string; zone: "chest" | "back" | "sleeve"; at: string }

export const useAudience = create<{
  waiting: AudienceRequest[];
  drawing: string | null;          // the id being drawn: one at a time
  problem: string;
  latest: string | null;           // the last approved request that is on the garment
}>(() => ({ waiting: [], drawing: null, problem: "", latest: null }));

/** Which pattern piece each zone means: the first of these the garment has (a pullover has a single "front"). */
const PIECES: Record<AudienceRequest["zone"], string[]> = {
  chest: ["front_left", "front", "bodice_front", "bodice_front_left"], back: ["back", "bodice_back", "bodice_back_left"], sleeve: ["sleeve_left"],
};

/** The graphic each piece got from the audience: the next one on that piece takes its place. */
const theirs = new Map<string, string>();

const decided = new Set<string>();       // answered here; the relay may still list them for a moment

export async function refreshRequests() {
  const r = await fetch(`${RELAY}/live/suggestions`, { signal: AbortSignal.timeout(2000) });
  if (!r.ok) return;                     // a relay started before this feature
  const { waiting } = (await r.json()) as { waiting: AudienceRequest[] };
  useAudience.setState({ waiting: waiting.filter((w) => !decided.has(w.id)) });
}

async function done(id: string) {
  decided.add(id);
  useAudience.setState((s) => ({ waiting: s.waiting.filter((w) => w.id !== id) }));
  await fetch(`${RELAY}/live/suggestions/done`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })
    .catch(() => console.warn("[audience] the relay did not hear that this request is done"));
}

export function skip(request: AudienceRequest) {
  useAudience.setState({ problem: "" });
  void done(request.id);
}

export async function approve(request: AudienceRequest) {
  if (useAudience.getState().drawing) return;
  const { spec, pieces, measurements } = useStore.getState();
  // a drawing is seen only where the 3D wears the pattern's own pieces; elsewhere it would vanish
  if (drapeSource(spec, pieces, measurements) !== "exact") return useAudience.setState({ problem: "Drawings show on shirts only for now. Switch to a shirt, then approve." });
  const piece = PIECES[request.zone].find((id) => pieces.some((p) => p.id === id));
  if (!piece) return useAudience.setState({ problem: `This garment has no ${request.zone}. Change the design or skip.` });
  const graphics = () => useStore.getState().pieces.find((p) => p.id === piece)?.graphics.map((g) => g.id) ?? [];
  const before = new Set(graphics());
  useAudience.setState({ drawing: request.id, problem: "" });
  try {
    useStore.getState().setError(null);
    await useStore.getState().place_graphic(request.text, piece);     // never rejects: a failure goes to store.error
    const added = graphics().find((id) => !before.has(id));
    if (!added) return useAudience.setState({ problem: useStore.getState().error ?? "F13 could not draw it. Try again or skip." });
    const previous = theirs.get(piece);
    if (previous && graphics().includes(previous)) useStore.getState().removeGraphic(piece, previous);
    theirs.set(piece, added);
    useAudience.setState({ latest: request.text });
    await done(request.id);
  } finally {
    useAudience.setState({ drawing: null });
  }
}
