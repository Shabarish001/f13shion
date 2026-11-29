// /dev/3d: the 3D drape on its own, with test buttons. Size M / L load the mock patterns straight into the
// store (B's real set_size replaces this outside the dev page).
import { useCallback, useEffect, useState } from "react";
import * as THREE from "three";
import type { Piece, Seam, Size, Spec } from "../contract";
import { useStore } from "../store";
import { MockCommandBar } from "../../mocks/commands";
import piecesM from "../../mocks/pieces_M.json";
import piecesL from "../../mocks/pieces_L.json";
import beeSvg from "../../mocks/graphics/bee.svg?raw";
import { ThreeDPanel } from "../app/ThreeDPanel";
import { arrangeIntro, currentCloth, runFrames, setPhysics } from "./physics";
import { useSewing } from "./sewingView";
import { fitcheck } from "./fitcheck";
import { useBody } from "./body";
import { useView3D } from "./viewOptions";
import { draped } from "./sync";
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
  if (Q.get("person") === "0") { view.showPerson = false; view.refreshPerson(); }
  if (Q.get("garment") === "0") view.garment.visible = false;
  if (Q.get("size") === "L") loadSize(piecesL);
  else if (Q.get("size")) useStore.getState().set_size(Q.get("size") as Size);   // B's engine (XS, S, XL)
  if (Q.has("fit")) useView3D.setState({ fitMap: true });
  if (Q.get("chest")) useStore.getState().set_measurement("chest", Number(Q.get("chest")));
  if (Q.get("compare")) useView3D.setState({ compare: Q.get("compare") as Size });
  if (Q.get("graphics") === "embroidery") useView3D.setState({ graphics: "embroidery" });
  if (Q.get("pose") === "down" || Q.get("pose") === "turn") useView3D.setState({ pose: Q.get("pose") as "down" | "turn" });
  const v = Q.get("variant");
  if (v === "sleeveless") variant({ sleeve: "none", cuff: "none" });
  if (v === "three-quarter") variant({ sleeve: "three-quarter", cuff: "none" });
  if (v === "no-cuff") variant({ cuff: "none" });
  if (v === "no-collar") variant({ collar: "none" });
  if (v === "dress") variant({ garment: "dress" });
  if (Q.get("case") === "spiky") spiky();
  if (Q.get("body") === "woman" || Q.get("body") === "man") useBody.setState({ choice: Q.get("body") as "woman" | "man" });
  const preset = PRESETS[Q.get("preset") ?? ""];
  if (preset) variant(preset);
  // ?color=111111: every part of the garment in that colour (and ?fabric= to name the cloth)
  if (Q.get("color")) { const c = `#${Q.get("color")}`; const st = useStore.getState(); variant({ colors: Object.fromEntries(Object.keys(st.spec.colors).map((k) => [k, c])) as Spec["colors"] }); }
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
  if (cam === "back") view.setView([0, 100, -390], [0, 92, 0]);
  if (cam === "close") view.setView([40, 160, 85], [0, 145, 0]);
  if (cam === "collar") view.setView([28, 156, 62], [0, 145, 4]);
  if (cam === "cuff") view.setView([95, 95, 60], [62, 98, 0]);
  if (cam === "front") view.setView([0, 100, 390], [0, 92, 0]);
  if (cam === "34") view.setView([255, 105, 290], [0, 92, 0]);
  if (cam === "side") view.setView([390, 100, 0], [0, 92, 0]);
  const d = Q.get("demo");
  if (d === "fitcheck") {
    arrangeIntro.on = false;
    const order = ["oxford", "tshirt", "blouse", "dress", "skirt", "trousers", "shorts", "jumpsuit", "jacket", "coat", "hoodie"];
    void fitcheck(view, order.map((k) => [k, () => variant(PRESETS[k])] as [string, () => void]));
  }
  else if (d) demo(view, d);
  const at = Q.get("cam")?.split(",").map(Number);   // ?cam=x,y,z,tx,ty,tz
  if (at?.length === 6 && at.every(Number.isFinite)) view.setView([at[0], at[1], at[2]], [at[3], at[4], at[5]]);
}

/**
 * Scripted interaction for screenshots (?demo=hover|pull|release|morph): once the cloth settles (or after 4 s),
 * hover the left sleeve, pull the left front's hem 20 cm out and hold (or let go after 1.2 s), or change to size L
 * with a slow 3 s blend.
 */
function demo(view: ShirtView, kind: string) {
  // screenshots show the garment as it hangs: no arrange-and-sew intro (its sewing lines would be in the picture)
  arrangeIntro.on = false;
  useSewing.setState({ show: false });
  const canvas = view.renderer.domElement;
  const screen = (p: THREE.Vector3) => {
    const r = canvas.getBoundingClientRect(), v = p.clone().project(view.camera);
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height] as const;
  };
  const ev = (type: string, [x, y]: readonly [number, number], buttons: number) =>
    canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0, buttons, isPrimary: true }));
  const vertexOf = (id: string, fx: number, fy: number) => {
    const o = view.objects.get(id)!;
    const f = o.flat.flat, [x0, y0, x1, y1] = o.piece.bbox, tx = x0 + (x1 - x0) * fx, ty = y0 + (y1 - y0) * fy;
    let best = Infinity, vi = 0;
    for (let i = 0; i < f.length / 2; i++) { const dd = (f[2 * i] - tx) ** 2 + (f[2 * i + 1] - ty) ** 2; if (dd < best) { best = dd; vi = i; } }
    return new THREE.Vector3().fromArray(o.mesh.geometry.getAttribute("position").array as Float32Array, 3 * vi);
  };
  // the cloth is stepped here, not by the screen: a headless GPU draws only a few frames a second. Every new drape
  // (the page's set-up may drop the cloth again: a fabric, a size, a body) is settled and pinned again.
  let tries = 0, done: ReturnType<typeof currentCloth> | undefined, shot: HTMLImageElement | null = null, eased = false;
  const go = () => {
    if (++tries > 600) return;   // up to 3 min: a headless GPU loads and bakes the person slowly
    view.finishMorph();
    // a pose from the URL: moved frame by frame with the cloth following, as on screen
    for (let f = 0; f < 200 && view.posing; f++) { view.advancePose(1 / 60); runFrames(view, 1); }
    const c = currentCloth();
    const ready = view.personReady && (Q.get("physics") === "0" || c);
    if (!ready || c === done) { setTimeout(go, 300); return; }
    done = c;
    runFrames(view, 600);   // settle
    for (let n = 0; n < 3000 && c && c.status === "running"; n += 100) runFrames(view, 100);   // until it rests
    document.body.dataset.demo = `${kind} cloth=${c?.status ?? "none"} t=${c?.t.toFixed(2)} tries=${tries} fail=${c?.failure ?? ""}`;
    document.body.dataset.measure = JSON.stringify(Object.fromEntries(Object.entries(view.personMeasure ?? {}).map(([k2, v2]) => [k2, Math.round(v2)])));
    if (kind === "hover") ev("pointermove", screen(vertexOf("sleeve_left", 0.5, 0.45)), 0);
    if (kind === "pull" || kind === "release") {
      const p = vertexOf("front_left", 0.75, 0.9), to = p.clone().add(new THREE.Vector3(22, 6, 8));
      ev("pointerdown", screen(p), 1);
      for (let k = 1; k <= 12; k++) { ev("pointermove", screen(p.clone().lerp(to, k / 12)), 1); runFrames(view, 4); }
      runFrames(view, 60);
      if (kind === "release") { ev("pointerup", screen(to), 0); runFrames(view, 600); }
    }
    if (kind === "morph") { view.morphSeconds = 3; loadSize(piecesL); return; }
    // ease suggestion: press "Add 2 cm" once it shows (the new drape is then settled and pinned like any other)
    if (kind === "ease" && !eased) {
      const press = (n = 0) => {
        const b = [...document.querySelectorAll("button")].find((x) => x.textContent === "Add 2 cm");
        if (b) { eased = true; b.click(); } else if (n < 30) setTimeout(() => press(n + 1), 200);
      };
      setTimeout(press, 300);
    }
    // draw now and pin that frame over the canvas: a headless GPU may present no new frame before the screenshot
    shot?.remove();
    shot = new Image();
    shot.src = view.capture();
    Object.assign(shot.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
    canvas.parentElement?.appendChild(shot);
    setTimeout(go, 300);
  };
  setTimeout(go, 300);
}

/** The three example shirts of the app's chips, as specs (for side-by-side checks without a Gemini key). */
const PRESETS: Record<string, Partial<Spec>> = {
  oxford: {
    brief: "Light blue oxford shirt, button-down collar, chest pocket", garment: "shirt", collar: "button-down", pocket: "chest",
    cuff: "barrel-2", sleeve: "long", fit: "regular", fabric: "oxford", prints: {}, features: {},
    colors: { body: "#9dbdeb", collar: "#9dbdeb", sleeve: "#9dbdeb", cuff: "#9dbdeb", pocket: "#9dbdeb", placket: "#9dbdeb" },
  },
  linen: {
    brief: "White linen shirt, mandarin collar, short sleeves", garment: "shirt", collar: "mandarin", pocket: "none",
    cuff: "none", sleeve: "short", fit: "regular", fabric: "linen", prints: {}, features: {},
    colors: { body: "#eeedf0", collar: "#eeedf0", sleeve: "#eeedf0", pocket: "#eeedf0", placket: "#eeedf0" },
  },
  tshirt: { garment: "t-shirt", sleeve: "short", collar: "none", cuff: "none", pocket: "none", fabric: "cotton jersey", features: { neckline: "crew" }, prints: {}, colors: { body: "#2f6f5e", sleeve: "#2f6f5e" } },
  dress: { garment: "dress", sleeve: "three-quarter", collar: "none", cuff: "none", pocket: "none", fabric: "silk crepe de chine", prints: {},
    features: { neckline: "v-neck", length: "midi", silhouette: "a-line" }, colors: { bodice: "#0f7b5f", skirt: "#0f7b5f", sleeve: "#0f7b5f" } },
  // a spaghetti-strap crêpe dress (the straps are cut with the bodice, sewn on the shoulder line)
  "dress-straps": { garment: "dress", sleeve: "none", collar: "none", cuff: "none", pocket: "none", fabric: "crepe", prints: {},
    features: { straps: "spaghetti", neckline: "sweetheart", length: "midi" }, colors: { bodice: "#b3261e", skirt: "#b3261e" } },
  // long crêpe dresses to the feet: a straight and a pencil skirt (Boris: any hoop or step down the legs)
  "dress-maxi": { garment: "dress", sleeve: "three-quarter", collar: "none", cuff: "none", pocket: "none", fabric: "crepe", prints: {}, fit: "slim",
    features: { neckline: "v-neck", length: "maxi", silhouette: "straight", fit: "slim" }, colors: { bodice: "#b3261e", skirt: "#b3261e", sleeve: "#b3261e" } },
  "dress-maxi-pencil": { garment: "dress", sleeve: "three-quarter", collar: "none", cuff: "none", pocket: "none", fabric: "silk", prints: {}, fit: "slim",
    features: { neckline: "v-neck", length: "maxi", silhouette: "pencil" }, colors: { bodice: "#1f3a5f", skirt: "#1f3a5f", sleeve: "#1f3a5f" } },
  // a crêpe pencil dress (its skirt narrows to the knee: the chat 6 pencil skirt)
  "dress-pencil": { garment: "dress", sleeve: "three-quarter", collar: "none", cuff: "none", pocket: "none", fabric: "crepe", prints: {}, fit: "slim",
    features: { neckline: "v-neck", length: "knee", silhouette: "pencil" }, colors: { bodice: "#b3261e", skirt: "#b3261e", sleeve: "#b3261e" } },
  // a crêpe dress with a straight skirt (Boris: the skirt stood off the legs like a barrel at the thighs and knees)
  "dress-straight": { garment: "dress", sleeve: "three-quarter", collar: "none", cuff: "none", pocket: "none", fabric: "crepe", prints: {}, fit: "slim",
    features: { neckline: "v-neck", length: "midi", silhouette: "straight", fit: "slim" }, colors: { bodice: "#b3261e", skirt: "#b3261e", sleeve: "#b3261e" } },
  skirt: { garment: "skirt", sleeve: "none", collar: "none", cuff: "none", pocket: "none", fabric: "wool", prints: {}, features: { length: "knee", silhouette: "a-line" }, colors: { skirt: "#1f2a44", waistband: "#1f2a44" } },
  trousers: { garment: "trousers", sleeve: "none", collar: "none", cuff: "none", pocket: "none", fabric: "camel wool", prints: {}, features: { rise: "high", leg: "wide" }, colors: { leg: "#b5895a", waistband: "#b5895a" } },
  jacket: { garment: "jacket", sleeve: "long", collar: "spread", cuff: "none", pocket: "none", fabric: "wool", prints: {}, features: { closure: "buttons" }, colors: { body: "#2b2b2e", sleeve: "#2b2b2e", collar: "#2b2b2e" } },
  hoodie: { garment: "hoodie", sleeve: "long", collar: "none", cuff: "none", pocket: "none", fabric: "fleece", prints: {}, features: { closure: "pullover" }, colors: { body: "#8a8d91", sleeve: "#8a8d91", hood: "#8a8d91" } },
  blouse: { garment: "blouse", sleeve: "long", collar: "none", cuff: "none", pocket: "none", fabric: "silk crepe de chine", prints: {}, features: {}, colors: { body: "#f1e6dc", sleeve: "#f1e6dc" } },
  shorts: { garment: "shorts", sleeve: "none", collar: "none", cuff: "none", pocket: "none", fabric: "cotton twill", prints: {}, features: {}, colors: { leg: "#3c4a5c", waistband: "#3c4a5c" } },
  jumpsuit: { garment: "jumpsuit", sleeve: "short", collar: "none", cuff: "none", pocket: "none", fabric: "cotton twill", prints: {}, features: {}, colors: { bodice: "#6b7355", leg: "#6b7355", sleeve: "#6b7355", waistband: "#6b7355" } },
  coat: { garment: "coat", sleeve: "long", collar: "spread", cuff: "none", pocket: "none", fabric: "wool", prints: {}, features: {}, colors: { body: "#7a6a58", sleeve: "#7a6a58", collar: "#7a6a58" } },
  striped: {
    brief: "Striped poplin shirt, spread collar, French cuffs", garment: "shirt", collar: "spread", pocket: "none",
    cuff: "french", sleeve: "long", fit: "regular", fabric: "poplin", features: {},
    colors: { body: "#ffffff", collar: "#ffffff", sleeve: "#ffffff", cuff: "#ffffff", pocket: "#ffffff", placket: "#ffffff" },
    prints: { body: { type: "stripes", colors: ["#ffffff", "#a9c3f1"], widthCm: 0.8 }, sleeve: { type: "stripes", colors: ["#ffffff", "#a9c3f1"], widthCm: 0.8 } },
  },
};

/** ?sketch=<cache id>: the saved F13 drawing next to the 3D (served from cache/ by the dev server). */
function SketchSide() {
  const id = Q.get("sketch");
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!id || !/^[0-9a-f]{6,40}$/.test(id)) return;
    void fetch(`/cache/${id}.json`).then((r) => r.json()).then((j: { svg?: string }) => {
      if (j.svg) setUrl("data:image/svg+xml;charset=utf-8," + encodeURIComponent(j.svg));
    }).catch(() => {});
  }, [id]);
  if (!id) return null;
  return (
    <div style={{ width: "42%", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", borderRight: "1px solid #e3e0da" }}>
      {url ? <img src={url} alt="F13 sketch" style={{ maxWidth: "92%", maxHeight: "92%" }} /> : <span style={{ color: "#888" }}>loading sketch…</span>}
    </div>
  );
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
  const spec = useStore((s) => s.spec), measurements = useStore((s) => s.measurements), seams = useStore((s) => s.seams);
  const store = draped({ spec, pieces, seams, measurements }).pieces.filter((p) => p.drape).map((p) => p.id);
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
      <div style={{ position: "relative", minHeight: 0, display: "flex" }}>
        <SketchSide />
        <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
        <ThreeDPanel onView={onView} fill />
        </div>
      </div>
    </div>
  );
}
