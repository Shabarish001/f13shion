// The marked zone on one pattern piece (inside the piece's <g>, so in piece cm): the mark being made, the open
// recommendation's zone, the flash of an applied change, and the numbered pins of the recommendations on it.
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { byPiece, openRec, useMark, zonesNow } from "./markState";

export function PatternMark({ pieceId, scale = 1 }: { pieceId: string; scale?: number }) {
  const s = useMark();
  const brief = useStore((st) => st.brief);
  const [, tick] = useState(0);
  // re-render when the flash ends
  useEffect(() => {
    const left = s.flashUntil - performance.now();
    if (left <= 0) return;
    const t = setTimeout(() => tick((x) => x + 1), left + 20);
    return () => clearTimeout(t);
  }, [s.flashUntil]);
  const zones = zonesNow(s).map((z) => ({ kind: z.kind, dabs: z.dabs.filter((d) => d.pieceId === pieceId) })).filter((z) => z.dabs.length);
  const pins = s.recs.filter((r) => r.brief === brief && (r.status === "open" || r.status === "failed" || r.status === "applying") && byPiece(r.dabs)[0]?.pieceId === pieceId);
  if (!zones.length && !pins.length) return null;
  const fs = 2.6 * scale;
  return (
    <g className="mk-pat" data-mark-piece={pieceId}>
      {zones.map((z) => (
        <g key={z.kind} className={`mk-zone mk-zone--${z.kind}`} clipPath={`url(#pe-clip-${pieceId})`}>
          {z.dabs.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.r} />)}
        </g>
      ))}
      {pins.map((r) => {
        const g = byPiece(r.dabs)[0];
        return (
          <g key={r.n} className={`mk-ppin${s.open === r.n ? " is-open" : ""}`} transform={`translate(${g.x} ${g.y})`} role="button" tabIndex={-1}
            aria-label={`Recommendation ${r.n}: ${r.text}`}
            onClick={(e) => { e.stopPropagation(); openRec(s.open === r.n ? null : r.n); }}>
            <rect x={-fs * 0.75} y={-fs * 0.65} width={fs * 1.5} height={fs * 1.3} />
            <text y={fs * 0.35} fontSize={fs} textAnchor="middle">{r.n}</text>
          </g>
        );
      })}
    </g>
  );
}
