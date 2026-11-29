// Studio presentation state (local to the 3D, not the contract): scene preset, framing, turntable, the runway walk
// and the clip recorder. attachStudio(view) applies it to a ShirtView; the Glass studio controls set it.
import * as THREE from "three";
import { create } from "zustand";
import { useStore } from "../../store";
import type { ShirtView } from "../scene";
import { applyScene, type ScenePreset } from "./presets";
import { Walker } from "../anim/walk";
import { runFrames } from "../physics";
import { attachSwatchDrop } from "./swatches";
import { canRecord, downloadBlob, recordCanvas } from "../anim/record";

export type WalkState = "off" | "preparing" | "playing" | "paused";

export const useStudio = create<{
  scene: ScenePreset; framing: "auto" | "full"; turntable: boolean;
  walk: WalkState; walkProgress: number; recording: boolean; recordError: string;
}>(() => ({ scene: "studio", framing: "auto", turntable: false, walk: "off", walkProgress: 0, recording: false, recordError: "" }));

/** Where the walk goes per preset (z, cm): the runway is long, the studios a few steps. */
const PATHS: Record<ScenePreset, { from: number; to: number; cam: [number, number, number] }> = {
  studio: { from: -220, to: 40, cam: [70, 120, 430] },
  cyclorama: { from: -220, to: 40, cam: [70, 120, 430] },
  blue: { from: -220, to: 40, cam: [70, 120, 430] },
  outdoor: { from: -220, to: 40, cam: [70, 120, 430] },
  runway: { from: -620, to: 40, cam: [0, 118, 470] },
};

let active: { view: ShirtView; walker: Walker } | null = null;
/** The studio's 3D view (the swatch tray and sliders act on it). */
export const activeView = () => active?.view ?? null;

export function setWalk(want: "play" | "pause" | "stop") {
  const s = useStudio.getState();
  if (want === "stop") useStudio.setState({ walk: "off" });
  else if (want === "pause") { if (s.walk === "playing") useStudio.setState({ walk: "paused" }); }
  else if (s.walk !== "preparing") useStudio.setState({ walk: "playing" });
}

/** Records `seconds` of the 3D (starting the walk if it is off) and downloads the WebM clip. */
export async function recordClip(seconds = 8): Promise<Blob | null> {
  if (!active) return null;
  const canvas = active.view.renderer.domElement;
  if (!canRecord(canvas)) { useStudio.setState({ recordError: "This browser cannot record the canvas" }); return null; }
  if (useStudio.getState().walk !== "playing") setWalk("play");
  useStudio.setState({ recording: true, recordError: "" });
  try {
    // wait for the walk keys (first time) before rolling
    for (let i = 0; i < 200 && useStudio.getState().walk === "preparing"; i++) await new Promise((r) => setTimeout(r, 100));
    const blob = await recordCanvas(canvas, seconds).done;
    downloadBlob(blob, `f13shion-runway-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.webm`);
    return blob;
  } catch (e) {
    useStudio.setState({ recordError: String(e) });
    return null;
  } finally {
    useStudio.setState({ recording: false });
  }
}

/** Frames the body and turns the camera to look straight at its front (same distance). */
function frontOn(view: ShirtView) {
  view.frame();
  const t = view.controls.target, d = view.camera.position.distanceTo(t);
  view.setView([0, t.y + d * 0.1, d], [0, t.y, 0]);
}

export function attachStudio(view: ShirtView): () => void {
  const walker = new Walker(view);
  active = { view, walker };
  let preparedFor: ReturnType<ShirtView["walkSource"]> | null = null;
  let turnBefore: { autoRotate: boolean; speed: number; autoTurn: boolean } | null = null;

  const placeCamera = () => {
    const p = PATHS[useStudio.getState().scene];
    view.setView(p.cam, [0, 98, (p.from + p.to) / 2 > -100 ? 0 : -60]);
  };

  const apply = async (s: ReturnType<typeof useStudio.getState>, prev?: ReturnType<typeof useStudio.getState>) => {
    if (!prev || s.scene !== prev.scene) {
      applyScene(view, s.scene);
      const p = PATHS[s.scene];
      walker.path = { from: p.from, to: p.to };
      if (s.walk !== "off") placeCamera();
      else if (s.scene === "runway") frontOn(view);   // straight down the catwalk
    }
    if (!prev || s.framing !== prev.framing) { view.framing = s.framing; if (s.walk === "off") view.frame(); }
    if (!prev || s.turntable !== prev.turntable) {
      if (s.turntable) {
        turnBefore = { autoRotate: view.controls.autoRotate, speed: view.controls.autoRotateSpeed, autoTurn: view.autoTurn };
        view.controls.autoRotate = true; view.controls.autoRotateSpeed = 3.0; view.autoTurn = true;
      } else if (turnBefore) {
        view.controls.autoRotate = turnBefore.autoRotate; view.controls.autoRotateSpeed = turnBefore.speed; view.autoTurn = turnBefore.autoTurn;
        turnBefore = null;
      }
    }
    if (prev && s.walk === prev.walk) return;
    if (s.walk === "off") { walker.finish(); return; }
    if (s.walk === "paused") { walker.pause(); return; }
    if (s.walk === "playing") {
      // the person to bake: the body, pose and outfit as they are now (a new body or garment bakes again)
      const src = view.walkSource(), was = preparedFor;
      const g = useStore.getState().spec.garment;
      walker.stride0 = g === "trousers" || g === "shorts" || g === "jumpsuit" ? 0.6 : g === "skirt" || g === "dress" ? 0.8 : 1;
      if (!walker.ready || !was || was.body !== src.body || was.base !== src.base || was.pose !== src.pose || was.outfit !== src.outfit) {
        walker.stop();
        useStudio.setState({ walk: "preparing", walkProgress: 0 });
        try {
          await walker.prepare((k) => useStudio.setState({ walkProgress: k }));
          preparedFor = src;
        } catch (e) {
          console.warn("[3d] walk could not be prepared", e);
          useStudio.setState({ walk: "off" });
          return;
        }
        if (useStudio.getState().walk !== "preparing") return;   // stopped meanwhile
        useStudio.setState({ walk: "playing" });
        return;
      }
      if (useStudio.getState().turntable) useStudio.setState({ turntable: false });
      if (!prev || prev.walk === "off" || prev.walk === "preparing") placeCamera();
      walker.start();
    }
  };
  void apply(useStudio.getState());
  const off = useStudio.subscribe((s, p) => void apply(s, p));
  const w = window as unknown as { __studio?: unknown };
  const offDrop = attachSwatchDrop(view);
  // for the headless checks and the proof clip (step the walk and the cloth frame by frame)
  w.__studio = { view, walker, useStudio, THREE, runFrames: (n: number) => runFrames(view, n) };
  return () => {
    off(); offDrop();
    walker.dispose();
    useStudio.setState({ walk: "off", recording: false });
    if (active?.view === view) active = null;
    if ((w.__studio as { view?: ShirtView } | undefined)?.view === view) delete w.__studio;
  };
}

/** A clean high-quality still of the 3D as it is (no AI): 2.5x pixels, sharper shadows, no selection glow. */
export async function studioStill(): Promise<string | null> {
  if (!active) return null;
  const v = active.view, r = v.renderer, ratio = r.getPixelRatio();
  const sel = v.selectedIds, hov = v.hoveredId;
  const lights: { l: THREE.Light & { shadow?: THREE.LightShadow }; size: THREE.Vector2 }[] = [];
  v.scene.traverse((o) => {
    const l = o as THREE.DirectionalLight;
    if (l.isLight && l.castShadow && l.shadow) { lights.push({ l, size: l.shadow.mapSize.clone() }); l.shadow.mapSize.set(4096, 4096); l.shadow.map?.dispose(); l.shadow.map = null; }
  });
  try {
    v.setSelected(null); v.setHovered(null);
    r.setPixelRatio(2.5);
    v.controls.update();
    r.render(v.scene, v.camera);
    const url = r.domElement.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url; a.download = `f13shion-studio-${useStudio.getState().scene}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    return url;
  } finally {
    for (const { l, size } of lights) { l.shadow!.mapSize.copy(size); l.shadow!.map?.dispose(); l.shadow!.map = null; }
    r.setPixelRatio(ratio);
    v.setSelected(sel); v.setHovered(hov);
    r.render(v.scene, v.camera);
  }
}
