// PLACEHOLDER for Person B's 2D pattern view. B replaces the body of this component.
import { useStore } from "../store";

export function PatternPanel() {
  const pieces = useStore((s) => s.pieces);
  const size = useStore((s) => s.measurements.size);
  return (
    <div className="placeholder">
      2D pattern (Person B)
      <small>{pieces.length} pieces · size {size}</small>
    </div>
  );
}
