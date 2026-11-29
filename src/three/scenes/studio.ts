// Studio presentation state (local to the 3D, not the contract): scene preset, framing, turntable, the runway (fixed
// poses in turn while the view turns) and the clip recorder. attachStudio(view) applies it to a ShirtView; the Glass
// studio controls set it.
import * as THREE from "three";
import { create } from "zustand";
import { useStore } from "../../store";
import type { ShirtView } from "../scene";
import { applyScene, type ScenePreset } from "./presets";
import { runFrames, usePhysics } from "../physics";
import { useView3D } from "../viewOptions";
import { attachSwatchDrop } from "./swatches";
import { canRecord, downloadBlob, recordCanvas } from "../anim/record";

export const useStudio = create<{
  scene: ScenePreset; framing: "auto" | "full"; turntable: boolean; recording: boolean; recordError: string;
}>(() => ({ scene: "studio", framing: "full", turntable: false, recording: false, recordError: "" }));   // head to shoes by default (Boris)

let active: { view: ShirtView } | null = null;
let activeRec: { stop: () => void } | null = null;
/** The studio's 3D view (the swatch tray and sliders act on it). */
export const activeView = () => active?.view ?? null;

/** The runway: how long a pose is held at least, and at most while its cloth is still settling (ms). */
const POSE_HOLD_MS = 4500, POSE_MAX_MS = 20_000;
const POSE_ORDER = ["a", "down", "turn"] as const;

/** Records `seconds` of the 3D (the view turns meanwhile; with the runway on, the poses change) and downloads the clip. */
export async function recordClip(seconds = 8): Promise<Blob | null> {
  if (!active) return null;
  const canvas = active.view.renderer.domElement;
  if (!canRecord(canvas)) { useStudio.setState({ recordError: "This browser cannot record the canvas" }); return null; }
  const still = !useStudio.getState().turntable;     // a model standing still says little: turn it for the clip
  useStudio.setState({ recording: true, recordError: "", turntable: true });
  const rec = recordCanvas(canvas, seconds);
  activeRec = rec;
  try {
    const blob = await rec.done;
    downloadBlob(blob, `f13shion-studio-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.webm`);
    return blob;
  } catch (e) {
    useStudio.setState({ recordError: String(e) });
    return null;
  } finally {
    if (activeRec === rec) activeRec = null;
    useStudio.setState({ recording: false, ...(still && !useView3D.getState().runway ? { turntable: false } : {}) });
  }
}

/** Frames the body and turns the camera to look straight at its front (same distance). */
function frontOn(view: ShirtView) {
  view.frame();
  const t = view.controls.target, d = view.camera.position.distanceTo(t);
  view.setView([0, t.y + d * 0.1, d], [0, t.y, 0]);
}

export function attachStudio(view: ShirtView): () => void {
  active = { view };
  let turnBefore: { autoRotate: boolean; speed: number; autoTurn: boolean } | null = null;

  const apply = (s: ReturnType<typeof useStudio.getState>, prev?: ReturnType<typeof useStudio.getState>) => {
    if (!prev || s.scene !== prev.scene) {
      applyScene(view, s.scene);
      if (s.scene === "runway") frontOn(view);   // straight down the catwalk
    }
    if (!prev || s.framing !== prev.framing) { view.framing = s.framing; view.frame(); }
    if (!prev || s.turntable !== prev.turntable) {
      if (s.turntable) {
        turnBefore = { autoRotate: view.controls.autoRotate, speed: view.controls.autoRotateSpeed, autoTurn: view.autoTurn };
        view.controls.autoRotate = true; view.controls.autoRotateSpeed = 3.0; view.autoTurn = true;
      } else if (turnBefore) {
        view.controls.autoRotate = turnBefore.autoRotate; view.controls.autoRotateSpeed = turnBefore.speed; view.autoTurn = turnBefore.autoTurn;
        turnBefore = null;
      }
    }
  };
  apply(useStudio.getState());
  const off = useStudio.subscribe((s, p) => apply(s, p));

  // the runway: the next fixed pose every few seconds while the view turns, once the cloth has settled on this one
  let runwayTimer = 0, turnedBefore = false;
  const runway = (on: boolean) => {
    if (on === !!runwayTimer) return;
    if (!on) { clearInterval(runwayTimer); runwayTimer = 0; useStudio.setState({ turntable: turnedBefore }); return; }
    turnedBefore = useStudio.getState().turntable;
    useStudio.setState({ turntable: true });
    let since = performance.now();
    runwayTimer = window.setInterval(() => {
      const held = performance.now() - since;
      if (view.posing || held < POSE_HOLD_MS || (usePhysics.getState().status === "running" && held < POSE_MAX_MS)) return;
      since = performance.now();
      useView3D.setState((v) => ({ pose: POSE_ORDER[(POSE_ORDER.indexOf(v.pose) + 1) % POSE_ORDER.length] }));
    }, 500);
  };
  runway(useView3D.getState().runway);
  const offRunway = useView3D.subscribe((v, p) => { if (v.runway !== p.runway) runway(v.runway); });
  const w = window as unknown as { __studio?: unknown };
  const offDrop = attachSwatchDrop(view);
  // for the headless checks (step the cloth frame by frame)
  w.__studio = { view, useStudio, THREE, runFrames: (n: number) => runFrames(view, n) };
  return () => {
    off(); offDrop(); offRunway();
    clearInterval(runwayTimer);
    activeRec?.stop();
    applyScene(view, "studio");
    useStudio.setState({ recording: false });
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
