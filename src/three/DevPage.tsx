// /dev/3d: the 3D drape on its own, with test buttons. Size M / L load the mock patterns straight into the
// store (B's real set_size replaces this outside the dev page).
import { useCallback, useEffect, useState } from "react";
import type { Piece, Seam, Spec } from "../contract";
import { useStore } from "../store";
import { MockCommandBar } from "../../mocks/commands";
import piecesM from "../../mocks/pieces_M.json";
import piecesL from "../../mocks/pieces_L.json";
import beeSvg from "../../mocks/graphics/bee.svg?raw";
import { ThreeDPanel } from "../app/ThreeDPanel";
import { setPhysics } from "./physics";
import { setDebugTexture, textureSource } from "./texture";
import type { ShirtView } from "./scene";

type PieceFile = { pieces: unknown; seams: unknown };
/** Spec variants (B's engine rebuilds the pieces from the spec). */
function variant(patch: Partial<Spec>) {
  const st = useStore.getState();
  st.setSpec({ ...st.spec, ...patch });
}
(window as unknown as { __store?: typeof useStore }).__store = useStore;

function loadSize(file: PieceFile) {
  const v = useStore.getState().version;
  useStore.setState({ pieces: file.pieces as Piece[], seams: file.seams as Seam[], version: v + 1, changedPieceIds: [] });
}

/**
 * Query parameters set up a state for screenshots: ?size=L&grid=0&physics=0&sleeve=red&stripes&fabric=linen
 * &variant=sleeveless|three-quarter|no-cuff|no-collar|dress&select=sleeve_left&bee&view=front|back|close&render=<ms>
 */
const Q = new URLSearchParams(window.location.search);
function applyQuery(view: ShirtView) {
  if (Q.toString()) { view.autoTurn = false; view.controls.autoRotate = false; }   // screenshots: hold still
  if (Q.get("size") === "L") loadSize(piecesL);
  const v = Q.get("variant");
  if (v === "sleeveless") variant({ sleeve: "none", cuff: "none" });
  if (v === "three-quarter") variant({ sleeve: "three-quarter", cuff: "none" });
  if (v === "no-cuff") variant({ cuff: "none" });
  if (v === "no-collar") variant({ collar: "none" });
  if (v === "dress") variant({ garment: "dress" });
  if (Q.get("case") === "spiky") spiky();
  if (Q.get("collar")) variant({ collar: Q.get("collar") as Spec["collar"] });
  if (Q.get("cuff")) variant({ cuff: Q.get("cuff") as Spec["cuff"] });
  if (Q.get("fabric")) variant({ fabric: Q.get("fabric")! });
  if (Q.has("sleeve")) useStore.setState((st) => ({ spec: { ...st.spec, colors: { ...st.spec.colors, sleeve: "#d33" } } }));
  if (Q.has("stripes")) variant({ prints: { body: { type: "stripes", colors: ["#ffffff", "#2f5fa8"], widthCm: 1 } } });
  if (Q.has("bee")) useStore.getState().addGraphic("front_left", beeSvg);
  if (Q.get("select")) useStore.setState({ selectedPieceId: Q.get("select") });
  if (Q.get("physics") === "0") setPhysics(false);
  if (Q.has("render")) setTimeout(() => void useStore.getState().render(), Number(Q.get("render")) || 3000);
  const cam = Q.get("view");
  if (cam === "back") view.setView([-70, 145, -200], [0, 120, 0]);
  if (cam === "close") view.setView([40, 160, 85], [0, 145, 0]);
  if (cam === "collar") view.setView([28, 156, 62], [0, 145, 4]);
  if (cam === "cuff") view.setView([95, 95, 60], [62, 98, 0]);
}

/** Luc's case: hand-dragged points that make spikes and seams that no longer match (like the 2D editor can). */
function spiky() {
  const st = useStore.getState();
  const drag = (id: string, i: number, dx: number, dy: number) => (p: Piece) =>
    p.id !== id ? p : { ...p, outline: p.outline.map((q, k) => (k === i ? [q[0] + dx, q[1] + dy] as [number, number] : q)) };
  const sl = st.pieces.find((p) => p.id === "sleeve_left");
  const mid = sl ? Math.floor(sl.outline.length / 3) : 0;
  let pieces = st.pieces.map(drag("sleeve_left", mid, 30, 25)).map(drag("sleeve_right", 3, -25, 30)).map(drag("back", 5, 18, -12));
  pieces = pieces.map((p) => (p.id === "yoke" ? { ...p, outline: p.outline.map(([x, y]) => [x * 1.4, y] as [number, number]) } : p));
  useStore.setState({ pieces, version: st.version + 1, changedPieceIds: [] });
}

/** Debug: the store's drape pieces against what the 3D shows. */
function DebugLine({ view }: { view: ShirtView | null }) {
  const pieces = useStore((s) => s.pieces);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t); }, []);
  const store = pieces.filter((p) => p.drape).map((p) => p.id);
  const shown = view ? [...view.objects.values()].filter((o) => o.mesh.visible).map((o) => o.piece.id) : [];
  const missing = store.filter((id) => !shown.includes(id));
  return (
    <div style={{ padding: "4px 8px", fontSize: 12, fontFamily: "ui-monospace, monospace", color: missing.length ? "#a33" : "#555", borderBottom: "1px solid #eee" }}>
      3D shows {shown.length}: {shown.join(" ")} · store drape {store.length}{missing.length ? ` · MISSING: ${missing.join(" ")}` : " · all shown"}
      {view?.hidden.length ? ` · hidden: ${view.hidden.join(" ")}` : ""}
    </div>
  );
}

export function Dev3D() {
  const s = useStore();
  const [t, setT] = useState<string>("");
  const [grid, setGrid] = useState(Q.get("grid") !== "0");
  const [view, setView] = useState<ShirtView | null>(null);
  const onView = useCallback((v: ShirtView | null) => {
    setDebugTexture(!!v && Q.get("grid") !== "0");
    v?.refreshTextures();
    setView(v);
    if (v) applyQuery(v);
  }, []);
  const timed = (label: string, fn: () => void) => () => {
    const t0 = performance.now();
    fn();
    requestAnimationFrame(() => setT(`${label}: ${(performance.now() - t0).toFixed(0)} ms`));
  };
  const btn: React.CSSProperties = { padding: "6px 10px" };
  return (
    <div style={{ display: "grid", gridTemplateRows: "auto auto auto 1fr", height: "100%" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: 8, borderBottom: "1px solid #ddd", alignItems: "center" }}>
        <strong>/dev/3d</strong>
        <button style={btn} onClick={timed("Size M", () => loadSize(piecesM))}>Size M</button>
        <button style={btn} onClick={timed("Size L", () => loadSize(piecesL))}>Size L</button>
        <button style={btn} onClick={() => useStore.setState((st) => ({ spec: { ...st.spec, colors: { ...st.spec.colors, sleeve: "#d33" } } }))}>Recolor sleeve red</button>
        <button style={btn} onClick={timed("Bee", () => s.addGraphic("front_left", beeSvg))}>Bee on front_left</button>
        <button style={btn} onClick={() => useStore.setState({ selectedPieceId: "sleeve_left" })}>Select sleeve_left</button>
        <button style={btn} onClick={() => useStore.setState({ selectedPieceId: null })}>Clear selection</button>
        <button style={btn} onClick={() => variant({ sleeve: "none", cuff: "none" })}>Sleeveless</button>
        <button style={btn} onClick={() => variant({ sleeve: "three-quarter", cuff: "none" })}>3/4 sleeve</button>
        <button style={btn} onClick={() => variant({ cuff: "none" })}>No cuff</button>
        <button style={btn} onClick={() => variant({ collar: "none" })}>No collar</button>
        <button style={btn} onClick={() => variant({ prints: { body: { type: "stripes", colors: ["#ffffff", "#2f5fa8"], widthCm: 1 } } })}>Stripes</button>
        <button style={btn} onClick={() => variant({ garment: "dress" })}>Dress spec</button>
        <button style={btn} onClick={() => variant({ garment: "shirt", sleeve: "long", cuff: "barrel-1", collar: "button-down", prints: {} })}>Plain shirt</button>
        <label><input type="checkbox" checked={grid} onChange={(e) => { setGrid(e.target.checked); setDebugTexture(e.target.checked); view?.refreshTextures(); }} /> Grid texture</label>
        <span style={{ color: "#666", fontSize: 13 }}>
          pattern {(s.pieces as unknown) === piecesM.pieces ? "M" : (s.pieces as unknown) === piecesL.pieces ? "L" : "store"} · v{s.version} ·
          selected: {s.selectedPieceId ?? "none"} · texture: {grid ? "mocks/texture.ts (grid)" : textureSource()} {t && `· ${t}`}
        </span>
      </div>
      <DebugLine view={view} />
      <MockCommandBar actions={s} />
      <div style={{ position: "relative", minHeight: 0 }}>
        <ThreeDPanel onView={onView} fill />
      </div>
    </div>
  );
}
