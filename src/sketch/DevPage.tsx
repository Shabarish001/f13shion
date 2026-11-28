// /dev/sketch: the Sketch subchat's standalone page. PLACEHOLDER, owned and replaced by that subchat.
import { useStore } from "../store";

export function DevSketch() {
  const state = useStore();
  return (
    <div style={{ padding: 16 }}>
      <h1>/dev/sketch</h1>
      <p>Placeholder for the Sketch subchat. <a href="/">Back to app</a></p>
      <pre style={{ fontSize: 11, maxHeight: 400, overflow: "auto" }}>
        {JSON.stringify({ brief: state.brief, busy: state.busy, error: state.error, spec: state.spec, parts: state.sketch?.parts }, null, 2)}
      </pre>
    </div>
  );
}
