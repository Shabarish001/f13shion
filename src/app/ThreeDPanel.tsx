// Person C's 3D drape: the shirt sewn on the mannequin, synced with the store. While "Make it real" runs, a
// progress veil; when a realistic render exists it shows on top, full panel, with its source and a close button.
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { Shirt3D } from "../three/Shirt3D";
import { useRenderState, type RenderSource } from "../render/renderNow";
import type { ShirtView } from "../three/scene";
import { setPhysics, usePhysics } from "../three/physics";
import { canDrape } from "../three/sync";

const SOURCE_LABEL: Record<RenderSource, string> = {
  astra: "Astra",
  gemini: "Gemini image model",
  f13: "F13 photo",
  mock: "Placeholder photo: no image service answered",
};

export function ThreeDPanel({ onView, fill }: { onView?: (v: ShirtView | null) => void; fill?: boolean } = {}) {
  const renderImage = useStore((s) => s.renderImage);
  const garment = useStore((s) => s.spec.garment ?? "shirt");
  const drapes = useStore((s) => canDrape(s.spec, s.pieces));
  const { busy, source, startedAt } = useRenderState();
  const physics = usePhysics();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [busy]);
  return (
    <div style={{ position: "relative", height: fill ? "100%" : "calc(100% - 32px)", minHeight: 320, borderRadius: 8, overflow: "hidden" }}>
      <Shirt3D onView={onView} />
      {!drapes && (
        <div role="status" style={soon}>
          <strong style={{ fontWeight: 500, color: "var(--ink)" }}>3D coming soon for {garment}</strong>
          <span>The sketch, spec and factory pack already work for it.</span>
        </div>
      )}
      <button onClick={() => void useStore.getState().render()} disabled={busy || !drapes} style={makeReal}>Make it real</button>
      {drapes && <label style={physicsBox} title={physics.info}>
        <input type="checkbox" checked={physics.on} onChange={(e) => setPhysics(e.target.checked)} /> Physics {physics.on ? (physics.status === "running" ? "· settling…" : physics.status === "failed" ? "· failed, showing the shirt without physics" : "") : "off"}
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

// Styles follow the app tokens in src/app/app.css (quiet chrome, mat-green accent, 8 px controls).
const makeReal: React.CSSProperties = {
  position: "absolute", top: 12, left: 12, height: 32, padding: "0 12px", fontSize: 14, fontWeight: 500, cursor: "pointer",
  border: "1px solid var(--accent)", borderRadius: 8, background: "var(--accent)", color: "var(--on-accent)",
};
const physicsBox: React.CSSProperties = {
  position: "absolute", top: 12, left: 132, height: 32, display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13,
  color: "var(--ink-2)", background: "rgba(255,255,255,0.8)", padding: "0 8px", borderRadius: 8,
};
const soon: React.CSSProperties = {
  position: "absolute", inset: 0, display: "flex", flexDirection: "column", gap: 8, alignItems: "center", justifyContent: "center",
  background: "var(--raised)", color: "var(--ink-2)", fontSize: 14, textAlign: "center", padding: 16,
};
const veil: React.CSSProperties = {
  position: "absolute", inset: 0, display: "flex", flexDirection: "column", gap: 12, alignItems: "center", justifyContent: "center",
  background: "rgba(244, 244, 242, 0.8)", color: "var(--ink)", fontSize: 14,
};
const spinner: React.CSSProperties = {
  width: 28, height: 28, borderRadius: "50%", border: "3px solid var(--line-strong)", borderTopColor: "var(--ink-2)", animation: "f13spin 0.9s linear infinite",
};
const badge: React.CSSProperties = {
  position: "absolute", left: 12, bottom: 12, padding: "4px 8px", borderRadius: 6, background: "rgba(255,255,255,0.85)", color: "var(--ink-2)", fontSize: 12,
};
