// /dev/edit: the edit loop on its own. Type or hold the mic (or space bar) to say an edit; every command runs through
// routeText -> /api/command -> dispatch, with a toast and one undo step per sentence. The mock buttons
// (mocks/commands.tsx) go through the same dispatch.
import { useRef, useState } from "react";
import type { Commands, PartName } from "../contract";
import { MockCommandBar } from "../../mocks/commands";
import { runDesign } from "../pipeline";
import { store, useStore } from "../store";
import { SketchPanel } from "../sketch/SketchPanel";
import { usePushToTalk } from "../brief/usePushToTalk";
import { routeText, runCalls, useEditLog } from "./router";
import type { Call } from "./tools";

export const EXAMPLE_COMMANDS = [
  "make it navy and size L",
  "sleeves red",
  "make the collar mandarin",
  "put a bee on the chest",
  "sleeves 2 cm longer",
  "add stripes to the body",
  "undo that",
  "Mach die Ärmel grün und Größe M",
  "Kragen dunkelblau, Brustumfang 108 cm",
  "Rückgängig",
  "Factory pack for a factory in Portugal",
  "make it real",
];

/** The mock buttons, routed through dispatch so they get toasts and undo like voice does. */
const buttonActions: Partial<Commands> = {
  set_size: (size) => void runCalls(`Size ${size}`, [{ name: "set_size", args: { size } }]),
  set_measurement: (name, cm) => void runCalls(`${name} ${cm} cm`, [{ name: "set_measurement", args: { name, cm } }]),
  add_piece: (type) => void runCalls(`Add ${type}`, [{ name: "add_piece", args: { type } }]),
  remove_piece: (id) => void runCalls(`Remove ${id}`, [{ name: "remove_piece", args: { id } }]),
  recolor: (part: PartName, color) => void runCalls(`${part} ${color}`, [{ name: "recolor", args: { part, color, colorName: color } }]),
  place_graphic: async (prompt, pieceId) => void (await runCalls(`${prompt} on ${pieceId}`, [{ name: "place_graphic", args: { prompt, pieceId } }])),
  change_design: async (text) => void (await runCalls(text, [{ name: "change_design", args: { change: text } }])),
  render: async () => void (await runCalls("Render", [{ name: "render", args: {} }])),
  factory_pack: async (language) => void (await runCalls(`Factory pack (${language})`, [{ name: "factory_pack", args: { language } } as Call])),
  undo: () => void runCalls("Undo", [{ name: "undo", args: { steps: 1 } }]),
};

export function DevEdit() {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const micButton = useRef<HTMLButtonElement>(null);
  const [sending, setSending] = useState(false);
  const busy = useStore((s) => s.busy);
  const error = useStore((s) => s.error);
  const spec = useStore((s) => s.spec);
  const brief = useStore((s) => s.brief);
  const history = useStore((s) => s.history.length);
  const measurements = useStore((s) => s.measurements);
  const pieces = useStore((s) => s.pieces);
  const sketch = useStore((s) => s.sketch);
  const entries = useEditLog((s) => s.entries);
  const designing = busy.sketch || busy.spec;

  const send = async (t: string) => {
    if (!t.trim() || sending || designing) return;
    setSending(true);
    try {
      if ((await routeText(t)) === "new-design") await runDesign(t);
      setText("");
    } finally {
      setSending(false);
    }
  };

  const { mic, press, release } = usePushToTalk((t) => {
    setText(t);
    void send(t); // spoken edits apply straight away; the transcript stays in the toast
  }, micButton);

  const status =
    mic === "recording" ? "Listening… release to stop"
    : mic === "starting" ? "Starting the mic…"
    : busy.transcribe ? "Transcribing…"
    : busy.sketch ? "Redrawing with F13… (10-30 s)"
    : busy.spec ? "Reading the design…"
    : sending ? "Working out the edit…"
    : "";

  const graphics = pieces.flatMap((p) => p.graphics.map((g) => `${p.id}: ${g.widthCm} cm (${Math.round(g.svg.length / 1024)} kB)`));

  return (
    <div className="dev-edit">
      <h1>/dev/edit · edit loop <small style={{ fontWeight: 400, fontSize: 13 }}><a href="/">app</a></small></h1>

      <section className="card">
        <h2>Say or type an edit</h2>
        <form onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <button
            ref={micButton} type="button" className="mic" aria-label="Hold to talk" title="Hold to talk (or hold the space bar)"
            aria-pressed={mic !== "idle"} disabled={busy.transcribe}
            onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); void press(); }}
            onPointerUp={() => void release()} onPointerCancel={() => void release()}
            onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); void press(); } }}
            onKeyUp={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void release(); } }}
          >🎙</button>
          <input ref={input} type="text" value={text} onChange={(e) => setText(e.target.value)}
            placeholder="“make it navy and size L”, “Ärmel rot”…" aria-label="Edit command" />
          <button type="submit" disabled={!text.trim() || sending || designing}>Send</button>
        </form>
        <div className="examples">
          {EXAMPLE_COMMANDS.map((c) => (
            <button key={c} type="button" disabled={sending || designing} onClick={() => { setText(c); void send(c); }}>{c}</button>
          ))}
        </div>
        <div className="status" role="status" aria-live="polite">{status}</div>
        {error && <div className="status err" role="alert">{error}</div>}

        <h2 style={{ marginTop: 16 }}>Mock command buttons</h2>
        <MockCommandBar actions={buttonActions} />
        <div style={{ display: "flex", gap: 8, padding: "0 8px" }}>
          <button type="button" onClick={() => store().undo()} disabled={!history}>Undo ({history})</button>
        </div>
      </section>

      <section className="card">
        <h2>Sketch</h2>
        <div className="sketch-box"><SketchPanel /></div>
      </section>

      <section className="card">
        <h2>Design</h2>
        <pre>{[
          `brief:   ${brief || spec.brief}`,
          `request: ${sketch?.request ?? "(mock sketch)"}`,
          `garment: ${spec.garment} · collar ${spec.collar} · pocket ${spec.pocket} · cuff ${spec.cuff} · sleeve ${spec.sleeve} · fit ${spec.fit} · ${spec.fabric}`,
          `size ${measurements.size} · chest ${measurements.chest} · neck ${measurements.neck} · sleeve ${measurements.sleeve} cm`,
          `prints:   ${Object.entries(spec.prints).map(([p, v]) => `${p}=${v?.type}`).join(", ") || "none"}`,
          `graphics: ${graphics.join(", ") || "none"}`,
          `undo steps: ${history}`,
        ].join("\n")}</pre>
        <div className="ed-swatches" style={{ marginTop: 8 }}>
          {Object.entries(spec.colors).map(([p, c]) => <span key={p} className="ed-swatch"><i style={{ background: c }} />{p} {c}</span>)}
        </div>
      </section>

      <section className="card">
        <h2>Command log</h2>
        <table>
          <thead><tr><th>Said / typed</th><th>Commands</th><th>Route</th><th>Applied</th></tr></thead>
          <tbody>
            {entries.map((e, i) => (
              <tr key={entries.length - i}>
                <td>{e.text}</td>
                <td className="mono">
                  {e.calls.join(" + ") || "—"}
                  {e.reply && <div className="warn">reply: {e.reply}</div>}
                  {e.error && <div className="bad">{e.error}</div>}
                  {e.notWired.length > 0 && <div className="warn">not wired yet: {e.notWired.join(", ")}</div>}
                </td>
                <td className="mono">{e.routeMs != null ? `${e.routeMs} ms` : ""}{e.model ? <div style={{ color: "#888" }}>{e.model}</div> : null}</td>
                <td className={`mono ${e.appliedMs != null && e.appliedMs < 1500 ? "ok" : "warn"}`}>
                  {e.appliedMs != null ? `${e.appliedMs} ms` : ""}
                  {e.doneMs != null && e.doneMs - (e.appliedMs ?? 0) > 500 ? <div style={{ color: "#888" }}>done {(e.doneMs / 1000).toFixed(1)} s</div> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
