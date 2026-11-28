// Person C's 3D drape: the shirt sewn on the mannequin, synced with the store. When a realistic render
// exists it shows on top, full panel, with a close button.
import { useStore } from "../store";
import { Shirt3D } from "../three/Shirt3D";

export function ThreeDPanel() {
  const renderImage = useStore((s) => s.renderImage);
  return (
    <div style={{ position: "relative", height: "calc(100% - 26px)", minHeight: 320, borderRadius: 6, overflow: "hidden" }}>
      <Shirt3D />
      {renderImage && (
        <div style={{ position: "absolute", inset: 0, background: "#f3f1ed", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <img src={renderImage} alt="Realistic render of the shirt" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
          <button
            onClick={() => useStore.setState({ renderImage: null })}
            aria-label="Close the render and show the 3D view"
            style={{ position: "absolute", top: 8, right: 8, padding: "6px 10px" }}
          >Close</button>
        </div>
      )}
    </div>
  );
}
