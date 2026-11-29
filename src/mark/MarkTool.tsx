// Mark a zone and ask for a change (studio): the MARK toggle, the painting on the 3D and on the pattern, the box that
// asks what should change, and the recommendation pins (approve / dismiss). State and plans: markState.ts.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../store";
import { current3D } from "../three/Shirt3D";
import type { ShirtView } from "../three/scene";
import { screenOf } from "../agent/comments3dState";
import { cancelRecording, startRecording, stopRecording } from "../brief/recorder";
import { transcribe } from "../brief/transcribe";
import {
  addDab, addDabR, applyMark, approveRec, beginMark, clearMark, deleteRec, describe, dismissRec, endMark, markUi, openRec,
  recommendMark, reopenRec, setMarkMode, useMark, type Recommendation,
} from "./markState";
import { attachPaint } from "./paint3d";
import "./mark.css";

/** The studio toolbar's MARK toggle: a plain drag on the garment paints (right-drag always does). */
export function MarkToggle() {
  const mode = useMark((s) => s.mode);
  const open = useMark((s) => s.recs.filter((r) => r.status === "open" && r.brief === useStore.getState().brief).length);
  useEffect(() => () => setMarkMode(false), []);
  return (
    <button type="button" className="gl-btn" data-agent="mark-3d" aria-pressed={mode} aria-label="Mark a zone and ask for a change"
      title="Drag on the garment or the pattern to mark a zone, then ask for a change (M) · right-drag works any time · touch: press and hold"
      onClick={() => setMarkMode()}>
      MARK{open > 0 && <span className="mk-badge" aria-label={`${open} open recommendations`}>{open}</span>}
    </button>
  );
}

const TRIES = ["Longer", "Shorter", "Wider here", "Make it red", "Remove the pocket"];

/** The selection box on the 3D or the pattern: a thin dashed outline, nothing over the garment. */
function SelBox() {
  const r = useMark((s) => (s.painting || s.asking ? s.mark?.rect : undefined));
  if (!r || (r.x1 - r.x0 < 3 && r.y1 - r.y0 < 3)) return null;
  return <div className="mk-box" aria-hidden style={{ left: r.x0, top: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0 }} />;
}

function AskBox() {
  const mark = useMark((s) => s.mark);
  const asking = useMark((s) => s.asking);
  const pieces = useStore((s) => s.pieces);
  const [text, setText] = useState("");
  const [mic, setMic] = useState<"idle" | "rec" | "busy">("idle");
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setText(""); setErr(null); if (asking) setTimeout(() => input.current?.focus({ preventScroll: true }), 0); }, [asking, mark?.cx, mark?.cy]);
  useEffect(() => () => { if (mic === "rec") cancelRecording(); }, [mic]);
  if (!mark || !asking) return null;
  const d = describe(mark.dabs, pieces);
  const talk = async () => {
    setErr(null);
    if (mic === "idle") {
      try { if (await startRecording()) setMic("rec"); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
      return;
    }
    if (mic !== "rec") return;
    setMic("busy");
    try {
      const a = await stopRecording();
      if (!a?.speech) { setErr("Didn't hear anything. Tap the mic, speak, then tap again."); return; }
      const t = await transcribe(a.wav);
      if (t) setText(t); else setErr("Didn't catch that. Try again or type it.");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setMic("idle"); }
  };
  // beside the selection box, never over the garment it selected: right, else left, else below, else above
  const W = 328, H = 230, R = mark.rect;
  let left = Math.min(Math.max(8, mark.cx + 18), innerWidth - W), top = Math.min(Math.max(8, mark.cy - 24), innerHeight - H);
  if (R) {
    const clampTop = (t: number) => Math.min(Math.max(8, t), innerHeight - H);
    const clampLeft = (l: number) => Math.min(Math.max(8, l), innerWidth - W);
    if (R.x1 + 12 + W <= innerWidth) { left = R.x1 + 12; top = clampTop(R.y0); }
    else if (R.x0 - 12 - W >= 0) { left = R.x0 - 12 - W; top = clampTop(R.y0); }
    else if (R.y1 + 12 + H <= innerHeight) { left = clampLeft(R.x0); top = R.y1 + 12; }
    else { left = clampLeft(R.x0); top = Math.max(8, R.y0 - 12 - H); }
  }
  return (
    <form className="c3-pop mk-pop" style={{ left, top }} role="dialog" aria-label={`Change the ${d.where}`}
      onSubmit={(e) => { e.preventDefault(); if (text.trim()) void applyMark(text); }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); clearMark(); } }}>
      <div className="c3-pop-h"><span className="c3-kicker">Selected · {mark.from === "3d" ? "3D" : "pattern"}</span>
        <span className="mk-where">{d.where}</span></div>
      <div className="mk-pieces gl-mono">{d.pieces.map((p) => p.name).join(" · ")}</div>
      <div className="mk-row">
        <input ref={input} id="mk-text" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off"
          placeholder="longer · wider here · red · remove the pocket" aria-label={`What should change on the ${d.where}`} />
        <button type="button" className={`vr-mic mk-mic${mic === "rec" ? " on" : ""}`} onClick={() => void talk()} disabled={mic === "busy"}
          aria-label={mic === "rec" ? "Stop" : "Say the change"} aria-pressed={mic === "rec"}>
          {mic === "busy" ? "…" : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><rect x="9" y="3" width="6" height="11" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>}
        </button>
      </div>
      {!text && <div className="mk-tries">{TRIES.map((t) => <button key={t} type="button" className="gl-chip" onClick={() => setText(t)}>{t}</button>)}</div>}
      {err && <div className="vr-err" role="alert">{err}</div>}
      <div className="c3-pop-f">
        <button type="button" onClick={clearMark}>Cancel</button>
        <button type="button" data-mk="recommend" disabled={!text.trim()} onClick={() => recommendMark(text)} title="Keep it as a pin for someone to approve">Recommend</button>
        <button type="submit" data-mk="apply" className="c3-go" disabled={!text.trim()}>Apply</button>
      </div>
    </form>
  );
}

const REC_LABEL: Record<Recommendation["status"], string> = { open: "recommended", applying: "applying…", approved: "approved ✓", dismissed: "dismissed", failed: "didn't apply" };

function RecCard({ r, at }: { r: Recommendation; at: { x: number; y: number } }) {
  const left = Math.min(Math.max(8, at.x + 16), innerWidth - 288), top = Math.min(Math.max(8, at.y - 12), innerHeight - 160);
  return (
    <div className="c3-card mk-card" role="dialog" aria-label={`Recommendation ${r.n}`} style={{ left, top }}
      onKeyDown={(e) => { if (e.key === "Escape") openRec(null); }}>
      <div className="c3-pop-h"><span className="c3-kicker">{r.n} · {r.where}</span><span className="c3-kind">{REC_LABEL[r.status]}</span></div>
      <p className="c3-text">{r.text}</p>
      {r.note && <p className={`c3-note c3-note--${r.status === "failed" ? "failed" : "done"}`}>{r.note}</p>}
      <div className="c3-pop-f">
        <button type="button" onClick={() => openRec(null)}>Close</button>
        {r.status === "open" || r.status === "failed" ? <>
          <button type="button" data-mk="dismiss" onClick={() => dismissRec(r.n)}>Dismiss</button>
          <button type="button" data-mk="approve" className="c3-go" onClick={() => void approveRec(r.n)}>Approve</button>
        </> : r.status === "dismissed" ? <>
          <button type="button" onClick={() => deleteRec(r.n)}>Delete</button>
          <button type="button" onClick={() => reopenRec(r.n)}>Reopen</button>
        </> : r.status === "approved" ? <button type="button" onClick={() => deleteRec(r.n)}>Delete</button> : null}
      </div>
    </div>
  );
}

function RecList({ recs }: { recs: Recommendation[] }) {
  const open = recs.filter((r) => r.status === "open" || r.status === "applying" || r.status === "failed");
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    const read = () => setRect(current3D()?.renderer.domElement.getBoundingClientRect() ?? null);
    read();
    const t = setInterval(read, 600);
    return () => clearInterval(t);
  }, []);
  if (!open.length || !rect || !rect.width) return null;
  return (
    <div className="mk-list" style={{ left: rect.left + 12, top: rect.top + 68 }} aria-label="Recommendations">
      <div className="c3-kicker">Recommendations · {open.length}</div>
      {open.map((r) => (
        <div key={r.n} className="mk-list-row">
          <button type="button" className="mk-list-n" onClick={() => openRec(r.n)} aria-label={`Show recommendation ${r.n}`}>{r.n}</button>
          <span className="mk-list-t" title={`${r.text} · ${r.where}`}>{r.text} <i>· {r.where}</i></span>
          {r.status === "applying" ? <span className="gl-mono mk-list-s">…</span> : <>
            <button type="button" onClick={() => dismissRec(r.n)} aria-label={`Dismiss recommendation ${r.n}`}>✕</button>
            <button type="button" className="mk-ok" onClick={() => void approveRec(r.n)} aria-label={`Approve recommendation ${r.n}`}>✓</button>
          </>}
        </div>
      ))}
    </div>
  );
}

function Status() {
  const last = useMark((s) => s.last);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!last) return;
    setShown(true);
    if (last.status === "working") return;
    const t = setTimeout(() => setShown(false), 4200);
    return () => clearTimeout(t);
  }, [last]);
  const r = current3D()?.renderer.domElement.getBoundingClientRect();
  if (!last || !shown || !r) return null;
  return (
    <div className={`mk-status mk-status--${last.status}`} role="status" style={{ left: r.left + r.width / 2, top: r.top + 12 }}>
      {last.status === "working" ? "◐ " : last.status === "done" ? "✓ " : "✕ "}“{last.text}”{last.note ? ` · ${last.note}` : ""}
    </div>
  );
}

/** Painting on the 2D pattern: right-drag (or MARK + drag) on a piece marks that zone, and it shows on the 3D too. */
function usePatternPaint() {
  useEffect(() => {
    // a selection box over the pieces, like the 3D's: right-drag (or MARK + drag on a piece) from one corner
    let painting: { pointer: number; x0: number; y0: number } | null = null;
    const pieceAt = (x: number, y: number) => {
      const el = document.elementFromPoint(x, y)?.closest<SVGGElement>(".pe-mat .pe-piece[data-piece]");
      const svg = el?.ownerSVGElement, ctm = el?.getScreenCTM();
      if (!el || !svg || !ctm) return null;
      const pt = svg.createSVGPoint(); pt.x = x; pt.y = y;
      const p = pt.matrixTransform(ctm.inverse());
      return { pieceId: el.dataset.piece!, x: p.x, y: p.y, pxPerCm: Math.hypot(ctm.a, ctm.b) };
    };
    const setRect = (x0: number, y0: number, x: number, y: number) =>
      useMark.setState((st) => ({ mark: st.mark && { ...st.mark, rect: { x0: Math.min(x0, x), y0: Math.min(y0, y), x1: Math.max(x0, x), y1: Math.max(y0, y) } } }));
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (painting || !t?.closest?.(".pe-mat")) return;
      const onPiece = !!t.closest(".pe-piece[data-piece]");
      if (!(e.button === 2 || (markUi().mode && e.button === 0 && onPiece))) return;
      e.stopPropagation(); e.preventDefault();
      beginMark("pattern");
      setRect(e.clientX, e.clientY, e.clientX, e.clientY);
      painting = { pointer: e.pointerId, x0: e.clientX, y0: e.clientY };
    };
    const onMove = (e: PointerEvent) => {
      if (!painting || e.pointerId !== painting.pointer) return;
      e.stopPropagation(); e.preventDefault();
      setRect(painting.x0, painting.y0, e.clientX, e.clientY);
    };
    const onUp = (e: PointerEvent) => {
      if (!painting || e.pointerId !== painting.pointer) return;
      e.stopPropagation();
      const x0 = Math.min(painting.x0, e.clientX), y0 = Math.min(painting.y0, e.clientY), x1 = Math.max(painting.x0, e.clientX), y1 = Math.max(painting.y0, e.clientY);
      painting = null;
      // every piece under a grid of points over the box (what is drawn on top wins, like a click)
      const w = x1 - x0, h = y1 - y0;
      if (w < 6 && h < 6) { const p = pieceAt((x0 + x1) / 2, (y0 + y1) / 2); if (p) addDab(p.pieceId, p.x, p.y); }
      else {
        const step = Math.max(4, Math.sqrt((w * h) / 600));
        for (let y = y0 + step / 2; y <= y1; y += step) for (let x = x0 + step / 2; x <= x1; x += step) {
          const p = pieceAt(x, y);
          if (p) addDabR(p.pieceId, p.x, p.y, Math.max(2.2, (step / p.pxPerCm) * 0.8));
        }
      }
      setTimeout(() => endMark(x1, y0), 0);   // after the piece's own click (it selects one piece)
    };
    const onClick = (e: MouseEvent) => { if (markUi().painting) e.stopPropagation(); };
    const onContext = (e: MouseEvent) => { if ((e.target as Element | null)?.closest?.(".pe-mat")) e.preventDefault(); };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointermove", onMove, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onUp, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("contextmenu", onContext, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointermove", onMove, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onUp, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("contextmenu", onContext, true);
    };
  }, []);
}

/** Over the studio: painting (3D and pattern), the ask box, the recommendation pins, cards and list. */
export function MarkLayer() {
  const recs = useMark((s) => s.recs);
  const open = useMark((s) => s.open);
  const mode = useMark((s) => s.mode);
  const brief = useStore((s) => s.brief);
  const shown = recs.filter((r) => r.brief === brief && r.status !== "dismissed");
  const refs = useRef(new Map<number, HTMLButtonElement>());
  const at = useRef(new Map<number, { x: number; y: number }>());
  const [, force] = useState(0);
  usePatternPaint();
  // the painting hooks on whichever 3D view is on screen
  useEffect(() => {
    let view: ShirtView | null = null, detach: (() => void) | null = null;
    const check = () => {
      const v = current3D();
      if (v === view) return;
      detach?.(); detach = null; view = v;
      if (v) detach = attachPaint(v);
    };
    check();
    const t = setInterval(check, 400);
    return () => { clearInterval(t); detach?.(); };
  }, []);
  // pins ride on the cloth
  useEffect(() => {
    let raf = 0, frame = 0;
    const behind = new Map<number, boolean>();
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const view = current3D();
      const occl = frame++ % 8 === 0;
      for (const r of useMark.getState().recs) {
        const el = refs.current.get(r.n);
        if (!el) continue;
        const p = view ? screenOf(view, { n: 100000 + r.n, pieceId: r.pieceId, x: r.x, y: r.y }, occl) : null;
        if (!p) { el.style.display = "none"; continue; }
        if (occl) behind.set(r.n, p.behind);
        el.style.display = "";
        el.style.transform = `translate(${p.x}px, ${p.y}px)`;
        el.classList.toggle("is-behind", !!behind.get(r.n));
        at.current.set(r.n, p);
      }
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  useEffect(() => {
    document.body.classList.toggle("mk-on", mode);
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable)) return;
      if ((e.key === "m" || e.key === "M") && !e.metaKey && !e.ctrlKey && !e.altKey) setMarkMode();
      if (e.key === "Escape") { if (markUi().mark) clearMark(); else if (markUi().open != null) openRec(null); else if (markUi().mode) setMarkMode(false); }
    };
    addEventListener("keydown", key);
    return () => { removeEventListener("keydown", key); document.body.classList.remove("mk-on"); };
  }, [mode]);
  useEffect(() => { const t = setInterval(() => force((x) => x + 1), 500); return () => clearInterval(t); }, []);   // card follows its pin
  const card = open != null ? shown.find((r) => r.n === open) : null;
  return createPortal(
    <div className="c3-layer mk-layer">
      {shown.map((r) => (
        <button key={r.n} type="button" ref={(e) => { if (e) refs.current.set(r.n, e); else refs.current.delete(r.n); }}
          className={`c3-pin mk-pin mk-pin--${r.status}${open === r.n ? " is-open" : ""}`} data-rec={r.n}
          aria-label={`Recommendation ${r.n}: ${r.text}`} onClick={() => openRec(open === r.n ? null : r.n)}>
          {r.status === "applying" ? "◐" : r.status === "approved" ? "✓" : r.n}
        </button>
      ))}
      {card && at.current.get(card.n) && <RecCard r={card} at={at.current.get(card.n)!} />}
      <RecList recs={shown} />
      <SelBox />
      <AskBox />
      <Status />
    </div>,
    document.body,
  );
}
