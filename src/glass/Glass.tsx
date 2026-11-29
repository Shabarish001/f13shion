// The Glass UI (docs/design/flow/Ac*.dc.html, Luc's pick): three screens plus a start page, a header with the
// flow tabs, and the floating orb bar. Every control is wired to the real app (store, Sketch, B's pattern
// editor, C's 3D, the voice assistant, the factory pack). What the design shows but the app cannot do yet is
// drawn as a dashed "not built" control and listed under "Missing" (gaps.ts). Owned by A (orchestrator).
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { useStore } from "../store";
import { SketchPanel } from "../sketch/SketchPanel";
import { PatternEditor } from "../pattern/editor/PatternEditor";
import { chartOf } from "../pattern/engine";
import { seamName } from "../pattern/editor/seamNames";
import { capEase, capEaseText, easeFor } from "../pattern/measure";
import { saLabel } from "../pattern/allowance";
import { ThreeDPanel } from "../app/ThreeDPanel";
import { ClientReview } from "../ar/ClientReview";
import { ChatLog } from "../assistant/Assistant";
import { installNarrator } from "../assistant/narrator";
import { toggleTalk, useTalk } from "../assistant/conversation";
import { liveAvailable } from "../assistant/live";
import { stop, unlockAudio, useSpeaker } from "../assistant/speaker";
import { useChat } from "../assistant/chat";
import { usePushToTalk } from "../brief/usePushToTalk";
import { newDesign, submitText, isBusy, importFile } from "../brief/submit";
import { useImport } from "../brief/useImport";
import { describeSpec } from "../spec/describe";
import { colorName } from "../spec/colors";
import { DESIGNS, EDITS, Conflicts } from "../app/DesignPanel";
import { setSketchUi, useSketchUi } from "../sketch/state";
import { usePhysics, setPhysics } from "../three/physics";
import { physicsOf, weaveOf } from "../three/fabric";
import { useView3D } from "../three/viewOptions";
import { useBody, type BodyChoice } from "../three/body";
import { useRenderState } from "../render/renderNow";
import type { CoreMeasurement, Size } from "../contract";
import { GAPS, gap, gapsFor, type Screen } from "./gaps";
import { PinLayer } from "../versions/PinLayer";
import { VersionStage, VersionStrip } from "../versions/VersionView";
import { setMode, useVersions } from "../versions/store";
import "../versions/versions.css";
import { KeysPill } from "./KeysPill";
import { ShaderBg } from "./Shader";
import "./glass.css";

// ---------- routing (pushState, so the design in memory survives moving between screens) ----------
type Route = "start" | "sketch" | "pattern" | "studio";
const PATHS: Record<Route, string> = { start: "/", sketch: "/sketch", pattern: "/pattern", studio: "/studio" };
const routeOf = (p: string): Route => (Object.entries(PATHS).find(([, v]) => v === (p.replace(/\/$/, "") || "/"))?.[0] as Route) ?? "start";
const useRoute = create<{ route: Route }>(() => ({ route: routeOf(location.pathname) }));
export function go(r: Route) {
  if (useRoute.getState().route === r) return;
  history.pushState(null, "", PATHS[r]);
  useRoute.setState({ route: r });
  window.scrollTo(0, 0);
}
window.addEventListener("popstate", () => useRoute.setState({ route: routeOf(location.pathname) }));
export const GLASS_PATHS = Object.values(PATHS);

// ---------- small parts ----------
const Arrow = () => <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 12h16M14 6l6 6-6 6" /></svg>;
const Mic = () => <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="9" y="3" width="6" height="11" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;

/** A control the design has but the app does not: visible, dashed, disabled, with the reason on hover. */
function NotBuilt({ id, children, className = "" }: { id: string; children: ReactNode; className?: string }) {
  const g = gap(id);
  return <button type="button" className={`gl-btn gl-gap ${className}`} disabled title={g ? `Not built yet (${g.owner}): ${g.note}` : "Not built yet"}>{children}</button>;
}

export type OrbMode = "idle" | "listening" | "thinking" | "speaking";
export function Orb({ mode = "idle", size = 40 }: { mode?: OrbMode; size?: number }) {
  return (
    <span className={`gl-orb gl-orb--${mode}`} role="img" aria-label={`Assistant ${mode}`} style={{ width: size, height: size }}>
      {mode === "listening" && <><span className="gl-orb-ring" /><span className="gl-orb-ring" /></>}
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden>
        <g className="gl-orb-tilt" fill="none" stroke="currentColor" strokeWidth={size < 24 ? 4 : 2.2}>
          <circle cx="50" cy="50" r="48" />
          <ellipse cx="50" cy="50" rx="48" ry="16" />
          <ellipse cx="50" cy="32" rx="40" ry="11" />
          <ellipse cx="50" cy="68" rx="40" ry="11" />
          <ellipse className="gl-orb-m" cx="50" cy="50" rx="34" ry="48" />
          <ellipse className="gl-orb-m" cx="50" cy="50" rx="17" ry="48" />
          <line x1="50" y1="2" x2="50" y2="98" />
        </g>
      </svg>
    </span>
  );
}

function useOrbMode(mic: string): OrbMode {
  const phase = useTalk((s) => s.phase);
  const speaking = useSpeaker((s) => s.speaking);
  const busy = useStore((s) => s.busy.sketch || s.busy.spec || s.busy.transcribe);
  if (speaking || phase === "speaking") return "speaking";
  if (mic === "recording" || phase === "listening" || phase === "hearing") return "listening";
  if (busy || phase === "thinking" || mic === "starting") return "thinking";
  return "idle";
}

// ---------- header ----------

const UndoIcon = () => <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>;
const SpeakerIcon = ({ off }: { off: boolean }) => <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 9h4l5-4v14l-5-4H4z" />{off ? <path d="m17 9 5 6m0-6-5 6" /> : <path d="M17 8a5 5 0 0 1 0 8M19.5 5.5a8.5 8.5 0 0 1 0 13" />}</svg>;

function Header({ route, onGaps, gapCount }: { route: Route; onGaps(): void; gapCount: number }) {
  const brief = useStore((s) => s.brief);
  const spec = useStore((s) => s.spec);
  const size = useStore((s) => s.measurements.size);
  const canUndo = useStore((s) => s.history.length > 0);
  const muted = useSpeaker((s) => s.muted);
  const [packing, setPacking] = useState(false);
  const tabs: [Route, string, string][] = [["sketch", "01", "Sketch"], ["pattern", "02", "Design & pattern"], ["studio", "03", "3D studio"]];
  const pack = async () => {
    setPacking(true);
    try { await useStore.getState().factory_pack("en"); }
    catch (e) { useStore.getState().setError(e instanceof Error ? e.message : String(e)); }
    finally { setPacking(false); }
  };
  return (
    <header className="gl-head">
      <div className="gl-head-l">
        <a href="/" className="gl-logo" onClick={(e) => { e.preventDefault(); go("start"); }}>f13shion</a>
        {brief && <span className="gl-design" title={brief}>{describeSpec(spec)}{route === "studio" ? ` · ${size}` : ""}</span>}
      </div>
      <nav aria-label="Flow" className="gl-tabs">
        {tabs.map(([r, n, label]) => (
          <a key={r} href={PATHS[r]} aria-current={route === r ? "page" : undefined}
            onClick={(e) => { e.preventDefault(); go(r); }}><span className="gl-mono">{n}</span>{label}</a>
        ))}
      </nav>
      <div className="gl-head-r">
        <button type="button" className="gl-hbtn gl-hbtn--icon" disabled={!canUndo} onClick={() => useStore.getState().undo()} aria-label="Undo" title="Undo the last change"><UndoIcon /></button>
        <button type="button" className="gl-hbtn gl-hbtn--icon" aria-pressed={!muted} onClick={() => { unlockAudio(); useSpeaker.getState().setMuted(!muted); }}
          aria-label={muted ? "Voice off" : "Voice on"} title={muted ? "Talk-back is off: click to hear the answers" : "Talk-back is on: the app answers out loud"}><SpeakerIcon off={muted} /></button>
        <button type="button" className="gl-hbtn gl-hbtn--inv" disabled={!brief || packing} onClick={pack}
          title={brief ? "Open the tech pack for the factory in a new tab (choose the factory's language there)" : "Start a design first"}>{packing ? "Opening…" : "Factory pack"}</button>
        <KeysPill />
        <button type="button" className="gl-hbtn gl-hbtn--gap" onClick={onGaps} aria-expanded={undefined} title="What the design shows that is not built yet">Missing {gapCount}</button>
      </div>
    </header>
  );
}

// ---------- orb bar (push-to-talk for every screen, hands-free toggle, last line said) ----------
// Floating on the start page; docked into the footer of the main panel on the other screens, so it never covers work.
interface Mic { mic: string; press(): void; release(): void; meter: React.RefObject<HTMLButtonElement | null> }
const MicCtx = createContext<Mic | null>(null);

function OrbBar({ docked = false, hint }: { docked?: boolean; hint?: string }) {
  const { mic, press, release, meter } = useContext(MicCtx)!;
  const route = useRoute((r) => r.route);
  const mode = useOrbMode(mic);
  const phase = useTalk((s) => s.phase);
  const speaking = useSpeaker((s) => s.speaking);
  const last = useChat((s) => s.lines[s.lines.length - 1]);
  const stage = useSketchUi((s) => s.stage);
  const text = mic === "recording" ? "Listening… let go when you are done."
    : stage ?? hint ?? (last ? last.text : route === "start" ? "Hold SPACE and tell me what to make." : "Hold SPACE and tell me what to change.");
  return (
    <div className={`gl-orbbar${docked ? " gl-orbbar--dock" : ""}`}>
      <button type="button" ref={meter} className="gl-orbbar-orb" aria-label="Hold to talk" title="Hold to talk (or hold SPACE)"
        onPointerDown={(e) => { e.preventDefault(); unlockAudio(); press(); }} onPointerUp={release} onPointerLeave={() => mic !== "idle" && release()}>
        <Orb mode={mode} size={docked ? 30 : 40} />
      </button>
      <span className="gl-orbbar-text" role="status" aria-live="polite" title={text}>
        {text.includes("SPACE") ? <>Hold <kbd>SPACE</kbd> {text.split("SPACE ")[1]}</> : text}
      </span>
      <button type="button" className="gl-orbbar-btn" aria-pressed={phase !== "off"} onClick={() => { unlockAudio(); void toggleTalk(); }}
        title="Hands-free: just speak, the app answers">{phase === "off" ? "Talk" : "Stop"}</button>
      {speaking && <button type="button" className="gl-orbbar-btn" onClick={() => stop()}>Hush</button>}
    </div>
  );
}

// ---------- 00 start ----------
const CARDS: [string, string, string][] = [
  [DESIGNS[1], "Wrap dress", "SILK · V-NECK · MIDI"],
  [DESIGNS[0], "Oxford shirt", "BUTTON-DOWN · POCKET"],
  [DESIGNS[4], "Grauer Hoodie", "KÄNGURUTASCHE"],
];

function Start({ mic, press, release }: { mic: string; press(): void; release(): void }) {
  const [text, setText] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const busy = useStore((s) => s.busy.sketch || s.busy.spec);
  const start = (t: string) => { if (!t.trim() || isBusy()) return; go("sketch"); void newDesign(t.trim()); };
  const pick = (f?: File) => { if (!f) return; go("sketch"); void importFile(f); };
  return (
    <main className="gl-start">
      <div className="gl-start-head">
        <div className="gl-kicker">01 / Sketch</div>
        <h1>What are we making today?</h1>
        <p>Describe it, say it, or drop a sketch. F13 draws it in clean vectors, and you shape it by talking.</p>
      </div>
      <form className="gl-start-form" onSubmit={(e) => { e.preventDefault(); start(text); }}>
        <div className="gl-sweepbox">
          <div className="gl-sweep" aria-hidden />
          <div className="gl-sweep-in">
            <label htmlFor="gl-brief" className="sr-only">Describe a garment</label>
            <input id="gl-brief" value={text} onChange={(e) => setText(e.target.value)} placeholder="A boxy linen overshirt, camp collar, two flap pockets…" />
            <button type="button" className="gl-mic" aria-label="Hold to talk" aria-pressed={mic === "recording"}
              onPointerDown={(e) => { e.preventDefault(); unlockAudio(); press(); }} onPointerUp={release}><Mic /></button>
            <button type="submit" className="gl-go" disabled={busy || !text.trim()}>DRAW IT <Arrow /></button>
          </div>
        </div>
        <div className="gl-row-c">
          <button type="button" className="gl-btn" onClick={() => picker.current?.click()}>Import sketch</button>
          <NotBuilt id="front-back">Front + back</NotBuilt>
          <NotBuilt id="brief-lang" className="gl-mono">AUTO</NotBuilt>
          <input ref={picker} type="file" hidden accept="image/*,.svg" onChange={(e) => pick(e.target.files?.[0])} />
        </div>
      </form>
      <div className="gl-cards">
        {CARDS.map(([brief, name, tags]) => (
          <button key={name} type="button" className="gl-card" disabled={busy} onClick={() => start(brief)} title={brief}>
            <span className="gl-card-mark">{name === "Grauer Hoodie" ? "DE" : name.split(" ")[0].toUpperCase()}</span>
            <span className="gl-card-name">{name}</span><span className="gl-card-tags">{tags}</span>
          </button>
        ))}
        <button type="button" className="gl-card" onClick={() => picker.current?.click()}>
          <span className="gl-card-mark"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M4 20h16M12 4v12M6 10l6 6 6-6" /></svg></span>
          <span className="gl-card-name">Import a drawing</span><span className="gl-card-tags">PNG · JPG · SVG</span>
        </button>
      </div>
      <details className="gl-more">
        <summary>More designs</summary>
        <div className="gl-chips">{DESIGNS.map((d) => <button key={d} type="button" className="gl-btn" disabled={busy} onClick={() => start(d)}>{d}</button>)}</div>
      </details>
      <OrbBar />
    </main>
  );
}

// ---------- 01 sketch + chat ----------
function Reply({ placeholder = "Say or type what to change…" }: { placeholder?: string }) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const brief = useStore((s) => s.brief);
  const busy = useStore((s) => s.busy.sketch || s.busy.spec);
  const send = () => {
    const t = text.trim();
    if (!t || isBusy()) return;
    setText(""); input.current?.blur();
    void (brief ? submitText(t) : newDesign(t));
  };
  return (
    <form className="gl-reply" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <label htmlFor="gl-reply" className="sr-only">Reply</label>
      <input id="gl-reply" ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={brief ? placeholder : "Describe a garment…"} />
      <button type="submit" className="gl-send" aria-label="Send" disabled={busy || !text.trim()}><Arrow /></button>
    </form>
  );
}

function SketchScreen() {
  const brief = useStore((s) => s.brief);
  const partClick = useSketchUi((s) => s.partClick);
  const busy = useStore((s) => s.busy.sketch || s.busy.spec);
  const hasSketch = useStore((s) => !!s.sketch);
  const mode = useVersions((s) => s.mode);
  const body = useRef<HTMLDivElement>(null);
  return (
    <div className="gl-grid gl-grid--sketch">
      <aside className="gl-panel gl-chat" aria-label="Conversation">
        <div className="gl-chat-scroll">
          {!brief && !busy && (
            <div className="gl-empty">
              <div className="gl-label">NO DESIGN YET</div>
              <p>Type below what to make, hold <kbd>SPACE</kbd> and say it, or start from an example. The shirt on the right is a sample.</p>
              <div className="gl-empty-list">{CARDS.map(([b, name]) => <button key={name} type="button" className="gl-btn" onClick={() => { if (!isBusy()) void newDesign(b); }}>{name}</button>)}</div>
            </div>
          )}
          <ChatLog max={40} />
          <Conflicts />
        </div>
        <div className="gl-chat-try">
          <span className="gl-label">TRY</span>
          {EDITS.map((d) => <button key={d} type="button" className="gl-chip" disabled={!brief || busy} onClick={() => { if (!isBusy()) void submitText(d); }}>{d}</button>)}
          <NotBuilt id="reply-chips" className="gl-chip">Answer buttons</NotBuilt>
        </div>
        <Reply />
      </aside>
      <section className="gl-panel gl-sketch" aria-label="Sketch">
        <div className="gl-toolbar">
          <div role="toolbar" aria-label="Tools" className="gl-seg">
            <button type="button" className="gl-btn" aria-pressed={mode === "select" && partClick === "select"} onClick={() => { setMode("select"); setSketchUi({ partClick: "select" }); }}
              title="Click a part of the drawing to select it in the pattern and the 3D">Select</button>
            <button type="button" className="gl-btn" aria-pressed={mode === "comment"} aria-keyshortcuts="C" disabled={!hasSketch} title="Click a part and leave a comment: F13 draws a new version with it (C)" onClick={() => setMode(mode === "comment" ? "select" : "comment")}>Comment</button>
            <button type="button" className="gl-btn" aria-pressed={mode === "select" && partClick === "recolour"} aria-keyshortcuts="V" title="Click a part of the drawing to select it and recolour it or give it a print (V)" onClick={() => { setMode("select"); setSketchUi({ partClick: "recolour" }); }}>Recolour</button>
          </div>
          <span className="gl-label gl-tool-hint">{mode === "comment" ? "Click a part to comment" : partClick === "recolour" ? "Click a part to recolour it" : "Click a part: it lights up in the pattern and 3D"}</span>
          <VersionStrip />
        </div>
        <div className="gl-sketch-body vr-host" ref={body}><SketchPanel /><PinLayer root={body} /><VersionStage /></div>
        <div className="gl-foot gl-foot--dock">
          <OrbBar docked />
          <button type="button" className="gl-cta" disabled={!hasSketch} onClick={() => go("pattern")}>Continue to pattern <Arrow /></button>
        </div>
      </section>
    </div>
  );
}

// ---------- 02 design & pattern ----------
const FABRICS_2D = ["oxford", "linen", "poplin", "denim", "silk", "wool"];
const MEAS: [CoreMeasurement | "waist" | "hip", string][] = [["chest", "Chest"], ["waist", "Waist"], ["hip", "Hip"], ["neck", "Neck"], ["shoulder", "Shoulder"], ["sleeve", "Sleeve"], ["backLength", "Back length"], ["wrist", "Wrist"]];

function FabricPick({ list, label = "Fabric" }: { list: string[]; label?: string }) {
  const fabric = useStore((s) => s.spec.fabric);
  const brief = useStore((s) => s.brief);
  const busy = useStore((s) => s.busy.sketch || s.busy.spec);
  const w = weaveOf(fabric);
  return (
    <div role="radiogroup" aria-label={label} className="gl-radios">
      {list.map((f) => {
        const on = w === weaveOf(f);
        return <button key={f} type="button" role="radio" aria-checked={on} disabled={!brief || busy}
          onClick={() => { if (!on && !isBusy()) void submitText(`make it in ${f}`); }}>{f.toUpperCase()}</button>;
      })}
    </div>
  );
}

function SketchThumb({ svg, label }: { svg?: string; label: string }) {
  if (!svg) return <div className="gl-thumb gl-thumb--empty">{label}: open the back view on the sketch to draw it</div>;
  return <div className="gl-thumb" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />;
}

function Look() {
  const spec = useStore((s) => s.spec);
  const sketch = useStore((s) => s.sketch);
  const img = useStore((s) => s.renderImage);
  const back = useSketchUi((s) => s.back);
  const { busy } = useRenderState();
  const brief = useStore((s) => s.brief);
  return (
    <aside className="gl-panel gl-look" aria-label="Look">
      <div className="gl-label">LOOK</div>
      <figure className="gl-photo">
        {img ? <img src={img} alt="Photoreal render" /> : <div className="gl-photo-empty">No photoreal image yet</div>}
        <figcaption>
          <span>PHOTOREAL</span>
          <button type="button" className="gl-btn gl-btn--sm" disabled={!brief || busy} onClick={() => void useStore.getState().render().catch((e) => useStore.getState().setError(String(e)))}>{busy ? "Rendering…" : "Render"}</button>
        </figcaption>
      </figure>
      <div className="gl-thumbs">
        <SketchThumb svg={sketch?.svg} label="Front" />
        <SketchThumb svg={back?.sketch.svg} label="Back" />
      </div>
      <div className="gl-label">FABRIC <small>{spec.fabric}</small></div>
      <FabricPick list={FABRICS_2D.slice(0, 3)} />
      <div className="gl-colors">
        {Object.entries(spec.colors).map(([part, hex]) => (
          <div key={part}><span><i style={{ background: hex }} />{part.toUpperCase()}</span><span className="gl-mono" title={colorName(hex!, "en")}>{hex?.toUpperCase()}</span></div>
        ))}
      </div>
      <NotBuilt id="photoreal-auto" className="gl-btn--sm">Auto-update photoreal</NotBuilt>
    </aside>
  );
}

function Inspector() {
  const pieces = useStore((s) => s.pieces);
  const seams = useStore((s) => s.seams);
  const sel = useStore((s) => s.selectedPieceId);
  const m = useStore((s) => s.measurements);
  const piece = pieces.find((p) => p.id === sel) ?? null;
  const name = (id: string) => pieces.find((p) => p.id === id)?.name ?? id;
  const mine = piece ? seams.filter((s) => ("piece" in s.a && s.a.piece === piece.id) || s.b?.piece === piece.id) : [];
  return (
    <aside className="gl-panel gl-insp" aria-label="Inspector">
      {piece ? (
        <>
          <div className="gl-insp-head"><h2>{piece.name}</h2><span className="gl-mono">× {piece.cutInFabric}{piece.side !== "center" ? " · MIRRORED" : ""}</span></div>
          <dl className="gl-dl">
            <dt>AREA</dt><dd>{Math.round(piece.areaCm2)} CM²</dd>
            <dt>GRAIN</dt><dd>{piece.grain.toUpperCase()}</dd>
            <dt>SEAM ALLOWANCE</dt><dd>{saLabel(piece).toUpperCase()}</dd>
            <dt>SIZE</dt><dd>{(piece.bbox[2] - piece.bbox[0]).toFixed(1)} × {(piece.bbox[3] - piece.bbox[1]).toFixed(1)} CM</dd>
          </dl>
          <div className="gl-label">SEWS TO</div>
          <div className="gl-list">
            {mine.length ? mine.map((s) => {
              const other = "piece" in s.a && s.a.piece === piece.id ? s.b?.piece : ("piece" in s.a ? s.a.piece : undefined);
              const len = "lengthCm" in s.a ? s.a.lengthCm : undefined;
              const ease = easeFor(s, piece.id);   // this piece's side minus the other side
              const label = other && other !== piece.id ? `${name(other)} · ${seamName(s).toLowerCase()}` : seamName(s);
              return <div key={s.id}><span>{label}</span><span className="gl-mono">{len ? `${len.toFixed(1)} CM` : s.type.toUpperCase()}{ease !== null && Math.abs(ease) >= 0.05 ? ` · ${ease > 0 ? "+" : "−"}${Math.abs(ease).toFixed(1)}` : ""} · #{s.order}</span></div>;
            }) : <div><span>No seams listed</span></div>}
          </div>
          {(() => { const c = capEase(piece.id, seams); return c ? <div className="gl-label">{capEaseText(c).toUpperCase()}</div> : null; })()}
          <NotBuilt id="piece-dims" className="gl-btn--sm">Edit this piece's dimensions</NotBuilt>
        </>
      ) : <div className="gl-insp-head"><h2>Measurements</h2><span className="gl-mono">PICK A PIECE</span></div>}
      <div className="gl-label">BODY · SIZE {m.size}</div>
      <div className="gl-fields">
        {MEAS.map(([k, label]) => {
          const v = m[k as keyof typeof m] as number | undefined;
          const shown = k === "chest" && chartOf(useStore.getState().spec.garment) === "women" ? "Bust" : label;
          return (
            <label key={k}>{shown}
              <span><input type="number" step="0.5" defaultValue={v ?? ""} key={`${k}-${v}`} placeholder="auto" aria-label={`${label} in cm`}
                disabled={k === "waist" || k === "hip" ? false : v == null}
                onBlur={(e) => {
                  const n = Number(e.target.value);
                  if (e.target.value && n > 0 && n !== v) useStore.getState().set_measurement(k as CoreMeasurement, n);
                  else if (!e.target.value && v != null && (k === "waist" || k === "hip")) useStore.getState().set_measurement(k as CoreMeasurement, 0);   // empty = auto
                }}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} /><span>CM</span></span>
            </label>
          );
        })}
      </div>
      <div className="gl-insp-foot"><button type="button" className="gl-cta" onClick={() => go("studio")}>Drape it in 3D <Arrow /></button></div>
    </aside>
  );
}

function SizeBar() {
  const size = useStore((s) => s.measurements.size);
  return (
    <div className="gl-seg" role="group" aria-label="Size">
      <span className="gl-label">SIZE</span>
      {(["XS", "S", "M", "L", "XL"] as Size[]).map((z) => <button key={z} type="button" className="gl-btn" aria-pressed={size === z} onClick={() => useStore.getState().set_size(z)}>{z}</button>)}
    </div>
  );
}

function PatternStats() {
  const pieces = useStore((s) => s.pieces.length);
  const seams = useStore((s) => s.seams.length);
  const layout = useStore((s) => s.layout);
  return (
    <div className="gl-foot gl-foot--dock">
      <span className="gl-stats gl-mono"><span>{pieces} PIECES</span><span>{seams} SEAMS</span>
        {layout && <><span title={`${layout.fabricWidthCm} cm wide fabric`}>{(layout.lengthCm / 100).toFixed(2)} M<span className="gl-stat-x"> · {layout.fabricWidthCm} CM</span></span><span className="gl-stat-x">{Math.round(layout.usage * (layout.usage <= 1 ? 100 : 1))}% USED</span></>}</span>
      <OrbBar docked />
    </div>
  );
}

function PatternScreen() {
  return (
    <div className="gl-grid gl-grid--pattern">
      <Look />
      <section className="gl-panel gl-pat" aria-label="Pattern">
        <div className="gl-toolbar gl-toolbar--over"><SizeBar /></div>
        <div className="gl-pat-body"><PatternEditor /></div>
        <PatternStats />
      </section>
      <Inspector />
    </div>
  );
}

// ---------- 03 3D studio ----------
const FABRICS_3D = ["oxford", "linen", "denim", "jersey", "silk", "wool"];

function StudioProps() {
  const fabric = useStore((s) => s.spec.fabric);
  const size = useStore((s) => s.measurements.size);
  const brief = useStore((s) => s.brief);
  const body = useBody((b) => b.choice);
  const { busy } = useRenderState();
  const p = physicsOf(fabric);
  const [tab, setTab] = useState<"fabric" | "trims" | "stitch">("fabric");
  return (
    <aside className="gl-panel gl-props" aria-label="Properties">
      <div role="tablist" aria-label="Object browser" className="gl-tabs2">
        {(["fabric", "trims", "stitch"] as const).map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t.toUpperCase()}</button>)}
      </div>
      {tab === "fabric" ? (
        <div className="gl-props-body">
          <h2>{fabric}</h2>
          <dl className="gl-dl">
            <dt>WEAVE</dt><dd>{weaveOf(fabric).toUpperCase()}</dd>
            <dt>WEIGHT</dt><dd>×{p.weight}</dd>
            <dt>BEND</dt><dd>{p.bend}</dd>
            <dt>STRETCH</dt><dd>{p.maxStretch <= 1.1 ? "LOW" : p.maxStretch <= 1.3 ? "MEDIUM" : "HIGH"}</dd>
            <dt>CLING</dt><dd>{p.cling}</dd>
            <dt>SIZE</dt><dd>{size}</dd>
          </dl>
          <label className="gl-label" htmlFor="gl-body">AVATAR</label>
          <select id="gl-body" className="gl-hsel" value={body} onChange={(e) => useBody.setState({ choice: e.target.value as BodyChoice })}>
            <option value="auto">Auto (by garment)</option><option value="man">Man</option><option value="woman">Woman</option>
          </select>
          <SizeBar />
          <button type="button" className="gl-cta" disabled={!brief || busy} onClick={() => void useStore.getState().render().catch((e) => useStore.getState().setError(String(e)))}>{busy ? "Rendering…" : "Render"} <Arrow /></button>
        </div>
      ) : (
        <div className="gl-props-body"><NotBuilt id="trims-stitch">{tab === "trims" ? "Buttons, zips, labels" : "Stitch types"}</NotBuilt></div>
      )}
      <div className="gl-review"><ClientReview /></div>
    </aside>
  );
}

function StudioScreen() {
  const physics = usePhysics();
  const fitMap = useView3D((v) => v.fitMap);
  return (
    <div className="gl-grid gl-grid--studio">
      <section className="gl-panel gl-3d" aria-label="3D window">
        <div className="gl-toolbar">
          <div role="toolbar" aria-label="3D tools" className="gl-seg">
            <button type="button" className="gl-btn gl-btn--inv" aria-pressed={physics.on} onClick={() => setPhysics(!physics.on)}>
              {physics.on ? "■ STOP SIM" : "▶ SIMULATE"}</button>
            <span className="gl-label">{physics.on ? physics.status.toUpperCase() : "STATIC"}</span>
          </div>
          <div role="group" aria-label="Shading" className="gl-seg">
            <NotBuilt id="wire">WIRE</NotBuilt>
            <button type="button" className="gl-btn" aria-pressed={fitMap} onClick={() => useView3D.setState({ fitMap: true })}>STRAIN</button>
            <button type="button" className="gl-btn" aria-pressed={!fitMap} onClick={() => useView3D.setState({ fitMap: false })}>FABRIC</button>
          </div>
        </div>
        <div className="gl-3d-body"><ThreeDPanel fill /></div>
        <div className="gl-foot"><FabricPick list={FABRICS_3D} /><NotBuilt id="sim-readout" className="gl-btn--sm">SIM 86/120 · FPS</NotBuilt><NotBuilt id="gizmo" className="gl-btn--sm">AXES</NotBuilt></div>
      </section>
      <section className="gl-panel gl-2d" aria-label="2D pattern window">
        <div className="gl-pat-body"><PatternEditor /></div>
        <div className="gl-foot gl-foot--dock"><OrbBar docked /><NotBuilt id="segment" className="gl-btn--sm">SEGMENT</NotBuilt></div>
      </section>
      <StudioProps />
    </div>
  );
}

// ---------- missing panel ----------
function GapsPanel({ route, onClose }: { route: Route; onClose(): void }) {
  const here = new Set(gapsFor(route as Screen).map((g) => g.id));
  const order: Screen[] = ["all", "start", "sketch", "pattern", "studio"];
  const title: Record<Screen, string> = { all: "Everywhere", start: "Start", sketch: "01 Sketch", pattern: "02 Design & pattern", studio: "03 3D studio" };
  return (
    <div className="gl-gaps" role="dialog" aria-label="Not built yet">
      <div className="gl-gaps-head"><h2>Not built yet · {GAPS.length}</h2><button type="button" className="gl-btn" onClick={onClose}>Close</button></div>
      <p>In the Glass design but not in the app. Dashed controls on each screen are these. Bold = on this screen.
        The old all-in-one test layout is at <a href="/classic">/classic</a>.</p>
      {order.map((s) => (
        <section key={s}>
          <h3>{title[s]}</h3>
          <ul>{GAPS.filter((g) => g.screen === s).map((g) => (
            <li key={g.id} className={here.has(g.id) ? "here" : ""}><b>{g.what}</b> <span className="gl-mono">{g.owner}</span><br /><small>{g.note}</small></li>
          ))}</ul>
        </section>
      ))}
    </div>
  );
}

// ---------- shell ----------
export function GlassApp() {
  const route = useRoute((r) => r.route);
  const error = useStore((s) => s.error);
  const [gapsOpen, setGapsOpen] = useState(false);
  const meter = useRef<HTMLButtonElement>(null);
  const dragging = useImport();
  useEffect(() => installNarrator(), []);
  useEffect(() => { void liveAvailable(); }, []);
  useEffect(() => {
    const go1 = () => unlockAudio();
    window.addEventListener("pointerdown", go1, { once: true });
    window.addEventListener("keydown", go1, { once: true });
    return () => { window.removeEventListener("pointerdown", go1); window.removeEventListener("keydown", go1); };
  }, []);
  // A dropped file starts a design: show the sketch screen.
  useEffect(() => { if (dragging && route === "start") go("sketch"); }, [dragging, route]);
  // One push-to-talk for every screen: on the start page it starts a design, elsewhere it edits.
  const { mic, press, release } = usePushToTalk((t) => {
    if (!t.trim() || isBusy()) return;
    if (!useStore.getState().brief || useRoute.getState().route === "start") { go("sketch"); void newDesign(t); }
    else void submitText(t);
  }, meter);
  return (
    <MicCtx.Provider value={{ mic, press, release, meter }}>
    <div className={`gl gl--${route}`}>
      <ShaderBg />
      <Header route={route} onGaps={() => setGapsOpen((o) => !o)} gapCount={GAPS.length} />
      {route === "start" && <Start mic={mic} press={press} release={release} />}
      {route === "sketch" && <SketchScreen />}
      {route === "pattern" && <PatternScreen />}
      {route === "studio" && <StudioScreen />}
      {gapsOpen && <GapsPanel route={route} onClose={() => setGapsOpen(false)} />}
      {dragging && <div className="gl-drop">Drop the drawing to start a design</div>}
      {error && <div className="gl-error" role="alert">{error}<button type="button" onClick={() => useStore.getState().setError(null)} aria-label="Dismiss">×</button></div>}
    </div>
    </MicCtx.Provider>
  );
}
