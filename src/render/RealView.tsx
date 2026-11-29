// The photoreal image, on every screen: one slider from the exact 3D (what the pattern makes) to the photoreal
// image (what it will look like), a line that says whether it is up to date, and the Live switch.
//   <RealCompare />  the slider with its status bar (pattern screen's Look panel, the full view)
//   used in the pattern screen's Look section and inside the studio's Real view (glass/StudioDock.tsx RealLayer)
//   <LiveSwitch />   Live on/off (re-render on every change)
// The 3D capture and the photo are both 3:4 from the same camera, so the wipe lines up.
import { useEffect, useState, type ReactNode } from "react";
import { useRenderState, type RenderSource } from "./renderNow";
import { canRender, renderReal, setLiveAuto, useLiveReal } from "./live";
import { useStore } from "../store";

const SOURCE: Record<RenderSource, string> = { astra: "ASTRA", gemini: "GEMINI", f13: "F13", mock: "PLACEHOLDER" };

function useNow(on: boolean) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [on]);
  return Date.now();
}

/** One line: what the photo shows and what happens next. */
export function useRealStatus(): { text: string; tone: "ok" | "busy" | "stale" | "idle" | "fail" } {
  const live = useLiveReal();
  const { busy, startedAt, failed } = useRenderState();
  const brief = useStore((s) => !!s.brief);
  useStore((s) => s.pieces);   // re-read canRender when the pattern arrives
  const now = useNow(busy || live.dueAt !== null);
  if (!brief) return { text: "Start a design to see it real", tone: "idle" };
  if (busy) return { text: `Making it real… ${startedAt ? Math.round((now - startedAt) / 1000) : 0} s`, tone: "busy" };
  if (live.dueAt) return { text: `Changed · updating in ${Math.max(0, Math.ceil((live.dueAt - now) / 1000))} s`, tone: "stale" };
  if (!canRender()) return { text: "Real view comes once the pattern is built", tone: "idle" };
  if (failed && !live.fresh) return { text: "Couldn't make the photo", tone: "fail" };
  if (!live.photo) return { text: live.auto ? "Waiting for the first change…" : "Live is off · press Render", tone: "idle" };
  if (!live.fresh) return { text: live.auto ? "Changed · will update" : "Older version · press Render", tone: "stale" };
  return { text: `Up to date${live.source ? ` · ${SOURCE[live.source]}` : ""}`, tone: "ok" };
}

export function LiveSwitch({ compact = false }: { compact?: boolean }) {
  const auto = useLiveReal((l) => l.auto);
  return (
    <button type="button" className="rv-switch" role="switch" aria-checked={auto} data-agent="live-real"
      title={auto ? "Live: the photoreal image updates a few seconds after every change. Click to turn off." : "Live is off: the photoreal image updates only when you press Render. Click to turn on."}
      onClick={() => setLiveAuto(!auto)}>
      <i aria-hidden /> {compact ? "LIVE" : auto ? "LIVE ON" : "LIVE OFF"}
    </button>
  );
}

export function RenderButton() {
  const { busy } = useRenderState();
  const fresh = useLiveReal((l) => l.fresh);
  const can = canRender();
  useStore((s) => s.pieces);
  return (
    <button type="button" className="rv-btn" data-agent="render" data-busy={busy || undefined} disabled={!can || busy}
      onClick={() => void renderReal().catch((e) => useStore.getState().setError(String(e)))}
      title="Make the photoreal image now from the 3D drape">{busy ? "RENDERING…" : fresh ? "RE-RENDER" : "RENDER"}</button>
  );
}

/** The slider: 0 = the exact 3D, 100 = the photoreal image. */
export function RealCompare({ height, big = false, actions }: { height?: number | string; big?: boolean; actions?: ReactNode }) {
  const { photo, shot, fresh } = useLiveReal();
  const { busy } = useRenderState();
  const status = useRealStatus();
  const [t, setT] = useState(100);
  const [mode, setMode] = useState<"wipe" | "fade">("wipe");
  const f = t / 100;
  return (
    <figure className={`rv${big ? " rv--big" : ""}`} data-busy={busy || undefined} style={{ height }}>
      <div className="rv-stage" data-testid="real-stage">
        {photo ? (
          <>
            {shot && <img className="rv-img" src={shot} alt="Exact 3D drape" />}
            <img className="rv-img rv-photo" src={photo} alt="Photoreal render of the garment"
              style={mode === "wipe" ? { clipPath: `inset(0 ${(1 - (shot ? f : 1)) * 100}% 0 0)` } : { opacity: shot ? f : 1 }} />
            {shot && mode === "wipe" && f > 0 && f < 1 && <span className="rv-line" style={{ left: `${f * 100}%` }} aria-hidden />}
            {!fresh && <span className="rv-stale">{busy ? "UPDATING" : "OLDER VERSION"}</span>}
          </>
        ) : <div className="rv-empty">{status.text}</div>}
        {busy && <span className="rv-scan" aria-hidden />}
      </div>
      <figcaption className="rv-bar">
        <div className="rv-row">
          <span className="rv-end" aria-hidden>3D</span>
          <input type="range" min={0} max={100} value={t} onChange={(e) => setT(Number(e.target.value))} disabled={!photo || !shot}
            aria-label="Exact 3D to photoreal" aria-valuetext={`${t}% real`} data-testid="real-slider" />
          <span className="rv-end" aria-hidden>REAL</span>
          <div className="rv-seg" role="group" aria-label="Transition">
            {(["wipe", "fade"] as const).map((m) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{m.toUpperCase()}</button>)}
          </div>
        </div>
        <div className="rv-row">
          <span className={`rv-status rv-status--${status.tone}`} role="status" aria-live="polite"><i aria-hidden />{status.text}</span>
          <span className="rv-actions"><LiveSwitch /><RenderButton />{actions}</span>
        </div>
      </figcaption>
    </figure>
  );
}

const CSS = `
.rv { margin: 0; display: flex; flex-direction: column; border: 1px solid var(--ln, #ddd); background: var(--pn, #fff); min-height: 0; }
.rv-stage { position: relative; flex: 1 1 auto; min-height: 220px; aspect-ratio: 3 / 4; max-height: 100%; overflow: hidden;
  background: linear-gradient(180deg, #f4f6f8 0%, #cfd4dc 100%); }
.rv:not(.rv--big) .rv-stage { aspect-ratio: auto; height: 300px; flex: none; }
.rv--big { flex: 1 1 auto; }
.rv--big .rv-stage { aspect-ratio: auto; height: auto; flex: 1 1 auto; min-height: 320px; }
.gl-real > .rv { width: min(100% - 24px, 620px); height: calc(100% - 76px); margin-top: 52px; }   /* below the floating dock */
.is-immersive .gl-real > .rv { height: calc(100% - 128px); margin-bottom: 62px; }

.rv-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; }
.rv-photo { transition: opacity .15s linear; }
.rv-line { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--ac, #ff6a1a); pointer-events: none; }
.rv-stale { position: absolute; left: 8px; top: 8px; font: 10px/1 var(--mono, ui-monospace, monospace); letter-spacing: .1em; padding: 4px 6px;
  background: rgba(20,20,20,.75); color: #fff; }
.rv-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 16px; text-align: center; color: var(--mu, #777); font-size: 13px; }
.rv-scan { position: absolute; left: 0; right: 0; height: 30%; top: -30%; pointer-events: none;
  background: linear-gradient(180deg, transparent, rgba(255,255,255,.55), transparent); animation: rv-scan 1.6s linear infinite; }
@keyframes rv-scan { to { top: 100%; } }
@media (prefers-reduced-motion: reduce) { .rv-scan { animation: none; top: 0; height: 100%; background: rgba(255,255,255,.18); } }
.rv-bar { display: flex; flex-direction: column; gap: 6px; padding: 8px; border-top: 1px solid var(--ln, #ddd);
  font-family: var(--mono, ui-monospace, monospace); font-size: 10px; letter-spacing: .08em; }
.rv-row { display: flex; align-items: center; gap: 8px; justify-content: space-between; flex-wrap: wrap; }
.rv-row input[type=range] { flex: 1 1 80px; min-width: 60px; accent-color: var(--ac, #ff6a1a); }
.rv-end { color: var(--mu, #777); }
.rv-seg { display: flex; border: 1px solid var(--ln, #ddd); }
.rv-seg button, .rv-btn, .rv-switch, .rv-x { font: inherit; letter-spacing: inherit; border: 0; background: transparent; color: inherit; padding: 3px 7px; cursor: pointer; }
.rv-seg button[aria-pressed=true] { background: var(--inv, #111); color: var(--invfg, #fff); }
.rv-btn { border: 1px solid var(--ln, #ddd); }
.rv-btn:hover:not(:disabled) { background: var(--inv, #111); color: var(--invfg, #fff); }
.rv-btn:disabled { opacity: .5; cursor: default; }
.rv-actions { display: flex; gap: 6px; align-items: center; }
.rv-switch { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--ln, #ddd); white-space: nowrap; flex: none; }
.rv-switch i { width: 22px; height: 12px; border-radius: 6px; background: #c9c9c9; position: relative; transition: background .2s; }
.rv-switch i::after { content: ""; position: absolute; top: 2px; left: 2px; width: 8px; height: 8px; border-radius: 50%; background: #fff; transition: transform .2s; }
.rv-switch[aria-checked=true] i { background: var(--ac, #ff6a1a); }
.rv-switch[aria-checked=true] i::after { transform: translateX(10px); }
.rv-status { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.rv-status i { width: 7px; height: 7px; border-radius: 50%; background: #aaa; flex: none; }
.rv-status--ok i { background: #2f9e5b; }
.rv-status--busy i { background: var(--ac, #ff6a1a); animation: rv-pulse 1s ease-in-out infinite; }
.rv-status--stale i { background: #d9a200; }
.rv-status--fail { color: var(--danger, #b3261e); } .rv-status--fail i { background: var(--danger, #b3261e); }
@keyframes rv-pulse { 50% { opacity: .3; } }
.rv button:focus-visible, .rv input:focus-visible, .gl-photo-live { display: flex; align-items: center; gap: 8px; }
`;

if (typeof document !== "undefined" && !document.getElementById("rv-css")) {
  const el = document.createElement("style");
  el.id = "rv-css";
  el.textContent = CSS;
  document.head.appendChild(el);
}
