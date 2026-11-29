// The spotlight ring around the control the co-pilot is about to press, and the ghost cursor that glides to it.
// Pointer-events: none everywhere, so it never gets in the user's way.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAgent } from "./state";

export function Spotlight() {
  const spot = useAgent((s) => s.spot);
  const cursor = useAgent((s) => s.cursor);
  const [pressing, setPressing] = useState(false);
  useEffect(() => {
    if (!cursor.press) return;
    setPressing(true);
    const t = setTimeout(() => setPressing(false), 220);
    return () => clearTimeout(t);
  }, [cursor.press]);
  return createPortal(
    <div className="ag-overlay" aria-hidden>
      {spot && (
        <div className="ag-spot" style={{ transform: `translate(${spot.x}px, ${spot.y}px)`, width: spot.w, height: spot.h }}>
          <span className="ag-spot-label">{spot.label}</span>
        </div>
      )}
      <div className={`ag-cursor${cursor.on ? " is-on" : ""}${pressing ? " is-press" : ""}`} style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }}>
        <svg width="22" height="22" viewBox="0 0 24 24"><path d="M3 2l7 19 2.6-7.4L20 11z" fill="currentColor" stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" /></svg>
        <i className="ag-ripple" />
      </div>
    </div>,
    document.body,   // outside .gl: its backdrop filters make a containing block that breaks position: fixed
  );
}
