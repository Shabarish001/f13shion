// The command bar: example chips, text box, hold-to-talk mic, import, send, progress.
import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import { ACCEPT } from "./importCheck";
import { newDesign, submitText } from "./submit";
import { useBriefUi } from "./ui";
import { importPicked, useImport } from "./useImport";
import { usePushToTalk } from "./usePushToTalk";
import "./brief.css";

/** The shared demo list (round-2.md): three shirts, then range, then one German brief. */
export const EXAMPLES = [
  "Light blue oxford shirt, button-down collar, chest pocket",
  "White linen shirt, mandarin collar, short sleeves",
  "Striped poplin shirt, spread collar, French cuffs",
  "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves",
  "High-waisted wide-leg trousers in camel wool",
  "Black double-breasted wool coat with peak lapels",
  "Grauer Hoodie mit Kängurutasche und Kordelzug",
];

const MicIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.93V21h2v-2.07A7 7 0 0 0 19 12h-2Z" />
  </svg>
);
const ImportIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <path fill="currentColor" d="M19 13v6H5v-6H3v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6h-2ZM11 4.83V16h2V4.83l3.59 3.58L18 7l-6-6-6 6 1.41 1.41L11 4.83Z" />
  </svg>
);

export function BriefBar() {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const micButton = useRef<HTMLButtonElement>(null);
  const busy = useStore((s) => s.busy);
  const task = useBriefUi((s) => s.task);
  const draft = useBriefUi((s) => s.draft);
  const working = busy.sketch || busy.spec || task !== null;
  const dragging = useImport();

  // Text from import (the brief read from the image) lands in the box.
  useEffect(() => {
    if (draft === null) return;
    setText(draft);
    useBriefUi.getState().setDraft(null);
  }, [draft]);

  const { mic, press, release } = usePushToTalk((t) => {
    setText(t);
    input.current?.focus();
  }, micButton);

  const send = (t: string) => {
    if (!t.trim() || working) return;
    input.current?.blur(); // so the space bar is push-to-talk again
    void submitText(t);
  };

  const progress =
    mic === "recording" ? "Listening… release to stop, Esc to cancel"
    : mic === "starting" ? "Starting the mic…"
    : busy.transcribe ? "Transcribing…"
    : task === "routing" ? "Working on it…"
    : task === "importing" && busy.spec ? "Reading the design…"
    : task === "importing" ? "Reading your sketch…"
    : busy.sketch ? "Drawing your design…"
    : busy.spec ? "Reading the design…"
    : "";
  const spinning = progress !== "" && mic === "idle";

  return (
    <div className="brief-bar">
      <div className="brief-chips" role="group" aria-label="Examples">
        {EXAMPLES.map((ex) => (
          <button key={ex} type="button" className="brief-chip" disabled={working}
            onClick={() => { setText(ex); void newDesign(ex); }}>
            {ex}
          </button>
        ))}
      </div>
      <form className="brief-row" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <button
          ref={micButton}
          type="button"
          className={`brief-icon brief-mic brief-mic--${mic}`}
          aria-label="Hold to talk"
          title="Hold to talk (or hold the space bar)"
          aria-pressed={mic !== "idle"}
          disabled={busy.transcribe}
          onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); press(); }}
          onPointerUp={() => release()}
          onPointerCancel={() => release()}
          onLostPointerCapture={() => release()}
          onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); e.stopPropagation(); press(); } }}
          onKeyUp={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); release(); } }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <MicIcon />
        </button>
        <input
          ref={input}
          className="brief-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Describe a garment, or hold the mic and say it…"
          aria-label="Describe a garment"
          enterKeyHint="send"
        />
        <button type="button" className="brief-icon brief-import" aria-label="Import a sketch or photo"
          title="Import a sketch or photo (SVG, PNG, JPEG, WEBP, HEIC). You can also drop or paste one."
          disabled={working} onClick={() => picker.current?.click()}>
          <ImportIcon />
        </button>
        <input ref={picker} type="file" accept={ACCEPT} hidden
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importPicked(f); }} />
        <button type="submit" className="brief-send" disabled={!text.trim() || working}>Send</button>
      </form>
      <div className="brief-status" role="status" aria-live="polite">
        {spinning && <span className="brief-spinner" aria-hidden="true" />}
        {progress || <span className="brief-hint">Hold space to talk · drop or paste a sketch to import</span>}
      </div>
      {dragging && (
        <div className="brief-drop" aria-hidden="true">
          <div className="brief-drop-card">
            <ImportIcon />
            <strong>Drop to import your sketch</strong>
            <span>SVG, PNG, JPEG, WEBP or HEIC</span>
          </div>
        </div>
      )}
    </div>
  );
}
