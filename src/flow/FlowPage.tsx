// /flow: the whole pipeline as a vertical row of steps, so Person A can see how words become a sketch, the sketch
// a recipe, the recipe a pattern, and so on. Each step shows what went in, what came out, how long it took, and
// whether that stage is real yet. Owned by A (orchestrator). Reuses the live panels, so edits work here too.
import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import { PATTERN_GARMENTS } from "../contract";
import type { PartName, Piece, Spec } from "../contract";
import { SketchPanel, PART_LABEL } from "../sketch/SketchPanel";
import { CommandBar } from "../app/CommandBar";
import { ThreeDPanel } from "../app/ThreeDPanel";
import { describeSpecParts } from "../spec/describe";
import { pieceLook } from "../pattern/look";
import { patternLimits } from "../pattern/engine/garments";
import { colorName } from "../spec/colors";
import { newDesign, submitText, isBusy } from "../brief/submit";
import { DESIGNS, EDITS, Conflicts } from "../app/DesignPanel";
import "./flow.css";

type Stage = "transcribe" | "sketch" | "spec";
interface Timing { start?: number; ms?: number }

/** Watches store.busy and records how long each stage took on the last run. */
function useStageTimings() {
  const [t, setT] = useState<Record<Stage, Timing>>({ transcribe: {}, sketch: {}, spec: {} });
  const prev = useRef(useStore.getState().busy);
  useEffect(() => useStore.subscribe((s) => {
    const was = prev.current;
    prev.current = s.busy;
    (Object.keys(s.busy) as Stage[]).forEach((k) => {
      if (s.busy[k] && !was[k]) setT((o) => ({ ...o, [k]: { start: performance.now() } }));
      if (!s.busy[k] && was[k]) setT((o) => ({ ...o, [k]: { ms: o[k].start ? performance.now() - o[k].start! : undefined } }));
    });
  }), []);
  return t;
}

function Badge({ timing, running, real = true }: { timing?: Timing; running?: boolean; real?: boolean }) {
  if (!real) return <span className="fl-badge todo">not built yet</span>;
  if (running) return <span className="fl-badge run"><span className="fl-spin" /> working…</span>;
  if (timing?.ms != null) return <span className="fl-badge done">{timing.ms < 1000 ? `${Math.round(timing.ms)} ms` : `${(timing.ms / 1000).toFixed(1)} s`}</span>;
  return null;
}

function Step({ n, title, who, explain, badge, children }: {
  n: number; title: string; who: string; explain: string; badge?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <section className="fl-step">
      <div className="fl-num" aria-hidden>{n}</div>
      <div className="fl-body">
        <header>
          <h2>{title}</h2>
          <span className="fl-who">{who}</span>
          {badge}
        </header>
        <p className="fl-explain">{explain}</p>
        {children}
      </div>
    </section>
  );
}

function PieceSvg({ piece, spec }: { piece: Piece; spec: Spec }) {
  const [x0, y0, x1, y1] = piece.bbox;
  const pad = 2;
  const w = x1 - x0 + pad * 2, h = y1 - y0 + pad * 2;
  const fill = pieceLook(piece, spec).color;
  const d = piece.outline.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ") + " Z";
  return (
    <figure className="fl-piece" style={{ width: `${Math.max(w * 2.2, 48)}px` }}>
      <svg viewBox={`${x0 - pad} ${y0 - pad} ${w} ${h}`} role="img" aria-label={piece.name}>
        <path d={d} fill={fill} stroke="#333" strokeWidth={0.35} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption>{piece.name}{piece.cutInFabric > 1 ? ` ×${piece.cutInFabric}` : ""}</figcaption>
    </figure>
  );
}

export function FlowPage() {
  const s = useStore();
  const t = useStageTimings();
  const hasDesign = Boolean(s.brief);
  const assumed = new Set(s.spec.assumed ?? []);
  const summary = describeSpecParts(s.spec, "en");
  const patternReal = PATTERN_GARMENTS.includes(s.spec.garment);
  const partsFound = Object.entries(s.sketch?.parts ?? {}) as [PartName, string[]][];
  const recipeOnly = Object.keys(s.spec.colors).filter((p) => !s.sketch?.parts?.[p as PartName]);
  const steps = (s as unknown as { history?: unknown[] }).history?.length ?? 0;
  const busy = s.busy.sketch || s.busy.spec || s.busy.transcribe;

  const fields: [string, string, string][] = [
    ["garment", s.spec.garment, "garment"], ["fabric", s.spec.fabric, "fabric"], ["fit", s.spec.fit, "fit"],
    ...(["collar", "sleeve", "cuff", "pocket"] as const).filter((k) => s.spec[k] !== "none").map((k) => [k, String(s.spec[k]), k] as [string, string, string]),
    ...Object.entries(s.spec.features).map(([k, v]) => [k.replace(/_/g, " "), v, `features.${k}`] as [string, string, string]),
  ];

  return (
    <div className="fl">
      <header className="fl-top">
        <div>
          <a href="/" className="fl-back">← App</a>
          <h1>How a garment is made, step by step</h1>
          <p>Start a design, then edit it by typing or speaking below. Every step updates live. {steps ? `${steps} undo step${steps > 1 ? "s" : ""} so far.` : ""}</p>
        </div>
        <div className="fl-try">
          <div><b>Designs</b>{DESIGNS.map((d) => <button key={d} disabled={busy} onClick={() => { if (!isBusy()) void newDesign(d); }}>{d}</button>)}</div>
          <div><b>Edits</b>{EDITS.map((d) => <button key={d} disabled={!hasDesign || busy} onClick={() => { if (!isBusy()) void submitText(d); }}>{d}</button>)}</div>
        </div>
      </header>

      <main className="fl-steps">
        <Step n={1} title="Your words" who="Brief" explain="You type or say what you want, in any language. Voice turns into text in about a second."
          badge={<Badge timing={t.transcribe} running={s.busy.transcribe} />}>
          {hasDesign ? <blockquote className="fl-quote">“{s.brief}”</blockquote> : <p className="fl-empty">Nothing yet. Pick a design above or use the bar at the bottom.</p>}
        </Step>

        <Step n={2} title="The drawing request" who="Sketch" explain="Gemini rewrites your words as a precise English request for F13: the garment, colour and details, front view, laid flat.">
          {s.sketch?.request ? <code className="fl-code">{s.sketch.request}</code>
            : <p className="fl-empty">{s.sketch?.source === "import" ? "You imported a sketch, so F13 redrew it from the description." : "Shown after the first F13 drawing."}</p>}
        </Step>

        <Step n={3} title="The sketch" who="Sketch · F13" explain="F13 draws a flat vector sketch. The app finds every part in it, so you can click a part to recolour it or give it a print."
          badge={<Badge timing={t.sketch} running={s.busy.sketch} />}>
          <div className="fl-two">
            <div className="fl-sketch"><SketchPanel /></div>
            <div>
              <h3>Parts found in the drawing</h3>
              <ul className="fl-parts">
                {partsFound.map(([p, ids]) => <li key={p}><b>{PART_LABEL[p] ?? p}</b> <small>{ids.length} shape{ids.length > 1 ? "s" : ""}</small></li>)}
              </ul>
              {recipeOnly.length > 0 && <p className="fl-note">In the recipe but not found as its own shape: {recipeOnly.join(", ")}.</p>}
            </div>
          </div>
        </Step>

        <Step n={4} title="The recipe" who="Spec · Gemini" explain="Gemini reads your words plus the parts in the drawing and writes the exact design. What you did not say, it guesses and marks as assumed. Parts in the drawing win over words."
          badge={<Badge timing={t.spec} running={s.busy.spec} />}>
          <Conflicts />
          <p className="fl-summary">{summary.map((p, i) => <span key={i}>{p.sep}<span className={p.assumed ? "assumed" : ""}>{p.text}</span></span>)}</p>
          <table className="fl-table"><tbody>
            {fields.map(([k, v, path]) => (
              <tr key={path}><th>{k}</th><td>{v}</td><td>{assumed.has(path) ? <span className="fl-tag guess">AI guessed</span> : <span className="fl-tag said">from you</span>}</td></tr>
            ))}
            {Object.entries(s.spec.colors).map(([part, hex]) => (
              <tr key={part}><th>{part} colour</th><td><span className="fl-swatch" style={{ background: hex }} />{colorName(hex!, "en")}{s.spec.prints[part as PartName] ? ` · ${s.spec.prints[part as PartName]!.type}` : ""}</td>
                <td>{assumed.has(`colors.${part}`) ? <span className="fl-tag guess">AI guessed</span> : <span className="fl-tag said">from you</span>}</td></tr>
            ))}
          </tbody></table>
          <details><summary>Raw recipe (JSON)</summary><pre>{JSON.stringify(s.spec, null, 2)}</pre></details>
        </Step>

        <Step n={5} title="The sewing pattern" who="Person B" badge={<Badge real={patternReal} />}
          explain="Code turns the recipe into exact pattern pieces in centimetres, with seams and sewing order. They are rebuilt from your recipe on every change: try “size L”, “short sleeves” or “mandarin collar”.">
          {patternReal ? (
            <>
              <p className="fl-note-plain">Size {s.measurements.size} · {s.pieces.length} pieces · chest {s.measurements.chest} cm · neck {s.measurements.neck} cm · sleeve {s.measurements.sleeve} cm
                {s.layout ? ` · ${(s.layout.lengthCm / 100).toFixed(2)} m of ${s.layout.fabricWidthCm} cm fabric` : ""}</p>
              {patternLimits(s.spec).map((t) => <p key={t} className="fl-note" role="status">{t}</p>)}
              <div className="fl-pieces">{s.pieces.map((p) => <PieceSvg key={p.id} piece={p} spec={s.spec} />)}</div>
            </>
          ) : (
            <p className="fl-empty">Patterns exist for shirts only so far. A {s.spec.garment} pattern is coming from B.</p>
          )}
        </Step>

        <Step n={6} title="3D" who="Person C" badge={<Badge real={patternReal} />}
          explain="The pattern pieces are sewn onto a mannequin in 3D, so you can see the fit and drape. Drag to turn it.">
          {patternReal ? <div className="fl-3d"><ThreeDPanel /></div> : <p className="fl-empty">3D follows the pattern: shirts only so far.</p>}
        </Step>

        <Step n={7} title="Factory pack" who="Factory pack"
          explain="One printable tech pack in the factory's language: cover, labelled sketches, recipe, materials, size chart, sewing order, construction, care and quality notes.">
          <div className="fl-pack">
            {["pt", "tr", "zh", "es", "en"].map((l) => (
              <button key={l} disabled={!hasDesign} onClick={() => void s.factory_pack(l)}>Open in {l.toUpperCase()}</button>
            ))}
          </div>
        </Step>
      </main>

      {s.error && (
        <div className="error-banner" role="alert">
          <span>{s.error}</span>
          <button type="button" className="error-banner-x" onClick={() => useStore.getState().setError(null)} aria-label="Dismiss">×</button>
        </div>
      )}
      <div className="fl-bar"><CommandBar /></div>
    </div>
  );
}
