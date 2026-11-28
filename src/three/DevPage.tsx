// /dev/3d: the 3D drape on its own, with test buttons. Size M / L load the mock patterns straight into the
// store (B's real set_size replaces this outside the dev page).
import { useCallback, useState } from "react";
import type { Piece, Seam } from "../contract";
import { useStore } from "../store";
import { MockCommandBar } from "../../mocks/commands";
import piecesM from "../../mocks/pieces_M.json";
import piecesL from "../../mocks/pieces_L.json";
import beeSvg from "../../mocks/graphics/bee.svg?raw";
import { ThreeDPanel } from "../app/ThreeDPanel";
import { setDebugTexture, textureSource } from "./texture";
import type { ShirtView } from "./scene";

type PieceFile = { pieces: unknown; seams: unknown };
function loadSize(file: PieceFile) {
  const v = useStore.getState().version;
  useStore.setState({ pieces: file.pieces as Piece[], seams: file.seams as Seam[], version: v + 1, changedPieceIds: [] });
}

export function Dev3D() {
  const s = useStore();
  const [t, setT] = useState<string>("");
  const [grid, setGrid] = useState(true);
  const [view, setView] = useState<ShirtView | null>(null);
  const onView = useCallback((v: ShirtView | null) => { setDebugTexture(!!v); v?.refreshTextures(); setView(v); }, []);
  const timed = (label: string, fn: () => void) => () => {
    const t0 = performance.now();
    fn();
    requestAnimationFrame(() => setT(`${label}: ${(performance.now() - t0).toFixed(0)} ms`));
  };
  const btn: React.CSSProperties = { padding: "6px 10px" };
  return (
    <div style={{ display: "grid", gridTemplateRows: "auto auto 1fr", height: "100%" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: 8, borderBottom: "1px solid #ddd", alignItems: "center" }}>
        <strong>/dev/3d</strong>
        <button style={btn} onClick={timed("Size M", () => loadSize(piecesM))}>Size M</button>
        <button style={btn} onClick={timed("Size L", () => loadSize(piecesL))}>Size L</button>
        <button style={btn} onClick={() => useStore.setState((st) => ({ spec: { ...st.spec, colors: { ...st.spec.colors, sleeve: "#d33" } } }))}>Recolor sleeve red</button>
        <button style={btn} onClick={timed("Bee", () => s.addGraphic("front_left", beeSvg))}>Bee on front_left</button>
        <button style={btn} onClick={() => useStore.setState({ selectedPieceId: "sleeve_left" })}>Select sleeve_left</button>
        <button style={btn} onClick={() => useStore.setState({ selectedPieceId: null })}>Clear selection</button>
        <label><input type="checkbox" checked={grid} onChange={(e) => { setGrid(e.target.checked); setDebugTexture(e.target.checked); view?.refreshTextures(); }} /> Grid texture</label>
        <span style={{ color: "#666", fontSize: 13 }}>
          pattern {(s.pieces as unknown) === piecesM.pieces ? "M" : (s.pieces as unknown) === piecesL.pieces ? "L" : "store"} · v{s.version} ·
          selected: {s.selectedPieceId ?? "none"} · texture: {grid ? "mocks/texture.ts (grid)" : textureSource()} {t && `· ${t}`}
        </span>
      </div>
      <MockCommandBar actions={s} />
      <div style={{ position: "relative", minHeight: 0 }}>
        <ThreeDPanel onView={onView} fill />
      </div>
    </div>
  );
}
