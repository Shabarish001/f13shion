// The Glass UI (docs/design/flow/Ac*.dc.html, Luc's pick): three screens plus a start page, a header with the
// flow tabs, and the floating orb bar. Every control is wired to the real app (store, Sketch, B's pattern
// editor, C's 3D, the voice assistant, the factory pack). What the design shows but the app cannot do yet is
// drawn as a dashed "not built" control and listed under "Missing" (gaps.ts). Owned by A (orchestrator).
import DOMPurify from "dompurify";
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
import { current3D } from "../three/Shirt3D";
import { useSewing } from "../three/sewingView";
import { measureSeamGap } from "../three/report";
import { edits, usePatternEdits } from "../pattern/edits";
import { undoLatest } from "../voice/router";
import { ClientReview } from "../ar/ClientReview";
import { useAudience } from "../ar/audience";
import { FitReport } from "../ar/FitReport";
import { ChatLog } from "../assistant/Assistant";
import { installNarrator } from "../assistant/narrator";
import { toggleTalk, useTalk } from "../assistant/conversation";
import { liveAvailable } from "../assistant/live";
import { stop, unlockAudio, useSpeaker } from "../assistant/speaker";
import { useChat } from "../assistant/chat";
import { usePushToTalk } from "../brief/usePushToTalk";
import { newDesign, submitText, isBusy, importFile } from "../brief/submit";
import { useImport } from "../brief/useImport";
import { describeSpec, describeSpecParts } from "../spec/describe";
import { colorName } from "../spec/colors";
import { DESIGNS, EDITS, Conflicts } from "../app/DesignPanel";
import { setSketchUi, useSketchUi } from "../sketch/state";
import { currentCloth, usePhysics, setPhysics } from "../three/physics";
import { physicsOf, weaveOf } from "../three/fabric";
import { useView3D } from "../three/viewOptions";
import { useBody, type BodyChoice } from "../three/body";
import { useRenderState } from "../render/renderNow";
import type { CoreMeasurement, Size } from "../contract";
import { GAPS, gap, gapsFor, type Screen } from "./gaps";
import { PinLayer } from "../versions/PinLayer";
import { RegionLayer, toggleRegionMode } from "../region/RegionLayer";
import { useRegion } from "../region/state";
import { VersionStage, VersionStrip } from "../versions/VersionView";
import { setMode, useVersions } from "../versions/store";
import "../versions/versions.css";
import { KeysPill } from "./KeysPill";
import { useLastFail } from "../pipeline";
import { PlanCard } from "../agent/PlanCard";
import { FloatingChat } from "../agent/FloatingChat";
import { useAgent } from "../agent/state";
import { CommentToggle, Comments3D } from "../agent/Comments3D";
import { useC3 } from "../agent/comments3dState";
import { Spotlight } from "../agent/Spotlight";
import { registerGo } from "../agent/ui";
import { AskBox } from "../agent/AskBox";
import { ShaderBg } from "./Shader";
import { installAutosave, restoreSaved, savedDesign } from "./autosave";
import "@fontsource/michroma/400.css";
import "@fontsource-variable/instrument-sans/wght.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import { AvatarCard, PhotoButtons, StageBar, SwatchTray } from "./StudioStage";
import "./glass.css";
import { DotThumb, MicWave, PatternSkeleton, SimProgress, SketchMotion, Ticker, useExitGhosts, useOrbRate, usePatternMorph, useRouteDir } from "./motion/motion";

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
registerGo(go);   // the co-pilot (src/agent) switches screens through the same router
export const GLASS_PATHS = Object.values(PATHS);
/** ?dev shows the debug text (tool calls, timings) that a designer never needs. */
const DEV = new URLSearchParams(location.search).has("dev");

// ---------- small parts ----------
const Arrow = () => <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 12h16M14 6l6 6-6 6" /></svg>;
const Mic = () => <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="9" y="3" width="6" height="11" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;

/** A control the design has but the app does not: visible, dashed, disabled, with the reason on hover. */
function NotBuilt({ id, children, className = "" }: { id: string; children: ReactNode; className?: string }) {
  const g = gap(id);
  if (!DEV) return null;   // on screen only with ?dev; the menu's "Not built yet" lists them all
  return <button type="button" className={`gl-btn gl-gap ${className}`} disabled title={g ? `Not built yet (${g.owner}): ${g.note}` : "Not built yet"}>{children}</button>;
}

export type OrbMode = "idle" | "listening" | "thinking" | "speaking";
export function Orb({ mode = "idle", size = 40 }: { mode?: OrbMode; size?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useOrbRate(ref, mode);   // the meridians spin up and down smoothly between states (motion.md)
  return (
    <span ref={ref} className={`gl-orb gl-orb--${mode}`} role="img" aria-label={`Assistant ${mode}`} style={{ width: size, height: size }}>
      {mode === "listening" && <><span className="gl-orb-halo" /><span className="gl-orb-ring" /><span className="gl-orb-ring" /></>}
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

// ---------- the page dots (bottom centre, like the iOS home screen): the three screens, no labels ----------
const SCREENS: [Route, string][] = [["sketch", "Sketch"], ["pattern", "Design & pattern"], ["studio", "3D studio"]];
const usePacking = create<{ on: boolean }>(() => ({ on: false }));
function step(d: 1 | -1) {
  const i = SCREENS.findIndex(([r]) => r === useRoute.getState().route);
  const next = i < 0 ? (d > 0 ? 0 : -1) : i + d;
  if (next < 0 || next >= SCREENS.length) return;
  const target = SCREENS[next][0];
  if (target !== "sketch" && !useStore.getState().sketch) return;
  go(target);
}

function PageDots() {
  const route = useRoute((r) => r.route);
  const hasSketch = useStore((s) => !!s.sketch);
  const drawing = useStore((s) => s.busy.sketch || s.busy.spec);
  const packing = usePacking((p) => p.on);
  const busy = drawing || packing;
  const i = SCREENS.findIndex(([r]) => r === route);
  return (
    <nav className={`gl-dots${busy ? " gl-dots--busy" : ""}`} aria-label="Screens" aria-busy={busy} data-thumb>
      <button type="button" className="gl-dots-arrow" aria-label="Previous screen" title="Previous screen (←)" disabled={i <= 0} onClick={() => step(-1)}>
        <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M15 5l-7 7 7 7" /></svg></button>
      <span className="gl-dots-track"><DotThumb i={i} />
      {SCREENS.map(([r, label]) => {
        const disabled = r !== "sketch" && !hasSketch;
        return (
          <button key={r} type="button" className="gl-dot" data-agent={`tab-${r}`} aria-label={label}
            title={disabled ? `${label} (draw a sketch first)` : label}
            aria-current={route === r ? "page" : undefined} disabled={disabled} onClick={() => go(r)}><i /></button>
        );
      })}</span>
      <button type="button" className="gl-dots-arrow" aria-label="Next screen" title="Next screen (→)" disabled={i >= SCREENS.length - 1 || (i >= 0 && !hasSketch)} onClick={() => step(1)}>
        <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M9 5l7 7-7 7" /></svg></button>
    </nav>
  );
}

/** ← → and a horizontal swipe (trackpad or touch) move between the screens, unless something else used them. */
function useScreenGestures() {
  useEffect(() => {
    const busyTarget = (t: EventTarget | null) => t instanceof Element && !!t.closest("input, textarea, select, [contenteditable], svg, canvas, .pe, .gl-head, [role=slider], [role=dialog]");
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || busyTarget(e.target)) return;
      if (useRoute.getState().route === "start") return;
      // after every other listener: the pattern editor nudges a selected point with the arrows (and says so)
      setTimeout(() => { if (!e.defaultPrevented) step(e.key === "ArrowRight" ? 1 : -1); }, 0);
    };
    let acc = 0, last = 0;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) < Math.abs(e.deltaY) * 2 || busyTarget(e.target) || useRoute.getState().route === "start") return;
      const now = Date.now();
      if (now - last < 900) return;
      acc += e.deltaX;
      if (Math.abs(acc) > 160) { step(acc > 0 ? 1 : -1); acc = 0; last = now; }
    };
    let x0: number | null = null, y0 = 0;
    const onTouchStart = (e: TouchEvent) => { x0 = busyTarget(e.target) || e.touches.length !== 1 ? null : e.touches[0].clientX; y0 = e.touches[0].clientY; };
    const onTouchEnd = (e: TouchEvent) => {
      if (x0 == null || useRoute.getState().route === "start") return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 2) step(dx < 0 ? 1 : -1);
      x0 = null;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd);
    return () => {
      window.removeEventListener("keydown", onKey); window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart); window.removeEventListener("touchend", onTouchEnd);
    };
  }, []);
}

// ---------- header ----------

const UndoIcon = () => <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>;
const SpeakerIcon = ({ off }: { off: boolean }) => <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 9h4l5-4v14l-5-4H4z" />{off ? <path d="m17 9 5 6m0-6-5 6" /> : <path d="M17 8a5 5 0 0 1 0 8M19.5 5.5a8.5 8.5 0 0 1 0 13" />}</svg>;

function Header({ route, onGaps, gapCount }: { route: Route; onGaps(): void; gapCount: number }) {
  const brief = useStore((s) => s.brief);
  const spec = useStore((s) => s.spec);
  const size = useStore((s) => s.measurements.size);
  const storeCanUndo = useStore((s) => s.history.length > 0);
  const patCanUndo = usePatternEdits((e) => e.past.length > 0);
  const canUndo = storeCanUndo || patCanUndo;
  const muted = useSpeaker((s) => s.muted);
  const packing = usePacking((p) => p.on);
  const setPacking = (on: boolean) => usePacking.setState({ on });
  const [menu, setMenu] = useState(false);
  const [packed, setPacked] = useState(false);   // pressed → done: "Opened ✓" for a moment (motion.md)
  useEffect(() => { if (!packed) return; const t = setTimeout(() => setPacked(false), 1600); return () => clearTimeout(t); }, [packed]);
  const nv = useVersions((v) => v.versions.length);
  const cur = useVersions((v) => v.current);
  const specParts = describeSpecParts(spec);
  const dotIdx = specParts.findIndex((p, i) => i > 0 && p.sep.includes("·"));
  const shortName = (dotIdx > 0 ? specParts.slice(0, dotIdx) : specParts).map((p, i) => (i ? p.sep : "") + p.text).join("");
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (!(e.target as Element).closest?.(".gl-menu")) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    window.addEventListener("pointerdown", close); window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", esc); };
  }, [menu]);
  const pack = async () => {
    setPacking(true);
    try { await useStore.getState().factory_pack("en"); setPacked(true); }
    catch (e) { useStore.getState().setError(e instanceof Error ? e.message : String(e)); }
    finally { setPacking(false); }
  };
  return (
    <header className="gl-head">
      <div className="gl-head-l">
        <a href="/" className="gl-logo" data-agent="tab-start" onClick={(e) => { e.preventDefault(); go("start"); }}>f13shion</a>
        {brief && <span className="gl-design" title={`${brief}\n${describeSpec(spec)}`}>{shortName}{nv > 1 ? ` · V${cur ?? nv}` : ""}{route !== "sketch" ? ` · ${size}` : ""}</span>}
      </div>
      <div className="gl-head-r">
        <button type="button" className="gl-hbtn gl-hbtn--icon" data-agent="undo" disabled={!canUndo} onClick={() => undoLatest()} aria-label="Undo" title="Undo the last change"><UndoIcon /></button>
        <button type="button" className="gl-hbtn gl-hbtn--icon" aria-pressed={!muted} onClick={() => { unlockAudio(); useSpeaker.getState().setMuted(!muted); }}
          aria-label={muted ? "Voice off" : "Voice on"} title={muted ? "Talk-back is off: click to hear the answers" : "Talk-back is on: the app answers out loud"}><SpeakerIcon off={muted} /></button>
        <button type="button" className="gl-hbtn gl-hbtn--inv" data-agent="pack" data-busy={packing || undefined} disabled={!brief || packing} onClick={pack}
          title={brief ? "Open the tech pack for the factory in a new tab (choose the factory's language there)" : "Start a design first"}>{packing ? "Opening…" : packed ? <span className="mo-done" aria-label="Factory pack (opened)">Opened</span> : "Factory pack"}</button>
        <KeysPill />
      </div>
      <div className="gl-menu">
        <button type="button" className="gl-hbtn gl-hbtn--icon" aria-haspopup="menu" aria-expanded={menu} aria-label="More" title="More" onClick={() => setMenu((m) => !m)}>
          <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
        </button>
        {menu && (
          <div className="gl-menu-list" role="menu">
            {DEV && <button type="button" role="menuitem" onClick={() => { setMenu(false); onGaps(); }}>Not built yet <span className="gl-mono">{gapCount}</span></button>}
            {DEV && <button type="button" role="menuitem" disabled title={gap("projects")?.note}>Projects <span className="gl-mono">SOON</span></button>}
            <a role="menuitem" href="/classic">Classic layout</a>
          </div>
        )}
      </div>
    </header>
  );
}

// ---------- orb bar (push-to-talk for every screen, hands-free toggle, last line said) ----------
// Floating on the start page; docked into the footer of the main panel on the other screens, so it never covers work.
interface Mic { mic: string; press(): void; release(): void; meter: React.RefObject<HTMLButtonElement | null> }
const MicCtx = createContext<Mic | null>(null);

function pttProps(mic: string, press: () => void, release: () => void) {
  return {
    "data-ptt": "",
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      unlockAudio();
      press();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture?.(e.pointerId);
      release();
    },
    onPointerCancel: () => release(),
    onLostPointerCapture: () => { if (mic !== "idle") release(); },
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      if (!e.repeat) { unlockAudio(); press(); }
    },
    onKeyUp: (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      release();
    },
    onBlur: () => { if (mic !== "idle") release(); },
  };
}

function OrbBar({ docked = false, hint }: { docked?: boolean; hint?: string }) {
  const { mic, press, release, meter } = useContext(MicCtx)!;
  const route = useRoute((r) => r.route);
  const mode = useOrbMode(mic);
  const phase = useTalk((s) => s.phase);
  const speaking = useSpeaker((s) => s.speaking);
  const last = useChat((s) => [...s.lines].reverse().find((l) => DEV || l.who !== "did"));   // tool lines only with ?dev
  const stage = useSketchUi((s) => s.stage);
  const text = mic === "recording" ? "Listening… let go when you are done."
    : stage ?? hint ?? (last ? last.text : route === "start" ? "Hold SPACE and tell me what to make." : "Hold SPACE and tell me what to change.");
  return (
    <div className={`gl-orbbar${docked ? " gl-orbbar--dock" : ""}`}>
      <button type="button" ref={meter} className="gl-orbbar-orb" data-agent="orb" aria-label="Hold to talk" title="Hold to talk (or hold SPACE)"
        aria-pressed={mic === "recording"} {...pttProps(mic, press, release)}>
        <Orb mode={mode} size={docked ? 30 : 40} />
      </button>
      <span className="gl-orbbar-text" role="status" aria-live="polite" title={text}>
        {mic === "recording" && <MicWave on />}
        {text.includes("SPACE") ? <>Hold <kbd>SPACE</kbd> {text.split("SPACE ")[1]}</> : text}
      </span>
      {docked && route !== "sketch" && <AskBox />}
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

/** On the start page: the design saved in this browser, one click away (only when nothing is open). */
function Resume() {
  const brief = useStore((s) => s.brief);
  const [saved] = useState(savedDesign);
  if (brief || !saved) return null;
  return (
    <button type="button" className="gl-resume" onClick={() => { if (restoreSaved()) go("sketch"); }}>
      <span className="gl-label">CONTINUE</span><span className="gl-resume-name">{saved.brief}</span><Arrow />
    </button>
  );
}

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
      <form className="gl-start-form" data-busy={busy || undefined} onSubmit={(e) => { e.preventDefault(); start(text); }}>
        <div className="gl-sweepbox">
          <div className="gl-sweep" aria-hidden />
          <div className="gl-sweep-in">
            <label htmlFor="gl-brief" className="sr-only">Describe a garment</label>
            <input id="gl-brief" value={text} onChange={(e) => setText(e.target.value)} placeholder="A boxy linen overshirt, camp collar, two flap pockets…" />
            <button type="button" className="gl-mic" aria-label="Hold to talk" aria-pressed={mic === "recording"}
              {...pttProps(mic, press, release)}><Mic /></button>
            <button type="submit" className="gl-go" disabled={busy || !text.trim()}>DRAW IT <Arrow /></button>
          </div>
        </div>
        <div className="gl-row-c">
          <button type="button" className="gl-btn" onClick={() => picker.current?.click()}>Import sketch</button>
          <input ref={picker} type="file" hidden accept="image/*,.svg" onChange={(e) => pick(e.target.files?.[0])} />
        </div>
      </form>
      <Resume />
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
  const send = () => {
    const t = text.trim();
    if (!t) return;
    if (!brief && isBusy()) return;
    setText(""); input.current?.blur();
    void (brief ? submitText(t) : newDesign(t));   // while busy, submitText queues it (the plan card shows "Next")
  };
  return (
    <form className="gl-reply" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <label htmlFor="gl-reply" className="sr-only">Reply</label>
      <input id="gl-reply" ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={brief ? placeholder : "Describe a garment…"} />
      <button type="submit" className="gl-send" aria-label="Send" disabled={!text.trim()}><Arrow /></button>
    </form>
  );
}

/** The sketch panel before F13 has drawn anything, or after the first drawing failed (with Retry). */
function SketchEmpty() {
  const failed = useLastFail((f) => f.brief);
  return (
    <div className="gl-sk-empty" role={failed ? "alert" : undefined}>
      {failed ? <>
        <div className="gl-label">F13 COULDN'T DRAW THIS</div>
        <p>“{failed}”</p>
        <button type="button" className="gl-cta" onClick={() => { if (!isBusy()) void newDesign(failed); }}>Try again <Arrow /></button>
      </> : <>
        <div className="gl-label">NO DRAWING YET</div>
        <p>Describe a garment on the left, hold <kbd>SPACE</kbd> and say it, or pick an example.</p>
        <div className="gl-empty-list">{CARDS.map(([b, name]) => <button key={name} type="button" className="gl-btn" onClick={() => { if (!isBusy()) void newDesign(b); }}>{name}</button>)}</div>
      </>}
    </div>
  );
}

// Three suggestions that fit the garment, next ones as you use them. Only the demo chips (EDITS): those are cached
// for every example design, so they work offline too.
// English only (Luc): the German collar chip of /classic is "make the collar black" here.
const COLLAR_BLACK = "make the collar black";
const TRY_ORDER: Record<string, string[]> = {
  shirt: [EDITS[0], COLLAR_BLACK, EDITS[2], EDITS[4], EDITS[5]],
  dress: [EDITS[3], EDITS[2], EDITS[4], EDITS[0], EDITS[5]],
  skirt: [EDITS[3], EDITS[4], EDITS[5]],
  trousers: [EDITS[4], EDITS[5]],
  other: [EDITS[0], EDITS[2], EDITS[4], EDITS[5]],
};
const TRY_KIND: Record<string, string> = { shirt: "shirt", blouse: "shirt", dress: "dress", skirt: "skirt", jumpsuit: "dress", trousers: "trousers", shorts: "trousers" };
const useTried = create<{ brief: string; used: string[] }>(() => ({ brief: "", used: [] }));

function TryChips() {
  const brief = useStore((s) => s.brief);
  const garment = useStore((s) => s.spec.garment);
  const sleeve = useStore((s) => s.spec.sleeve);
  const busy = useStore((s) => s.busy.sketch || s.busy.spec);
  const agentBusy = useAgent((s) => s.busy);
  const storeCanUndo = useStore((s) => s.history.length > 0);
  const patCanUndo = usePatternEdits((e) => e.past.length > 0);
  const canUndo = storeCanUndo || patCanUndo;
  const tried = useTried();
  const used = tried.brief === brief ? tried.used : [];
  if (!brief) return null;
  const list = (TRY_ORDER[TRY_KIND[garment] ?? "other"])
    .filter((c) => !used.includes(c) && (c !== "undo that" || canUndo) && (sleeve !== "none" || !/\bsleeves?\b/i.test(c)))
    .slice(0, 3);
  if (!list.length) return null;
  return (
    <div className="gl-chat-try">
      <span className="gl-label">TRY</span>
      {list.map((d) => <button key={d} type="button" className="gl-chip" disabled={busy || agentBusy}
        onClick={() => { if (isBusy() || agentBusy) return; useTried.setState({ brief, used: [...used, d] }); void submitText(d); }}>{d}</button>)}
    </div>
  );
}

function SketchScreen() {
  const brief = useStore((s) => s.brief);
  const partClick = useSketchUi((s) => s.partClick);
  const busy = useStore((s) => s.busy.sketch || s.busy.spec);
  const hasSketch = useStore((s) => !!s.sketch);
  const mode = useVersions((s) => s.mode);
  const regionOn = useRegion((s) => s.mode === "region");
  const body = useRef<HTMLDivElement>(null);
  return (
    <div className="gl-grid gl-grid--sketch">
      <aside className="gl-panel gl-chat" aria-label="Conversation">
        <div className="gl-chat-scroll">
          <ChatLog max={40} />
          <Conflicts />
        </div>
        <TryChips />
        <Reply />
      </aside>
      <section className="gl-panel gl-sketch" aria-label="Sketch">
        <div className="gl-toolbar">
          <div role="toolbar" aria-label="Tools" className="gl-seg">
            <button type="button" className="gl-btn" aria-pressed={!regionOn && mode === "select" && partClick === "select"} onClick={() => { toggleRegionMode(false); setMode("select"); setSketchUi({ partClick: "select" }); }}
              title="Click a part of the drawing to select it in the pattern and the 3D">Select</button>
            <button type="button" className="gl-btn" aria-pressed={!regionOn && mode === "comment"} aria-keyshortcuts="C" disabled={!hasSketch} title="Click a part and leave a comment: F13 draws a new version with it (C)" onClick={() => { toggleRegionMode(false); setMode(mode === "comment" ? "select" : "comment"); }}>Comment</button>
            <button type="button" className="gl-btn" aria-pressed={regionOn} aria-keyshortcuts="R" disabled={!hasSketch} data-agent="region" title="Drag a box over any area, then say or type what goes there: “put the logo here” (R)" onClick={() => toggleRegionMode()}>Region</button>
            <button type="button" className="gl-btn" aria-pressed={!regionOn && mode === "select" && partClick === "recolour"} aria-keyshortcuts="V" title="Click a part of the drawing to select it and recolour it or give it a print (V)" onClick={() => { toggleRegionMode(false); setMode("select"); setSketchUi({ partClick: "recolour" }); }}>Recolour</button>
          </div>
          <VersionStrip />
        </div>
        <div className="gl-sketch-body vr-host" ref={body}>
          {hasSketch || busy ? <><SketchPanel /><RegionLayer root={body} /><PinLayer root={body} /><VersionStage /><SketchMotion root={body} orb={<Orb mode="thinking" size={22} />} /></> : <SketchEmpty />}
        </div>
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

/** Fabric chips set spec.fabric directly (one undo step): the 3D re-drapes with the new physics, no AI round trip,
 * so it works in demo mode too. */
function setFabric(f: string) {
  const st = useStore.getState();
  if (weaveOf(st.spec.fabric) === weaveOf(f) && st.spec.fabric === f) return;
  st.beginStep();
  st.setSpec({ ...st.spec, fabric: f });
  st.endStep();
}

function FabricPick({ list, label = "Fabric" }: { list: string[]; label?: string }) {
  const fabric = useStore((s) => s.spec.fabric);
  const brief = useStore((s) => s.brief);
  const w = weaveOf(fabric);
  return (
    <div role="radiogroup" aria-label={label} className="gl-radios">
      {list.map((f) => {
        const on = w === weaveOf(f);
        return <button key={f} type="button" role="radio" aria-checked={on} disabled={!brief} onClick={() => setFabric(f)}>{f.toUpperCase()}</button>;
      })}
    </div>
  );
}

function SketchThumb({ svg, label }: { svg?: string; label: string }) {
  if (!svg) return <div className="gl-thumb gl-thumb--empty">{label}: open the back view on the sketch to draw it</div>;
  const clean = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true } });
  return <div className="gl-thumb" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: clean }} />;
}

/** Parts that share a colour on one row: "BODY, COLLAR, CUFF · light blue", not seven identical rows. */
function colourRows(colors: Record<string, string | undefined>): [string, string[]][] {
  const by = new Map<string, string[]>();
  for (const [part, hex] of Object.entries(colors)) if (hex) by.set(hex.toLowerCase(), [...(by.get(hex.toLowerCase()) ?? []), part]);
  return [...by.entries()].sort((a, b) => b[1].length - a[1].length);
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
      <figure className="gl-photo" data-busy={busy || undefined}>
        {img ? <img src={img} alt="Photoreal render" /> : <div className="gl-photo-empty">No photoreal image yet</div>}
        <figcaption>
          <span>PHOTOREAL</span>
          <button type="button" className="gl-btn gl-btn--sm" data-agent="render" data-busy={busy || undefined} disabled={!brief || busy} onClick={() => void useStore.getState().render().catch((e) => useStore.getState().setError(String(e)))}>{busy ? "Rendering…" : "Render"}</button>
        </figcaption>
      </figure>
      <div className="gl-thumbs">
        <SketchThumb svg={sketch?.svg} label="Front" />
        <SketchThumb svg={back?.sketch.svg} label="Back" />
      </div>
      <div className="gl-label">FABRIC <small>{spec.fabric}</small></div>
      <FabricPick list={FABRICS_2D.slice(0, 3)} />
      <div className="gl-colors">
        {colourRows(spec.colors).map(([hex, parts]) => (
          <div key={hex}><span title={parts.join(", ")}><i style={{ background: hex }} />{parts.length === Object.keys(spec.colors).length && parts.length > 1 ? "ALL PARTS" : parts.join(", ").toUpperCase()}</span>
            <span className="gl-mono" title={hex.toUpperCase()}>{colorName(hex, "en").toUpperCase()}</span></div>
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
            <dt>AREA</dt><dd><Ticker value={piece.areaCm2} /> CM²</dd>
            <dt>GRAIN</dt><dd>{piece.grain.toUpperCase()}</dd>
            <dt>SEAM ALLOWANCE</dt><dd>{saLabel(piece).toUpperCase()}</dd>
            <dt>SIZE</dt><dd><Ticker value={piece.bbox[2] - piece.bbox[0]} format={cm1} /> × <Ticker value={piece.bbox[3] - piece.bbox[1]} format={cm1} /> CM</dd>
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
              <span><input type="number" step="0.5" data-agent={`meas-${k}`} defaultValue={v ?? ""} key={`${k}-${v}`} placeholder="auto" aria-label={`${label} in cm`}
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
      {(["XS", "S", "M", "L", "XL"] as Size[]).map((z) => <button key={z} type="button" className="gl-btn" data-agent={`size-${z}`} aria-pressed={size === z} onClick={() => useStore.getState().set_size(z)}>{z}</button>)}
    </div>
  );
}

const cm1 = (n: number) => n.toFixed(1);
const m2 = (n: number) => n.toFixed(2);

function PatternStats() {
  const pieces = useStore((s) => s.pieces.length);
  const seams = useStore((s) => s.seams.filter((x) => x.type !== "topstitch").length);
  const layout = useStore((s) => s.layout);
  return (
    <div className="gl-foot gl-foot--dock">
      <span className="gl-stats gl-mono"><span><Ticker value={pieces} /> PIECES</span><span><Ticker value={seams} /> SEAMS</span>
        {layout && <><span title={`${layout.fabricWidthCm} cm wide fabric`}><Ticker value={layout.lengthCm / 100} format={m2} /> M<span className="gl-stat-x"> · {layout.fabricWidthCm} CM</span></span><span className="gl-stat-x"><Ticker value={layout.usage * (layout.usage <= 1 ? 100 : 1)} />% USED</span></>}</span>
      <OrbBar docked />
    </div>
  );
}

function PatternScreen() {
  const pat = useRef<HTMLDivElement>(null);
  usePatternMorph(pat);   // pieces travel and morph to a rebuilt pattern, seams flash when they land
  return (
    <div className="gl-grid gl-grid--pattern">
      <Look />
      <section className="gl-panel gl-pat" aria-label="Pattern">
        <div className="gl-toolbar gl-toolbar--over"><SizeBar /></div>
        <div className="gl-pat-body" ref={pat}><PatternEditor /><PatternSkeleton /></div>
        <PatternStats />
      </section>
      <Inspector />
    </div>
  );
}

// ---------- 03 3D studio ----------
const FABRICS_3D = ["oxford", "linen", "denim", "jersey", "silk", "wool"];

// Typical fabric weights (g/m²) and how much each stretches: what a designer reads, not the engine's multipliers.
const GSM: Record<string, number> = { oxford: 130, poplin: 110, linen: 160, silk: 80, satin: 110, denim: 340, knit: 180, wool: 280 };

function StudioProps({ closed = false }: { closed?: boolean }) {
  const fabric = useStore((s) => s.spec.fabric);
  const brief = useStore((s) => s.brief);
  const { busy } = useRenderState();
  const p = physicsOf(fabric);
  const w = weaveOf(fabric);
  const [tab, setTab] = useState<"fabric" | "fit" | "review">(() => (Date.now() - useAudience.getState().back < 3000 ? "review" : "fabric"));
  return (
    <aside className={`gl-panel gl-props${closed ? " is-closed" : ""}`} aria-label="Properties" aria-hidden={closed || undefined}>
      <div role="tablist" aria-label="Properties" className="gl-tabs2">
        {([["fabric", "FABRIC"], ["fit", "FIT"], ["review", "CLIENT REVIEW"]] as const).map(([t, l]) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{l}</button>)}
      </div>
      {tab === "fabric" ? (
        <div className="gl-props-body">
          <h2>{fabric}</h2>
          <dl className="gl-dl">
            <dt>WEIGHT</dt><dd>{GSM[w] ?? "—"} G/M²</dd>
            <dt>STRETCH</dt><dd>{p.maxStretch <= 1.1 ? "LOW" : p.maxStretch <= 1.3 ? "MEDIUM" : "HIGH"}</dd>
            <dt>DRAPE</dt><dd>{p.bend <= 0.15 ? "FLUID" : p.bend <= 0.4 ? "SOFT" : "CRISP"}</dd>
          </dl>
          <div className="gl-label">FABRIC</div>
          <FabricPick list={FABRICS_3D} />
          <SizeBar />
          <AvatarCard />
          <PhotoButtons busy={busy} disabled={!brief} />
        </div>
      ) : tab === "fit" ? (
        <div className="gl-review"><FitReport /></div>
      ) : (
        <div className="gl-review"><ClientReview /></div>
      )}
    </aside>
  );
}

// Studio layout, adjustable: drag the line between the 3D and the pattern (double-click resets), or go immersive:
// the 3D fills the window and the pattern and properties become drawers at the sides. Remembered in this browser.
interface StudioLayout { split: number; immersive: boolean; pattern: boolean; props: boolean }
const LAYOUT_KEY = "f13shion.studio.v1";
const useStudioLayout = create<StudioLayout>(() => {
  const d: StudioLayout = { split: 0.535, immersive: false, pattern: true, props: true };
  try { return { ...d, ...JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "{}") }; } catch { return d; }
});
useStudioLayout.subscribe((s) => { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(s)); } catch { /* blocked */ } });
const setLayout = (p: Partial<StudioLayout>) => useStudioLayout.setState(p);
const clampSplit = (f: number) => Math.min(0.78, Math.max(0.28, f));

function SplitHandle({ grid }: { grid: React.RefObject<HTMLDivElement | null> }) {
  const split = useStudioLayout((l) => l.split);
  const drag = (e: React.PointerEvent) => {
    const g = grid.current, a = g?.querySelector<HTMLElement>(".gl-3d"), b = g?.querySelector<HTMLElement>(".gl-2d");
    if (!g || !a || !b) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const left = a.getBoundingClientRect().left, total = b.getBoundingClientRect().right - left;
    const move = (ev: PointerEvent) => setLayout({ split: clampSplit((ev.clientX - left) / total) });
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); document.body.classList.remove("gl-resizing"); };
    document.body.classList.add("gl-resizing");
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  return (
    <div className="gl-split" role="separator" aria-orientation="vertical" aria-label="Resize 3D and pattern" tabIndex={0}
      aria-valuemin={28} aria-valuemax={78} aria-valuenow={Math.round(split * 100)} title="Drag to resize · double-click to reset"
      onPointerDown={drag} onDoubleClick={() => setLayout({ split: 0.535 })}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); setLayout({ split: clampSplit(split + (e.key === "ArrowRight" ? 0.04 : -0.04)) }); }
      }}><i /></div>
  );
}

const ExpandIcon = ({ out }: { out: boolean }) => <svg aria-hidden width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
  {out ? <path d="M9 3H3v6M15 3h6v6M9 21H3v-6M15 21h6v-6" /> : <path d="M3 9h6V3M21 9h-6V3M3 15h6v6M21 15h-6v6" />}</svg>;

function SeamReadout() {
  const sewId = useSewing((s) => s.hoveredId ?? s.selectedId);
  const seams = useStore((s) => s.seams);
  usePhysics();
  const seam = sewId ? seams.find((x) => x.id === sewId) : null;
  if (!seam) return null;
  const view = current3D();
  const gap = view ? measureSeamGap(view, currentCloth(), seam) : null;
  return <span> · {seamName(seam).toUpperCase()}{gap ? ` · GAP ${gap.meanCm.toFixed(1)} CM (MAX ${gap.maxCm.toFixed(1)})` : ` · #${seam.order}`}</span>;
}

function StudioScreen() {
  const physics = usePhysics();
  const fitMap = useView3D((v) => v.fitMap);
  const wireframe = useView3D((v) => v.wireframe);
  const [more, setMore] = useState(false);
  const c3 = useC3((s) => s.mode);
  const pat = useRef<HTMLDivElement>(null);
  usePatternMorph(pat);
  const layout = useStudioLayout();
  const grid = useRef<HTMLDivElement>(null);
  const imm = layout.immersive;
  // F toggles the immersive view, Esc leaves it (not while typing or when a photo is open over the 3D)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.("input, textarea, select, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "f" || e.key === "F") { e.preventDefault(); setLayout({ immersive: !useStudioLayout.getState().immersive }); }
      else if (e.key === "Escape" && useStudioLayout.getState().immersive && !useStore.getState().renderImage) setLayout({ immersive: false });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    document.body.classList.toggle("gl-immersive", imm);
    return () => document.body.classList.remove("gl-immersive");
  }, [imm]);
  const status = !physics.on ? "STATIC" : physics.status === "settled" ? "SETTLED" : physics.status === "failed" ? "NO PHYSICS" : physics.status === "running" ? "SETTLING…" : "";
  return (
    <div ref={grid} className={`gl-grid gl-grid--studio${imm ? " is-immersive" : ""}`}
      style={imm ? undefined : { gridTemplateColumns: `minmax(0, ${layout.split}fr) minmax(0, ${1 - layout.split}fr) 280px` }}>
      <section className={`gl-panel gl-3d${more ? " gl-3d--more" : ""}`} aria-label="3D window">
        <div className="gl-toolbar">
          <div role="toolbar" aria-label="3D tools" className="gl-seg">
            <button type="button" className="gl-btn gl-btn--inv" data-agent="simulate" aria-pressed={physics.on} onClick={() => setPhysics(!physics.on)}>
              {physics.on ? "■ STOP SIM" : "▶ SIMULATE"}</button>
            <span className="gl-label" title={physics.info}>{status}</span>
          </div>
          <div role="group" aria-label="Shading" className="gl-seg">
            <button type="button" className="gl-btn" data-agent="shade-strain" aria-pressed={fitMap} onClick={() => useView3D.setState({ fitMap: true })}>STRAIN</button>
            <button type="button" className="gl-btn" data-agent="shade-fabric" aria-pressed={!fitMap && !wireframe} onClick={() => useView3D.setState({ fitMap: false, wireframe: false })}>FABRIC</button>
            <button type="button" className="gl-btn" data-agent="shade-wire" aria-pressed={wireframe} onClick={() => useView3D.setState({ wireframe: !wireframe })} title="Show or hide the 3D mesh">WIRE</button>
            <button type="button" className="gl-btn" aria-expanded={more} onClick={() => setMore((m) => !m)} title="Size compare, pose, runway, graphics, view on your phone">MORE</button>
          </div>
          <div role="group" aria-label="Comment" className="gl-seg"><CommentToggle /></div>
          <div role="group" aria-label="View" className="gl-seg">
            {imm && <>
              <button type="button" className="gl-btn" aria-pressed={layout.pattern} onClick={() => setLayout({ pattern: !layout.pattern })} title="Show or hide the pattern">PATTERN</button>
              <button type="button" className="gl-btn" aria-pressed={layout.props} onClick={() => setLayout({ props: !layout.props })} title="Show or hide the properties">PROPERTIES</button>
            </>}
            <button type="button" className="gl-btn gl-btn--icon" aria-pressed={imm} aria-keyshortcuts="F"
              onClick={() => setLayout({ immersive: !imm })} title={imm ? "Leave the immersive view (Esc)" : "Immersive: the 3D fills the window (F)"}>
              <ExpandIcon out={!imm} /><span>{imm ? "EXIT" : "IMMERSIVE"}</span></button>
          </div>
        </div>
        <div className="gl-toolbar"><StageBar /></div>
        <div className="gl-3d-body" data-agent-keep={c3 || undefined}><SimProgress /><ThreeDPanel fill chrome={more ? "glass-more" : "glass"} /></div>
        <Comments3D />
        <div className="gl-foot gl-sim-foot gl-mono"><span>{physics.info || "—"}</span><SeamReadout /></div>
        <div className="gl-foot"><SwatchTray /></div>
      </section>
      <section className={`gl-panel gl-2d${imm && !layout.pattern ? " is-closed" : ""}`} aria-label="2D pattern window" aria-hidden={imm && !layout.pattern ? true : undefined}>
        {!imm && <SplitHandle grid={grid} />}
        <div className="gl-pat-body" ref={pat}><PatternEditor /></div>
        <div className="gl-foot gl-foot--dock"><OrbBar docked /></div>
      </section>
      <StudioProps closed={imm && !layout.props} />
    </div>
  );
}

// ---------- missing panel ----------
function GapsPanel({ route, onClose }: { route: Route; onClose(): void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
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

// ---------- the one error surface: a toast bottom right, gone after 7 s or on the next screen ----------
function ErrorToast() {
  const error = useStore((s) => s.error);
  const route = useRoute((r) => r.route);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } useStore.getState().setError(null); }, [route]);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => { if (useStore.getState().error === error) useStore.getState().setError(null); }, 7000);
    return () => clearTimeout(t);
  }, [error]);
  if (!error) return null;
  return <div className="gl-error" role="alert">{error}<button type="button" onClick={() => useStore.getState().setError(null)} aria-label="Dismiss">×</button></div>;
}

// ---------- shell ----------
export function GlassApp() {
  const route = useRoute((r) => r.route);
  const error = useStore((s) => s.error);
  const [gapsOpen, setGapsOpen] = useState(false);
  const meter = useRef<HTMLButtonElement>(null);
  const dragging = useImport();
  const dir = useRouteDir(route, ["start", "sketch", "pattern", "studio"] as const);   // which side the new screen comes from
  useExitGhosts();   // toasts slide out instead of vanishing
  useEffect(() => {
    document.body.classList.toggle("gl-dev", DEV);
    return () => document.body.classList.remove("gl-dev");
  }, []);
  useEffect(() => installNarrator(), []);
  useEffect(() => installAutosave(), []);
  useScreenGestures();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || !(e.metaKey || e.ctrlKey) || useRoute.getState().route === "start") return;
      const t = e.target as Element | null;
      if (t?.closest?.("input, textarea, select, [contenteditable]")) return;
      const k = e.key.toLowerCase();
      if (k === "z") { e.preventDefault(); if (e.shiftKey) edits().redo(); else undoLatest(); }
      else if (k === "y") { e.preventDefault(); edits().redo(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { setSketchUi({ partClick: "select" }); }, []);   // the design opens with Select: a part lights up everywhere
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
    if (!t.trim()) return;
    // No design yet: it is the brief. Otherwise the co-pilot decides (an edit, a plan, or a new garment); busy = queued.
    if (!useStore.getState().brief) { if (isBusy()) return; go("sketch"); void newDesign(t); }
    else void submitText(t, "voice");
  }, meter);
  return (
    <MicCtx.Provider value={{ mic, press, release, meter }}>
    <div className={`gl gl--${route}${DEV ? " gl--dev" : ""}`} data-mo-dir={dir}>
      <ShaderBg paused={route === "studio"} />
      <Header route={route} onGaps={() => setGapsOpen((o) => !o)} gapCount={GAPS.length} />
      {route === "start" && <Start mic={mic} press={press} release={release} />}
      {route === "sketch" && <SketchScreen />}
      {route === "pattern" && <PatternScreen />}
      {route === "studio" && <StudioScreen />}
      {gapsOpen && <GapsPanel route={route} onClose={() => setGapsOpen(false)} />}
      {dragging && <div className="gl-drop">Drop the drawing to start a design</div>}
      {route !== "start" && <PageDots />}
      <ErrorToast />
      <PlanCard onAnswer={(t) => void submitText(t)} />
      <FloatingChat mic={{ mic, press, release }} screen={route} />
      <Spotlight />
    </div>
    </MicCtx.Provider>
  );
}
