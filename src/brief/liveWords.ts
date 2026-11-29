// The words so far while the mic is held, from the browser's own speech recognition (Chrome, Edge, Safari). Only for
// showing them as they come (the chat's greyed "You" line and the text box); the text that is sent is still the
// server's transcription (src/brief/transcribe.ts). Where the browser has none, the words show when transcribed.
import { useChat } from "../assistant/chat";
import { currentLang } from "../assistant/narrator";

type Rec = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null };
const LOCALE: Record<string, string> = { en: "en-US", de: "de-DE", es: "es-ES", pt: "pt-PT" };

let rec: Rec | null = null;

/** Start showing the words as they are spoken. Safe to call where the browser has no speech recognition. */
export function startLiveWords() {
  stopLiveWords(true);
  const W = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
  useChat.getState().setDraft("");
  if (!Ctor) return;
  try {
    const r = new Ctor();
    r.lang = LOCALE[currentLang()] ?? "en-US";
    r.interimResults = true;
    r.continuous = true;
    r.onresult = (e) => {
      const text = Array.from(e.results).map((x) => x[0]?.transcript ?? "").join(" ").replace(/\s+/g, " ").trim();
      if (!text) return;
      useChat.getState().setDraft(text);
      useChat.getState().setInterim("you", text);
    };
    r.onerror = () => {};
    r.start();
    rec = r;
  } catch { rec = null; }
}

/** Stop listening. `clear`: the take was thrown away or failed, so the greyed words go too; otherwise they stay
 *  until the transcription replaces them (submitText clears them). */
export function stopLiveWords(clear = false) {
  try { rec?.stop(); } catch { /* already stopped */ }
  rec = null;
  if (clear) { useChat.getState().setDraft(null); useChat.getState().setInterim("you", null); }
}

/** The transcription came back: the final words replace the greyed ones in the text box until sent. */
export function finalWords(text: string) {
  useChat.getState().setDraft(null);
  useChat.getState().setInterim("you", text ? text : null);
}
