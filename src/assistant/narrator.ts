// The narrator: listens to what the app does and talks back. Installs once (installNarrator()), no other wiring:
//   - every routed command (typed or spoken) ends in an edit-log entry -> a short confirmation, or the router's reply,
//     or an honest failure ("The size change needs Person B's pattern, it's not ready yet.")
//   - a new design (or an import) finishing -> "Here it is: emerald silk dress, V-neck, midi."
//   - a design or redraw still running after 1.5 s -> "One moment, I'm drawing it." (once per run)
// Everything it says goes into the chat log (src/assistant/chat.ts) next to what the user said and what the app did.
import { store, useStore } from "../store";
import { useEditLog, type LogEntry } from "../voice/router";
import { useChat } from "./chat";
import { BUSY, confirmation, designReady, errorPhrase, parseLabel, pick, WORKING, type Act } from "./confirm";
import { detectLang, type Lang } from "./lang";
import { say, type SayResult } from "./speaker";
import { agent } from "../agent/state";

/** Last language the user used; confirmations follow it. */
let lang: Lang = "en";
export const currentLang = () => lang;
export function noteUserText(text: string) { lang = detectLang(text, lang); }

/** For the check script and /dev/assistant: what was said and how fast it started. */
export function recordSay(text: string, r: SayResult) {
  const w = window as unknown as { __says?: (SayResult & { text: string })[] };
  (w.__says ??= []).push({ ...r, text });
}

/** Speak and log one line from the assistant. In Live mode the line goes to the Live session instead. */
export async function speak(text: string): Promise<SayResult> {
  if (!text.trim()) return { outcome: "spoken" };
  if (liveSink) { liveSink(text); return { outcome: "spoken" }; }
  useChat.getState().add({ who: "said", text });
  const r = await say(text, lang);
  recordSay(text, r);
  return r;
}

// ---- hand-offs from Talk mode ----
/** The sentence Talk mode is already speaking for the next command entry (spoken before the edit applied). */
let claimed: string | null = null;
export function claimNext(sentence: string | null) { claimed = sentence; }
/** Live mode: Live speaks for itself. Edit entries stay silent; design news goes to this sink (a note to Live). */
let liveSink: ((text: string) => void) | null = null;
export function setLiveSink(fn: ((text: string) => void) | null) { liveSink = fn; }

/** The raw calls of a log entry, when the router provides them; otherwise parsed back from the labels. */
function actsOf(e: LogEntry): Act[] {
  const raw = (e as LogEntry & { raw?: Act[] }).raw;
  if (Array.isArray(raw)) return raw;
  // Labels carry the English colour name only ("dark blue"); the colour that was applied is in the spec.
  const colors = store().spec.colors as Record<string, string | undefined>;
  return e.calls.map(parseLabel).map((a) => {
    if (a.name !== "recolor" || a.args.color) return a;
    const part = String(a.args.part);
    const hex = colors[part === "all" ? "body" : part];
    return hex ? { ...a, args: { ...a.args, color: hex } } : a;
  });
}

const unquote = (t: string) => t.replace(/^“(.*)”$/s, "$1");

function onEntry(e: LogEntry) {
  const text = unquote(e.text);
  noteUserText(text);
  const chat = useChat.getState();
  if (!chat.hasRecentYou(text)) chat.add({ who: "you", text });
  if (e.calls.length === 1 && e.calls[0] === "new_design") { pendingDesign = true; return; }  // the design speaks when done
  // A co-pilot plan (src/agent/runner.ts) speaks for itself: its plan sentence and its results. Only the chat line here.
  if ((e as LogEntry & { agent?: boolean }).agent) {
    if (e.calls.length && !e.reply) chat.add({ who: "did", text: e.calls.join(" + "), ms: e.doneMs ?? e.appliedMs });
    lastEntryAt = performance.now();
    poppedSinceEntry = false;
    return;
  }
  if (liveSink) { if (e.calls.length) chat.add({ who: "did", text: e.calls.join(" + "), ms: e.doneMs ?? e.appliedMs }); lastEntryAt = performance.now(); return; }
  if (e.reply) { void speak(e.reply); return; }
  const acts = actsOf(e);
  if (acts.length) chat.add({ who: "did", text: e.calls.join(" + "), ms: e.doneMs ?? e.appliedMs });
  const extra = e as LogEntry & { nothingToUndo?: boolean };
  const sentence = acts.length || e.error || e.notWired.length
    ? confirmation({ acts, notWired: e.notWired, error: e.error, nothingToUndo: extra.nothingToUndo ?? (acts.length > 0 && acts.every((a) => a.name === "undo") && !poppedSinceEntry) }, lang)
    : "";
  const already = claimed;
  claimed = null;
  if (sentence && sentence !== already) void speak(sentence);   // Talk mode already said it, unless the outcome differs
  lastEntryAt = performance.now();
  poppedSinceEntry = false;
}

// ---- design runs ----
let userActed = false;        // the user clicked or typed since the page loaded
let silentRun = false;        // the current design run started before that (session restore)
let pendingDesign = false;     // a new design is running (router said new_design, or busy started with a new brief)
let lastEntryAt = 0;
let busySince = 0;
let briefAtIdle = "";
let workingTimer: ReturnType<typeof setTimeout> | undefined;
let poppedSinceEntry = false;   // an undo removed a history step since the last entry

let installed = false;
export function installNarrator() {
  if (installed) return;
  installed = true;
  const acted = () => { userActed = true; };
  for (const ev of ["pointerdown", "keydown"]) window.addEventListener(ev, acted, { once: true, capture: true });
  briefAtIdle = store().brief;

  useEditLog.subscribe((s, prev) => {
    const e = s.entries[0];
    if (e && e !== prev.entries[0]) onEntry(e);
  });

  useStore.subscribe((s, prev) => {
    if (s.history.length < prev.history.length) poppedSinceEntry = true;
    const busy = s.busy.sketch || s.busy.spec;
    const was = prev.busy.sketch || prev.busy.spec;
    if (busy && !was && !busySince) {
      busySince = performance.now();
      silentRun = !userActed;   // restoring the last session on page load: show it, don't announce it
      if (silentRun) return;
      if (s.brief && s.brief !== briefAtIdle) {
        // runDesign sets the new brief before it starts: a brand-new design (typed, chip, or "new design" route).
        pendingDesign = true;
        noteUserText(s.brief);
        const chat = useChat.getState();
        if (!chat.hasRecentYou(s.brief)) chat.add({ who: "you", text: s.brief });
      }
      clearTimeout(workingTimer);
      workingTimer = setTimeout(() => {
        const now = store();
        if ((now.busy.sketch || now.busy.spec) && !agent().busy) void speak(pick(lang, WORKING));   // a plan already said what it's doing
      }, 1500);
    }
    if (!busy && was) {
      // runDesign flips sketch off and spec on in the same tick; wait a moment to be sure it is really idle.
      setTimeout(() => {
        const now = store();
        if (now.busy.sketch || now.busy.spec || !busySince) return;
        const started = busySince;
        busySince = 0;
        briefAtIdle = now.brief;
        clearTimeout(workingTimer);
        if (silentRun) { silentRun = false; pendingDesign = false; return; }
        // A slow edit (change_design) logs its own entry right after it finishes: let onEntry speak for it.
        if (!pendingDesign && lastEntryAt >= started) return;
        setTimeout(() => {
          if (!pendingDesign && lastEntryAt >= started) return;   // the edit's entry arrived: it spoke
          pendingDesign = false;
          const err = store().error;
          void speak(err ? errorPhrase(err, lang) : designReady(store().spec, lang));
        }, pendingDesign ? 0 : 250);
      }, 50);
    }
  });
}

/** "Still working on the last one." when the user speaks while the app is busy. */
export const sayBusy = () => speak(pick(lang, BUSY));
