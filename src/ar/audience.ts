// The review room on the designer's laptop. Change requests and votes arrive through the relay (server/live.ts);
// nothing reaches the garment until the designer approves. An approved drawing calls the app's own place_graphic;
// any other change goes through submitText, the command bar's own send, so everything the app understands (colour,
// size, collar, sleeves, pocket, print...) works. The 3D shows it and the live relay sends it to every phone.
import { create } from "zustand";
import { isBusy, submitText } from "../brief/submit";
import { useStore } from "../store";
import { drapeSource } from "../three/sync";
import { routeText, useEditLog } from "../voice/router";

export const RELAY = `http://127.0.0.1:${import.meta.env.VITE_LIVE_UPLOAD_PORT ?? 8798}`;

export interface AudienceRequest { id: string; text: string; at: string }
export interface Vote { id: string; options: string[]; votes: number[]; open: boolean; winner: number | null }

export const useAudience = create<{
  waiting: AudienceRequest[];
  vote: Vote | null;               // the vote on the phones, or the last one
  approved: number;                // changes approved since the relay started
  votes: number;                   // votes since then
  applying: string | null;         // the id of the request or vote being applied: one change at a time
  problem: string;
  latest: string | null;           // the last approved drawing that is on the garment
}>(() => ({ waiting: [], vote: null, approved: 0, votes: 0, applying: null, problem: "", latest: null }));

const decided = new Set<string>();       // answered here; the relay may still list them for a moment

/** What the relay says about the room (its answer to /live/version and to every decision). */
function take(room: { poll?: Vote | null; approved?: number; votes?: number }) {
  if (room.approved === undefined) return;       // a relay started before this feature
  useAudience.setState({ vote: room.poll ?? null, approved: room.approved, votes: room.votes ?? 0 });
}

export async function refreshRequests() {
  const ask = async (path: string) => {
    const r = await fetch(`${RELAY}${path}`, { signal: AbortSignal.timeout(2000) });
    return r.ok ? r.json() : null;
  };
  const [list, room] = await Promise.all([ask("/live/suggestions"), ask("/live/version")]);
  if (list) useAudience.setState({ waiting: (list.waiting as AudienceRequest[]).filter((w) => !decided.has(w.id)) });
  if (room) take(room);
}

async function tell(path: string, body: object): Promise<boolean> {
  try {
    const r = await fetch(`${RELAY}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(3000) });
    if (!r.ok) return false;
    take(await r.json());
    return true;
  } catch {
    return false;
  }
}

const forget = (id: string) => {
  decided.add(id);
  useAudience.setState((s) => ({ waiting: s.waiting.filter((w) => w.id !== id) }));
};

export function skip(request: AudienceRequest) {
  useAudience.setState({ problem: "" });
  forget(request.id);
  void tell("/live/suggestions/done", { id: request.id });
}

// ---------- a drawing: "add a dragon on the back" ----------

type Zone = "chest" | "back" | "sleeve";

/** Which pattern piece each zone means: the first of these the garment has (a pullover has a single "front"). */
const PIECES: Record<Zone, string[]> = {
  chest: ["front_left", "front", "bodice_front", "bodice_front_left"], back: ["back", "bodice_back", "bodice_back_left"], sleeve: ["sleeve_left"],
};

const DRAWING = /^(?:please\s+|can you\s+|could you\s+)?(?:add|put|place|draw|print)\s+(.+?)\s+(?:on|onto)\s+(?:(?:the|its|my|a|one)\s+)?(?:(?:left|right)\s+)?(front|chest|back|sleeves?|arm|shirt|garment|it)(?:\s+of\s+(?:the\s+)?(?:shirt|garment))?(?:[\s,]+please)?[\s.!]*$/i;
/** "add a pocket on the chest" or "put stripes on the sleeves" change the garment itself: those are not drawings. */
const GARMENT_WORDS = /\b(pockets?|collars?|cuffs?|buttons?|zips?|zippers?|hoods?|sleeves?|belts?|linings?|pleats?|seams?|ruffles?|frills?|lace|slits?|straps?|plackets?|stripes?|dots?|checks?|plaid|patterns?|prints?|colou?rs?)\b/i;
const A_COLOUR = /^(?:(?:a|some|more|dark|light)\s+)*(?:red|blue|navy|green|black|white|yellow|pink|purple|orange|brown|grey|gray|beige)$/i;

/** The motif and where it goes, when the request asks for a drawing; null for every other change. */
export function asDrawing(text: string): { motif: string; zone: Zone } | null {
  const m = DRAWING.exec(text.trim());
  if (!m || GARMENT_WORDS.test(m[1]) || A_COLOUR.test(m[1])) return null;
  const place = m[2].toLowerCase();
  return { motif: m[1], zone: place === "back" ? "back" : /sleeve|arm/.test(place) ? "sleeve" : "chest" };
}

/** The graphic each piece got from the room: the next one on that piece takes its place. */
const theirs = new Map<string, string>();

/** F13 draws it, the pattern places it. Returns why it did not happen, or null. */
async function draw({ motif, zone }: { motif: string; zone: Zone }): Promise<string | null> {
  const { spec, pieces, measurements } = useStore.getState();
  // a drawing is seen only where the 3D wears the pattern's own pieces; elsewhere it would vanish
  if (drapeSource(spec, pieces, measurements) !== "exact") return "Drawings show on shirts only for now. Switch to a shirt, then approve.";
  const piece = PIECES[zone].find((id) => pieces.some((p) => p.id === id));
  if (!piece) return `This garment has no ${zone}. Change the design or skip.`;
  const graphics = () => useStore.getState().pieces.find((p) => p.id === piece)?.graphics.map((g) => g.id) ?? [];
  const before = new Set(graphics());
  useStore.getState().setError(null);
  await useStore.getState().place_graphic(motif, piece);     // never rejects: a failure goes to store.error
  const added = graphics().find((id) => !before.has(id));
  if (!added) return useStore.getState().error ?? "F13 could not draw it. Try again or skip.";
  const previous = theirs.get(piece);
  if (previous && graphics().includes(previous)) useStore.getState().removeGraphic(piece, previous);
  theirs.set(piece, added);
  useAudience.setState({ latest: motif });
  return null;
}

// ---------- every other change: the command bar's own way ----------

const garmentNow = () => {
  const { spec, pieces, measurements, sketch } = useStore.getState();
  return JSON.stringify([spec, pieces, measurements, sketch?.svg]);
};

async function edit(text: string): Promise<string | null> {
  if (isBusy()) return "The app is still working on the last change. Try again in a moment.";
  const before = garmentNow(), last = useEditLog.getState().entries[0];
  useStore.getState().setError(null);
  // A garment nobody has typed yet (an example one) has no brief, and the command bar would read any text as a new
  // design: ask the edit router first, and start a design only when it says so.
  if (useStore.getState().brief || (await routeText(text)) === "new-design") await submitText(text);
  const entry = useEditLog.getState().entries[0], answered = !!entry && entry !== last;
  if (answered) {
    if (entry.error) return `Not applied: ${entry.error}`;
    if (entry.reply) return `Not applied. The app answered: ${entry.reply}`;
    if (entry.notWired.length) return "Not applied: the app cannot do this yet.";
  }
  if (garmentNow() !== before) return null;
  const error = useStore.getState().error;
  if (error) return `Not applied: ${error}`;
  return answered ? null : "Nothing changed on the garment. Try other words, or skip.";
}

// ---------- the designer decides ----------

async function apply(id: string, text: string, done: () => Promise<boolean>) {
  useAudience.setState({ applying: id, problem: "" });
  try {
    const drawing = asDrawing(text);
    const problem = await (drawing ? draw(drawing) : edit(text));
    if (problem) useAudience.setState({ problem });
    else if (!(await done())) useAudience.setState({ problem: "Applied, but the relay did not hear it: the phones' list is behind." });
  } catch (e) {
    useAudience.setState({ problem: `Not applied: ${e instanceof Error ? e.message : String(e)}` });
  } finally {
    useAudience.setState({ applying: null });
  }
}

export async function approve(request: AudienceRequest) {
  if (useAudience.getState().applying) return;
  await apply(request.id, request.text, () => {
    forget(request.id);
    return tell("/live/changes", { id: request.id, text: request.text });
  });
}

export async function startVote(options: string[]): Promise<boolean> {
  useAudience.setState({ problem: "" });
  const started = await tell("/live/poll", { options });
  if (!started) useAudience.setState({ problem: "The vote did not start. Is `npm run live` the latest version?" });
  return started;
}

export function closeVote() {
  const vote = useAudience.getState().vote;
  if (vote) void tell("/live/poll/end", { id: vote.id });
}

/** The option the room chose becomes an approved change. Voting stops first, so the result stands. */
export async function applyWinner(option: number) {
  const { vote, applying } = useAudience.getState();
  if (!vote || applying || vote.options[option] === undefined) return;
  const text = vote.options[option];
  await tell("/live/poll/end", { id: vote.id });
  await apply(vote.id, text, async () => {
    await tell("/live/poll/end", { id: vote.id, winner: option });
    return tell("/live/changes", { text });
  });
}
