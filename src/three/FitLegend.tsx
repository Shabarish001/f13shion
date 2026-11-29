// Fit map legend for the 3D panel: Fit / Strain switch, the colour scale with its numbers, and a readout of the
// cloth under the pointer (piece, stretch %, distance off the body). Repaints when the cloth settles or the mode
// changes (the map is grey while the cloth still moves).
import { useEffect, useState } from "react";
import type React from "react";
import { FIT_STOPS, STRAIN_STOPS, STRAIN_MAX, fitReadout, paintFit, useFitMode } from "./fitmap";
import { usePhysics } from "./physics";
import type { ShirtView } from "./scene";

export function FitLegend({ view, style, btn, on }: { view: ShirtView | null; style?: React.CSSProperties; btn?: React.CSSProperties; on?: React.CSSProperties }) {
  const mode = useFitMode((s) => s.mode);
  const status = usePhysics((s) => s.status);
  const [read, setRead] = useState<string>("");

  // paint now: the cloth has just settled, or the mode changed
  useEffect(() => {
    if (!view) return;
    for (const o of view.objects.values()) if (o.mesh.visible && o.mesh.material !== o.material) paintFit(o.mesh.geometry, o.flat, view.avatar, o.piece.pattern);
  }, [view, mode, status]);

  // hover readout
  useEffect(() => {
    if (!view) return;
    const el = view.renderer.domElement;
    let raf = 0, pending: [number, number] | null = null;
    const move = (e: PointerEvent) => {
      pending = [e.clientX, e.clientY];
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!pending) return;
        const [x, y] = pending;
        pending = null;
        const r = fitReadout(view, x, y);
        setRead(r ? `${r.piece}: stretch ${(Math.max(0, r.strain) * 100).toFixed(1)} % · ${r.gap <= 0.6 ? "pressed on the body" : `${r.gap.toFixed(1)} cm off the body`}` : "");
      });
    };
    const leave = () => { pending = null; cancelAnimationFrame(raf); raf = 0; setRead(""); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => { cancelAnimationFrame(raf); el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); };
  }, [view]);

  const stops = mode === "strain" ? STRAIN_STOPS : FIT_STOPS;
  const grad = `linear-gradient(90deg, ${stops.map(([, c]) => c).join(", ")})`;
  const settling = status === "running";
  return (
    <div style={style} aria-label="Fit map legend">
      <button style={{ ...btn, ...(mode === "fit" ? on : {}) }} aria-pressed={mode === "fit"} onClick={() => useFitMode.setState({ mode: "fit" })}
        title="Distance between the cloth and the body">Fit</button>
      <button style={{ ...btn, ...(mode === "strain" ? on : {}) }} aria-pressed={mode === "strain"} onClick={() => useFitMode.setState({ mode: "strain" })}
        title="How much the cloth is stretched over its pattern length">Strain</button>
      {settling ? <span style={{ color: "#777" }}>painted once the cloth settles…</span> : (
        <>
          <span>{mode === "strain" ? "0 %" : "on body"}</span>
          <span style={{ width: 140, height: 10, borderRadius: 5, background: grad }} />
          <span>{mode === "strain" ? `${STRAIN_MAX * 100} %+` : `${FIT_STOPS[FIT_STOPS.length - 1][0]} cm+ ease`}</span>
          <span style={{ color: "#555", minWidth: 200 }}>{read || (mode === "strain" ? "stretch over the pattern length" : "red pressed and stretched · yellow touching · green room · blue loose")}</span>
        </>
      )}
    </div>
  );
}
