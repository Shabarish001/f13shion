// One request per section of the pack, and the box that shows an F13 drawing while it arrives.
import { useCallback, useEffect, useState } from "react";
import { svgUrl } from "./pieceSvg";

export interface Task<T> { state: "loading" | "done" | "error"; data?: T; error?: string; ms?: number; cached?: boolean; t0: number }

export interface SvgOut { svg: string; missing?: boolean }     // missing: demo mode and never drawn
export interface TextOut { strings: string[]; steps: string[]; complete: boolean; model: string }

export async function postJson<T>(url: string, body: unknown): Promise<T & { ms?: number; cached?: boolean }> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Can't reach the server. Is `npm run dev` running?");
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Request failed (${res.status}).`);
  return j;
}

export function useTask<T>(run: (() => Promise<T & { ms?: number; cached?: boolean }>) | null, deps: unknown[]) {
  const [task, setTask] = useState<Task<T> | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!run) { setTask(null); return; }
    let live = true;
    setTask({ state: "loading", t0: Date.now() });
    run().then(
      (data) => live && setTask((t) => ({ state: "done", data, ms: data.ms, cached: data.cached, t0: t?.t0 ?? Date.now() })),
      (e: Error) => live && setTask((t) => ({ state: "error", error: e.message, t0: t?.t0 ?? Date.now() })),
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt, run === null]);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return [task, retry] as const;
}

export function SvgBox({ title, task, retry, wait, className = "" }: {
  title?: string; task: Task<SvgOut> | null; retry: () => void; wait: string; className?: string;
}) {
  return (
    <figure className={`svg-box ${className}`}>
      {title && <figcaption>{title}</figcaption>}
      <div className="svg-frame" aria-busy={task?.state === "loading"}>
        {task?.state === "done" && task.data
          ? <img src={svgUrl(task.data.svg)} alt={title ?? ""} />
          : task?.state === "error"
            ? <div className="svg-msg" role="alert">{task.error} <button type="button" className="no-print" onClick={retry}>Retry</button></div>
            : <div className="svg-msg"><span className="spinner" aria-hidden />{wait}</div>}
      </div>
    </figure>
  );
}
