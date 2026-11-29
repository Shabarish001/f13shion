// Main layout: sketch left, 2D pattern centre (B), 3D right (C), command bar along the bottom (Brief subchat).
// Header: the design in one line (Spec's describeSpec), Undo and Factory pack (actions owned by Edit loop and Pack).
import { useState } from "react";
import { SketchPanel } from "../sketch/SketchPanel";
import { CommandBar } from "./CommandBar";
import { PatternPanel } from "./PatternPanel";
import { ThreeDPanel } from "./ThreeDPanel";
import { DesignPanel } from "./DesignPanel";
import { AssistantControls } from "../assistant/Assistant";
import { describeSpec } from "../spec/describe";
import { useStore } from "../store";

// Factory languages for the pack (any of F13's 55 work; these are the common sourcing countries).
const PACK_LANGUAGES: [string, string][] = [
  ["en", "English"], ["pt", "Português"], ["tr", "Türkçe"], ["zh", "中文"], ["es", "Español"], ["it", "Italiano"],
  ["vi", "Tiếng Việt"], ["bn", "বাংলা"], ["hi", "हिन्दी"], ["de", "Deutsch"], ["fr", "Français"], ["pl", "Polski"],
];

export function App() {
  const error = useStore((s) => s.error);
  const brief = useStore((s) => s.brief);
  const spec = useStore((s) => s.spec);
  const canUndo = useStore((s) => ((s as unknown as { history?: unknown[] }).history?.length ?? 0) > 0);
  const [lang, setLang] = useState("en");
  const [packing, setPacking] = useState(false);

  const openPack = async () => {
    setPacking(true);
    try { await useStore.getState().factory_pack(lang); }
    catch (e) { useStore.getState().setError(e instanceof Error ? e.message : String(e)); }
    finally { setPacking(false); }
  };

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-title">
          <strong>f13shion</strong>
          {brief && <span className="design-line" title={brief}>{describeSpec(spec)}</span>}
        </div>
        <div className="app-actions">
          <AssistantControls />
          <button type="button" onClick={() => useStore.getState().undo()} disabled={!canUndo} title="Undo the last change">
            Undo
          </button>
          <label className="pack-lang">
            <span className="sr-only">Factory language</span>
            <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Factory language">
              {PACK_LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
          <button type="button" className="primary" onClick={openPack} disabled={packing || !brief}>
            {packing ? "Opening…" : "Factory pack"}
          </button>
          <nav className="dev-links" aria-label="Dev pages">
            <a href="/flow">flow</a> · <a href="/dev/brief">brief</a> · <a href="/dev/sketch">sketch</a> · <a href="/dev/spec">spec</a> · <a href="/dev/edit">edit</a> · <a href="/dev/pattern">pattern</a> · <a href="/dev/3d">3d</a>
          </nav>
        </div>
      </header>
      <main className="panels">
        <section className="panel"><h2>Sketch</h2><SketchPanel /></section>
        <section className="panel"><h2>Design</h2><DesignPanel /></section>
        <div className="panel-stack">
          <section className="panel"><h2>Pattern</h2><PatternPanel /></section>
          <section className="panel"><h2>3D</h2><ThreeDPanel /></section>
        </div>
      </main>
      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="error-banner-x" onClick={() => useStore.getState().setError(null)} aria-label="Dismiss">×</button>
        </div>
      )}
      <CommandBar />
    </div>
  );
}
