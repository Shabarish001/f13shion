// /dev/assistant: the voice assistant on its own. Type (or speak) commands; the app answers out loud and in the log.
// Same pipeline as the main app (submitText -> routeText -> dispatch); the narrator speaks the result.
import { useState } from "react";
import { SketchPanel } from "../sketch/SketchPanel";
import { useStore } from "../store";
import { submitText } from "../brief/submit";
import { describeSpec } from "../spec/describe";
import { AssistantControls, ChatLog } from "./Assistant";
import { speak } from "./narrator";
import { useSpeaker, type SayResult } from "./speaker";
import { useTalk } from "./conversation";

(window as unknown as { __talk?: typeof useTalk }).__talk = useTalk;   // for the check script

const EXAMPLES = [
  "Light blue oxford shirt, button-down collar, chest pocket",
  "make the sleeves red and size L",
  "what fabric is it?",
  "make it navy",
  "add stripes to the body",
  "undo that",
  "Mach die Ärmel grün und Größe M",
  "Rückgängig",
  "Haz las mangas rojas",
];

export function DevAssistant() {
  const [text, setText] = useState("");
  const brief = useStore((s) => s.brief);
  const spec = useStore((s) => s.spec);
  const busy = useStore((s) => s.busy.sketch || s.busy.spec);
  const error = useStore((s) => s.error);
  const current = useSpeaker((s) => s.current);
  const [last, setLast] = useState<SayResult | null>(null);
  const turn = useTalk((s) => s.last);

  const send = (t: string) => { if (t.trim()) void submitText(t); };
  return (
    <div className="as-dev">
      <header>
        <h1>Voice assistant <small style={{ color: "#999", fontWeight: 400 }}>/dev/assistant</small></h1>
        <AssistantControls />
      </header>
      <div className="as-dev-grid">
        <section>
          <h2>Talk to it</h2>
          <form onSubmit={(e) => { e.preventDefault(); send(text); setText(""); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={brief ? "Say a change, or ask about the design" : "Describe a garment"} aria-label="Command" />
            <button type="submit" disabled={busy}>Send</button>
          </form>
          <div className="as-chips">
            {EXAMPLES.map((x) => <button key={x} type="button" onClick={() => send(x)} disabled={busy}>{x}</button>)}
          </div>
          <p className="as-stats">
            {brief ? describeSpec(spec) : "No design yet: the first text starts one."}{busy ? " · working…" : ""}
            {error ? <><br />error: {error}</> : null}
          </p>
          <form onSubmit={(e) => { e.preventDefault(); const t = (e.currentTarget.elements.namedItem("say") as HTMLInputElement).value; void speak(t).then(setLast); }}>
            <input name="say" defaultValue="Done. Sleeves red. Size L." aria-label="Text to speak" />
            <button type="submit">Speak</button>
          </form>
          <p className="as-stats">
            {current ? `speaking: ${current}` : "idle"}
            {last && <> · last: {last.outcome}{last.startMs != null && ` · started in ${last.startMs} ms`}{last.cached != null && (last.cached ? " (cached)" : " (streamed)")}{last.error && ` · ${last.error}`}</>}
          </p>
          <p className="as-stats">
            Talk: {turn ? <>heard “{turn.text}” · transcript {turn.transcribeMs ?? "–"} ms · applied {turn.appliedMs ?? "–"} ms · first word {turn.replyMs ?? "–"} ms (from end of speech)</> : "press Talk and just speak"}
          </p>
          <div style={{ maxHeight: 320, overflow: "auto" }}><SketchPanel /></div>
        </section>
        <section>
          <h2>Conversation</h2>
          <ChatLog />
        </section>
      </div>
    </div>
  );
}
