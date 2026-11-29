// Person C's 3D drape: the shirt sewn on the mannequin, synced with the store. While "Make it real" runs, a
// progress veil; when a realistic render exists it shows on top, full panel, with its source and a close button.
// In the Glass app (chrome "glass*") the 3D always stays visible: the photo lives in render/RealView's corner
// card, which updates live without covering the cloth.
import { useCallback, useEffect, useState } from "react";
import { useStore } from "../store";
import { Shirt3D } from "../three/Shirt3D";
import { useRenderState, type RenderSource } from "../render/renderNow";
import type { ShirtView } from "../three/scene";
import { setPhysics, usePhysics } from "../three/physics";
import { drapeSource } from "../three/sync";
import { bodyFor, useBody, type BodyChoice } from "../three/body";
import { ArButton } from "../ar/ArButton";
import { ViewControls } from "../ar/ViewControls";
import { useView3D } from "../three/viewOptions";
import { POSES, type PoseName } from "../three/scene";
import { SewingToggle } from "../three/Sewing2D";
import { CHEST_PULL, chestPull } from "../three/fitmap";
import { addEase, easeFor } from "../mark/ease";   // ease on the garment, not the body (src/mark/ease.ts)
import { FitLegend } from "../three/FitLegend";
import type { Size } from "../contract";

const SOURCE_LABEL: Record<RenderSource, string> = {
  astra: "Astra",
  gemini: "Gemini image model",
  f13: "F13 photo",
  mock: "Placeholder photo: no image service answered",
};

export function ThreeDPanel({ onView, fill, chrome = "full" }: { onView?: (v: ShirtView | null) => void; fill?: boolean; chrome?: "full" | "glass" | "glass-more" } = {}) {
  const glass = chrome !== "full";
  const showMore = chrome === "full" || chrome === "glass-more";
  const renderImage = useStore((s) => s.renderImage);
  const garment = useStore((s) => s.spec.garment ?? "shirt");
  const brief = useStore((s) => s.spec.brief ?? s.brief);
  const drape = useStore((s) => drapeSource(s.spec, s.pieces, s.measurements));
  const drapes = drape !== null;
  const { busy, source, startedAt, failed } = useRenderState();
  // Esc closes the photo (back to the 3D)
  useEffect(() => {
    if (!renderImage) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") useStore.setState({ renderImage: null }); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [renderImage]);
  const physics = usePhysics();
  const opts = useView3D();
  // the view, for the ease suggestion (the panel's own onView is passed on)
  const [view, setView] = useState<ShirtView | null>(null);
  const viewRef = useCallback((v: ShirtView | null) => { setView(v); onView?.(v); }, [onView]);
  // ease suggestion (fit map on): measured once the cloth settles (or right away without physics)
  const [pull, setPull] = useState<number | null>(null);
  const version = useStore((s) => s.version);
  useEffect(() => {
    if (!view || !opts.fitMap || (physics.on && physics.status === "running")) { setPull(null); return; }
    setPull(chestPull(view.objects.values(), view.avatar));
  }, [view, opts.fitMap, physics.on, physics.status, version]);
  const buttons = useStore((s) => (s.spec.features?.closure ?? (["shirt", "blouse", "jacket", "coat"].includes(s.spec.garment) ? "buttons" : "")) === "buttons");
  const choice = useBody((b) => b.choice);
  const size = useStore((s) => s.measurements.size);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [busy]);
  return (
    <div style={{ position: "relative", height: fill ? "100%" : "calc(100% - 32px)", minHeight: 320, borderRadius: 8, overflow: "hidden" }}>
      <Shirt3D onView={viewRef} />
      {!drapes && (
        <div role="status" style={soon}>
          <strong style={{ fontWeight: 500, color: "var(--ink)" }}>3D coming soon for {garment}</strong>
          <span>The sketch, spec and factory pack already work for it.</span>
        </div>
      )}
      {!glass && <button onClick={() => void useStore.getState().render()} disabled={busy || !drapes} style={makeReal}>Make it real</button>}
      {showMore && <ArButton />}
      {!glass && <ViewControls />}
      {drape === "approximate" && <span style={approx}>Approximate 3D preview · exact pattern coming soon</span>}
      {!glass && (
        <select
          aria-label="Body shown in 3D"
          value={choice}
          onChange={(e) => useBody.setState({ choice: e.target.value as BodyChoice })}
          style={bodySelect}
        >
          <option value="auto">Auto ({bodyFor("auto", garment, brief)})</option>
          <option value="woman">Woman</option>
          <option value="man">Man</option>
        </select>
      )}
      {drapes && showMore && (
        <div style={glass ? glassTools : tools}>
          {!glass && (
            <button aria-pressed={opts.fitMap} onClick={() => useView3D.setState({ fitMap: !opts.fitMap })}
              style={{ ...toolBtn, ...(opts.fitMap ? toolOn : {}) }} title="Colour the cloth by how tight or loose it sits">Fit map</button>
          )}
          <SewingToggle style={toolBtn} on={toolOn} />
          <select aria-label="Compare with another size" value={opts.compare ?? ""} style={toolBtn}
            onChange={(e) => useView3D.setState({ compare: (e.target.value || null) as Size | null })}>
            <option value="">Compare size…</option>
            {(["XS", "S", "M", "L", "XL"] as Size[]).filter((z) => z !== size).map((z) => <option key={z} value={z}>{z} over {size}</option>)}
          </select>
          <select aria-label="Pose" value={opts.pose} style={toolBtn}
            onChange={(e) => useView3D.setState({ pose: e.target.value as PoseName, runway: false })}>
            {(Object.keys(POSES) as PoseName[]).map((p) => <option key={p} value={p}>Pose: {POSES[p].label}</option>)}
          </select>
          {!glass && (
            <button aria-pressed={opts.runway} onClick={() => useView3D.setState({ runway: !opts.runway })}
              style={{ ...toolBtn, ...(opts.runway ? toolOn : {}) }} title="Change pose every few seconds while the view turns">Runway</button>
          )}
          <select aria-label="How graphics are applied" value={opts.graphics} style={toolBtn}
            onChange={(e) => useView3D.setState({ graphics: e.target.value as "print" | "embroidery" })}>
            <option value="print">Graphics: print</option>
            <option value="embroidery">Graphics: embroidery</option>
          </select>
        </div>
      )}
      {drapes && opts.fitMap && (
        <FitLegend view={view} style={legend} btn={toolBtn} on={toolOn} />
      )}
      {drapes && opts.fitMap && pull !== null && pull > CHEST_PULL && (
        <div role="status" style={easeNote}>
          <span>Chest pulls{buttons ? " at the buttons" : ""} (+{Math.round(pull * 100)}%). Add {easeFor(pull)} cm ease?</span>
          <button style={toolBtn} data-agent="add-ease" onClick={() => addEase(easeFor(pull))}>Add {easeFor(pull)} cm</button>
        </div>
      )}
      {drapes && opts.compare && opts.compare !== size && (
        <span style={ghostNote}><span style={{ display: "inline-block", width: 10, height: 10, background: "#ff6a1a", opacity: 0.6, marginRight: 6, borderRadius: 2 }} />{opts.compare} over {size}</span>
      )}
      {drapes && !glass && <label style={physicsBox} title={physics.info}>
        <input type="checkbox" checked={physics.on} onChange={(e) => setPhysics(e.target.checked)} /> Physics {physics.on ? (physics.status === "running" ? (physics.info.startsWith("arranging") ? "· arranging and sewing…" : "· settling…") : physics.status === "failed" ? `· failed, showing the ${garment} without physics` : physics.status === "settled" && physics.info.startsWith("time-capped") ? "· time-capped (still moving a little)" : physics.status === "settled" && physics.eased ? `· ${physics.eased} seam${physics.eased > 1 ? "s" : ""} eased (lengths differ)` : "") : "off"}
      </label>}
      {failed && !busy && !renderImage && drapes && !glass && (
        <div role="alert" style={failNote}>
          <span>Couldn't make the photo.</span>
          <button style={toolBtn} onClick={() => void useStore.getState().render()}>Try again</button>
          <button style={toolBtn} aria-label="Dismiss" onClick={() => useRenderState.setState({ failed: false })}>×</button>
        </div>
      )}
      {busy && !glass && (
        <div role="status" aria-live="polite" style={veil}>
          <div style={spinner} />
          <span>Making it real… {startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0} s</span>
        </div>
      )}
      {renderImage && !busy && drapes && !glass && (
        <div style={{ position: "absolute", inset: 0, background: "#f3f1ed", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <img src={renderImage} alt="Realistic render of the garment" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
          {source && <span style={badge}>{SOURCE_LABEL[source]}</span>}
          <button
            onClick={() => useStore.setState({ renderImage: null })}
            aria-label="Close the photo and go back to the 3D view (Esc)"
            title="Back to 3D (Esc)"
            style={backTo3d}
          >← Back to 3D</button>
        </div>
      )}
      <style>{"@keyframes f13spin { to { transform: rotate(360deg) } }"}</style>
    </div>
  );
}

// Styles follow the app tokens in src/app/app.css (quiet chrome, mat-green accent, 8 px controls, the dashed
// sewing line under a pressed control).
const tools: React.CSSProperties = { position: "absolute", left: 12, top: 52, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, zIndex: 1 };
const glassTools: React.CSSProperties = { position: "absolute", left: 10, top: 10, right: 200, display: "flex", flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 0, zIndex: 1 };
const toolBtn: React.CSSProperties = { height: 28, padding: "0 8px", fontSize: 12, borderRadius: 8, border: "1px solid var(--line-strong)", background: "rgba(255,255,255,0.9)", color: "var(--ink)", cursor: "pointer" };
const toolOn: React.CSSProperties = { background: "var(--raised) var(--stitch)", color: "var(--ink)" };
const legend: React.CSSProperties = { position: "absolute", left: "50%", transform: "translateX(-50%)", bottom: 76, display: "flex", gap: 8, alignItems: "center", fontSize: 12, color: "var(--ink)", background: "rgba(255,255,255,0.85)", padding: "4px 12px", borderRadius: 8 };
const backTo3d: React.CSSProperties = { position: "absolute", top: 10, right: 10, padding: "8px 14px", fontSize: 14, fontWeight: 600, borderRadius: 6, border: "1px solid #222", background: "#fff", color: "#111", cursor: "pointer", zIndex: 3 };
const failNote: React.CSSProperties = { position: "absolute", left: "50%", top: 56, transform: "translateX(-50%)", display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "#7a1d12", background: "rgba(255,255,255,0.95)", padding: "6px 10px", borderRadius: 6, boxShadow: "0 1px 4px rgba(0,0,0,0.15)", zIndex: 3 };
const easeNote: React.CSSProperties = { position: "absolute", left: "50%", transform: "translateX(-50%)", bottom: 112, display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "#222", background: "rgba(255,255,255,0.92)", padding: "6px 10px", borderRadius: 6, boxShadow: "0 1px 4px rgba(0,0,0,0.12)", zIndex: 2 };
const ghostNote: React.CSSProperties = { position: "absolute", left: "50%", transform: "translateX(-50%)", top: 12, fontSize: 12, color: "var(--ink)", background: "rgba(255,255,255,0.85)", padding: "4px 8px", borderRadius: 6 };
const makeReal: React.CSSProperties = {
  position: "absolute", top: 12, left: 12, height: 32, padding: "0 12px", fontSize: 14, fontWeight: 500, cursor: "pointer",
  border: "1px solid var(--accent)", borderRadius: 8, background: "var(--accent)", color: "var(--on-accent)",
};
const approx: React.CSSProperties = { position: "absolute", left: 12, bottom: 12, padding: "4px 8px", borderRadius: 6, background: "rgba(255,255,255,0.8)", color: "var(--ink-2)", fontSize: 12 };
const bodySelect: React.CSSProperties = { position: "absolute", top: 12, right: 12, height: 32, padding: "0 8px", fontSize: 13, zIndex: 1, border: "1px solid var(--line-strong)", borderRadius: 8, background: "var(--surface)" };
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
