// Person C's 3D drape: the shirt sewn on the mannequin, synced with the store. While "Make it real" runs, a
// progress veil; when a realistic render exists it shows on top, full panel, with its source and a close button.
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { Shirt3D } from "../three/Shirt3D";
import { useRenderState, type RenderSource } from "../render/renderNow";
import type { ShirtView } from "../three/scene";
import { setPhysics, usePhysics } from "../three/physics";
import { drapeSource } from "../three/sync";
import { bodyFor, useBody, type BodyChoice } from "../three/body";
import { ArButton } from "../ar/ArButton";
import { ViewControls } from "../ar/ViewControls";

const SOURCE_LABEL: Record<RenderSource, string> = {
  astra: "Astra",
  gemini: "Gemini image model",
  f13: "F13 photo",
  mock: "Placeholder photo: no image service answered",
};

export function ThreeDPanel({ onView, fill }: { onView?: (v: ShirtView | null) => void; fill?: boolean } = {}) {
  const renderImage = useStore((s) => s.renderImage);
  const garment = useStore((s) => s.spec.garment ?? "shirt");
  const drape = useStore((s) => drapeSource(s.spec, s.pieces, s.measurements));
  const drapes = drape !== null;
  const { busy, source, startedAt } = useRenderState();
  const physics = usePhysics();
  const choice = useBody((b) => b.choice);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [busy]);
  return (
    <div style={{ position: "relative", height: fill ? "100%" : "calc(100% - 26px)", minHeight: 320, borderRadius: 6, overflow: "hidden" }}>
      <Shirt3D onView={onView} />
      {!drapes && (
        <div role="status" style={soon}>
          <strong>3D coming soon for {garment}</strong>
          <span>The sketch, spec and factory pack already work for it.</span>
        </div>
      )}
      <button onClick={() => void useStore.getState().render()} disabled={busy || !drapes} style={makeReal}>Make it real</button>
      <ArButton />
      <ViewControls />
      {drape === "approximate" && <span style={approx}>Approximate 3D preview · exact pattern coming soon</span>}
      <select
        aria-label="Body shown in 3D"
        value={choice}
        onChange={(e) => useBody.setState({ choice: e.target.value as BodyChoice })}
        style={bodySelect}
      >
        <option value="auto">Auto ({bodyFor("auto", garment)})</option>
        <option value="woman">Woman</option>
        <option value="man">Man</option>
      </select>
      {drapes && <label style={physicsBox} title={physics.info}>
        <input type="checkbox" checked={physics.on} onChange={(e) => setPhysics(e.target.checked)} /> Physics {physics.on ? (physics.status === "running" ? "· settling…" : physics.status === "failed" ? "· failed, showing the shirt without physics" : physics.status === "settled" && physics.eased ? `· ${physics.eased} seam${physics.eased > 1 ? "s" : ""} eased (lengths differ)` : "") : "off"}
      </label>}
      {busy && (
        <div role="status" aria-live="polite" style={veil}>
          <div style={spinner} />
          <span>Making it real… {startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0} s</span>
        </div>
      )}
      {renderImage && !busy && drapes && (
        <div style={{ position: "absolute", inset: 0, background: "#f3f1ed", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <img src={renderImage} alt="Realistic render of the garment" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
          {source && <span style={badge}>{SOURCE_LABEL[source]}</span>}
          <button
            onClick={() => useStore.setState({ renderImage: null })}
            aria-label="Close the render and show the 3D view"
            style={{ position: "absolute", top: 8, right: 8, padding: "6px 10px" }}
          >Close</button>
        </div>
      )}
      <style>{"@keyframes f13spin { to { transform: rotate(360deg) } }"}</style>
    </div>
  );
}

const makeReal: React.CSSProperties = { position: "absolute", top: 8, left: 8, padding: "6px 12px" };
const approx: React.CSSProperties = { position: "absolute", left: 8, bottom: 8, padding: "3px 8px", borderRadius: 4, background: "rgba(255,255,255,0.8)", color: "#555", fontSize: 12 };
const bodySelect: React.CSSProperties = { position: "absolute", top: 8, right: 8, padding: "4px 6px", fontSize: 13, zIndex: 1 };
const physicsBox: React.CSSProperties = { position: "absolute", top: 12, left: 120, fontSize: 13, color: "#444", background: "rgba(255,255,255,0.7)", padding: "2px 6px", borderRadius: 4 };
const soon: React.CSSProperties = {
  position: "absolute", inset: 0, display: "flex", flexDirection: "column", gap: 6, alignItems: "center", justifyContent: "center",
  background: "#f3f1ed", color: "#555", fontSize: 14, textAlign: "center", padding: 16,
};
const veil: React.CSSProperties = {
  position: "absolute", inset: 0, display: "flex", flexDirection: "column", gap: 10, alignItems: "center", justifyContent: "center",
  background: "rgba(243, 241, 237, 0.72)", color: "#333", fontSize: 14,
};
const spinner: React.CSSProperties = {
  width: 28, height: 28, borderRadius: "50%", border: "3px solid #cfcac2", borderTopColor: "#555", animation: "f13spin 0.9s linear infinite",
};
const badge: React.CSSProperties = {
  position: "absolute", left: 8, bottom: 8, padding: "3px 8px", borderRadius: 4, background: "rgba(255,255,255,0.85)", color: "#444", fontSize: 12,
};
