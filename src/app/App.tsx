// Main layout: sketch left, 2D pattern centre (B), 3D right (C), command bar along the bottom (Brief subchat).
import { SketchPanel } from "../sketch/SketchPanel";
import { CommandBar } from "./CommandBar";
import { PatternPanel } from "./PatternPanel";
import { ThreeDPanel } from "./ThreeDPanel";
import { useStore } from "../store";

export function App() {
  const error = useStore((s) => s.error);
  return (
    <div className="app">
      <header className="app-header">
        <strong>f13shion</strong>
        <nav>
          <a href="/dev/brief">brief</a> · <a href="/dev/sketch">sketch</a> · <a href="/dev/spec">spec</a> · <a href="/dev/edit">edit</a> · <a href="/pack">pack</a>
        </nav>
      </header>
      <main className="panels">
        <section className="panel"><h2>Sketch</h2><SketchPanel /></section>
        <section className="panel"><h2>Pattern</h2><PatternPanel /></section>
        <section className="panel"><h2>3D</h2><ThreeDPanel /></section>
      </main>
      {error && <div className="error-banner">{error}</div>}
      <CommandBar />
    </div>
  );
}
