// The region tool and the graphic handles, over the live sketch (mounted by Glass next to the comment pins).
//   Region mode (toolbar "Region", key R): drag a box over any area, then type or say what goes there ("put the logo
//   here", "make this area navy", "add a pocket here"). The box maps to the piece under it (part, side, view) in cm.
//   The box stays as a numbered pin with its comment; the plan shows in the chat and is one undo step.
//   Graphics: click one on the sketch for handles: drag to move, a corner to resize (keeps its shape), the knob to
//   turn it. Sizes show in cm while dragging; on release it writes the piece's graphic, so the pattern, the 3D and
//   the factory pack follow. Keys: arrows move 0.5 cm (Shift 2 cm), + / - size, [ ] turn, Delete removes, Esc.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Piece, Sketch } from "../contract";
import { store, useStore } from "../store";
import { useSketchUi } from "../sketch/state";
import { graphicBox, showsOn } from "../sketch/graphics";
import { startRecording, stopRecording, cancelRecording } from "../brief/recorder";
import { transcribe } from "../brief/transcribe";
import { setMode as setVersionsMode } from "../versions/store";
import { targetFor } from "./place";
import { installRegion } from "./install";
import { moveGraphic, removeGraphic, resizeGraphic, rotateGraphic, runRegion, setGraphicPlace, graphicLabel } from "./ops";
import { region, setRegion, useRegion, type Rect, type Target } from "./state";
import "./region.css";

if (typeof window !== "undefined") installRegion();

/** Turn region mode on or off (the toolbar button and the R key). Comment mode and region mode exclude each other. */
export function toggleRegionMode(on = region().mode !== "region") {
  setRegion({ mode: on ? "region" : "off", draft: null });
  if (on) setVersionsMode("select");
}

/** The drawing on screen (front, or the back view once drawn). */
function useShownSketch(): Sketch | null {
  const front = useStore((s) => s.sketch);
  const { view, back } = useSketchUi();
  if (view === "back") return back && front?.request && back.forRequest === front.request ? back.sketch : null;
  return front;
}

/** Drawing units <-> pixels in the layer, re-measured whenever the drawing moves (fit, resize, redraw). */
function useGeom(root: RefObject<HTMLElement | null>, deps: unknown[]) {
  const [g, setG] = useState<{ svg: SVGSVGElement; m: DOMMatrix; ox: number; oy: number; key: string } | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let raf = 0;
    const run = () => {
      raf = 0;
      const svg = el.querySelector<SVGSVGElement>(".sk-host svg");
      const m = svg?.getScreenCTM();
      if (!svg || !m) { setG(null); return; }
      const r = el.getBoundingClientRect();
      const key = [m.a, m.d, m.e, m.f, r.left, r.top].map((v) => v.toFixed(2)).join(",");
      setG((prev) => (prev?.key === key && prev.svg === svg ? prev : { svg, m, ox: r.left, oy: r.top, key }));
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(run); };
    kick();
    const ro = new ResizeObserver(kick); ro.observe(el);
    const mo = new MutationObserver(kick);
    mo.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["viewBox"] });
    window.addEventListener("resize", kick);
    const t = setInterval(kick, 700);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); window.removeEventListener("resize", kick); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, ...deps]);
  return useMemo(() => g && {
    ...g,
    /** drawing units -> layer px */
    px: (x: number, y: number) => ({ x: g.m.a * x + g.m.c * y + g.m.e - g.ox, y: g.m.b * x + g.m.d * y + g.m.f - g.oy }),
    /** layer px -> drawing units */
    unit: (x: number, y: number) => { const p = new DOMPoint(x + g.ox, y + g.oy).matrixTransform(g.m.inverse()); return { x: p.x, y: p.y }; },
    scale: Math.hypot(g.m.a, g.m.b),
  }, [g]);
}
type Geom = NonNullable<ReturnType<typeof useGeom>>;

const cm = (v: number) => `${(Math.round(v * 10) / 10).toFixed(1)} cm`;

export function RegionLayer({ root }: { root: RefObject<HTMLElement | null> }) {
  const sketch = useShownSketch();
  const pieces = useStore((s) => s.pieces);
  const brief = useStore((s) => s.brief);
  const busy = useStore((s) => s.busy.sketch);
  const view = useSketchUi((s) => (s.view === "back" ? "back" : "front"));
  const { mode, draft, regions, open, selected } = useRegion();
  const geom = useGeom(root, [sketch, view]);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  // R toggles region mode; Esc leaves it (and drops a draft box).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.key === "r" || e.key === "R") && store().sketch) toggleRegionMode();
      else if (e.key === "Escape" && (region().draft || region().mode === "region")) { setRegion({ draft: null, open: null }); if (!region().draft) setRegion({ mode: "off" }); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  if (!sketch || !geom) return null;
  const host = geom.svg.getBoundingClientRect();
  const hostBox = { left: host.left - geom.ox, top: host.top - geom.oy, width: host.width, height: host.height };
  const rectPx = (r: Rect) => {
    const a = geom.px(Math.min(r.x0, r.x1), Math.min(r.y0, r.y1)), b = geom.px(Math.max(r.x0, r.x1), Math.max(r.y0, r.y1));
    return { left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y };
  };
  const finish = (d: { x0: number; y0: number; x1: number; y1: number }) => {
    setDrag(null);
    if (Math.abs(d.x1 - d.x0) < 8 || Math.abs(d.y1 - d.y0) < 8) { setRegion({ draft: null }); return; }
    const a = geom.unit(d.x0, d.y0), b = geom.unit(d.x1, d.y1);
    const rect = { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
    const t = targetFor(sketch, store().pieces, view, rect);
    setRegion({ draft: t, open: null, selected: null });
    if (!t) store().setError("That box isn't on the garment. Draw it over the part you mean.");
  };
  const shownRegions = regions.filter((r) => r.brief === brief && r.target.view === view);
  const capture = mode === "region" && !busy;

  return (
    <div className="rg-layer" aria-label="Regions and graphics on the drawing">
      {capture && (
        <div className="rg-capture" style={hostBox} role="presentation" data-testid="region-capture"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            (e.target as Element).setPointerCapture(e.pointerId);
            const x = e.clientX - geom.ox, y = e.clientY - geom.oy;
            setDrag({ x0: x, y0: y, x1: x, y1: y });
            setRegion({ draft: null, open: null });
          }}
          onPointerMove={(e) => { if (drag) setDrag({ ...drag, x1: e.clientX - geom.ox, y1: e.clientY - geom.oy }); }}
          onPointerUp={(e) => { if (drag) finish({ ...drag, x1: e.clientX - geom.ox, y1: e.clientY - geom.oy }); }} />
      )}
      {/* graphics: click for handles (above the box tool: a drag that starts on a graphic moves it) */}
      {!drag && <GraphicHits sketch={sketch} pieces={pieces} view={view} geom={geom} selected={selected} />}
      {drag && (
        <div className="rg-box rg-box--drag" style={{ left: Math.min(drag.x0, drag.x1), top: Math.min(drag.y0, drag.y1), width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0) }} aria-hidden>
          <span className="rg-dim gl-mono">{(() => {
            const a = geom.unit(drag.x0, drag.y0), b = geom.unit(drag.x1, drag.y1);
            const t = Math.abs(b.x - a.x) > 2 ? targetFor(sketch, pieces, view, { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }) : null;
            return t ? `${t.where.toUpperCase()} · ${cm(t.widthCm)} × ${cm(t.heightCm)}` : "";
          })()}</span>
        </div>
      )}
      {shownRegions.map((r) => {
        const b = rectPx(r.target.rect);
        return (
          <div key={r.n}>
            <div className={`rg-box rg-box--pin is-${r.status}`} style={b} aria-hidden />
            <button type="button" className={`rg-pin is-${r.status}${open === r.n ? " on" : ""}`}
              style={{ left: b.left - 36, top: b.top - 2 }} aria-expanded={open === r.n}
              aria-label={`Region ${r.n} on the ${r.target.where}: ${r.text}`}
              onClick={(e) => { e.stopPropagation(); setRegion({ open: open === r.n ? null : r.n }); }}>R{r.n}</button>
            {open === r.n && (
              <div className="vr-card rg-card" role="dialog" aria-label={`Region ${r.n}`} style={cardAt(b, root)}>
                <div className="vr-card-head gl-mono"><span>R{r.n} · {r.target.where.toUpperCase()} · {cm(r.target.widthCm)} × {cm(r.target.heightCm)}</span>
                  <button type="button" aria-label="Close" onClick={() => setRegion({ open: null })}>×</button></div>
                <div className="vr-card-text">{r.text}</div>
                <div className="vr-card-status">{r.status === "working" ? <span className="vr-spin">Working on it…</span>
                  : <span className={r.status === "failed" ? "vr-err" : ""}>{r.note || (r.status === "done" ? "Done" : "Failed")}</span>}</div>
              </div>
            )}
          </div>
        );
      })}
      {draft && draft.view === view && (() => {
        const b = rectPx(draft.rect);
        return (
          <>
            <div className="rg-box rg-box--draft" style={b} aria-hidden>
              <span className="rg-dim gl-mono">{draft.where.toUpperCase()} · {cm(draft.widthCm)} × {cm(draft.heightCm)}</span>
            </div>
            <RegionCard target={draft} style={cardAt(b, root)} />
          </>
        );
      })()}
      {capture && !draft && !drag && <div className="vr-hint gl-label rg-hint">Drag a box over any area, then say or type what goes there · Esc to stop</div>}
    </div>
  );
}

/** Keep a card inside the layer: right of the box, else left of it. */
function cardAt(b: { left: number; top: number; width: number; height: number }, root: RefObject<HTMLElement | null>, w = 300) {
  const W = root.current?.clientWidth ?? 800, H = root.current?.clientHeight ?? 600;
  const right = b.left + b.width + 14;
  const left = right + w > W ? Math.max(8, b.left - 14 - w) : right;
  return { left, top: Math.max(8, Math.min(H - 230, b.top)), width: w };
}

const TRIES = ["Put the logo here", "A small bee here", "Make this area navy", "Add a pocket here"];

function RegionCard({ target, style }: { target: Target; style: React.CSSProperties }) {
  const [text, setText] = useState("");
  const [mic, setMic] = useState<"idle" | "rec" | "busy">("idle");
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const graphicInPlay = useRegion((s) => Boolean(s.selected || s.last));
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, [target]);
  useEffect(() => () => { if (mic === "rec") cancelRecording(); }, [mic]);
  const send = (t = text, source: "text" | "voice" = "text") => { if (t.trim()) void runRegion(t.trim(), target, source); };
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
      if (t) send(t, "voice"); else setErr("Didn't catch that. Try again or type it.");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setMic("idle"); }
  };
  const tries = graphicInPlay ? ["Put it here", ...TRIES] : TRIES;
  return (
    <form className="vr-card rg-card" role="dialog" aria-label={`What goes on the ${target.where}?`} style={style}
      onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); send(); }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setRegion({ draft: null }); } }}>
      <div className="vr-card-head gl-mono"><span>{target.where.toUpperCase()} · {cm(target.widthCm)} × {cm(target.heightCm)}</span>
        <button type="button" aria-label="Cancel" onClick={() => setRegion({ draft: null })}>×</button></div>
      <label className="sr-only" htmlFor="rg-text">What goes on the {target.where}</label>
      <textarea id="rg-text" ref={ref} rows={2} value={text} placeholder="What goes here? “put the logo here”"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
      {!text && (
        <div className="rg-tries">{tries.map((t) => <button key={t} type="button" className="gl-chip" onClick={() => send(t)}>{t}</button>)}</div>
      )}
      {err && <div className="vr-err" role="alert">{err}</div>}
      <div className="vr-card-foot">
        <span className="gl-label">{target.pieceId.replace(/_/g, " ")} · or press the mic and say it</span>
        <button type="button" className={`vr-mic${mic === "rec" ? " on" : ""}`} onClick={() => void talk()} disabled={mic === "busy"}
          aria-label={mic === "rec" ? "Stop and run it" : "Say what goes here"} aria-pressed={mic === "rec"}>
          {mic === "busy" ? "…" : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><rect x="9" y="3" width="6" height="11" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>}
        </button>
        <button type="submit" className="gl-btn gl-btn--sm gl-btn--inv" disabled={!text.trim()}>Go</button>
      </div>
    </form>
  );
}

// ---------- graphics: hit boxes and handles ----------
type Live = { cx: number; cy: number; w: number; h: number; rot: number };

function GraphicHits({ sketch, pieces, view, geom, selected }: {
  sketch: Sketch; pieces: Piece[]; view: "front" | "back"; geom: Geom; selected: { pieceId: string; graphicId: string } | null;
}) {
  const list = pieces.filter((p) => p.graphics.length && showsOn(p, view))
    .flatMap((p) => p.graphics.map((g) => ({ p, g, box: graphicBox(sketch, pieces, p.id, g.id, view) })))
    .filter((x) => x.box);
  return (
    <>
      {list.map(({ p, g, box }) => {
        const c = geom.px(box!.cx, box!.cy);
        const w = box!.w * geom.scale, h = box!.h * geom.scale;
        const on = selected?.graphicId === g.id;
        return on ? <Handles key={g.id} sketch={sketch} pieces={pieces} view={view} geom={geom} pieceId={p.id} graphicId={g.id} />
          : <button key={g.id} type="button" className="rg-hit" data-testid="graphic-hit" data-graphic={g.id}
              aria-label={`${graphicLabel(g.id)} on the ${p.name.toLowerCase()}, ${cm(g.widthCm)} wide: select to move or resize`}
              style={{ left: c.x - w / 2, top: c.y - h / 2, width: w, height: h, transform: `rotate(${box!.rot}deg)` }}
              onClick={(e) => { e.stopPropagation(); setRegion({ selected: { pieceId: p.id, graphicId: g.id }, last: g.id, picked: g.id }); }} />;
      })}
    </>
  );
}

function Handles({ sketch, pieces, view, geom, pieceId, graphicId }: {
  sketch: Sketch; pieces: Piece[]; view: "front" | "back"; geom: Geom; pieceId: string; graphicId: string;
}) {
  const base = graphicBox(sketch, pieces, pieceId, graphicId, view);
  const [live, setLive] = useState<Live | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const cur: Live | null = live ?? (base && { cx: base.cx, cy: base.cy, w: base.w, h: base.h, rot: base.rot });

  // Preview while dragging: move the drawn graphic itself (no store write until release).
  const preview = useCallback((l: Live | null) => {
    const el = geom.svg.querySelector<SVGGElement>(`[data-graphic-id="${CSS.escape(graphicId)}"]`);
    const inner = el?.querySelector<SVGSVGElement>("svg[data-graphic]");
    if (!el || !inner || !l) return;
    inner.setAttribute("x", String(l.cx - l.w / 2)); inner.setAttribute("y", String(l.cy - l.h / 2));
    inner.setAttribute("width", String(l.w)); inner.setAttribute("height", String(l.h));
    el.setAttribute("transform", `rotate(${l.rot} ${l.cx} ${l.cy})`);
  }, [geom.svg, graphicId]);

  // Keys while a graphic is selected.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const d = e.shiftKey ? 2 : 0.5;
      const target = graphicId;
      const run = (fn: () => unknown) => { e.preventDefault(); store().beginStep(true); try { fn(); } finally { store().endStep(); } };
      switch (e.key) {
        case "ArrowUp": run(() => moveGraphic({ target, dy: -d })); break;
        case "ArrowDown": run(() => moveGraphic({ target, dy: d })); break;
        case "ArrowLeft": run(() => moveGraphic({ target, dx: -d })); break;
        case "ArrowRight": run(() => moveGraphic({ target, dx: d })); break;
        case "+": case "=": run(() => resizeGraphic({ target, factor: 1.1 })); break;
        case "-": case "_": run(() => resizeGraphic({ target, factor: 1 / 1.1 })); break;
        case "]": run(() => rotateGraphic({ target, deg: 5 })); break;
        case "[": run(() => rotateGraphic({ target, deg: -5 })); break;
        case "Delete": case "Backspace": run(() => removeGraphic({ target })); break;
        case "Escape": setRegion({ selected: null }); break;
      }
    };
    window.addEventListener("keydown", key);
    // a click anywhere else lets go of the graphic
    const away = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest(".rg-sel, .rg-hit, .ag-card, .gl-reply, .gl-orbbar, .gl-chat-try, #gl-reply")) return;
      setRegion({ selected: null });
    };
    window.addEventListener("pointerdown", away);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("pointerdown", away); };
  }, [graphicId]);

  if (!base || !cur) return null;
  const c = geom.px(cur.cx, cur.cy);
  const w = cur.w * geom.scale, h = cur.h * geom.scale;
  const upc = base.frame.unitsPerCm;

  const start = (kind: "move" | "resize" | "rotate") => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const s0 = { ...cur }, p0 = { x: e.clientX, y: e.clientY };
    const centre = { x: c.x + geom.ox, y: c.y + geom.oy };
    const d0 = Math.hypot(p0.x - centre.x, p0.y - centre.y) || 1;
    const a0 = Math.atan2(p0.y - centre.y, p0.x - centre.x);
    let last = s0;
    const move = (ev: PointerEvent) => {
      let l = s0;
      if (kind === "move") {
        l = { ...s0, cx: s0.cx + (ev.clientX - p0.x) / geom.scale, cy: s0.cy + (ev.clientY - p0.y) / geom.scale };
        const dxCm = (l.cx - s0.cx) / upc, dyCm = (l.cy - s0.cy) / upc;
        setLabel(`${dyCm <= 0 ? "↑" : "↓"} ${cm(Math.abs(dyCm))}  ${dxCm < 0 ? "←" : "→"} ${cm(Math.abs(dxCm))}`);
      } else if (kind === "resize") {
        const k = Math.max(0.1, Math.hypot(ev.clientX - centre.x, ev.clientY - centre.y) / d0);
        l = { ...s0, w: s0.w * k, h: s0.h * k };
        setLabel(`${cm(l.w / upc)} × ${cm(l.h / upc)}`);
      } else {
        let deg = s0.rot + ((Math.atan2(ev.clientY - centre.y, ev.clientX - centre.x) - a0) * 180) / Math.PI;
        if (!ev.shiftKey) deg = Math.round(deg / 5) * 5;
        deg = ((((deg + 180) % 360) + 360) % 360) - 180;
        l = { ...s0, rot: deg };
        setLabel(`${Math.round(deg)}°`);
      }
      last = l; setLive(l); preview(l);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setLabel(null);
      if (last !== s0) {
        const at = base.frame.fromSvg(last.cx, last.cy, last.w);
        setGraphicPlace(pieceId, graphicId, { x: at.x, y: at.y, widthCm: at.widthCm, rotateDeg: base.frame.dir * last.rot });
      }
      setLive(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const g = base.graphic;
  return (
    <div ref={ref} className="rg-sel" data-testid="graphic-handles" data-graphic={graphicId}
      style={{ left: c.x - w / 2, top: c.y - h / 2, width: w, height: h, transform: `rotate(${cur.rot}deg)` }}
      role="group" aria-label={`${graphicLabel(graphicId)}: drag to move, corners resize, knob turns. Arrows move, + and - resize, Delete removes.`}
      onPointerDown={start("move")}>
      {(["nw", "ne", "se", "sw"] as const).map((k) => <span key={k} className={`rg-handle rg-handle--${k}`} data-handle={k} onPointerDown={start("resize")} />)}
      <span className="rg-rot" data-handle="rotate" onPointerDown={start("rotate")} />
      <span className="rg-size gl-mono" style={{ transform: `rotate(${-cur.rot}deg)` }}>
        {label ?? `${graphicLabel(graphicId).toUpperCase()} · ${cm(g.widthCm)} × ${cm(g.widthCm * (base.h / base.w))}`}
      </span>
      <button type="button" className="rg-del" aria-label={`Remove the ${graphicLabel(graphicId)}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); store().beginStep(true); try { removeGraphic({ target: graphicId }); } finally { store().endStep(); } }}>×</button>
    </div>
  );
}
