// /dev/brief: the Brief subchat's standalone page. The command bar against the stub pipeline, plus live store state.
import { useStore } from "../store";
import { CommandBar } from "../app/CommandBar";

export function DevBrief() {
  const brief = useStore((s) => s.brief);
  const busy = useStore((s) => s.busy);
  const error = useStore((s) => s.error);
  const parts = useStore((s) => s.sketch?.parts);
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh" }}>
      <div style={{ padding: 16, flex: 1, overflow: "auto" }}>
        <h1 style={{ marginTop: 0 }}>/dev/brief</h1>
        <p>Type or hold the mic (or the space bar) to talk, then send. <a href="/">Back to app</a></p>
        <pre data-testid="state" style={{ fontSize: 12 }}>
          {JSON.stringify({ brief, busy, error, parts: parts ? Object.keys(parts) : null }, null, 2)}
        </pre>
      </div>
      {error && <div className="brief-error" role="alert">{error}</div>}
      <CommandBar />
    </div>
  );
}
