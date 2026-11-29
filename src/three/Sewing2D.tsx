// "Show sewing" in the 2D pattern editor: every sewn seam's two sides in the seam's own colour (the same colour
// the 3D draws it in), a numbered badge on each side and connector lines between the matched sides (midpoint to
// midpoint), as CLO3D's sewing lines.
// Drawn inside the editor's SVG, in board coordinates (cm), on top of the pieces and under the handles.
import type React from "react";
import type { Piece, Seam, SeamSide } from "../contract";
import { seamCss, sewnSeams, useSewing } from "./sewingView";
import { sidePoint, walkSide } from "./seams";

type Pt = [number, number];

export function Sewing2D({ seams, byId, offset, shape }: {
  seams: Seam[];
  byId: Map<string, Piece>;
  offset: Map<string, { dx: number; dy: number }>;
  shape: (p: Piece) => Pt[];
}) {
  const show = useSewing((s) => s.show);
  const selectedId = useSewing((s) => s.selectedId);
  const hoveredId = useSewing((s) => s.hoveredId);
  const activeId = hoveredId ?? selectedId;
  if (!show && !activeId) return null;
  return (
    <g className="pe-sewing" style={{ pointerEvents: "none" }}>
      {sewnSeams(seams).map((s, i) => {
        const active = s.id === activeId || s.id === selectedId;
        if (!show && !active) return null;
        const color = seamCss(i);
        const sides = [s.a as SeamSide, s.b!].map((side) => {
          const p = byId.get(side.piece), o = offset.get(side.piece);
          if (!p || !o) return null;
          const outline = shape(p), w = walkSide(outline, side);
          const at = (f: number): Pt => { const [x, y] = sidePoint(outline, w, f); return [x + o.dx, y + o.dy]; };
          const pts: Pt[] = [];
          const m = Math.max(2, Math.ceil(w.total / 1.5));
          for (let k = 0; k <= m; k++) pts.push(at(k / m));
          return { pts, start: at(0), mid: at(0.5), end: at(1) };
        });
        const [A, B] = sides;
        if (!A || !B) return null;
        const self = s.a.piece === s.b!.piece;   // an underarm: one piece sewn to itself
        return (
          <g key={s.id} stroke={color} fill="none" style={{ pointerEvents: "auto", cursor: "pointer" }}
            onPointerEnter={() => useSewing.setState({ hoveredId: s.id })}
            onPointerLeave={() => useSewing.setState((st) => (st.hoveredId === s.id ? { hoveredId: null } : st))}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); useSewing.setState((st) => ({ selectedId: st.selectedId === s.id ? null : s.id })); }}>
            {[A, B].map((x, k) => <polyline key={k} points={x.pts.map((q) => q.join(",")).join(" ")} strokeWidth={active ? 1.05 : 0.55} strokeLinecap="round" />)}
            {!self && <line x1={A.mid[0]} y1={A.mid[1]} x2={B.mid[0]} y2={B.mid[1]} strokeWidth={active ? 0.45 : 0.22} strokeDasharray="1.2 0.8" opacity={active ? 1 : 0.85} />}
            {[A, B].map((x, k) => (
              <g key={`n${k}`} transform={`translate(${x.mid[0]} ${x.mid[1]})`}>
                <circle r={active ? 1.85 : 1.5} fill={color} stroke="white" strokeWidth={active ? 0.35 : 0.2} />
                <text dy={0.5} fontSize={1.5} textAnchor="middle" fill="white" stroke="none" fontWeight={700}>{i + 1}</text>
              </g>
            ))}
          </g>
        );
      })}
    </g>
  );
}

/** The "Sewing" toggle (3D panel): shows the sewing lines in 3D and the numbered connectors in 2D. */
export function SewingToggle({ style, on }: { style?: React.CSSProperties; on?: React.CSSProperties }) {
  const show = useSewing((s) => s.show);
  return (
    <button aria-pressed={show} onClick={() => useSewing.setState({ show: !show })} style={{ ...style, ...(show ? on : {}) }}
      title="Show which edges are sewn together: one colour and number per seam, in 3D and on the pattern">Sewing</button>
  );
}
