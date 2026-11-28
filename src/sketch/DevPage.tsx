// /dev/sketch: the Sketch stage on its own. Draw a brief with F13, load the mock sketches, poke the panel,
// and fire the three demo briefs at once to check the queue.
import { useState } from "react";
import mockEn from "../../mocks/sketch.svg?raw";
import mockEs from "../../mocks/sketch_es.svg?raw";
import { store, useStore } from "../store";
import { briefToRequest, generateSketch } from "./generate";
import { indexParts } from "./indexParts";
import { SketchPanel } from "./SketchPanel";

export const DEMO_BRIEFS = [
  "Light blue oxford shirt, button-down collar, chest pocket",
  "White linen shirt, mandarin collar, short sleeves",
  "Striped poplin shirt, spread collar, French cuffs",
];

async function drawBrief(brief: string, opts: { labels?: boolean; language?: string }) {
  const s = store();
  s.setBrief(brief);
  s.setError(null);
  s.setBusy("sketch", true);
  const t0 = performance.now();
  try {
    const sketch = await generateSketch(brief, opts);
    store().setSketch(sketch);
    return Math.round(performance.now() - t0);
  } catch (e) {
    store().setError(e instanceof Error ? e.message : String(e));
    return null;
  } finally {
    store().setBusy("sketch", false);
  }
}

export function DevSketch() {
  const sketch = useStore((s) => s.sketch);
  const error = useStore((s) => s.error);
  const busy = useStore((s) => s.busy.sketch);
  const spec = useStore((s) => s.spec);
  const [brief, setBrief] = useState(DEMO_BRIEFS[0]);
  const [labels, setLabels] = useState(false);
  const [language, setLanguage] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const note = (line: string) => setLog((l) => [`${new Date().toLocaleTimeString()} ${line}`, ...l].slice(0, 30));
  const opts = { labels, language: language || undefined };

  const draw = async (b = brief) => {
    const ms = await drawBrief(b, opts);
    note(ms == null ? `failed: ${b}` : `drawn in ${ms} ms: ${b}`);
  };

  const burst = async () => {
    note("3 at once: sending");
    const t0 = performance.now();
    const results = await Promise.all(DEMO_BRIEFS.map(async (b) => {
      const t = performance.now();
      const r = await fetch("/api/draw", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: briefToRequest(b), ...opts }),
      });
      const j = await r.json().catch(() => ({}));
      return `${r.status}${j.cached ? " (cache)" : ""} in ${Math.round(performance.now() - t)} ms: ${b}`;
    }));
    results.forEach(note);
    note(`3 at once: all back in ${Math.round(performance.now() - t0)} ms`);
  };

  const loadMock = (svg: string) => store().setSketch({ svg, parts: indexParts(svg) });

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(320px, 1fr) 360px", gap: 16, padding: 16, fontFamily: "system-ui" }}>
      <div>
        <h1 style={{ margin: "0 0 8px", fontSize: 20 }}>/dev/sketch <a href="/" style={{ fontSize: 13 }}>back to app</a></h1>
        <form onSubmit={(e) => { e.preventDefault(); draw(); }} style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          <input aria-label="Brief" value={brief} onChange={(e) => setBrief(e.target.value)} style={{ flex: 1, padding: 8 }} />
          <button type="submit" disabled={busy}>Draw</button>
        </form>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
          {DEMO_BRIEFS.map((b) => (
            <button key={b} className="chip" onClick={() => { setBrief(b); draw(b); }} disabled={busy}>{b}</button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center", fontSize: 13, marginBottom: 8 }}>
          <label><input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} /> labels</label>
          <label>language <select value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="">default</option><option value="es">es</option><option value="pt">pt</option><option value="tr">tr</option><option value="de">de</option>
          </select></label>
          <button onClick={() => loadMock(mockEn)}>mock sketch.svg</button>
          <button onClick={() => loadMock(mockEs)}>mock sketch_es.svg</button>
          <button onClick={burst} data-testid="burst">3 at once</button>
        </div>
        <div style={{ fontSize: 12, color: "#777", marginBottom: 8 }}>Request: <code>{briefToRequest(brief)}</code></div>
        {error && <div className="error-banner" role="alert">{error}</div>}
        <div style={{ border: "1px solid #e3e3e0", borderRadius: 8, padding: 8, background: "#fff" }}>
          <SketchPanel />
        </div>
      </div>
      <aside style={{ fontSize: 12 }}>
        <h3>parts</h3>
        <pre data-testid="parts" style={{ background: "#f4f4f2", padding: 8, overflow: "auto" }}>{JSON.stringify(sketch?.parts, null, 1)}</pre>
        <h3>spec.colors / spec.prints</h3>
        <pre data-testid="spec-colors" style={{ background: "#f4f4f2", padding: 8, overflow: "auto" }}>{JSON.stringify({ colors: spec.colors, prints: spec.prints }, null, 1)}</pre>
        <h3>log</h3>
        <pre data-testid="log" style={{ background: "#f4f4f2", padding: 8, whiteSpace: "pre-wrap" }}>{log.join("\n")}</pre>
      </aside>
    </div>
  );
}
