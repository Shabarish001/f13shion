// UI for the voice assistant: <AssistantControls/> (voice on/off, and later the Talk toggle) for the header,
// <ChatLog/> for the conversation (you said / it did / it said).
import { useEffect, useRef } from "react";
import { useChat, type Who } from "./chat";
import { installNarrator } from "./narrator";
import { toggleTalk, useTalk, type TalkPhase } from "./conversation";
import { liveAvailable } from "./live";
import { stop, unlockAudio, useSpeaker } from "./speaker";
import "./assistant.css";
import "./voiceTurn";   // window.__voiceTurn for the demo check

const PHASE: Record<TalkPhase, string> = {
  off: "", starting: "Starting mic…", listening: "Listening", hearing: "Hearing you…", thinking: "Thinking…", speaking: "Speaking",
};

/** The hands-free toggle: continuous listening with voice detection. */
export function TalkButton() {
  const phase = useTalk((s) => s.phase);
  const level = useTalk((s) => s.level);
  const error = useTalk((s) => s.error);
  const mode = useTalk((s) => s.mode);
  const note = useTalk((s) => s.liveNote);
  const on = phase !== "off";
  return (
    <>
      <button
        type="button"
        className="as-talk"
        aria-pressed={on}
        data-phase={phase}
        style={{ ["--level" as string]: on ? level.toFixed(2) : "0" }}
        onClick={() => { unlockAudio(); void toggleTalk(); }}
        title={on ? "Stop hands-free talk (or say “stop listening”)" : "Talk hands-free: just speak, the app answers"}
      >
        <span className="as-dot" aria-hidden="true" />{on ? "Stop talking" : "Talk"}
        {mode && <span className={`as-badge as-badge--${mode}`} title={note ?? undefined}>{mode === "live" ? "Live" : "Standard"}</span>}
      </button>
      <span className="as-status" role="status" aria-live="polite">{error ?? PHASE[phase]}</span>
    </>
  );
}

export function AssistantControls() {
  const muted = useSpeaker((s) => s.muted);
  const speaking = useSpeaker((s) => s.speaking);
  useEffect(() => installNarrator(), []);
  // Ask once in the background whether Gemini Live is reachable, so Talk starts in the right mode at once.
  useEffect(() => { void liveAvailable(); }, []);
  // Browsers only allow sound after a user gesture: unlock on the first click or key.
  useEffect(() => {
    const go = () => unlockAudio();
    window.addEventListener("pointerdown", go, { once: true });
    window.addEventListener("keydown", go, { once: true });
    return () => { window.removeEventListener("pointerdown", go); window.removeEventListener("keydown", go); };
  }, []);
  return (
    <div className="as-controls">
      <TalkButton />
      <button
        type="button"
        className={`as-voice${speaking ? " as-voice--speaking" : ""}`}
        aria-pressed={!muted}
        onClick={() => { unlockAudio(); useSpeaker.getState().setMuted(!muted); }}
        title={muted ? "Talk-back is off: the app won't speak" : "Talk-back is on: the app answers out loud"}
      >
        <VolumeIcon state={muted ? "off" : speaking ? "speaking" : "on"} /> {muted ? "Voice off" : "Voice on"}
      </button>
      {speaking && (
        <button type="button" className="as-stop" onClick={() => stop()} title="Stop talking">Stop</button>
      )}
    </div>
  );
}

/** Speaker line icon (lucide volume, volume-1 and volume-x shapes), 16 px, 1.5 stroke, in the text colour. */
function VolumeIcon({ state }: { state: "off" | "on" | "speaking" }) {
  return (
    <svg className="as-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z" />
      {state === "off" ? <><path d="m22 9-6 6" /><path d="m16 9 6 6" /></>
        : <><path d="M16 9a5 5 0 0 1 0 6" />{state === "speaking" && <path d="M19.4 18.4a9 9 0 0 0 0-12.8" />}</>}
    </svg>
  );
}

const WHO: Record<Who, string> ={ you: "You", heard: "Heard", did: "Did", said: "Said" };

/** Tool lines ("did": "move_graphic · logo 0,-2 cm") are debug output: shown only with ?dev. */
const DEV = typeof location !== "undefined" && new URLSearchParams(location.search).has("dev");

export function ChatLog({ max = 30 }: { max?: number }) {
  const lines = useChat((s) => s.lines).filter((l) => DEV || l.who !== "did").slice(-max);
  const interim = useChat((s) => s.interim);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [lines.length, interim.you, interim.said]);
  if (!lines.length && !interim.you && !interim.said) return <p className="as-empty">Say or type a change. The app will answer here and out loud.</p>;
  return (
    <div className="as-log" role="log" aria-live="polite" aria-label="Conversation">
      {lines.map((l) => (
        <div key={l.id} className={`as-line as-line--${l.who}`}>
          <span className="as-who">{WHO[l.who]}</span>
          <span className="as-text">{l.text}</span>
          {l.ms != null && <span className="as-ms">{l.ms < 1000 ? `${l.ms} ms` : `${(l.ms / 1000).toFixed(1)} s`}</span>}
        </div>
      ))}
      {/* what is being said right now (Live, dictation): greyed until it is final */}
      {interim.you && <div className="as-line as-line--you as-line--interim" data-interim="you"><span className="as-who">You</span><span className="as-text">{interim.you}</span></div>}
      {interim.said && <div className="as-line as-line--said as-line--interim" data-interim="said"><span className="as-who">Said</span><span className="as-text">{interim.said}</span></div>}
      <div ref={end} />
    </div>
  );
}
