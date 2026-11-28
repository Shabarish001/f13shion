// UI for the voice assistant: <AssistantControls/> (voice on/off, and later the Talk toggle) for the header,
// <ChatLog/> for the conversation (you said / it did / it said).
import { useEffect, useRef } from "react";
import { useChat, type Who } from "./chat";
import { installNarrator } from "./narrator";
import { stop, unlockAudio, useSpeaker } from "./speaker";
import "./assistant.css";

export function AssistantControls() {
  const muted = useSpeaker((s) => s.muted);
  const speaking = useSpeaker((s) => s.speaking);
  useEffect(() => installNarrator(), []);
  // Browsers only allow sound after a user gesture: unlock on the first click or key.
  useEffect(() => {
    const go = () => unlockAudio();
    window.addEventListener("pointerdown", go, { once: true });
    window.addEventListener("keydown", go, { once: true });
    return () => { window.removeEventListener("pointerdown", go); window.removeEventListener("keydown", go); };
  }, []);
  return (
    <div className="as-controls">
      <button
        type="button"
        className={`as-voice${speaking ? " as-voice--speaking" : ""}`}
        aria-pressed={!muted}
        onClick={() => { unlockAudio(); useSpeaker.getState().setMuted(!muted); }}
        title={muted ? "Talk-back is off: the app won't speak" : "Talk-back is on: the app answers out loud"}
      >
        <span aria-hidden="true">{muted ? "🔇" : speaking ? "🔊" : "🔈"}</span> {muted ? "Voice off" : "Voice on"}
      </button>
      {speaking && (
        <button type="button" className="as-stop" onClick={() => stop()} title="Stop talking">Stop</button>
      )}
    </div>
  );
}

const WHO: Record<Who, string> = { you: "You", heard: "Heard", did: "Did", said: "Said" };

export function ChatLog({ max = 30 }: { max?: number }) {
  const lines = useChat((s) => s.lines).slice(-max);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [lines.length]);
  if (!lines.length) return <p className="as-empty">Say or type a change. The app will answer here and out loud.</p>;
  return (
    <div className="as-log" role="log" aria-live="polite" aria-label="Conversation">
      {lines.map((l) => (
        <div key={l.id} className={`as-line as-line--${l.who}`}>
          <span className="as-who">{WHO[l.who]}</span>
          <span className="as-text">{l.text}</span>
          {l.ms != null && <span className="as-ms">{l.ms < 1000 ? `${l.ms} ms` : `${(l.ms / 1000).toFixed(1)} s`}</span>}
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}
