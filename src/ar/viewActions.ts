// What the panel's view buttons do to the 3D: a smooth camera move to a named view, and a PNG of what is on
// screen. The view offers itself through registerCamera(), as it does for the exporter.
import * as THREE from "three";
import type { ShirtView } from "../three/scene";
import { useViewState, type ViewName } from "./viewState";

const AZIMUTH: Record<ViewName, number> = { front: 0, "three-quarter": 35, side: 90, back: 180 };   // degrees
const HEIGHT = 0.16;             // how far above level the camera looks from, as the view's own framing does
const MOVE_MS = 600;
const IMAGE_SCALE = 2;           // pixels per screen pixel in the downloaded image

let current: ShirtView | null = null;
let frameId = 0;
/** Ends a running move: gives the controls back their damping. */
let release: (() => void) | null = null;
/** The idle turn's setting from before a view button switched it off. */
const turnBefore = new WeakMap<ShirtView, boolean>();

/** The 3D view offers itself when it mounts. A view that has already closed is ignored. */
export function registerCamera(view: ShirtView): () => void {
  if (!view.renderer.domElement.isConnected) return () => {};
  current = view;
  useViewState.setState({ active: null });
  // a hand on the 3D wins: the move stops, and the idle turn may come back later as usual
  const onStart = () => {
    stopMove();
    const turn = turnBefore.get(view);
    if (turn !== undefined) { view.autoTurn = turn; turnBefore.delete(view); }
    useViewState.setState({ active: null });
  };
  // pressing on the garment pulls the cloth and the controls stay silent (three/interact.ts): a move stops too
  const onDown = () => {
    if (!release) return;
    stopMove();
    useViewState.setState({ active: null });
  };
  view.controls.addEventListener("start", onStart);
  view.renderer.domElement.addEventListener("pointerdown", onDown, { capture: true });
  return () => {
    view.controls.removeEventListener("start", onStart);
    view.renderer.domElement.removeEventListener("pointerdown", onDown, { capture: true });
    if (current === view) { stopMove(); current = null; }
  };
}

/** The 3D view on screen, or null (src/agent/look.ts reads the camera and the hovered piece). */
export const liveView = (): ShirtView | null => (current?.renderer.domElement.isConnected ? current : null);

function openView(): ShirtView {
  if (!current?.renderer.domElement.isConnected) throw new Error("The 3D view is not open");
  return current;
}

function stopMove() {
  cancelAnimationFrame(frameId);
  release?.();
  release = null;
}

/** Turns the camera to a view in about 0.6 s (at once when the system asks for less motion) and holds it there. */
export function showView(name: ViewName) {
  const view = openView();
  const { camera, controls } = view;
  stopMove();
  if (!turnBefore.has(view)) turnBefore.set(view, view.autoTurn);
  view.autoTurn = false;
  controls.autoRotate = false;
  // spend whatever momentum a last drag left, so it cannot bend the move
  const damping = controls.enableDamping;
  controls.enableDamping = false;
  controls.update();
  release = () => { controls.enableDamping = damping; };

  const fromPosition = camera.position.clone(), fromTarget = controls.target.clone();
  // the view's own framing says where to look and how far to stand for this garment
  view.frame();
  const toTarget = controls.target.clone(), distance = camera.position.distanceTo(toTarget);
  camera.position.copy(fromPosition);
  controls.target.copy(fromTarget);
  controls.update();

  const azimuth = THREE.MathUtils.degToRad(AZIMUTH[name]);
  const from = new THREE.Spherical().setFromVector3(fromPosition.sub(fromTarget));
  const to = new THREE.Spherical().setFromVector3(new THREE.Vector3(Math.sin(azimuth), HEIGHT, Math.cos(azimuth)).setLength(distance));
  const turn = Math.atan2(Math.sin(to.theta - from.theta), Math.cos(to.theta - from.theta));   // the short way round
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = performance.now();
  const step = () => {
    if (view !== current || !view.renderer.domElement.isConnected) return stopMove();
    const k = still ? 1 : Math.min(1, (performance.now() - start) / MOVE_MS);
    const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
    const target = fromTarget.clone().lerp(toTarget, e);
    const at = new THREE.Spherical(
      THREE.MathUtils.lerp(from.radius, to.radius, e), THREE.MathUtils.lerp(from.phi, to.phi, e), from.theta + turn * e);
    const position = new THREE.Vector3().setFromSpherical(at).add(target);
    view.setView([position.x, position.y, position.z], [target.x, target.y, target.z]);
    if (k < 1) frameId = requestAnimationFrame(step);
    else stopMove();
  };
  useViewState.setState({ active: name });
  step();
}

/** The 3D as it is seen now, at twice the size, on a plain background: no selection or hover glow, only a soft shadow. */
export function captureView(): string {
  const view = openView();
  const { renderer, scene, camera } = view;
  const ratio = renderer.getPixelRatio(), selected = view.selectedIds, hovered = view.hoveredId;
  const floor = scene.children.find((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.type === "CircleGeometry") as THREE.Mesh | undefined;
  const floorMaterial = floor?.material;
  const shadowOnly = new THREE.ShadowMaterial({ opacity: 0.14 });
  try {
    view.setHovered(null);
    view.setSelected(null);
    if (floor) floor.material = shadowOnly;
    renderer.setPixelRatio(IMAGE_SCALE);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL("image/png");
  } finally {
    // always put the view back, even if the capture throws
    if (floor && floorMaterial) floor.material = floorMaterial;
    renderer.setPixelRatio(ratio);
    view.setSelected(selected);
    view.setHovered(hovered);
    renderer.render(scene, camera);
    shadowOnly.dispose();
  }
}

export async function downloadImage(filename: string) {
  const blob = await (await fetch(captureView())).blob();
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
