// /dev/brief: the Brief subchat's standalone page. The command bar against the live pipeline (stubs where
// another subchat hasn't landed), the sketch it produced, and the state the bar reads and writes.
import { useStore } from "../store";
import { CommandBar } from "../app/CommandBar";
import { SketchPanel } from "../sketch/SketchPanel";
import { useBriefUi } from "./ui";

export function DevBrief() {
  const brief = useStore((s) => s.brief);
  const busy = useStore((s) => s.busy);
  const error = useStore((s) => s.error);
  const sketch = useStore((s) => s.sketch);
  const garment = useStore((s) => s.spec.garment);
  const task = useBriefUi((s) => s.task);
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100dvh" }}>
      <div style={{ padding: 16, flex: 1, overflow: "auto", display: "flex", gap: 16, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 320px", minWidth: 0 }}>
          <h1 style={{ marginTop: 0 }}>/dev/brief</h1>
          <p>
            Type, hold the mic (or space), click a chip, or drop / paste / upload a sketch.{" "}
            <a href="/">Back to app</a>
          </p>
          <p>
            <button type="button" onClick={() => useStore.getState().setBrief("")}>
              Forget the design (next send is a new design)
            </button>
          </p>
          <pre data-testid="state" style={{ fontSize: 12, whiteSpace: "pre-wrap" }}>
            {JSON.stringify({
              brief, garment, busy, task, error,
              sketch: sketch ? { source: sketch.source ?? null, request: sketch.request ?? null, parts: Object.keys(sketch.parts) } : null,
            }, null, 2)}
          </pre>
        </div>
        <div style={{ flex: "1 1 320px", minHeight: 300, border: "1px solid #eee", borderRadius: 8, padding: 8 }}>
          <SketchPanel />
        </div>
      </div>
      {error && <div className="brief-error" role="alert">{error}</div>}
      <CommandBar />
    </div>
  );
}
