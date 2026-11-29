// 3D studio presentation controls (Glass StudioScreen): scene preset, camera (full height, front/back/side/3-4,
// turntable), the runway walk (play, pause, stop, record a clip), the fabric swatch tray (drag onto the garment),
// the avatar's build and measurements, and the fabric's physics sliders. State lives in src/three/scenes.
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { SCENES, type ScenePreset } from "../three/scenes/presets";
import { activeView, recordClip, setWalk, studioStill, useStudio } from "../three/scenes/studio";
import {
  COLOR_SWATCHES, FABRIC_SWATCHES, SWATCH_MIME, TUNE, applySwatch, currentPhysics, presetPhysics, resetPhysics, tunePhysics, useSwatch, type Swatch,
} from "../three/scenes/swatches";
import { bodyFor, useBody, type BodyChoice } from "../three/body";
import { usePhysics } from "../three/physics";
import { weaveOf } from "../three/fabric";
import { useView3D } from "../three/viewOptions";
import "./studioStage.css";

const VIEWS: [string, string][] = [["front", "Front"], ["back", "Back"], ["side", "Side"], ["three-quarter", "3/4"]];

/** Toolbar row over the 3D window. */
export function StageBar() {
  const st = useStudio();
  const walking = st.walk === "playing" || st.walk === "paused" || st.walk === "preparing";
  const view = (id: string) => void import("../ar/viewActions").then((m) => m.showView(id as "front")).catch(() => {});
  return (
    <div className="gl-stage" role="toolbar" aria-label="Scene, camera and runway">
      <label className="gl-label" htmlFor="gl-scene">Scene</label>
      <select id="gl-scene" className="gl-hsel gl-stage-sel" value={st.scene} title={SCENES.find((s) => s.id === st.scene)?.hint}
        onChange={(e) => useStudio.setState({ scene: e.target.value as ScenePreset })}>
        {SCENES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
      </select>
      <div className="gl-seg" role="group" aria-label="Camera">
        <button type="button" className="gl-btn gl-btn--sm" aria-pressed={st.framing === "full"} title="Frame the whole body, head to shoes"
          onClick={() => { useStudio.setState({ framing: st.framing === "full" ? "auto" : "full" }); }}>FULL</button>
        {VIEWS.map(([id, l]) => <button key={id} type="button" className="gl-btn gl-btn--sm" disabled={walking} onClick={() => view(id)}>{l.toUpperCase()}</button>)}
        <button type="button" className="gl-btn gl-btn--sm" aria-pressed={st.turntable} disabled={walking} title="Turn the camera round the model"
          onClick={() => useStudio.setState({ turntable: !st.turntable })}>⟳ TURNTABLE</button>
      </div>
      <div className="gl-seg" role="group" aria-label="Runway walk">
        {st.walk === "playing"
          ? <button type="button" className="gl-btn gl-btn--sm gl-btn--inv" onClick={() => setWalk("pause")}>❚❚ PAUSE</button>
          : <button type="button" className="gl-btn gl-btn--sm gl-btn--inv" disabled={st.walk === "preparing"} title="The model walks; the cloth simulates through the motion"
            onClick={() => { useView3D.setState({ runway: false }); setWalk("play"); }}>
            {st.walk === "preparing" ? `PREPARING ${Math.round(st.walkProgress * 100)}%` : "▶ WALK"}</button>}
        <button type="button" className="gl-btn gl-btn--sm" disabled={st.walk === "off"} onClick={() => { useView3D.setState({ runway: false }); setWalk("stop"); }}>■</button>
        <button type="button" className="gl-btn gl-btn--sm" aria-pressed={st.recording} disabled={st.recording} title="Record 8 s of the walk as a WebM clip"
          onClick={() => void recordClip(8)}>{st.recording ? "● REC…" : "● REC 8 s"}</button>
      </div>
      {st.recordError && <span className="gl-label" role="alert">{st.recordError}</span>}
    </div>
  );
}

function Chip({ sw, onApply }: { sw: Swatch; onApply: (s: Swatch) => void }) {
  const bg = sw.kind === "fabric" ? sw.css : sw.color;
  return (
    <button type="button" className={`gl-swatch gl-swatch--${sw.kind}`} draggable title={`${sw.label}: drag onto the garment or a piece, or click`}
      onDragStart={(e) => { e.dataTransfer.setData(SWATCH_MIME, JSON.stringify(sw)); e.dataTransfer.effectAllowed = "copy"; useSwatch.setState({ dragging: true }); }}
      onDragEnd={() => useSwatch.setState({ dragging: false })}
      onClick={() => onApply(sw)}>
      <span className="gl-swatch-face" style={{ background: bg }} />
      <span className="gl-swatch-name">{sw.label}</span>
    </button>
  );
}

/** Fabric and colour swatches: drag onto the 3D (a piece takes the colour; the garment takes the fabric). */
export function SwatchTray() {
  const fabric = useStore((s) => s.spec.fabric);
  const selected = useStore((s) => s.selectedPieceId);
  const last = useSwatch((s) => s.last);
  const apply = (sw: Swatch) => useSwatch.setState({ last: applySwatch(sw, sw.kind === "color" ? selected : null) });
  return (
    <div className="gl-tray" aria-label="Fabric swatches">
      <div className="gl-tray-row">
        <span className="gl-label">Fabric</span>
        {FABRIC_SWATCHES.map((s) => <span key={s.id} className={weaveOf(fabric) === weaveOf(s.fabric) ? "gl-swatch-on" : ""}><Chip sw={s} onApply={apply} /></span>)}
      </div>
      <div className="gl-tray-row">
        <span className="gl-label">Colour</span>
        {COLOR_SWATCHES.map((s) => <Chip key={s.id} sw={s} onApply={apply} />)}
      </div>
      <span className="gl-label gl-tray-note">{last ? `✓ ${last}` : selected ? `click: colours ${selected} · drag: any piece` : "drag onto a piece, or onto the body for all"}</span>
    </div>
  );
}

/** The avatar's build and measurements, and the fabric's physics sliders (props panel). */
export function AvatarCard() {
  const b = useBody();
  const garment = useStore((s) => s.spec.garment);
  const brief = useStore((s) => s.spec.brief ?? s.brief);
  const fabric = useStore((s) => s.spec.fabric);
  const status = usePhysics((p) => p.status);
  useSwatch((s) => s.tune);
  const [measure, setMeasure] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    const t = setInterval(() => setMeasure(activeView()?.personMeasure ?? null), 800);
    return () => clearInterval(t);
  }, []);
  const p = currentPhysics(), p0 = presetPhysics();
  const auto = bodyFor("auto", garment, brief);
  const rows: [string, string][] = measure ? [
    ["CHEST", measure.chest], ["WAIST", measure.waist], ["HIP", measure.hip], ["NECK", measure.neck],
  ].filter(([, v]) => typeof v === "number").map(([k, v]) => [k as string, `${Math.round(v as number)} cm`]) : [];
  const num = (v: number | null, d: number) => v ?? d;
  return (
    <div className="gl-avatar">
      <label className="gl-label" htmlFor="gl-body">AVATAR</label>
      <select id="gl-body" className="gl-hsel" value={b.choice} onChange={(e) => useBody.setState({ choice: e.target.value as BodyChoice })}>
        <option value="auto">Auto ({auto}{brief && /wom|men|ladies|female|male/i.test(brief) ? ", from the brief" : ""})</option><option value="man">Man</option><option value="woman">Woman</option>
      </select>
      <div className="gl-sliders">
        <label>HEIGHT <input type="range" min={155} max={195} step={1} value={num(b.height, Math.round(measure?.height ?? 175))}
          onChange={(e) => useBody.setState({ height: Number(e.target.value) })} /> <span>{Math.round(num(b.height, measure?.height ?? 175))}</span></label>
        <label>INSEAM <input type="range" min={70} max={96} step={1} value={num(b.inseam, Math.round(measure?.inseam ?? 84))}
          onChange={(e) => useBody.setState({ inseam: Number(e.target.value) })} /> <span>{Math.round(num(b.inseam, measure?.inseam ?? 84))}</span></label>
        {(b.height || b.inseam) && <button type="button" className="gl-btn gl-btn--sm" onClick={() => useBody.setState({ height: null, inseam: null })}>MODEL'S OWN</button>}
      </div>
      {rows.length > 0 && <dl className="gl-dl">{rows.map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={k + "v"}>{v}</dd>])}</dl>}
      <span className="gl-label">PHYSICS · {weaveOf(fabric)} {status === "running" ? "· settling…" : ""}</span>
      <div className="gl-sliders">
        {TUNE.map((t) => (
          <label key={t.key}>{t.label.toUpperCase()}
            <input type="range" min={t.min} max={t.max} step={t.step} defaultValue={p[t.key]} key={`${weaveOf(fabric)}-${p[t.key]}`}
              onPointerUp={(e) => tunePhysics(activeView(), t.key, Number((e.target as HTMLInputElement).value))}
              onKeyUp={(e) => tunePhysics(activeView(), t.key, Number((e.target as HTMLInputElement).value))} />
            <span>{p[t.key].toFixed(2)}{p[t.key] !== p0[t.key] ? "*" : ""}</span>
          </label>
        ))}
        <button type="button" className="gl-btn gl-btn--sm" onClick={() => resetPhysics(activeView())}>PRESET</button>
      </div>
    </div>
  );
}

/** The one AI photo button (with its honest note) and a clean studio still from the 3D itself. */
export function PhotoButtons({ busy, disabled }: { busy: boolean; disabled: boolean }) {
  return (
    <div className="gl-photo">
      <button type="button" className="gl-cta" disabled={disabled || busy} onClick={() => void useStore.getState().render().catch((e) => useStore.getState().setError(String(e)))}>
        {busy ? "Making the AI photo…" : "AI photo"}</button>
      <span className="gl-label gl-photo-note">An image model repaints the 3D: details may differ from the pattern.</span>
      <button type="button" className="gl-btn gl-btn--sm" onClick={() => void studioStill()} title="High-resolution render of the 3D scene as it is (exact pattern)">STUDIO STILL (EXACT)</button>
    </div>
  );
}
