// The 3D panel's view buttons (Front, Back, Side, 3/4) and "Download image". The camera code loads on demand.
import { useState } from "react";
import { useStore } from "../store";
import { drapeSource } from "../three/sync";
import { useViewState, type ViewName } from "./viewState";

const VIEWS: [ViewName, string][] = [["front", "Front"], ["back", "Back"], ["side", "Side"], ["three-quarter", "3/4"]];

export function ViewControls() {
  const drape = useStore((s) => drapeSource(s.spec, s.pieces, s.measurements));
  const garment = useStore((s) => s.spec.garment ?? "shirt");
  const active = useViewState((s) => s.active);
  const [problem, setProblem] = useState("");
  if (!drape) return null;

  const run = (action: (m: typeof import("./viewActions")) => void | Promise<void>) => {
    setProblem("");
    void import("./viewActions").then(action).catch((e) => {
      console.warn("[ar] view button failed", e);
      setProblem("That did not work. Try again.");
    });
  };

  return (
    // above the "Approximate 3D preview" label when the panel shows it
    <div style={{ ...bar, bottom: drape === "approximate" ? 36 : 8 }}>
      {problem && <span role="alert" style={alert}>{problem}</span>}
      <div role="group" aria-label="Camera view" style={group}>
        {VIEWS.map(([id, label], i) => (
          <button
            key={id}
            type="button"
            aria-pressed={active === id}
            onClick={() => run((m) => m.showView(id))}
            style={{ ...segment, ...(i ? { borderLeft: "1px solid #ddd9d2" } : null), ...(active === id ? pressed : null) }}
          >{label}</button>
        ))}
      </div>
      <button type="button" onClick={() => run((m) => m.downloadImage(`f13shion-${garment}-${active ?? "view"}.png`))} style={download}>Download image</button>
    </div>
  );
}

// only the buttons take the pointer: dragging between them still turns the 3D
const bar: React.CSSProperties = { position: "absolute", left: 8, right: 8, display: "flex", flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center", gap: 6, pointerEvents: "none" };
const group: React.CSSProperties = { display: "flex", border: "1px solid #bdb8b0", borderRadius: 6, overflow: "hidden", background: "#fff", pointerEvents: "auto" };
const segment: React.CSSProperties = { border: 0, borderRadius: 0, padding: "6px 10px", fontSize: 13, background: "#fff", color: "#222", cursor: "pointer", minWidth: 40 };
const pressed: React.CSSProperties = { background: "#1d1d22", color: "#fff" };
const download: React.CSSProperties = { border: "1px solid #bdb8b0", borderRadius: 6, padding: "6px 10px", fontSize: 13, background: "#fff", color: "#222", cursor: "pointer", pointerEvents: "auto" };
const alert: React.CSSProperties = { padding: "3px 8px", borderRadius: 4, background: "#fdecea", color: "#8f1d12", fontSize: 12 };
