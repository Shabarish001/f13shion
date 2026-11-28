// The 3D view: renderer, soft light, floor, orbit camera, the mannequin and one mesh per pattern piece.
// 1 unit = 1 cm. Used by /dev/3d and the app's 3D panel; src/three/sync.ts feeds it from the store.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Measurements, Piece, Seam, Spec } from "../contract";
import { type Avatar, type Body, avatarMesh, makeAvatar } from "./avatar";
import { buildFlatMesh, type FlatMesh } from "./mesh";
import { makePieceTexture } from "./texture";
import { applyWeave, makeFabricMaterial } from "./fabric";
import { SeamWeld } from "./weld";
import { Stitches } from "./stitch";
import { Buttons } from "./buttons";
import { type Mapper, onHost, placePieces, shownPieceIds } from "./wrap";
import { isSide } from "./seams";

export interface PieceObject {
  piece: Piece;
  flat: FlatMesh;
  mesh: THREE.Mesh;
  material: THREE.MeshPhysicalMaterial;
  /** Wrapped (no-physics) positions, xyz per vertex. */
  rest: Float32Array;
}

export interface UpdateInput {
  pieces: Piece[];
  seams: Seam[];
  spec: Spec;
  /** Pieces whose geometry changed; empty = all. */
  changed: string[];
  /** Only the textures changed (colour, print). */
  texturesOnly?: boolean;
}

const HIGHLIGHT = new THREE.Color(0xff9a1f);

export class ShirtView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  avatar: Avatar;
  body: Body = "man";
  private avatarGroup: THREE.Group;
  private lastInput: UpdateInput | null = null;
  private measurementsM: Omit<Measurements, "size">;
  readonly garment = new THREE.Group();
  readonly objects = new Map<string, PieceObject>();
  maps = new Map<string, Mapper>();
  /** Pieces in the store that the 3D leaves out (no place yet, or distorted), for the debug line. */
  hidden: string[] = [];
  seams: Seam[] = [];
  spec: Spec | null = null;
  selectedId: string | null = null;
  /** Called after the wrapped shirt is rebuilt (physics hooks in here). */
  onRebuilt: ((changed: string[]) => void) | null = null;
  /** Called every frame before rendering (physics steps here). */
  onFrame: ((dt: number) => void) | null = null;
  private raf = 0;
  private ro: ResizeObserver;
  private last = performance.now();
  private disposed = false;
  private userMoved = false;
  private idleTimer = 0;
  /** Slow turn when idle (off for dev screenshots). */
  autoTurn = true;
  private weld: SeamWeld | null = null;
  private stitches: Stitches | null = null;
  buttons: Buttons | null = null;

  constructor(private host: HTMLElement, measurementsM: Omit<Measurements, "size">) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.VSMShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";

    this.scene.background = new THREE.Color(0xf4f2ee);
    this.scene.fog = new THREE.Fog(0xf4f2ee, 500, 1100);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.4;

    this.camera = new THREE.PerspectiveCamera(32, 1, 5, 2000);
    this.camera.position.set(110, 150, 240);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 112, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = 60;
    this.controls.maxDistance = 600;
    this.controls.update();
    // A slow turn while nobody touches it; it stops on touch and comes back after a while.
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.6;
    this.controls.addEventListener("start", () => {
      this.userMoved = true;
      this.controls.autoRotate = false;
      clearTimeout(this.idleTimer);
    });
    this.controls.addEventListener("end", () => {
      clearTimeout(this.idleTimer);
      this.idleTimer = window.setTimeout(() => { this.controls.autoRotate = this.autoTurn; }, 12000);
    });

    // Studio light: soft room reflections, a key light with soft floor shadows, a fill and a rim from behind.
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d3ca, 0.35));
    const key = new THREE.DirectionalLight(0xfffaf2, 2.8);
    key.position.set(140, 260, 200);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -130; key.shadow.camera.right = 130;
    key.shadow.camera.top = 200; key.shadow.camera.bottom = -30;
    key.shadow.camera.near = 50; key.shadow.camera.far = 700;
    key.shadow.radius = 14;
    key.shadow.blurSamples = 20;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.4;
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xeef3ff, 0.55);
    fill.position.set(-220, 120, 120);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 1.6);
    rim.position.set(-80, 220, -260);
    this.scene.add(rim);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(400, 64),
      new THREE.MeshStandardMaterial({ color: 0xebe7e1, roughness: 1 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.measurementsM = measurementsM;
    this.avatar = makeAvatar(measurementsM, this.body);
    this.avatarGroup = avatarMesh(this.avatar);
    this.scene.add(this.avatarGroup);
    this.scene.add(this.garment);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.loop();
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (!this.userMoved) this.frame();
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.onFrame?.(dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  /** Frames the garment (or the mannequin when empty) from a three-quarter angle. */
  frame() {
    const box = new THREE.Box3();
    for (const o of this.objects.values()) { o.mesh.geometry.computeBoundingBox(); box.union(o.mesh.geometry.boundingBox!); }
    if (box.isEmpty()) box.set(new THREE.Vector3(-70, 85, -20), new THREE.Vector3(70, 165, 20));
    box.max.y = Math.max(box.max.y, 162);   // keep the mannequin's neck in frame
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dist = Math.max((size.y / 2) / t, (size.x / 2) / (t * this.camera.aspect)) * 1.3 + size.z / 2;
    const az = this.camera.position.clone().sub(this.controls.target);
    az.y = 0;
    const dir = (az.lengthSq() > 1 ? az.normalize() : new THREE.Vector3(0.42, 0, 0.91)).setY(0.16).normalize();
    this.controls.target.set(0, c.y, 0);
    this.camera.position.copy(this.controls.target).addScaledVector(dir, dist);
    this.controls.update();
  }

  /** Moves the camera (dev helper and screenshots). */
  setView(pos: [number, number, number], target: [number, number, number]) {
    this.userMoved = true;
    this.controls.autoRotate = false;
    this.camera.position.set(...pos);
    this.controls.target.set(...target);
    this.controls.update();
  }

  /** Product shot for the realistic render: fixed front three-quarter view, 768×1024, no selection glow. */
  captureProduct(): string {
    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    const pos = this.camera.position.clone(), target = this.controls.target.clone(), aspect = this.camera.aspect;
    const sel = this.selectedId;
    try {
      this.selectedId = null; this.applySelection();
      this.renderer.setSize(768, 1024, false);
      this.camera.aspect = 768 / 1024;
      this.camera.position.set(55, 140, 235);
      this.camera.lookAt(0, 117, 0);
      this.camera.updateProjectionMatrix();
      this.renderer.render(this.scene, this.camera);
      return this.renderer.domElement.toDataURL("image/png");
    } finally {
      // always put the view back, even if the export throws
      this.renderer.setSize(size.x, size.y, false);
      this.camera.aspect = aspect;
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.camera.updateProjectionMatrix();
      this.controls.update();
      this.selectedId = sel; this.applySelection();
    }
  }

  /** Renders a frame now and returns it as a PNG data URL. */
  capture(): string {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  /** Rebuilds what changed: flat meshes and textures of changed pieces, the wrap of all (it is cheap). */
  /** Man or woman dress form: rebuilds the mannequin and drapes the garment again on it. */
  setBody(body: Body) {
    if (body === this.body) return;
    this.body = body;
    this.avatarGroup.removeFromParent();
    this.avatarGroup.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
    this.avatar = makeAvatar(this.measurementsM, body);
    this.avatarGroup = avatarMesh(this.avatar);
    this.scene.add(this.avatarGroup);
    if (this.lastInput) this.update({ ...this.lastInput, changed: [], texturesOnly: false });
  }

  update(input: UpdateInput): string[] {
    if (!input.texturesOnly) this.lastInput = input;
    let { pieces } = input;
    const { seams, spec, changed, texturesOnly } = input;
    const t0 = performance.now();
    this.seams = seams;
    const shown = shownPieceIds(pieces, seams);
    const all = changed.length === 0;
    const rebuilt: string[] = [];

    // removed pieces
    for (const [id, o] of this.objects) {
      if (!shown.has(id) || !pieces.some((p) => p.id === id)) {
        this.garment.remove(o.mesh);
        o.mesh.geometry.dispose(); o.material.map?.dispose(); o.material.normalMap?.dispose(); o.material.dispose();
        this.objects.delete(id);
      }
    }

    this.spec = spec;
    if (texturesOnly) {
      for (const p of pieces) {
        const o = this.objects.get(p.id);
        if (!o) continue;
        o.piece = p;
        this.setTexture(o, spec);
      }
      return [];
    }

    const placement = placePieces(pieces, seams, this.avatar, { cuff: spec.cuff });
    this.maps = placement.maps;
    this.hidden = [...placement.skipped];
    /** The map each piece ended up with (null = hidden), for pieces that ride on it. */
    const accepted = new Map<string, Mapper | null>(placement.maps);
    // hosts first, so a pocket sees whether its front was re-placed or hidden
    pieces = [...pieces].sort((a, b) => Number(!!topstitchHost(seams, a.id)) - Number(!!topstitchHost(seams, b.id)));
    for (const id of placement.skipped) {
      const pc = pieces.find((q) => q.id === id);
      console.warn(`[3d] piece "${id}" (${pc?.pattern}) has no place on the mannequin yet: skipped`);
    }

    for (const p of pieces) {
      if (!shown.has(p.id)) continue;
      let map = placement.maps.get(p.id);
      if (!map) {
        // no place on the mannequin (skipped or hidden): never leave an old mesh of it on screen
        const old = this.objects.get(p.id);
        if (old) {
          this.garment.remove(old.mesh);
          old.mesh.geometry.dispose(); old.material.map?.dispose(); old.material.normalMap?.dispose(); old.material.dispose();
          this.objects.delete(p.id);
        }
        continue;
      }
      // a piece topstitched on a host rides on the host's accepted map (snapped or not) and hides with it
      const host = topstitchHost(seams, p.id);
      if (host) {
        const hm = accepted.get(host.placeOn);
        if (hm === null) { map = undefined; }
        else if (hm) map = onHost(hm, host.at, p.bbox, 0.2);
      }
      if (!map) { const o = this.objects.get(p.id); if (o) o.mesh.visible = false; this.hidden.push(p.id); continue; }
      let o = this.objects.get(p.id);
      const geomChanged = all || changed.includes(p.id) || !o || o.piece !== p;
      if (!o || geomChanged) {
        const flat = !o || o.piece.outline !== p.outline ? buildFlatMesh(p.outline, 2) : o.flat;
        if (o) { this.garment.remove(o.mesh); o.mesh.geometry.dispose(); }
        const geo = new THREE.BufferGeometry();
        const nv = flat.flat.length / 2;
        const uv = new Float32Array(nv * 2);
        const [x0, y0, x1, y1] = p.bbox;
        for (let i = 0; i < nv; i++) {
          uv[2 * i] = (flat.flat[2 * i] - x0) / (x1 - x0);
          uv[2 * i + 1] = 1 - (flat.flat[2 * i + 1] - y0) / (y1 - y0);
        }
        geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
        geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
        geo.setIndex(new THREE.BufferAttribute(flat.tris.slice(), 1));
        const material = o?.material ?? makeFabricMaterial();
        const mesh = new THREE.Mesh(geo, material);
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.name = p.id;
        mesh.userData.pieceId = p.id;
        o = { piece: p, flat, mesh, material, rest: new Float32Array(nv * 3) };
        this.objects.set(p.id, o);
        this.garment.add(mesh);
        this.setTexture(o, spec);
        rebuilt.push(p.id);
      }
      // wrap positions (always: a changed neighbour moves seams)
      const pos = o.rest, f = o.flat.flat;
      for (let i = 0; i < f.length / 2; i++) {
        const v = map(f[2 * i], f[2 * i + 1]);
        pos[3 * i] = v.x; pos[3 * i + 1] = v.y; pos[3 * i + 2] = v.z;
      }
      // A piece that comes out torn or spiky (edges stretched past 2.2x or crushed under 0.3x): place it again
      // without seam snapping; if it is still distorted, hide it with a warning rather than show a spike.
      o.mesh.visible = true;
      // trouser legs fold round the crotch: a few more squeezed edges there are normal
      const limit = /^leg_/.test(p.pattern) ? 0.04 : 0.02;
      if (distorted(o.flat, pos, limit)) {
        const alt = placement.plain.get(p.id);
        if (alt) accepted.set(p.id, alt);
        if (alt) for (let i = 0; i < f.length / 2; i++) {
          const v = alt(f[2 * i], f[2 * i + 1]);
          pos[3 * i] = v.x; pos[3 * i + 1] = v.y; pos[3 * i + 2] = v.z;
        }
        // the collar is folded on purpose (its leaf is squeezed into a smaller angle): never hidden for that
        if (distorted(o.flat, pos, limit) && p.pattern !== "collar") {
          console.warn(`[3d] piece "${p.id}" (${p.pattern}) cannot be draped cleanly: hidden`);
          this.hidden.push(p.id);
          o.mesh.visible = false;
          accepted.set(p.id, null);
        } else console.info(`[3d] piece "${p.id}" placed without seam snapping (its seams do not match)`);
      }
      if (rebuilt.includes(p.id)) this.orient(o);
      this.setPositions(o, pos);
    }
    this.weld = new SeamWeld(this.objects, seams);   // visible pieces only
    this.finishFrame();
    this.stitches?.dispose();
    this.stitches = new Stitches([...this.objects.values()].filter((o) => o.mesh.visible), seams);
    this.garment.add(this.stitches.lines);
    this.buttons?.dispose();
    this.buttons = new Buttons(this.objects, pieces, seams, spec);
    this.garment.add(this.buttons.group);
    if (!this.userMoved) this.frame();
    this.applySelection();
    console.info(`[3d] rebuilt ${rebuilt.length} piece(s), wrapped ${this.objects.size} in ${(performance.now() - t0).toFixed(0)} ms`);
    this.onRebuilt?.(all ? [...this.objects.keys()] : rebuilt);
    return rebuilt;
  }

  /** Copies positions into a piece's mesh; call finishFrame() once all pieces are in. */
  setPositions(o: PieceObject, pos: Float32Array) {
    const attr = o.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    (attr.array as Float32Array).set(pos);
  }

  /** Seams meet, normals are computed and shared across seams, buffers marked for upload. */
  finishFrame() {
    this.weld?.weldPositions();
    for (const o of this.objects.values()) {
      const g = o.mesh.geometry;
      g.getAttribute("position").needsUpdate = true;
      g.computeVertexNormals();
    }
    this.weld?.weldNormals();
    for (const o of this.objects.values()) {
      o.mesh.geometry.getAttribute("normal").needsUpdate = true;
      o.mesh.geometry.computeBoundingSphere();
    }
    this.stitches?.update();
    this.buttons?.update();
  }

  /** Winds every triangle so its front face looks away from the body (the inside face is drawn darker). */
  private orient(o: PieceObject) {
    const P = o.rest, idx = o.mesh.geometry.index!.array as Uint32Array;
    const arms = this.avatar.arms.map((arm) => ({ j: new THREE.Vector3(...arm.joint), d: new THREE.Vector3(...arm.dir), len: arm.length }));
    let sum = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3();
    const out = new THREE.Vector3(), r = new THREE.Vector3();
    for (let i = 0; i < idx.length; i += 3) {
      a.fromArray(P, 3 * idx[i]); b.fromArray(P, 3 * idx[i + 1]); c.fromArray(P, 3 * idx[i + 2]);
      m.copy(a).add(b).add(c).divideScalar(3);
      // away from the nearest bone: the torso axis or an arm
      out.set(m.x, 0, m.z);
      let best = out.length();
      for (const arm of arms) {
        const t = Math.max(0, Math.min(arm.len + 15, r.copy(m).sub(arm.j).dot(arm.d)));
        r.copy(m).sub(arm.j).addScaledVector(arm.d, -t);
        if (r.length() < best) { best = r.length(); out.copy(r); }
      }
      sum += b.sub(a).cross(c.sub(a)).dot(out);
    }
    if (sum >= 0) return;
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    o.mesh.geometry.index!.needsUpdate = true;
  }

  /** Puts every piece back on its wrapped (no-physics) positions. */
  showRest() { for (const o of this.objects.values()) this.setPositions(o, o.rest); this.finishFrame(); }

  private setTexture(o: PieceObject, spec: Spec) {
    const old = o.material.map;
    o.material.map = makePieceTexture(o.piece, spec, () => { o.material.needsUpdate = true; });
    applyWeave(o.material, spec.fabric, o.piece.bbox);
    o.material.needsUpdate = true;
    old?.dispose();
  }

  /** Redraws the textures of these pieces (all when omitted). */
  refreshTextures(ids?: string[]) {
    if (!this.spec) return;
    for (const [id, o] of this.objects) if (!ids || ids.includes(id)) this.setTexture(o, this.spec);
  }

  setSelected(id: string | null) {
    this.selectedId = id;
    this.applySelection();
  }

  private outline: THREE.LineLoop | null = null;

  private applySelection() {
    if (this.outline) {
      this.outline.removeFromParent(); this.outline.geometry.dispose(); (this.outline.material as THREE.Material).dispose();
      this.outline = null;
    }
    for (const [id, o] of this.objects) {
      const on = id === this.selectedId;
      o.material.emissive.copy(on ? HIGHLIGHT : new THREE.Color(0));
      o.material.emissiveIntensity = on ? 0.3 : 0;
      if (on && o.mesh.visible) {
        // contour: the piece's own boundary loop, sharing its position buffer (so it follows the cloth)
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", o.mesh.geometry.getAttribute("position"));
        g.setIndex(Array.from(o.flat.boundary));
        this.outline = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: HIGHLIGHT, depthTest: false, transparent: true, opacity: 0.9 }));
        this.outline.renderOrder = 10;
        this.outline.raycast = () => {};
        this.garment.add(this.outline);
      }
    }
  }

  /** Piece id under a client point, or null. */
  pick(clientX: number, clientY: number): string | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = ray.intersectObjects(this.garment.children.filter((c) => (c as THREE.Mesh).isMesh && c.visible), false)[0];
    return (hit?.object.userData.pieceId as string | undefined) ?? null;
  }

  dispose() {
    this.disposed = true;
    this.buttons?.dispose();
    this.stitches?.dispose();
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    this.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.geometry) return;
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const mm = mat as THREE.MeshStandardMaterial;
        mm.map?.dispose(); mm.normalMap?.dispose(); mm.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

/** True when a placed piece is torn or spiky: more than 2 % of its edges stretched past 2.2x or crushed under 0.3x. */
export function distorted(flat: FlatMesh, pos: Float32Array, limit = 0.02): boolean {
  const f = flat.flat, T = flat.tris;
  let bad = 0, n = 0;
  for (let i = 0; i < T.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = T[i + k], b = T[i + ((k + 1) % 3)];
      const L0 = Math.hypot(f[2 * a] - f[2 * b], f[2 * a + 1] - f[2 * b + 1]);
      if (L0 < 1e-6) continue;
      const L = Math.hypot(pos[3 * a] - pos[3 * b], pos[3 * a + 1] - pos[3 * b + 1], pos[3 * a + 2] - pos[3 * b + 2]);
      const r = L / L0;
      n++;
      if (!(r < 2.2 && r > 0.3)) bad++;
    }
  return n > 0 && bad / n > limit;
}

/** The topstitch seam that lays this piece on a host, if any. */
function topstitchHost(seams: Seam[], id: string): { placeOn: string; at: [number, number] } | null {
  for (const s of seams) if (s.type === "topstitch" && !isSide(s.a) && s.a.piece === id) return { placeOn: s.a.placeOn, at: s.a.at };
  return null;
}
