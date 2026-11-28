// PLACEHOLDER. The Sketch subchat owns src/sketch/ and replaces this (DOMPurify, hover, click menu).
import { useStore } from "../store";

export function SketchPanel() {
  const sketch = useStore((s) => s.sketch);
  const drawing = useStore((s) => s.busy.sketch);
  if (!sketch) return <div className="placeholder">No sketch yet</div>;
  return (
    <div className="sketch" style={{ opacity: drawing ? 0.4 : 1 }}>
      {/* Mock content only; the real panel sanitises with DOMPurify. */}
      <div dangerouslySetInnerHTML={{ __html: sketch.svg }} />
      {drawing && <div className="progress">Drawing your shirt…</div>}
    </div>
  );
}
