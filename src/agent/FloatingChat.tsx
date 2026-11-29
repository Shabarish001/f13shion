// The floating chat: on every screen, over the work. Drag it by its head; "–" folds it to the orb (click the orb to
// open it again); where it sits and whether it is open are kept in this browser.
// Inside: what the 3D is doing (arranging and sewing, settling, rendering, with seconds), the plan the co-pilot is
// running (the plan card's PlanView), the conversation (ChatLog), a text box (queued while busy, never dropped) and
// hold-to-talk. It reads its stores only, so it stays usable while the 3D loads or simulates.
import { useChat } from "../assistant/chat";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../store";
import { ChatLog } from "../assistant/Assistant";
import { unlockAudio } from "../assistant/speaker";
import { newDesign, submitText, isBusy } from "../brief/submit";
import { usePhysics } from "../three/physics";
import { useRenderState } from "../render/renderNow";
import { useAgent } from "./state";
import { PlanView } from "./PlanCard";
import { useC3 } from "./comments3dState";
import { navigate } from "./ui";
import { isOpenOn, useFloat } from "./floatState";
import { Orb, useOrbMode } from "../glass/Orb";
import { toggleTalk, useTalk } from "../assistant/conversation";
import "./floating.css";

const W = 340;

/** The free area the chat may sit in on this screen, so it never covers a panel: the 3D canvas on /studio, the pattern
 * canvas on /pattern, the space between the drawers and above the swatch tray in the immersive 3D. Elsewhere the
 * window. `key` names the layout (each remembers its own drag position); `dock` says where it starts. */
interface Area { key: string; l: number; t: number; r: number; b: number; dock: "bottom-left" | "bottom-center" | "bottom-right" }
function freeArea(screen: string): Area {
  const win: Area = { key: "", l: 4, t: 4, r: innerWidth - 4, b: innerHeight - 4, dock: "bottom-right" };
  if (innerWidth < 900) return win;
  const q = (sel: string) => document.querySelector<HTMLElement>(sel)?.getBoundingClientRect();
  if (screen === "studio" && document.body.classList.contains("gl-immersive")) {
    const pat = q(".is-immersive > .gl-2d:not(.is-closed)"), props = q(".is-immersive > .gl-props:not(.is-closed)");
    const dock = q(".is-immersive .gl-dock--l");
    return { key: "studio-immersive", l: (pat ? pat.right : 0) + 12, r: (props ? props.left : innerWidth) - 12,
      t: (dock ? dock.bottom : 60) + 12, b: innerHeight - 72, dock: "bottom-center" };
  }
  const el = screen === "studio" ? q(".gl-3d .gl-3d-body") : screen === "pattern" ? q(".gl-pat .pe-mat") ?? q(".gl-pat .gl-pat-body") : null;
  if (!el || el.width < 200) return win;
  const dock = screen === "studio" ? q(".gl-3d .gl-dock--l") : null;   // the 3D's floating toolbar stays clear
  return { key: screen, l: el.left + 10, t: Math.max(el.top, dock ? dock.bottom : 0) + 10, r: el.right - 10, b: el.bottom - 10, dock: "bottom-left" };
}
function useFreeArea(screen: string): Area {
  const [a, setA] = useState(() => freeArea(screen));
  useEffect(() => {
    let last = "";
    const f = () => { const n = freeArea(screen), k = JSON.stringify(n); if (k !== last) { last = k; setA(n); } };
    f();
    const t = setInterval(f, 400);   // layouts move (immersive, drawers, the split handle): cheap to re-read
    addEventListener("resize", f);
    return () => { clearInterval(t); removeEventListener("resize", f); };
  }, [screen]);
  return a;
}

/** Seconds since `on` became true (null while off). */
function useSeconds(on: boolean): number | null {
  const [t0, setT0] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { setT0(on ? performance.now() : null); }, [on]);
  useEffect(() => { if (!on) return; const i = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(i); }, [on]);
  return t0 == null ? null : Math.floor((performance.now() - t0) / 1000);
}

/** One line on what the 3D / render / drawing is doing now. */
function Progress() {
  const { status, info, on } = usePhysics();
  const render = useRenderState((s) => s.busy);
  const drawing = useStore((s) => s.busy.sketch || s.busy.spec);
  const sim = on && status === "running";
  const simS = useSeconds(sim), renS = useSeconds(render), drawS = useSeconds(drawing);
  const rows: [string, number | null][] = [];
  if (drawing) rows.push(["drawing the design", drawS]);
  if (sim) rows.push([/arrang|sew/i.test(info) ? "arranging and sewing" : info.startsWith("new fabric") ? "new fabric, settling" : "3D settling", simS]);
  if (render) rows.push(["rendering the photo", renS]);
  if (!rows.length) return null;
  return (
    <div className="fc-prog" role="status" aria-live="polite">
      {rows.map(([t, s]) => <span key={t} className="fc-prog-row"><i className="fc-spin" aria-hidden />{t}… {s ?? 0} s</span>)}
    </div>
  );
}

/** "Sketch updated · View": a change made here redrew the sketch in the background; View goes there (no auto jump). */
function SketchNotice({ screen }: { screen: string }) {
  const n = useAgent((s) => s.notice);
  useEffect(() => {
    if (!n) return;
    if (screen === "sketch") { useAgent.setState({ notice: null }); return; }
    const t = setTimeout(() => useAgent.setState((s) => (s.notice === n ? { notice: null } : {})), 9000);
    return () => clearTimeout(t);
  }, [n, screen]);
  if (!n || screen === "sketch") return null;
  return (
    <div className="fc-note" role="status">
      <span>✓ {n.text}</span>
      <button type="button" onClick={() => { useAgent.setState({ notice: null }); navigate("sketch"); }}>View</button>
      <button type="button" className="fc-note-x" aria-label="Dismiss" onClick={() => useAgent.setState({ notice: null })}>×</button>
    </div>
  );
}

export interface FloatingMic { mic: string; press(): void; release(): void }

export function FloatingChat({ mic, screen }: { mic: FloatingMic; screen: string }) {
  const { x, y } = useFloat();
  const area = useFreeArea(screen);
  // the immersive 3D has room for the chat; the split studio's small canvas starts with it folded to the orb
  const openKey = area.key === "studio-immersive" ? area.key : screen;
  const open = useFloat((s) => isOpenOn(s, openKey));
  const setOpen = (o: boolean) => useFloat.setState((s) => ({ open: { ...s.open, [openKey]: o } }));
  const plan = useAgent((s) => s.plans.at(-1));
  const busy = useAgent((s) => s.busy);
  const queue = useAgent((s) => s.queue.length);
  const brief = useStore((s) => s.brief);
  const c3 = useC3((s) => s.mode);
  const box = useRef<HTMLElement>(null);
  const [text, setText] = useState("");
  const draft = useChat((s) => s.draft);   // dictation: the words so far, while the mic is held
  const [size, setSize] = useState({ w: W, h: 56 });
  const stored = useFloat((s) => s.pos?.[area.key || "window"]);
  const orbStored = useFloat((s) => s.pos?.[`orb-${area.key || "window"}`]);
  // first time on the screens without a work area: bottom right, above the page dots
  useLayoutEffect(() => {
    if (area.key || (x >= 0 && y >= 0)) return;
    useFloat.setState({ x: innerWidth - W - 20, y: Math.max(80, innerHeight - 520) });
  }, [x, y, area.key]);
  // keep it on screen (window resized, panel grew)
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.offsetWidth, h: el.offsetHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);
  // in a narrow area (the split studio's canvas) at most half its height, so the garment stays visible
  const maxH = Math.max(160, (area.b - area.t) * (area.key && area.r - area.l < 760 ? 0.5 : 1));
  const h = Math.min(size.h, maxH);
  // Where it sits: where you dragged it (anywhere on screen, kept per layout), else the free area's default corner.
  const want = stored ?? (area.key
    ? { x: area.dock === "bottom-center" ? (area.l + area.r - size.w) / 2 : area.l, y: area.b - h }
    : { x, y });
  const left = Math.min(Math.max(4, want.x), Math.max(4, innerWidth - size.w - 4));
  const top = Math.min(Math.max(4, want.y), Math.max(4, innerHeight - h - 4));
  useEffect(() => { const f = () => useFloat.setState((s) => ({ ...s })); addEventListener("resize", f); return () => removeEventListener("resize", f); }, []);

  const drag = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button, input")) return;
    e.preventDefault();
    const sx = e.clientX - left, sy = e.clientY - top;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const key = area.key || "window";
    const move = (m: PointerEvent) => {
      const p = { x: m.clientX - sx, y: m.clientY - sy };
      useFloat.setState((s) => ({ pos: { ...s.pos, [key]: p } }));
    };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  const send = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    if (!useStore.getState().brief) { if (!isBusy()) void newDesign(t); return; }
    void submitText(t);
  };
  const talking = mic.mic !== "idle";

  // folded: the wireframe orb (and its Talk switch) in the free area's corner by default; drag it anywhere
  const ORB_W = 118, ORB_H = 52;
  const orbDefault = area.key
    ? { x: area.dock === "bottom-center" ? (area.l + area.r - ORB_W) / 2 : area.r - ORB_W, y: area.b - ORB_H }
    : { x: innerWidth - ORB_W - 20, y: innerHeight - ORB_H - 80 };
  const ow = orbStored ?? orbDefault;
  const orbAt = { left: Math.min(Math.max(4, ow.x), innerWidth - ORB_W - 4), top: Math.min(Math.max(4, ow.y), innerHeight - ORB_H - 4) };
  const orbMode = useOrbMode(mic.mic);
  const phase = useTalk((t) => t.phase);
  // drag the orb anywhere; a press without a move opens the chat
  const orbDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest(".fc-pill-talk")) return;
    const el = e.currentTarget as HTMLElement;
    const sx = e.clientX - orbAt.left, sy = e.clientY - orbAt.top, x0 = e.clientX, y0 = e.clientY;
    let moved = false;
    el.setPointerCapture(e.pointerId);
    const key = `orb-${area.key || "window"}`;
    const move = (m: PointerEvent) => {
      if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
      moved = true;
      useFloat.setState((s) => ({ pos: { ...s.pos, [key]: { x: m.clientX - sx, y: m.clientY - sy } } }));
    };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); if (!moved) setOpen(true); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  const talkBtn = (
    <button type="button" className="fc-pill-talk" aria-pressed={phase !== "off"} title="Talk hands-free: just speak, the assistant answers"
      onClick={() => { unlockAudio(); void toggleTalk(); }}>{phase === "off" ? "Talk" : "Stop"}</button>
  );
  if (!open) {
    return createPortal(
      <>
      <div className={`fc-pill${busy ? " is-busy" : ""}`} style={orbAt} data-agent="orb">
        <button type="button" className="fc-pill-orb" aria-label="Open the chat (drag to move)" title="Open the chat · drag to move"
          onPointerDown={orbDown} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(true); } }}>
          <Orb mode={busy && orbMode === "idle" ? "thinking" : orbMode} size={30} />
          {queue > 0 && <b className="fc-orb-n">{queue}</b>}
        </button>
        {talkBtn}
      </div>
      <div className="fc-note-float" style={{ left: Math.max(8, Math.min(orbAt.left - 232, innerWidth - 230)), top: orbAt.top + 4 }}><SketchNotice screen={screen} /></div>
      </>,
      document.body,
    );
  }
  return createPortal(
    <section ref={box} className="fc" aria-label="Chat with the assistant" style={{ left, top, width: W, maxHeight: maxH }} data-busy={busy || undefined}>
      <header className="fc-head" onPointerDown={drag} title="Drag to move">
        <Orb mode={busy && orbMode === "idle" ? "thinking" : orbMode} size={20} />
        <span className="fc-title">Assistant</span>
        {c3 && <span className="fc-tag">Comment mode: click the garment</span>}
        {talkBtn}
        <button type="button" className="fc-x" aria-label="Fold the chat to the orb" title="Fold" onClick={() => setOpen(false)}>–</button>
      </header>
      <Progress />
      <SketchNotice screen={screen} />
      {plan && <div className="fc-plan ag-card--inline"><PlanView p={plan} latest onAnswer={(t) => void submitText(t)} /></div>}
      <div className="fc-log"><ChatLog max={40} /></div>
      <form className="fc-in" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <button type="button" className={`fc-mic${talking ? " is-on" : ""}`} data-ptt="" aria-label="Hold to talk" aria-pressed={talking} title="Hold to talk (or hold SPACE)"
          onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); unlockAudio(); mic.press(); }}
          onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture?.(e.pointerId); mic.release(); }}
          onPointerCancel={() => mic.release()}
          onLostPointerCapture={() => { if (talking) mic.release(); }}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (!e.repeat) { unlockAudio(); mic.press(); } } }}
          onKeyUp={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); mic.release(); } }}
          onBlur={() => { if (talking) mic.release(); }}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
            <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        </button>
        <input id="fc-text" value={draft ?? text} readOnly={draft != null} className={draft != null ? "is-dictating" : undefined} onChange={(e) => setText(e.target.value)} autoComplete="off"
          placeholder={talking ? "Listening… let go when you are done" : brief ? (busy ? "Type the next change (it waits its turn)" : "Type a change, or hold the mic") : "Describe a garment to start"}
          aria-label="Message to the assistant" />
        <button type="submit" className="fc-send" disabled={!text.trim()}>Send</button>
      </form>
    </section>,
    document.body,   // outside .gl, whose backdrop filters break position: fixed
  );
}
