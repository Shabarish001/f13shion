// The 3D studio's one toolbar: a floating icon dock over the canvas (custom icons, tooltips, accessible names).
// Primary actions are one click (simulate, strain/fabric, comment); everything secondary opens a small menu
// (camera, scene + runway + clip, swatches, C's extra 3D tools). Replaces the two text toolbars, the always-open
// swatch tray and the solver line. Owned by A (Glass UI).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { useStore } from "../store";
import { useRenderState } from "../render/renderNow";
import { studioStill } from "../three/scenes/studio";
import { usePhysics, setPhysics } from "../three/physics";
import { useView3D } from "../three/viewOptions";
import { SCENES, type ScenePreset } from "../three/scenes/presets";
import { recordClip, useStudio } from "../three/scenes/studio";
import { useViewState, type ViewName } from "../ar/viewState";
import { CommentToggle } from "../agent/Comments3D";
import { SwatchTray } from "./StudioStage";
import { IcCamera, IcCollapse, IcExpand, IcFabric, IcPanel, IcPattern, IcPause, IcPlay, IcRecord, IcRunway, IcScene, IcSliders, IcStrain, IcSwatch, IcTurn, IcCube, IcSpark, IcWire } from "./icons";
import "./dock.css";

/** An icon button with a tooltip that appears below it (and its name for screen readers). */
export function IconBtn({ label, tip, pressed, onClick, children, agent, keys, disabled, expanded }: {
  label: string; tip?: string; pressed?: boolean; onClick(): void; children: ReactNode; agent?: string; keys?: string; disabled?: boolean; expanded?: boolean;
}) {
  return (
    <button type="button" className="gl-ib" aria-label={label} aria-pressed={pressed} aria-expanded={expanded} aria-keyshortcuts={keys}
      data-agent={agent} data-tip={tip ?? label} disabled={disabled} onClick={onClick}>{children}</button>
  );
}

const useOpenMenu = (() => {
  let set: ((m: string | null) => void) | null = null;
  return () => {
    const [open, setOpen] = useState<string | null>(null);
    set = setOpen;
    useEffect(() => {
      if (!open) return;
      const away = (e: PointerEvent) => { if (!(e.target as Element).closest?.(".gl-dock-menu, .gl-ib[aria-expanded]")) set?.(null); };
      const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); set?.(null); } };
      window.addEventListener("pointerdown", away); window.addEventListener("keydown", esc, true);
      return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", esc, true); };
    }, [open]);
    return [open, (m: string) => setOpen((o) => (o === m ? null : m))] as const;
  };
})();

const VIEWS: [ViewName, string][] = [["front", "Front"], ["back", "Back"], ["side", "Side"], ["three-quarter", "3/4"]];
const showView = (id: ViewName) => void import("../ar/viewActions").then((m) => m.showView(id)).catch(() => {});

function CameraMenu() {
  const st = useStudio();
  const active = useViewState((s) => s.active);
  return (
    <div className="gl-dock-menu" role="menu" aria-label="Camera">
      <div className="gl-menu-h">Camera</div>
      <div className="gl-chips-row">
        {VIEWS.map(([id, l]) => <button key={id} type="button" role="menuitemradio" aria-checked={active === id} onClick={() => showView(id)}>{l}</button>)}
      </div>
      <button type="button" role="menuitemcheckbox" aria-checked={st.framing === "full"} className="gl-menu-row"
        onClick={() => useStudio.setState({ framing: st.framing === "full" ? "auto" : "full" })}><span>Full body, head to shoes</span><i /></button>
      <button type="button" role="menuitemcheckbox" aria-checked={st.turntable} className="gl-menu-row"
        onClick={() => useStudio.setState({ turntable: !st.turntable })}><span><IcTurn /> Turntable</span><i /></button>
    </div>
  );
}

function SceneMenu() {
  const st = useStudio();
  const runway = useView3D((v) => v.runway);
  return (
    <div className="gl-dock-menu" role="menu" aria-label="Scene">
      <div className="gl-menu-h">Scene</div>
      {SCENES.map((s) => (
        <button key={s.id} type="button" role="menuitemradio" aria-checked={st.scene === s.id} className="gl-menu-row" title={s.hint}
          onClick={() => useStudio.setState({ scene: s.id as ScenePreset })}><span>{s.label}</span><i /></button>
      ))}
      <div className="gl-menu-sep" />
      <button type="button" role="menuitemcheckbox" aria-checked={runway} className="gl-menu-row" onClick={() => useView3D.setState({ runway: !runway })}>
        <span><IcRunway /> Runway poses</span><i /></button>
      <button type="button" role="menuitem" className="gl-menu-row" disabled={st.recording} onClick={() => void recordClip(8)}>
        <span><IcRecord /> {st.recording ? "Recording…" : "Record 8 s clip"}</span></button>
      {st.recordError && <p className="gl-menu-err" role="alert">{st.recordError}</p>}
    </div>
  );
}

export function StudioDock({ more, setMore, immersive, setImmersive, pattern, setPattern, props, setProps }: {
  more: boolean; setMore(v: boolean): void; immersive: boolean; setImmersive(v: boolean): void;
  pattern: boolean; setPattern(v: boolean): void; props: boolean; setProps(v: boolean): void;
}) {
  const physics = usePhysics();
  const fitMap = useView3D((v) => v.fitMap);
  const wire = useView3D((v) => v.wireframe);
  const real = useRealView((v) => v.on);
  const img = useStore((s) => s.renderImage);
  const rs = useRenderState();
  const [open, toggle] = useOpenMenu();
  const dock = useRef<HTMLDivElement>(null);
  const status = !physics.on ? "Static" : physics.status === "settled" ? "Settled" : physics.status === "failed" ? "No physics" : physics.status === "running" ? "Settling" : "";
  return (
    <>
      <div className="gl-dock gl-dock--l" ref={dock} role="toolbar" aria-label="3D tools">
        <button type="button" className={`gl-ib gl-ib--sim${physics.on ? " is-on" : ""}`} data-agent="simulate" aria-pressed={physics.on}
          aria-label={physics.on ? "Stop the simulation" : "Simulate"} data-tip={`${physics.on ? "Stop the simulation" : "Simulate"}${physics.info ? ` · ${physics.info}` : ""}`}
          onClick={() => setPhysics(!physics.on)}>
          {physics.on ? <IcPause /> : <IcPlay />}
          <span className={`gl-sim-state gl-sim-state--${physics.status}`}>{status}</span>
        </button>
        <span className="gl-dock-sep" />
        <div className="gl-dock-seg" role="group" aria-label="Shading">
          <IconBtn label="Strain" tip="Strain map: tight red, loose blue" agent="shade-strain" pressed={fitMap} onClick={() => useView3D.setState({ fitMap: true })}><IcStrain /></IconBtn>
          <IconBtn label="Fabric" tip="Fabric look" agent="shade-fabric" pressed={!fitMap && !wire} onClick={() => useView3D.setState({ fitMap: false, wireframe: false })}><IcFabric /></IconBtn>
          <IconBtn label="Wireframe" tip="Show the 3D mesh" agent="shade-wire" pressed={wire} onClick={() => useView3D.setState({ wireframe: !wire })}><IcWire /></IconBtn>
        </div>
        <span className="gl-dock-sep" />
        <span className="gl-ib-wrap gl-ib-comment"><CommentToggle /></span>
        <IconBtn label="Camera" tip="Camera: views, full body, turntable" expanded={open === "camera"} onClick={() => toggle("camera")}><IcCamera /></IconBtn>
        <IconBtn label="Scene" tip="Scene, runway and clip" expanded={open === "scene"} onClick={() => toggle("scene")}><IcScene /></IconBtn>
        <IconBtn label="Swatches" tip="Fabric and colour swatches: drag onto the garment" expanded={open === "swatch"} onClick={() => toggle("swatch")}><IcSwatch /></IconBtn>
        <IconBtn label="More 3D tools" tip="Compare size, pose, graphics, view on your phone" pressed={more} onClick={() => setMore(!more)}><IcSliders /></IconBtn>
        {open === "camera" && <CameraMenu />}
        {open === "scene" && <SceneMenu />}
      </div>
      <div className="gl-dock gl-dock--r" role="toolbar" aria-label="View">
        <div className="gl-dock-seg" role="radiogroup" aria-label="3D or photoreal">
          <button type="button" role="radio" className="gl-ib" aria-checked={!real} data-tip="The live 3D" aria-label="3D" onClick={() => useRealView.setState({ on: false })}><IcCube /></button>
          <button type="button" role="radio" className="gl-ib gl-ib--real" aria-checked={real} data-tip="Real: the photoreal image of this design" aria-label="Real"
            onClick={() => useRealView.setState({ on: true })}><IcSpark /><span className={`gl-real-dot${rs.busy ? " is-busy" : img ? " is-ok" : ""}`} /></button>
        </div>
        <span className="gl-dock-sep" />
        {immersive && <>
          <IconBtn label="Pattern" tip="Show or hide the pattern" pressed={pattern} onClick={() => setPattern(!pattern)}><IcPattern /></IconBtn>
          <IconBtn label="Properties" tip="Show or hide the properties" pressed={props} onClick={() => setProps(!props)}><IcPanel /></IconBtn>
          <span className="gl-dock-sep" />
        </>}
        <IconBtn label={immersive ? "Leave the immersive view" : "Immersive"} tip={immersive ? "Leave the immersive view (Esc)" : "Immersive: the 3D fills the window (F)"}
          keys="F" pressed={immersive} onClick={() => setImmersive(!immersive)}>{immersive ? <IcCollapse /> : <IcExpand />}</IconBtn>
      </div>
      {open === "swatch" && <div className="gl-dock-tray gl-dock-menu" role="dialog" aria-label="Swatches"><SwatchTray /></div>}
    </>
  );
}

// ---------- Real: the photoreal image as a second view of the same 3D window (not another panel) ----------
export const useRealView = create<{ on: boolean }>(() => ({ on: false }));

export function RealLayer() {
  const on = useRealView((v) => v.on);
  const img = useStore((s) => s.renderImage);
  const brief = useStore((s) => s.brief);
  const { busy, startedAt, source } = useRenderState();
  const [, tick] = useState(0);
  useEffect(() => { if (!busy) return; const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t); }, [busy]);
  useEffect(() => {
    if (!on) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); useRealView.setState({ on: false }); } };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [on]);
  if (!on) return null;
  const make = () => void useStore.getState().render().catch((e) => useStore.getState().setError(String(e)));
  return (
    <div className="gl-real" role="region" aria-label="Photoreal view">
      {img ? <img src={img} alt="Photoreal image of the garment" className={busy ? "is-stale" : ""} /> : !busy && (
        <div className="gl-real-empty">
          <IcSpark />
          <p>See this design as a photo.</p>
          <button type="button" className="gl-cta" data-agent="render" disabled={!brief} onClick={make}>Make it real</button>
        </div>
      )}
      {busy && <div className="gl-real-busy" role="status"><span className="gl-real-spin" />Making it real… {startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0} s</div>}
      <div className="gl-real-bar">
        <span className="gl-mono">{busy ? "RENDERING" : img ? `AI PHOTO${source ? ` · ${String(source).toUpperCase()}` : ""}` : "NO PHOTO YET"}</span>
        <span className="gl-real-note">An image model repaints the 3D: details may differ from the pattern.</span>
        {img && <button type="button" className="gl-ib" data-tip="Make a new photo" aria-label="Re-render" disabled={busy} onClick={make}><IcSpark /></button>}
        <button type="button" className="gl-ib" data-tip="Studio still: the 3D itself, high resolution (exact)" aria-label="Studio still" onClick={() => void studioStill()}><IcCamera /></button>
      </div>
    </div>
  );
}
