// Drawing <-> real photo. F13 (photo: true) answers with a photorealistic PNG that lines up with its SVG:
// same canvas, same garment, same place. This overlay draws that PNG on the F13 canvas in the sketch's own
// coordinates (it copies the live SVG's viewBox, so Fit/zoom keep it aligned) and wipes or fades it in.
// The photo comes with the drawing (generate.ts asks photo: true); for drawings that came without one (edits,
// back view, import redraws) "Photo" asks F13 once with the same request. No photo from F13: no slider.
// Mounted inside SketchPanel's .sk-stage, next to the live sketch host.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Sketch } from "../contract";
import { fetchPhoto } from "./generate";
import { useSketchUi } from "./state";
import { useLiveReal } from "../render/live";
import { LiveSwitch } from "../render/RealView";

type Mode = "wipe" | "fade";

/** The F13 canvas (root viewBox, else width x height) of an SVG string. */
function canvasOf(svg: string): [number, number, number, number] | null {
  const root = svg.match(/<svg\b[^>]*>/i)?.[0] ?? "";
  const vb = root.match(/viewBox\s*=\s*["']([^"']+)["']/i)?.[1]?.trim().split(/[\s,]+/).map(Number);
  if (vb?.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) return vb as [number, number, number, number];
  const w = Number(root.match(/\bwidth\s*=\s*["']([\d.]+)/i)?.[1]);
  const h = Number(root.match(/\bheight\s*=\s*["']([\d.]+)/i)?.[1]);
  return w > 0 && h > 0 ? [0, 0, w, h] : null;
}

function useElapsed(on: boolean) {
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

export function PhotoSlider({ sketch }: { sketch: Sketch | null }) {
  const request = sketch?.request ?? "";
  const photo = useSketchUi((s) => (request ? s.photos[request] : undefined));
  const busy = useSketchUi((s) => Boolean(request) && s.photoBusy === request);
  const error = useSketchUi((s) => s.photoError);
  const [t, setT] = useState(0);
  const [mode, setMode] = useState<Mode>("wipe");
  const [live, setLive] = useState<{ vb: string; par: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const elapsed = useElapsed(busy);

  // A new drawing starts on the drawing side.
  useEffect(() => { setT(0); }, [sketch]);

  // Live (render/live.ts): every new drawing gets its photo without a click, 1.5 s after it lands
  const auto = useLiveReal((l) => l.auto);
  useEffect(() => {
    if (!auto || !sketch || !request || photo || busy || error) return;
    const t = setTimeout(() => void fetchPhoto(sketch), 1500);
    return () => clearTimeout(t);
  }, [auto, sketch, request, photo, busy, error]);

  // Follow the live sketch's viewBox (Fit crops it), so the photo sits on exactly the same coordinates.
  useLayoutEffect(() => {
    const stage = ref.current?.parentElement;
    if (!stage) return;
    const read = () => {
      const svg = stage.querySelector(".sk-host svg");
      const vb = svg?.getAttribute("viewBox") ?? "";
      const par = svg?.getAttribute("preserveAspectRatio") ?? "xMidYMid meet";
      setLive((prev) => (!vb ? null : prev?.vb === vb && prev.par === par ? prev : { vb, par }));
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(stage, { subtree: true, childList: true, attributes: true, attributeFilter: ["viewBox", "preserveAspectRatio"] });
    return () => mo.disconnect();
  }, []);

  // exact: the PNG belongs to the very SVG on screen. Otherwise show F13's SVG from the photo answer on the
  // drawing side, so drawing and photo still line up.
  const exact = Boolean(photo?.exact && sketch && photo.svg === sketch.svg);
  const canvas = useMemo(() => (photo?.svg ? canvasOf(photo.svg) : null) ?? (sketch ? canvasOf(sketch.svg) : null), [photo, sketch]);
  const drawingUrl = useMemo(
    () => (photo && !exact && photo.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(photo.svg)}` : null),
    [photo, exact],
  );

  if (!sketch || !request) return <div ref={ref} hidden />;

  // No photo yet for this drawing: offer to make one (one F13 request).
  if (!photo) {
    return (
      <div ref={ref} className="ps-bar">
        <style>{CSS_TEXT}</style>
        {busy ? (
          <span className="ps-busy" aria-live="polite">Making the photo… {elapsed} s</span>
        ) : (
          <>
            <button type="button" className="ps-btn" onClick={() => void fetchPhoto(sketch)}
              title="Ask F13 for a photorealistic photo of this garment, aligned with the drawing">Photo</button>
            <LiveSwitch compact />
            {error && <span className="ps-err" role="alert">{error}</span>}
          </>
        )}
      </div>
    );
  }
  if (!photo.png || !canvas || !live) return <div ref={ref} hidden />;

  const [cx, cy, cw, ch] = canvas;
  const [vx, vy, vw, vh] = live.vb.split(/[\s,]+/).map(Number);
  const f = t / 100;
  const clipId = `ps-clip-${request.length}-${cw}`;
  const showDrawing = !exact && f > 0;
  return (
    <div ref={ref} className="ps">
      <style>{CSS_TEXT}</style>
      {f > 0 && (
        <svg className={`ps-over${showDrawing ? " opaque" : ""}`} viewBox={live.vb} preserveAspectRatio={live.par}
          aria-hidden="true" data-testid="photo-overlay">
          <defs>
            <clipPath id={clipId}><rect x={vx} y={vy} width={mode === "wipe" ? vw * f : vw} height={vh} /></clipPath>
          </defs>
          {drawingUrl && <image href={drawingUrl} x={cx} y={cy} width={cw} height={ch} preserveAspectRatio="none" />}
          <image href={photo.png} x={cx} y={cy} width={cw} height={ch} preserveAspectRatio="none"
            clipPath={mode === "wipe" ? `url(#${clipId})` : undefined} opacity={mode === "fade" ? f : 1} />
          {mode === "wipe" && f < 1 && (
            <line x1={vx + vw * f} x2={vx + vw * f} y1={vy} y2={vy + vh} className="ps-line" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
      )}
      <div className="ps-bar">
        <span aria-hidden="true">Drawing</span>
        <input type="range" min={0} max={100} step={1} value={t} onChange={(e) => setT(Number(e.target.value))}
          aria-label="Drawing to photo" aria-valuetext={`${t}% photo`} data-testid="photo-slider" />
        <span aria-hidden="true">Photo</span>
        <div className="ps-seg" role="group" aria-label="Transition">
          {(["wipe", "fade"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{m === "wipe" ? "Wipe" : "Fade"}</button>
          ))}
        </div>
        <LiveSwitch compact />
      </div>
    </div>
  );
}

const CSS_TEXT = `
.ps-over { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; z-index: 2; }
.ps-over.opaque { background: var(--surface, #fff); }
.ps-line { stroke: var(--accent, #22443a); stroke-width: 2; }
.ps-bar { position: absolute; left: 8px; top: 8px; z-index: 4; display: flex; align-items: center; gap: 8px;
  padding: 6px 10px; font-size: 12px; color: var(--ink-2, #555); background: var(--surface, #fff); border: 1px solid var(--line, #e6e6e3);
  border-radius: var(--r-control, 8px); box-shadow: 0 6px 18px rgba(0,0,0,.06); white-space: nowrap; max-width: calc(100% - 16px); }
.ps-bar input[type=range] { width: min(200px, 30vw); accent-color: var(--accent, #22443a); }
.ps-bar input[type=range]:focus-visible, .ps-bar button:focus-visible { outline: 2px solid var(--accent, #22443a); outline-offset: 2px; }
.ps-seg { display: flex; border: 1px solid var(--line, #e6e6e3); border-radius: var(--r-control, 8px); overflow: hidden; }
.ps-seg button, .ps-btn { font: inherit; border: 0; background: transparent; color: inherit; padding: 2px 8px; cursor: pointer; }
.ps-seg button[aria-pressed=true] { background: var(--ink, #1b1d1b); color: var(--surface, #fff); }
.ps-btn { padding: 2px 10px; font-weight: 500; }
.ps-err { color: var(--danger, #b3261e); white-space: normal; }
`;
