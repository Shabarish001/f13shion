// The command bar: example chips, text box, hold-to-talk mic, send, progress.
import { useRef, useState } from "react";
import { useStore } from "../store";
import { submitText } from "./submit";
import { usePushToTalk } from "./usePushToTalk";
import "./brief.css";

export const EXAMPLES = [
  "Light blue oxford shirt, button-down collar, chest pocket",
  "White linen shirt, mandarin collar, short sleeves",
  "Striped poplin shirt, spread collar, French cuffs",
];

export function BriefBar() {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const busy = useStore((s) => s.busy);
  const designing = busy.sketch || busy.spec;

  const { mic, press, release } = usePushToTalk((t) => {
    setText(t);
    input.current?.focus();
  });

  const send = (t: string) => {
    if (!t.trim() || designing) return;
    input.current?.blur(); // so the space bar is push-to-talk again
    void submitText(t);
  };

  const progress =
    mic === "recording" ? "Listening… release to stop"
    : mic === "starting" ? "Starting the mic…"
    : busy.transcribe ? "Transcribing…"
    : busy.sketch ? "Drawing your shirt…"
    : busy.spec ? "Reading the design…"
    : "";

  return (
    <div className="brief-bar">
      <div className="brief-chips">
        {EXAMPLES.map((ex) => (
          <button key={ex} type="button" className="brief-chip" disabled={designing}
            onClick={() => { setText(ex); send(ex); }}>
            {ex}
          </button>
        ))}
      </div>
      <form className="brief-row" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <button
          type="button"
          className={`brief-mic brief-mic--${mic}`}
          aria-label="Hold to talk"
          title="Hold to talk (or hold the space bar)"
          aria-pressed={mic !== "idle"}
          disabled={busy.transcribe}
          onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); press(); }}
          onPointerUp={() => release()}
          onPointerCancel={() => release()}
          onLostPointerCapture={() => release()}
          onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); press(); } }}
          onKeyUp={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); release(); } }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.93V21h2v-2.07A7 7 0 0 0 19 12h-2Z" />
          </svg>
        </button>
        <input
          ref={input}
          className="brief-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Describe a shirt, or hold the mic (space bar) and say it…"
          aria-label="Shirt brief"
        />
        <button type="submit" className="brief-send" disabled={!text.trim() || designing}>Send</button>
      </form>
      <div className="brief-status" role="status" aria-live="polite">{progress}</div>
    </div>
  );
}
