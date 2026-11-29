// The comment layer over the live sketch (mounted by Glass, not inside SketchPanel). In comment mode a click on
// a part opens a card: type or say the comment, and it becomes a new version (F13 redraws the whole garment from
// the revised request). Numbered pins stay on their part; a pin's card shows the comment and the version it made.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { PartName } from "../contract";
import { useStore } from "../store";
import { useSketchUi } from "../sketch/state";
import { startRecording, stopRecording, cancelRecording } from "../brief/recorder";
import { transcribe } from "../brief/transcribe";
import { partAtPoint, usePartBoxes, type Box } from "./boxes";
import { suggestion } from "./demo";
import { comment, openPin, partLabel, removePin, retryPin, setMode, setOnlyThisPart, useVersions, view, compare, type Pin } from "./store";
import { resizeOf } from "./transplant";

const findLive = (root: HTMLElement | null) => () => root?.querySelector<SVGSVGElement>(".sk-host svg") ?? null;

function since(t: number) {
  const s = Math.round((Date.now() - t) / 1000);
  return s < 45 ? "NOW" : s < 3600 ? `${Math.round(s / 60)} MIN` : new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Pins (and, in comment mode, the click target) over the live sketch inside `root`. */
export function PinLayer({ root }: { root: RefObject<HTMLElement | null> }) {
  const sketch = useStore((s) => s.sketch);
  const brief = useStore((s) => s.brief);
  const busy = useStore((s) => s.busy.sketch || s.busy.spec);
  const backView = useSketchUi((s) => s.view === "back");
  const { pins, mode, open, current } = useVersions();
  const visiblePins = pins.filter((p) => current == null || p.on <= current || p.made === current);
  const [find] = useState(() => () => findLive(root.current)());
  const { boxes, host, svg } = usePartBoxes(root, find, sketch);
  const [hover, setHover] = useState<PartName | null>(null);
  const [draft, setDraft] = useState<{ part: PartName; fx: number; fy: number } | null>(null);

  useEffect(() => { setDraft(null); setHover(null); }, [sketch, mode]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "c" || e.key === "C") setMode("comment");
      else if (e.key === "v" || e.key === "V") setMode("select");
      else if (e.key === "Escape") { setDraft(null); openPin(null); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const pointToPart = useCallback((x: number, y: number) => {
    const part = partAtPoint(x, y, svg, sketch);
    const b = part ? boxes[part] : null;
    const r = root.current?.getBoundingClientRect();
    if (!part || !b || !r) return null;
    return { part, fx: clamp((x - r.left - b.x) / b.w), fy: clamp((y - r.top - b.y) / b.h) };
  }, [svg, sketch, boxes, root]);

  if (!sketch || backView || !host) return null;
  const at = (p: { part: PartName; fx: number; fy: number }): { x: number; y: number } | null => {
    const b = boxes[p.part];
    return b ? { x: b.x + p.fx * b.w, y: b.y + p.fy * b.h } : null;
  };
  const hb = hover ? boxes[hover] : null;
  const capture = mode === "comment" && !busy;

  return (
    <div className="vr-layer" aria-label="Comments on the drawing">
      {capture && (
        <div className="vr-capture" style={boxStyle(host)} role="presentation"
          onMouseMove={(e) => setHover(pointToPart(e.clientX, e.clientY)?.part ?? null)}
          onMouseLeave={() => setHover(null)}
          onClick={(e) => { const hit = pointToPart(e.clientX, e.clientY); setDraft(hit); openPin(null); }} />
      )}
      {capture && hb && !draft && <PartOutline box={hb} label={partLabel(hover!)} />}
      {draft && boxes[draft.part] && <PartOutline box={boxes[draft.part]!} label={partLabel(draft.part)} />}
      {draft && (() => { const pos = at(draft); return pos ? <span className="vr-pin vr-pin--draft" style={{ left: pos.x - 13, top: pos.y - 13 }} aria-hidden>{(pins.at(-1)?.n ?? 0) + 1}</span> : null; })()}
      {visiblePins.map((p) => {
        const pos = at(p);
        if (!pos) return null;
        return (
          <button key={p.n} type="button" className={`vr-pin vr-pin--${p.status}${open === p.n ? " on" : ""}`}
            style={{ left: pos.x - 13, top: pos.y - 13 }} aria-expanded={open === p.n}
            aria-label={`Comment ${p.n} on ${partLabel(p.part).toLowerCase()}: ${p.text}`}
            onClick={(e) => { e.stopPropagation(); setDraft(null); openPin(open === p.n ? null : p.n); }}>{p.n}</button>
        );
      })}
      {open != null && (() => {
        const p = visiblePins.find((x) => x.n === open);
        const pos = p && at(p);
        return p && pos ? <PinCard pin={p} x={pos.x} y={pos.y} root={root} /> : null;
      })()}
      {draft && (() => {
        const pos = at(draft);
        return pos ? <CommentCard {...draft} x={pos.x} y={pos.y} brief={brief} root={root}
          onDone={() => setDraft(null)} n={(pins.at(-1)?.n ?? 0) + 1} /> : null;
      })()}
      {capture && !draft && open == null && <div className="vr-hint gl-label">Click a part to comment · Esc to stop</div>}
      {/* Keyboard path: the part chips in comment mode */}
      {capture && !draft && (
        <div className="vr-parts" role="group" aria-label="Comment on a part">
          {(Object.keys(boxes) as PartName[]).map((p) => (
            <button key={p} type="button" className="gl-chip" onFocus={() => setHover(p)} onBlur={() => setHover(null)}
              onClick={() => setDraft({ part: p, fx: 0.5, fy: 0.35 })}>{partLabel(p)}</button>
          ))}
        </div>
      )}
    </div>
  );
}

const clamp = (v: number) => Math.max(0.02, Math.min(0.98, v));
const boxStyle = (b: Box) => ({ left: b.x, top: b.y, width: b.w, height: b.h });

function PartOutline({ box, label }: { box: Box; label: string }) {
  return (
    <>
      <div className="vr-outline" style={boxStyle(box)} aria-hidden />
      <div className="vr-outline-label" style={{ left: box.x, top: Math.max(0, box.y - 20) }} aria-hidden>{label.toUpperCase()}</div>
    </>
  );
}

/** Keep a card inside the layer: open to the right of the point, or to the left near the edge. */
function cardPos(x: number, y: number, root: RefObject<HTMLElement | null>, w = 280) {
  const W = root.current?.clientWidth ?? 800;
  const H = root.current?.clientHeight ?? 600;
  const left = x + 20 + w > W ? Math.max(8, x - 20 - w) : x + 20;
  return { left, top: Math.max(8, Math.min(H - 200, y - 14)), width: w };
}

function CommentCard({ part, fx, fy, x, y, brief, n, root, onDone }: {
  part: PartName; fx: number; fy: number; x: number; y: number; brief: string; n: number;
  root: RefObject<HTMLElement | null>; onDone(): void;
}) {
  const [text, setText] = useState("");
  const [mic, setMic] = useState<"idle" | "rec" | "busy">("idle");
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const busy = useStore((s) => s.busy.sketch || s.busy.spec);
  const next = useVersions((s) => (s.versions.at(-1)?.n ?? 1) + 1);
  const tip = suggestion(brief, part);
  const onlyThis = useVersions((s) => s.onlyThisPart);
  const atOnce = onlyThis && resizeOf(part, text || tip || "", { w: 1, h: 1 }) !== null;
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, [part]);
  useEffect(() => () => { if (mic === "rec") cancelRecording(); }, [mic]);

  const send = (t = text) => {
    if (!t.trim() || busy) return;
    onDone();
    void comment(part, t, fx, fy);
  };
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
      if (t) setText((cur) => (cur ? `${cur} ${t}` : t));
      else setErr("Didn't catch that. Try again or type it.");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setMic("idle"); ref.current?.focus(); }
  };

  return (
    <form className="vr-card" role="dialog" aria-label={`New comment on ${partLabel(part).toLowerCase()}`}
      style={cardPos(x, y, root)} onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => { e.preventDefault(); send(); }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onDone(); } }}>
      <div className="vr-card-head gl-mono"><span>{n} · {partLabel(part).toUpperCase()}</span><button type="button" aria-label="Cancel" onClick={onDone}>×</button></div>
      <label className="sr-only" htmlFor="vr-text">Comment on the {partLabel(part).toLowerCase()}</label>
      <textarea id="vr-text" ref={ref} rows={2} value={text} placeholder={`What should change on the ${partLabel(part).toLowerCase()}?`}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
      {tip && !text && <button type="button" className="vr-try gl-chip" onClick={() => send(tip)} disabled={busy}>Try: “{tip}”</button>}
      {err && <div className="vr-err" role="alert">{err}</div>}
      <div className="vr-card-foot">
        <div className="gl-seg vr-scope" role="group" aria-label="What changes">
          <button type="button" className="gl-btn gl-btn--sm" aria-pressed={onlyThis} onClick={() => setOnlyThisPart(true)}>Only this part</button>
          <button type="button" className="gl-btn gl-btn--sm" aria-pressed={!onlyThis} onClick={() => setOnlyThisPart(false)}>Whole redesign</button>
        </div>
        <span className="gl-label">{!onlyThis ? "F13 redraws the whole garment with your comment"
          : atOnce ? `Only the ${partLabel(part).toLowerCase()} changes, at once`
          : `Only the ${partLabel(part).toLowerCase()} changes (F13 draws it)`}</span>
        <button type="button" className={`vr-mic${mic === "rec" ? " on" : ""}`} onClick={() => void talk()} disabled={mic === "busy"}
          aria-label={mic === "rec" ? "Stop and transcribe" : "Say the comment"} aria-pressed={mic === "rec"}>
          {mic === "busy" ? "…" : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><rect x="9" y="3" width="6" height="11" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>}
        </button>
        <button type="submit" className="gl-btn gl-btn--sm gl-btn--inv" disabled={busy || !text.trim()}>Make V{next}</button>
      </div>
    </form>
  );
}

function PinCard({ pin, x, y, root }: { pin: Pin; x: number; y: number; root: RefObject<HTMLElement | null> }) {
  const elapsed = useElapsed(pin.status === "drawing");
  return (
    <div className="vr-card" role="dialog" aria-label={`Comment ${pin.n}`} style={cardPos(x, y, root, 270)} onClick={(e) => e.stopPropagation()}>
      <div className="vr-card-head gl-mono"><span>{pin.n} · {partLabel(pin.part).toUpperCase()} · ON V{pin.on}</span><span>{since(pin.at)}</span></div>
      <div className="vr-card-text">{pin.text}</div>
      <div className="vr-card-status">
        {pin.status === "drawing" && <span className="vr-spin">Drawing a new version with your comment… {elapsed} s</span>}
        {pin.status === "done" && pin.made != null && (
          <>
            <span>Redrawn as <b>V{pin.made}</b></span>
            <button type="button" className="gl-btn gl-btn--sm" onClick={() => compare(pin.on, pin.made!)}>Compare V{pin.on} / V{pin.made}</button>
            <button type="button" className="gl-btn gl-btn--sm" onClick={() => view(pin.on)}>See V{pin.on}</button>
          </>
        )}
        {pin.status === "failed" && (
          <>
            <span className="vr-err" role="alert">{pin.error}</span>
            <button type="button" className="gl-btn gl-btn--sm" onClick={() => retryPin(pin.n)}>Try again</button>
            <button type="button" className="gl-btn gl-btn--sm" onClick={() => removePin(pin.n)}>Remove</button>
          </>
        )}
      </div>
    </div>
  );
}

export function useElapsed(on: boolean) {
  const [s, setS] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t0 = Date.now();
    setS(0);
    const t = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(t);
  }, [on]);
  return s;
}
