// /dev/sketch: the Sketch stage on its own. Draw any garment in any language, import an SVG or image,
// load the mock sketches, flip front/back, and fire several briefs at once to check the F13 queue.
import { useRef, useState } from "react";
import mockEn from "../../mocks/sketch.svg?raw";
import mockEs from "../../mocks/sketch_es.svg?raw";
import { store, useStore } from "../store";
import { generateSketch } from "./generate";
import { ACCEPT, importSketch } from "./import";
import { indexParts } from "./indexParts";
import { SketchPanel } from "./SketchPanel";
import sampleDressPng from "./samples/hand-drawn-dress.png";
import sampleDressSvg from "./samples/line-art-dress.svg?url";
import sampleLayersSvg from "./samples/labelled-layers.svg?url";

/** Sample files for the import demo (their Gemini readings are cached in cache/import/). */
const SAMPLES: [string, string][] = [
  ["hand-drawn-dress.png", sampleDressPng],
  ["line-art-dress.svg", sampleDressSvg],
  ["labelled-layers.svg", sampleLayersSvg],
];
import { setOriginal, setSketchUi, useSketchUi } from "./state";

/** The shared demo chips (round-2 brief). cache/ holds every one, front and back. */
export const DEMO_BRIEFS = [
  "Light blue oxford shirt, button-down collar, chest pocket",
  "White linen shirt, mandarin collar, short sleeves",
  "Striped poplin shirt, spread collar, French cuffs",
  "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves",
  "High-waisted wide-leg trousers in camel wool",
  "Black double-breasted wool coat with peak lapels",
  "Grauer Hoodie mit Kängurutasche und Kordelzug",
];

/** More garments and languages for testing (also cached). */
export const EXTRA_BRIEFS = [
  "Pleated navy midi skirt with a wide waistband",
  "Oversized white cotton t-shirt with a crew neck and a small chest pocket",
  "Cropped denim jacket with flap chest pockets and metal buttons",
  "Falda plisada azul marino hasta la rodilla",
  "Rotes Sommerkleid mit Spaghettiträgern und Rüschensaum",
];

async function run<T>(fn: () => Promise<T>): Promise<T | null> {
  store().setError(null);
  store().setBusy("sketch", true);
  try {
    return await fn();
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
  const brief = useStore((s) => s.brief);
  const spec = useStore((s) => s.spec);
  const garment = useSketchUi((s) => s.garment);
  const [text, setText] = useState(DEMO_BRIEFS[0]);
  const [labels, setLabels] = useState(false);
  const [language, setLanguage] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const note = (line: string) => setLog((l) => [`${new Date().toLocaleTimeString()} ${line}`, ...l].slice(0, 40));

  const draw = async (b = text) => {
    const t0 = performance.now();
    const s = await run(() => generateSketch(b, { labels, language: language || undefined }));
    if (s) {
      store().setBrief(b);
      store().setSketch(s);
      note(`drawn in ${Math.round(performance.now() - t0)} ms: ${b} -> ${s.request}`);
    } else note(`failed: ${b}`);
  };

  const importFile = async (file: File) => {
    const t0 = performance.now();
    const r = await run(() => importSketch(file));
    if (r) {
      store().setBrief(r.brief);
      store().setSketch(r.sketch);
      note(`imported ${file.name} in ${Math.round(performance.now() - t0)} ms: "${r.brief}"`);
    } else note(`import failed: ${file.name}`);
  };

  const burst = async (briefs: string[]) => {
    note(`${briefs.length} at once: sending`);
    const t0 = performance.now();
    const results = await Promise.all(briefs.map(async (b) => {
      const t = performance.now();
      const r = await fetch("/api/draw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brief: b }) });
      const j = await r.json().catch(() => ({}));
      return `${r.status}${j.cached ? " (cache)" : ""} in ${Math.round(performance.now() - t)} ms${j.error ? ` ${j.error}` : ""}: ${b}`;
    }));
    results.forEach(note);
    note(`${briefs.length} at once: all back in ${Math.round(performance.now() - t0)} ms`);
  };

  const loadMock = (svg: string) => {
    setOriginal(null);
    setSketchUi({ view: "front", back: null, garment: "shirt" });
    store().setSketch({ svg, parts: indexParts(svg, "shirt"), source: "f13" });
  };

  return (
    <div
      className={`dev-sketch${dragging ? " dragging" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) importFile(f); }}
      onPaste={(e) => { const f = [...e.clipboardData.files][0]; if (f) { e.preventDefault(); importFile(f); } }}
    >
      <style>{DEV_CSS}</style>
      <main>
        <h1>/dev/sketch <a href="/">back to app</a></h1>
        <form onSubmit={(e) => { e.preventDefault(); draw(); }} className="row">
          <label className="sr" htmlFor="brief">Brief</label>
          <input id="brief" aria-label="Brief" value={text} onChange={(e) => setText(e.target.value)} placeholder="Describe any garment, in any language" />
          <button type="submit" disabled={busy}>Draw</button>
          <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}>Import…</button>
          <input ref={fileInput} type="file" accept={ACCEPT} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importFile(f); }} />
        </form>
        <div className="chips" aria-label="Demo briefs">
          {[...DEMO_BRIEFS, ...EXTRA_BRIEFS].map((b) => (
            <button key={b} className="chip" onClick={() => { setText(b); draw(b); }} disabled={busy}>{b}</button>
          ))}
        </div>
        <div className="row small">
          <label><input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} /> labels</label>
          <label>language <select value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="">default</option><option value="es">es</option><option value="de">de</option><option value="pt">pt</option><option value="tr">tr</option>
          </select></label>
          <button onClick={() => loadMock(mockEn)}>mock sketch.svg</button>
          <button onClick={() => loadMock(mockEs)}>mock sketch_es.svg</button>
          <button onClick={() => burst(DEMO_BRIEFS.slice(0, 3))} data-testid="burst">3 at once</button>
          <button onClick={() => burst([...DEMO_BRIEFS, ...EXTRA_BRIEFS])}>all {DEMO_BRIEFS.length + EXTRA_BRIEFS.length} at once</button>
          <span>Drop or paste an image / SVG anywhere here, or try</span>
          {SAMPLES.map(([name, url]) => (
            <button key={name} disabled={busy} onClick={async () => {
              const blob = await (await fetch(url)).blob();
              importFile(new File([blob], name, { type: name.endsWith(".svg") ? "image/svg+xml" : "image/png" }));
            }}>{name}</button>
          ))}
        </div>
        {error && <div className="error-banner" role="alert">{error}</div>}
        <div className="panel-box"><SketchPanel /></div>
      </main>
      <aside>
        <h3>brief</h3><p data-testid="brief">{brief || "—"}</p>
        <h3>request · garment · source</h3>
        <p data-testid="request"><code>{sketch?.request ?? "—"}</code> · {garment ?? "?"} · {sketch?.source ?? "?"}</p>
        <h3>parts</h3>
        <pre data-testid="parts">{JSON.stringify(sketch?.parts, null, 1)}</pre>
        <h3>spec.colors / spec.prints</h3>
        <pre data-testid="spec-colors">{JSON.stringify({ colors: spec.colors, prints: spec.prints }, null, 1)}</pre>
        <h3>log</h3>
        <pre data-testid="log">{log.join("\n")}</pre>
      </aside>
    </div>
  );
}

const DEV_CSS = `
.dev-sketch { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 16px; padding: 16px; font-family: system-ui, sans-serif; min-height: 100vh; box-sizing: border-box; }
.dev-sketch.dragging { outline: 3px dashed #ff4f00; outline-offset: -8px; }
.dev-sketch h1 { margin: 0 0 8px; font-size: 20px; } .dev-sketch h1 a { font-size: 13px; }
.dev-sketch .row { display: flex; gap: 8px; margin-bottom: 8px; align-items: center; flex-wrap: wrap; }
.dev-sketch .row input:not([type]) , .dev-sketch .row input[aria-label=Brief] { flex: 1 1 240px; padding: 8px; font-size: 15px; }
.dev-sketch .small { font-size: 13px; }
.dev-sketch .chips { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
.dev-sketch .panel-box { border: 1px solid #e3e3e0; border-radius: 8px; padding: 8px; background: #fff; }
.dev-sketch aside { font-size: 12px; min-width: 0; }
.dev-sketch aside pre { background: #f4f4f2; padding: 8px; overflow: auto; max-height: 260px; white-space: pre-wrap; }
.dev-sketch .sr { position: absolute; left: -9999px; }
.dev-sketch :focus-visible { outline: 2px solid #ff4f00; outline-offset: 2px; }
@media (max-width: 800px) { .dev-sketch { grid-template-columns: 1fr; padding: 8px; } }
`;
