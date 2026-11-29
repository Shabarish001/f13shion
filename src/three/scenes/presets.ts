// Scene presets for the 3D studio (backdrop, floor, light rig, environment): the default studio, a white
// cyclorama, a dark runway with a spotlight, a soft blue gradient studio and an outdoor sky. The default rig
// in scene.ts is named rig:*; a preset restyles or hides it and adds its own group ("preset"), so switching
// back to "studio" restores the original look exactly.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import type { ShirtView } from "../scene";

export type ScenePreset = "studio" | "cyclorama" | "runway" | "blue" | "outdoor";

export const SCENES: { id: ScenePreset; label: string; hint: string }[] = [
  { id: "studio", label: "Studio", hint: "Warm grey studio (default)" },
  { id: "cyclorama", label: "White cyc", hint: "Seamless white cyclorama, soft box lights" },
  { id: "runway", label: "Runway", hint: "Dark catwalk with a spotlight that follows the model" },
  { id: "blue", label: "Blue studio", hint: "Soft blue gradient studio" },
  { id: "outdoor", label: "Outdoor", hint: "Daylight sky, sun and paving" },
];

interface Saved {
  background: THREE.Scene["background"]; fog: THREE.Scene["fog"]; environment: THREE.Texture | null;
  envIntensity: number; exposure: number;
  rig: Map<THREE.Object3D, { visible: boolean; intensity?: number; color?: THREE.Color; pos: THREE.Vector3 }>;
}

const state = new WeakMap<ShirtView, { name: ScenePreset; saved: Saved; group: THREE.Group | null; dispose: (() => void)[]; tick: ((dt: number) => void) | null }>();

const rig = (view: ShirtView, name: string) => view.scene.getObjectByName(`rig:${name}`) as (THREE.Light & THREE.Mesh) | undefined;

function save(view: ShirtView): Saved {
  const r = new Map<THREE.Object3D, Saved["rig"] extends Map<THREE.Object3D, infer V> ? V : never>();
  for (const o of view.scene.children) if (o.name.startsWith("rig:")) {
    const l = o as THREE.Light;
    r.set(o, { visible: o.visible, intensity: l.isLight ? l.intensity : undefined, color: l.isLight ? l.color.clone() : undefined, pos: o.position.clone() });
  }
  return { background: view.scene.background, fog: view.scene.fog, environment: view.scene.environment, envIntensity: view.scene.environmentIntensity, exposure: view.renderer.toneMappingExposure, rig: r };
}

function restore(view: ShirtView, s: Saved) {
  view.scene.background = s.background; view.scene.fog = s.fog; view.scene.environment = s.environment;
  view.scene.environmentIntensity = s.envIntensity; view.renderer.toneMappingExposure = s.exposure;
  for (const [o, v] of s.rig) {
    o.visible = v.visible; o.position.copy(v.pos);
    const l = o as THREE.Light;
    if (l.isLight && v.intensity !== undefined) { l.intensity = v.intensity; l.color.copy(v.color!); }
  }
}

/** The current preset of a view. */
export const sceneOf = (view: ShirtView): ScenePreset => state.get(view)?.name ?? "studio";

/** Switches the view's backdrop, floor and lights. */
export function applyScene(view: ShirtView, name: ScenePreset) {
  let st = state.get(view);
  if (st?.name === name) return;
  if (!st) { st = { name: "studio", saved: save(view), group: null, dispose: [], tick: null }; state.set(view, st); }
  // back to the default first
  if (st.group) { st.group.removeFromParent(); disposeTree(st.group); st.group = null; }
  st.dispose.forEach((f) => f()); st.dispose = [];
  if (st.tick) { view.tickers.delete(st.tick); st.tick = null; }
  restore(view, st.saved);
  st.name = name;
  if (name === "studio") return;
  const g = new THREE.Group();
  g.name = "preset";
  view.scene.add(g);
  st.group = g;
  const hide = (...n: string[]) => n.forEach((k) => { const o = rig(view, k); if (o) o.visible = false; });
  const key = rig(view, "key"), fill = rig(view, "fill"), rim = rig(view, "rim"), hemi = rig(view, "hemi");
  const pmrem = new THREE.PMREMGenerator(view.renderer);
  const envFrom = (sc: THREE.Scene, blur = 0.04) => { const t = pmrem.fromScene(sc, blur).texture; st!.dispose.push(() => t.dispose()); return t; };

  try {
    if (name === "cyclorama" || name === "blue") {
      const blue = name === "blue";
      hide("floor");
      const wall = blue ? 0x6f9bd0 : 0xf7f7f5, floorCol = blue ? 0x9ab8dc : 0xf2f2f0;
      g.add(cyclorama(wall, floorCol));
      if (blue) {
        const bg = gradientTexture(["#7fa6d6", "#b9d0ea", "#dfe9f5"]);
        view.scene.background = bg;
        st.dispose.push(() => bg.dispose());
      } else {
        view.scene.background = new THREE.Color(0xf7f7f5);
      }
      view.scene.fog = new THREE.Fog(blue ? 0x86a9d6 : 0xf7f7f5, 900, 1900);
      if (key) { key.intensity = blue ? 2.4 : 2.6; key.color.set(blue ? 0xfff6ec : 0xffffff); }
      if (fill) { fill.intensity = blue ? 0.9 : 0.8; fill.color.set(blue ? 0xcfe0ff : 0xffffff); }
      if (rim) { rim.intensity = blue ? 2.2 : 1.2; rim.color.set(blue ? 0xe4efff : 0xffffff); }
      if (hemi) { hemi.intensity = 0.5; (hemi as unknown as THREE.HemisphereLight).color.set(0xffffff); (hemi as unknown as THREE.HemisphereLight).groundColor.set(blue ? 0x9fb7d4 : 0xe8e8e6); }
      view.scene.environmentIntensity = 0.55;
      view.renderer.toneMappingExposure = blue ? 0.95 : 1.0;
    }

    if (name === "runway") {
      hide("floor", "fill", "hemi");
      view.scene.background = new THREE.Color(0x09090c);
      view.scene.fog = new THREE.Fog(0x09090c, 600, 1500);
      // a long gloss-black catwalk on a black floor, a row of small lights along each edge
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ color: 0x050507, roughness: 0.95 }));
      floor.rotation.x = -Math.PI / 2; floor.position.y = -0.4; floor.receiveShadow = true;
      g.add(floor);
      const walk = new THREE.Mesh(new THREE.BoxGeometry(150, 4, 1300), new THREE.MeshPhysicalMaterial({ color: 0x141418, roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.18 }));
      walk.position.set(0, -2, -350); walk.receiveShadow = true;
      g.add(walk);
      const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.9, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff1d6 }), 2 * 40);
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < 40; i++) for (const s of [-1, 1]) dots.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), m4.makeTranslation(s * 77, 0.5, 290 - i * 32));
      g.add(dots);
      // the spotlight from the front, high up, follows the model; the key becomes a cool back light
      const spot = new THREE.SpotLight(0xfff3e2, 9, 0, THREE.MathUtils.degToRad(15), 0.55, 0);
      spot.position.set(0, 520, 420);
      spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0004; spot.shadow.normalBias = 0.4;
      spot.shadow.camera.near = 200; spot.shadow.camera.far = 1400;
      g.add(spot, spot.target);
      if (key) { key.intensity = 0.9; key.color.set(0xbfd4ff); key.position.set(-60, 300, -320); }
      if (rim) { rim.intensity = 2.4; rim.color.set(0xd7e4ff); rim.position.set(120, 220, -300); }
      const front = new THREE.DirectionalLight(0xffffff, 0.35);
      front.position.set(0, 150, 400);
      g.add(front);
      const room = new RoomEnvironment();
      view.scene.environment = envFrom(room);
      room.dispose();
      view.scene.environmentIntensity = 0.12;
      view.renderer.toneMappingExposure = 1.05;
      const at = new THREE.Vector3();
      st.tick = () => { view.stage.getWorldPosition(at); spot.target.position.set(at.x, 95, at.z); spot.position.set(at.x * 0.3, 520, at.z + 420); };
      view.tickers.add(st.tick);
    }

    if (name === "outdoor") {
      hide("floor", "fill");
      const sky = new Sky();
      sky.scale.setScalar(4000);
      const u = sky.material.uniforms;
      u.turbidity.value = 6; u.rayleigh.value = 2.2; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
      const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(58), THREE.MathUtils.degToRad(35));
      u.sunPosition.value.copy(sun);
      g.add(sky);
      // the sky lights the cloth too (image-based light from the same sky)
      const envScene = new THREE.Scene();
      const sky2 = new Sky(); sky2.scale.setScalar(4000);
      for (const k of Object.keys(u)) (sky2.material.uniforms[k].value as unknown) = (u[k].value as { clone?: () => unknown }).clone?.() ?? u[k].value;
      envScene.add(sky2);
      view.scene.environment = envFrom(envScene, 0.02);
      sky2.geometry.dispose();
      sky2.material.dispose();
      view.scene.environmentIntensity = 0.35;
      view.scene.background = null;
      view.scene.fog = new THREE.Fog(0xc4d2de, 1100, 1980);
      const paving = new THREE.Mesh(new THREE.CircleGeometry(1900, 96), new THREE.MeshStandardMaterial({ map: pavingTexture(), roughness: 0.92 }));
      (paving.material.map as THREE.Texture).repeat.set(48, 48);
      paving.rotation.x = -Math.PI / 2; paving.receiveShadow = true;
      g.add(paving);
      if (key) { key.intensity = 4.2; key.color.set(0xffeed2); key.position.copy(sun).multiplyScalar(420); }
      if (rim) { rim.intensity = 0.6; }
      if (hemi) { hemi.intensity = 0.55; (hemi as unknown as THREE.HemisphereLight).color.set(0xd6e6ff); (hemi as unknown as THREE.HemisphereLight).groundColor.set(0x9a9284); }
      view.renderer.toneMappingExposure = 0.62;
    }
  } finally {
    pmrem.dispose();
  }
}

/** A seamless backdrop: a floor that curves up into a back wall (the photographer's cyclorama). */
function cyclorama(wall: number, floor: number): THREE.Mesh {
  const R = 160, W = 4200, D = 900, H = 1400, back = -340;
  // profile in (z, y): from the front of the floor to the curve, up the wall
  const prof: [number, number][] = [[D, 0], [back + R, 0]];
  for (let i = 1; i <= 16; i++) { const a = (i / 16) * (Math.PI / 2); prof.push([back + R - Math.sin(a) * R, R - Math.cos(a) * R]); }
  prof.push([back, H]);
  const nx = 2, pos: number[] = [], col: number[] = [], idx: number[] = [];
  const cw = new THREE.Color(wall), cf = new THREE.Color(floor);
  prof.forEach(([z, y], j) => {
    const c = cf.clone().lerp(cw, Math.min(1, y / R));
    for (let i = 0; i < nx; i++) { pos.push(-W / 2 + (W * i) / (nx - 1), y, z); col.push(c.r, c.g, c.b); }
    if (j) for (let i = 0; i < nx - 1; i++) { const a = (j - 1) * nx + i, b = a + 1, c2 = a + nx, d = c2 + 1; idx.push(a, b, c2, b, d, c2); }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  m.receiveShadow = true;
  m.name = "cyclorama";
  return m;
}

/** A vertical gradient (top to bottom) for the background. */
function gradientTexture(stops: string[]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 4; c.height = 256;
  const x = c.getContext("2d")!, gr = x.createLinearGradient(0, 0, 0, 256);
  stops.forEach((s, i) => gr.addColorStop(i / (stops.length - 1), s));
  x.fillStyle = gr; x.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Light stone paving slabs (procedural). */
function pavingTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const x = c.getContext("2d")!;
  x.fillStyle = "#b9b3a8"; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const v = 176 + ((i * 7 + j * 13) % 5) * 4;
    x.fillStyle = `rgb(${v},${v - 5},${v - 12})`;
    x.fillRect(i * 128 + 2, j * 128 + 2, 124, 124);
  }
  for (let k = 0; k < 900; k++) { x.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; x.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function disposeTree(g: THREE.Object3D) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
    for (const mat of mats) { (mat as THREE.MeshStandardMaterial).map?.dispose(); mat.dispose(); }
  });
}
