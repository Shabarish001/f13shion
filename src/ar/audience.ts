// The review room on the designer's laptop: what clients ask for (from their phones, or noted down by the designer),
// and the vote between variants. Nothing reaches the garment until the designer approves. An approved drawing calls
// the app's own place_graphic; any other change goes through submitText, the command bar's own send. Everything works
// with live off; while live, the relay (server/live.ts) brings the phones' requests and votes and shows them the rest.
//
// Another part of the app can put variants to the vote (a collection sheet, say):
//   startVote([{ text: "Navy stripes", image: svgOrPngDataUrl, change: "make it navy with stripes" }, …])   // 2 to 6
// "Apply winner" then sends the winner's `change` (or its text) down the normal edit path.
import { create } from "zustand";
import { navigate, screen } from "../agent/ui";
import { isBusy, submitText } from "../brief/submit";
import { useStore } from "../store";
import { drapeSource } from "../three/sync";
import { routeText, useEditLog } from "../voice/router";

export const RELAY = `http://127.0.0.1:${import.meta.env.VITE_LIVE_UPLOAD_PORT ?? 8798}`;

export interface AudienceRequest { id: string; text: string; at: string; from: "phone" | "note" }
export interface VoteOption { text: string; image?: string; change?: string }
export interface Vote { id: string; options: VoteOption[]; votes: number[]; open: boolean; winner: number | null; shared: boolean }

export const useAudience = create<{
  waiting: AudienceRequest[];      // oldest first
  vote: Vote | null;               // the vote on screen (and on the phones), or the last one
  approved: number;                // changes approved in this window
  viewers: number;                 // phones looking at the live page right now
  applying: string | null;         // the id of the request or vote being applied: one change at a time
  problem: string;
  latest: string | null;           // the last approved drawing that is on the garment
  live: boolean;                   // set by live.ts while the live mode is on
  back: number;                    // when the designer was last brought back to the review (ms)
}>(() => ({ waiting: [], vote: null, approved: 0, viewers: 0, applying: null, problem: "", latest: null, live: false, back: 0 }));
const room = () => useAudience.getState();
const set = useAudience.setState;

// ---------- requests ----------

const decided = new Set<string>();       // answered here; the relay may still list them for a moment
let noted = 0;

const inOrder = (list: AudienceRequest[]) => [...list].sort((a, b) => a.at.localeCompare(b.at));

/** What a client said to the designer, in person or on the phone: it joins the same list. */
export function addNote(text: string) {
  const line = text.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!line) return;
  set((s) => ({ problem: "", waiting: [...s.waiting, { id: `note-${Date.now().toString(36)}-${++noted}`, text: line, at: new Date().toISOString(), from: "note" }] }));
}

const forget = (id: string) => {
  decided.add(id);
  set((s) => ({ waiting: s.waiting.filter((w) => w.id !== id) }));
};

export function skip(request: AudienceRequest) {
  set({ problem: "" });
  forget(request.id);
  if (request.from === "phone") void tell("/live/suggestions/done", { id: request.id });
}

// ---------- the relay, while live ----------

interface RelayPoll { id: string; options: string[]; votes: number[]; open: boolean; winner: number | null }
interface Room { poll?: RelayPoll | null; approved?: number; viewers?: number }

/** What this window knows about a vote's options beyond their words (pictures, the change to make). */
const details = new Map<string, VoteOption[]>();

export async function refreshRequests() {
  const ask = async (path: string) => {
    const r = await fetch(`${RELAY}${path}`, { signal: AbortSignal.timeout(2000) });
    return r.ok ? r.json() : null;
  };
  const [list, now] = await Promise.all([ask("/live/suggestions"), ask("/live/version")]);
  if (list) {
    const phones = (list.waiting as Omit<AudienceRequest, "from">[]).filter((w) => !decided.has(w.id)).map((w) => ({ ...w, from: "phone" as const }));
    set((s) => ({ waiting: inOrder([...s.waiting.filter((w) => w.from === "note"), ...phones]) }));
  }
  if (now) take(now as Room);
}

function take(now: Room) {
  if (now.viewers === undefined) return;       // a relay started before this panel
  set({ viewers: now.viewers });
  const mine = room().vote, theirs = now.poll;
  if (mine && (!mine.shared || (!theirs && mine.open))) { void share(mine); return; }     // the phones don't have it yet
  if (!theirs || (mine && mine.id !== theirs.id)) return;
  const options = details.get(theirs.id) ?? theirs.options.map((text) => ({ text }));
  set({ vote: { id: theirs.id, options, votes: theirs.votes, open: theirs.open, winner: theirs.winner, shared: true } });
}

let sharing = false;
/** Puts a vote on the phones, with the votes it already has. */
async function share(vote: Vote) {
  if (sharing || !room().live) return;
  sharing = true;
  try {
    const now = await send("/live/poll", { options: vote.options.map(({ text, image }) => ({ text, image })), votes: vote.votes });
    const poll = now?.poll;
    if (!poll || room().vote?.id !== vote.id) return;
    details.set(poll.id, vote.options);
    set({ vote: { ...vote, id: poll.id, open: vote.open, shared: true } });
    if (!vote.open) await send("/live/poll/end", { id: poll.id, winner: vote.winner });
  } finally {
    sharing = false;
  }
}

async function send(path: string, body: object): Promise<Room | null> {
  try {
    const r = await fetch(`${RELAY}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    return r.ok ? ((await r.json()) as Room) : null;
  } catch {
    return null;
  }
}

/** Tells the relay, when live; false only when it should have heard and did not. */
async function tell(path: string, body: object): Promise<boolean> {
  if (!room().live) return true;
  const now = await send(path, body);
  if (now) take(now);
  return now !== null;
}

// ---------- the vote ----------

/** A picture the panel and the phones can show small: an SVG or a data URL; big photos are scaled down. */
async function thumbnail(image: string): Promise<string> {
  const url = image.trim().startsWith("<") ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(image)}` : image;
  if (url.length < 150_000 || !url.startsWith("data:")) return url;
  const picture = new Image();
  picture.src = url;
  await picture.decode();
  const k = Math.min(1, 360 / Math.max(picture.naturalWidth || 360, picture.naturalHeight || 360));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round((picture.naturalWidth || 360) * k));
  canvas.height = Math.max(1, Math.round((picture.naturalHeight || 360) * k));
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export async function startVote(options: (string | VoteOption)[]): Promise<boolean> {
  const list = await Promise.all(options.map((o) => (typeof o === "string" ? { text: o } : o))
    .filter((o) => o.text.trim()).slice(0, 6)
    .map(async (o) => ({ ...o, text: o.text.trim().slice(0, 60), image: o.image ? await thumbnail(o.image).catch(() => undefined) : undefined })));
  if (list.length < 2) { set({ problem: "A vote needs 2 to 6 options." }); return false; }
  const vote: Vote = { id: `local-${Date.now().toString(36)}`, options: list, votes: list.map(() => 0), open: true, winner: null, shared: false };
  set({ vote, problem: "" });
  await share(vote);
  return true;
}

/** A vote given to the designer in person (a show of hands). */
export function addVote(option: number) {
  const { vote, live } = room();
  if (!vote?.open) return;
  if (vote.shared && live) void tell("/live/poll/add", { id: vote.id, option });
  else set({ vote: { ...vote, votes: vote.votes.map((n, i) => (i === option ? n + 1 : n)) } });
}

export function closeVote() {
  const vote = room().vote;
  if (!vote) return;
  set({ vote: { ...vote, open: false } });
  if (vote.shared) void tell("/live/poll/end", { id: vote.id });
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
  set({ latest: motif });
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
  set({ applying: id, problem: "" });
  const from = screen();
  try {
    const drawing = asDrawing(text);
    const problem = await (drawing ? draw(drawing) : edit(text));
    if (problem) set({ problem });
    else {
      set((s) => ({ approved: s.approved + 1 }));
      if (!(await done())) set({ problem: "Applied, but the relay did not hear it: the phones' list is behind." });
    }
  } catch (e) {
    set({ problem: `Not applied: ${e instanceof Error ? e.message : String(e)}` });
  } finally {
    set({ applying: null });
    // the command bar shows a change on the screen that draws it: come back to the review, and to the 3D the phones follow
    if (from === "studio" && screen() !== "studio") { set({ back: Date.now() }); navigate("studio"); }
  }
}

export async function approve(request: AudienceRequest) {
  if (room().applying) return;
  await apply(request.id, request.text, () => {
    forget(request.id);
    return tell("/live/changes", { id: request.id, text: request.text });
  });
}

/** The option the room chose becomes an approved change. Voting stops first, so the result stands. */
export async function applyWinner(option: number) {
  const { vote, applying } = room();
  const chosen = vote?.options[option];
  if (!vote || !chosen || applying) return;
  closeVote();
  await apply(vote.id, chosen.change ?? chosen.text, async () => {
    const now = room().vote;
    if (now) set({ vote: { ...now, open: false, winner: option } });
    const heard = now?.shared ? await tell("/live/poll/end", { id: now.id, winner: option }) : true;
    return (await tell("/live/changes", { text: chosen.text })) && heard;
  });
}
