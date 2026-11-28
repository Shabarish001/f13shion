// PLACEHOLDER for Person C's 3D drape. C replaces the body of this component.
import { useStore } from "../store";

export function ThreeDPanel() {
  const renderImage = useStore((s) => s.renderImage);
  return renderImage
    ? <img src={renderImage} alt="render" style={{ maxWidth: "100%" }} />
    : <div className="placeholder">3D drape (Person C)</div>;
}
