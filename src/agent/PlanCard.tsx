// The plan card: under (above, when docked at the bottom) the orb bar. The steps of what the co-pilot is doing, live:
// pending · running (with a timer for long jobs) · done with what changed · failed with why · skipped after a stop.
// ✕ stops after the current step; "Undo all" reverts the plan. Answer buttons for a say with options.
import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAgent, type Plan, type Step } from "./state";
import { cancel, installAgent, undoAll } from "./runner";
import { isOpenOn, useFloat } from "./floatState";
import { screen } from "./ui";
import "./agent.css";

const ICON: Record<Step["status"], string> = { pending: "○", running: "◐", done: "✓", failed: "✕", skipped: "–" };

function StepRow({ s }: { s: Step }) {
  const long = s.status === "running" && s.elapsed != null;
  return (
    <li className={`ag-step ag-step--${s.status}`} data-status={s.status}>
      <span className="ag-step-i" aria-hidden>{ICON[s.status]}</span>
      <span className="ag-step-t">
        <span className="ag-step-l">{s.label}</span>
        {s.note && <span className="ag-step-n">{s.note}</span>}
        {long && <span className="ag-bar" role="progressbar" aria-label={`${s.label}: ${s.elapsed} s`}><i style={{ animationDuration: "1.6s" }} /></span>}
      </span>
      {long && <span className="ag-step-ms">{s.elapsed} s</span>}
      {s.status === "done" && s.ms != null && s.ms > 400 && <span className="ag-step-ms">{(s.ms / 1000).toFixed(1)} s</span>}
    </li>
  );
}

export function PlanView({ p, latest, onAnswer }: { p: Plan; latest: boolean; onAnswer(t: string): void }) {
  const busy = useAgent((s) => s.busy);
  const queue = useAgent((s) => s.queue);
  const running = p.status === "running";
  const head = p.status === "running" ? (!p.steps.length && !p.answer ? "Planning" : busy && latest ? "Working" : "In the background")
    : p.status === "done" ? "Done" : p.status === "stopped" ? "Stopped" : "Didn't work";
  if (!latest) {
    const s = p.steps.find((x) => x.status === "running");
    return <div className="ag-mini">{s ? <>◐ {s.label} · {s.elapsed ?? 0} s</> : head}</div>;
  }
  return (
    <>
      <div className="ag-head">
        <span className={`ag-dot ag-dot--${p.status}`} aria-hidden />
        <span className="ag-kicker">{head}</span>
        <span className="ag-title" title={p.title}>{p.title}</span>
        {busy && latest
          ? <button type="button" className="ag-x" onClick={() => cancel("button")} aria-label="Stop after this step" title="Stop after this step (Esc)">✕</button>
          : <button type="button" className="ag-x" onClick={() => useAgent.setState((s) => ({ plans: s.plans.filter((x) => x.id !== p.id) }))} aria-label="Close">×</button>}
      </div>
      {p.sentence && p.steps.length > 0 && !p.answer && <p className="ag-say">“{p.sentence}”</p>}
      {p.answer && <p className="ag-say ag-say--answer">{p.answer.message}</p>}
      {p.answer?.options?.length ? (
        <div className="ag-opts">{p.answer.options.map((o) => <button key={o} type="button" className="ag-opt" onClick={() => onAnswer(o)}>{o}</button>)}</div>
      ) : null}
      {!p.answer && p.steps.length > 0 && <ol className="ag-steps">{p.steps.map((s) => <StepRow key={s.i} s={s} />)}</ol>}
      {!p.answer && !p.steps.length && running && <span className="ag-bar" role="progressbar" aria-label="Working out the plan"><i /></span>}
      {queue.length > 0 && <div className="ag-queue">Next: {queue.map((q) => `“${q}”`).join(", ")}</div>}
      {!busy && !p.answer && !p.undone && p.steps.some((s) => s.status === "done") && !running && (
        <div className="ag-foot"><button type="button" className="ag-undo" onClick={() => undoAll()}>Undo all</button></div>
      )}
      {p.undone && <div className="ag-foot ag-foot--note">Undone.</div>}
    </>
  );
}

/** Mounted once by Glass. `onAnswer` sends an answer button's text as a new command. */
export function PlanCard({ onAnswer }: { onAnswer(text: string): void }) {
  useEffect(() => installAgent(), []);
  const plans = useAgent((s) => s.plans);
  const [pos, setPos] = useState<{ left: number; bottom?: number; top?: number; width: number } | null>(null);
  const latest = plans.at(-1);
  const floating = useFloat((s) => isOpenOn(s, screen()));
  // Fade a finished card after a while, unless it failed or has something to answer.
  useEffect(() => {
    if (!latest || latest.status === "running" || latest.status === "failed" || latest.answer?.options?.length) return;
    const t = setTimeout(() => useAgent.setState((s) => ({ plans: s.plans.filter((x) => x.id !== latest.id || x.status === "running") })), latest.answer ? 12_000 : 9_000);
    return () => clearTimeout(t);
  }, [latest?.id, latest?.status]);
  // Sit next to the orb bar that is on screen.
  useLayoutEffect(() => {
    if (!latest || floating) return;
    const place = () => {
      const orb = [...document.querySelectorAll(".gl-orbbar")].find((e) => e.getBoundingClientRect().width > 0);
      const next = (() => {
        if (!orb) return { left: 16, bottom: 16, width: 360 };
        const r = orb.getBoundingClientRect();
        const width = Math.max(300, Math.min(420, r.width));
        const left = Math.min(Math.max(8, r.left), innerWidth - width - 8);
        return r.top > innerHeight / 2
          ? { left, bottom: innerHeight - r.top + 8, width }
          : { left, top: r.bottom + 8, width };
      })();
      setPos((prev) =>
        prev && prev.left === next.left && prev.width === next.width && prev.top === next.top && prev.bottom === next.bottom
          ? prev
          : next,
      );
    };
    place();
    const ro = new ResizeObserver(place);
    for (const el of document.querySelectorAll(".gl-orbbar")) ro.observe(el);
    ro.observe(document.body);
    addEventListener("resize", place);
    return () => { ro.disconnect(); removeEventListener("resize", place); };
  }, [latest?.id, floating, plans.length]);
  if (!latest || !pos || floating) return null;   // the floating chat shows the plan
  const older = plans.slice(0, -1).filter((p) => p.background > 0);
  return createPortal(
    <section className="ag-card" aria-label="What the assistant is doing" aria-live="polite" data-plan={latest.id} data-status={latest.status}
      style={{ left: pos.left, width: pos.width, ...(pos.bottom != null ? { bottom: pos.bottom } : { top: pos.top }) }}>
      {older.map((p) => <PlanView key={p.id} p={p} latest={false} onAnswer={onAnswer} />)}
      <PlanView p={latest} latest onAnswer={onAnswer} />
    </section>,
    document.body,   // outside .gl, whose backdrop filters break position: fixed (see Spotlight)
  );
}
