// One spoken turn as text in the chat: the user's words greyed as they come, final once the turn moves on; the
// agent's words as it says them, final when its turn is done. Gemini Live (src/assistant/live.ts) feeds it its input
// and output transcriptions, so no turn exists only as audio. The demo check drives it through window.__voiceTurn.
import { useChat } from "./chat";

export interface VoiceTurn {
  readonly heard: string;
  readonly said: string;
  /** A piece of the user's transcription. */
  heardPart(text: string): void;
  /** A piece of what the agent says: the user's words are final from here on. */
  saidPart(text: string): void;
  /** The user's words become a final line now (a tool call starts). Returns them, or the newest "you" line of the last
   *  few seconds when the transcription trails. */
  finishYou(): string;
  /** The turn is over: final lines for both, interim cleared. Returns what was heard and said. */
  complete(): { text: string; spoken: string };
  /** Forget the user's words (a stop phrase). */
  dropHeard(): void;
}

export function voiceTurn(): VoiceTurn {
  let heard = "", said = "";
  const chat = () => useChat.getState();
  const finishYou = () => {
    const t = heard.trim();
    if (t && !chat().hasRecentYou(t)) chat().add({ who: "you", text: t });
    chat().setInterim("you", null);
    return t || ([...chat().lines].reverse().find((l) => l.who === "you" && Date.now() - l.at < 15_000)?.text ?? "");
  };
  return {
    get heard() { return heard; },
    get said() { return said; },
    heardPart(text) { heard += text; chat().setInterim("you", heard); },
    saidPart(text) {
      said += text;
      if (heard.trim() && chat().interim.you) finishYou();
      chat().setInterim("said", said);
    },
    finishYou,
    complete() {
      const text = heard.trim(), spoken = said.trim();
      if (text && !chat().hasRecentYou(text)) chat().add({ who: "you", text });
      if (spoken) chat().add({ who: "said", text: spoken });
      chat().setInterim("you", null);
      chat().setInterim("said", null);
      heard = ""; said = "";
      return { text, spoken };
    },
    dropHeard() { heard = ""; chat().setInterim("you", null); },
  };
}

if (typeof window !== "undefined") (window as unknown as { __voiceTurn?: typeof voiceTurn }).__voiceTurn = voiceTurn;
