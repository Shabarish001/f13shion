// The 3D view: renderer, soft light, floor, orbit camera, the mannequin and one mesh per pattern piece.
// 1 unit = 1 cm. Used by /dev/3d and the app's 3D panel; src/three/sync.ts feeds it from the store.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Measurements, Piece, Seam, Spec } from "../contract";
import { type Avatar, type Body, avatarMesh, makeAvatar } from "./avatar";
import { loadPerson, type Outfit, type Pose, personGroup } from "./people";
import { fitMaterial, paintFit } from "./fitmap";
import { disposeGhost, sizeGhost } from "./compare";
import { Hems } from "./hem";
import { disposeGraphicMesh, type GraphicMode, graphicMeshes } from "./graphics";
import { buildFlatMesh, type FlatMesh } from "./mesh";
import { makePieceTexture } from "./texture";
import { applyWeave, makeFabricMaterial } from "./fabric";
import { SeamWeld } from "./weld";
import { Stitches } from "./stitch";
import { Buttons } from "./buttons";
import { type Mapper, shownPieceIds } from "./wrap";
import { layoutGarment } from "./layout";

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
  /** The body the pattern is drafted for: the person is shaped to its chest, waist and hip. */
  measurements?: { chest: number; neck?: number; waist?: number; hip?: number; shoulder?: number; backLength?: number; sleeve?: number; wrist?: number };
}

const HIGHLIGHT = new THREE.Color(0xff9a1f);
/** The poses of the runway (encargo 10): arms out (the A pose the garment is placed and sewn in), arms down, and
 *  arms half down with the body turned three quarters. Tested in node: no cloth inside the body, all settle. */
export type PoseName = "a" | "down" | "turn";
export const POSES: Record<PoseName, { label: string; armDeg: number; turn: number }> = {
  a: { label: "A pose", armDeg: 45, turn: 0 },
  down: { label: "Arms down", armDeg: 14, turn: 0 },   // close to the sides; trouser legs and skirts hang inside the hands
  turn: { label: "Three quarters", armDeg: 24, turn: -0.6 },
};
const HOVER = new THREE.Color(0xffffff);
const BLACK = new THREE.Color(0);


export class ShirtView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  avatar: Avatar;
  /** The dress form before it is fitted to the realistic person (the person is posed on this one). */
  private baseAvatar!: Avatar;
  body: Body = "man";
  private avatarGroup: THREE.Group;
  /** The realistic person (people.ts) once loaded; the simple dress form shows until then, or if it fails. */
  private person: THREE.Group | null = null;
  /** Show the realistic person instead of the dress form (?person=0 on /dev/3d turns it off). */
  showPerson = true;
  pose: Pose = {};
  /** Long sleeves: the person's hands are slimmed at the wrist so the cuffs close over them. */
  private outfit: Outfit = { slimHands: false, fitLegs: false, base: "pants" };
  private lastInput: UpdateInput | null = null;
  private measurementsM: Omit<Measurements, "size">;
  readonly garment = new THREE.Group();
  /** Everything that turns with a pose: the person (or dress form), the garment, the size ghost. */
  readonly stage = new THREE.Group();
  /** Current pose (encargo 10): the arms' angle from the body and the body's turn. */
  armDeg = POSES.down.armDeg;   // arms down by default (Boris): the A pose is one click away
  poseName: PoseName = "down";
  private poseAnim: { from: number; to: number; rotFrom: number; rotTo: number; t: number; bake: number } | null = null;
  /** Called when the body's shapes move (a pose): the cloth collides with the new ones. */
  onAvatar: ((av: Avatar) => boolean) | null = null;
  readonly objects = new Map<string, PieceObject>();
  maps = new Map<string, Mapper>();
  /** Pieces in the store that the 3D leaves out (no place yet, or distorted), for the debug line. */
  hidden: string[] = [];
  seams: Seam[] = [];
  spec: Spec | null = null;
  selectedIds: string[] = [];          // every lit piece (contract v2.3), the main one first
  get selectedId(): string | null { return this.selectedIds[0] ?? null; }
  hoveredId: string | null = null;
  /** Shape changes (size, piece, spec) blend from the old drape to the new one in this time (s). */
  morphSeconds = 0.4;
  /** Fit map on: the cloth shows its strain (fitmap.ts) instead of its fabric. */
  private fitMat: THREE.MeshStandardMaterial | null = null;
  private fitTick = 0;
  private wireframe = false;
  /** Compare sizes: the other size's measurements and its ghost (compare.ts). */
  private compareM: Omit<Measurements, "size"> | null = null;
  private ghost: THREE.Group | null = null;
  /** F13 graphics drawn sharp on their own patches (graphics.ts): printed or embroidered. */
  graphicMode: GraphicMode = "print";
  private decals: THREE.Mesh[] = [];
  /** Called when a rebuild starts (the physics drops its cloth: the pieces are about to change). */
  onRebuildStart: (() => void) | null = null;
  /** The blend from the old drape to the new one; the physics starts when it ends. */
  private morph: { t: number; items: { o: PieceObject; from: Float32Array }[]; changed: string[] } | null = null;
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
  private hems: Hems | null = null;
  buttons: Buttons | null = null;
  /** Called every frame before the physics (scene presets: src/three/scenes). */
  readonly tickers = new Set<(dt: number) => void>();
  /** "full": frame the whole body, head to shoes (scenes/camera.ts); "auto" does so when the garment covers the legs. */
  framing: "auto" | "full" | "garment" = "full";   // head to shoes by default (Boris)

  constructor(private host: HTMLElement, measurementsM: Omit<Measurements, "size">) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });   // captures render right before reading (C: perf)
    this.renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.VSMShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";

    // a photo studio's grey sweep: darker above, light at the floor, and the floor fading into it
    this.scene.background = studioBackdrop();
    this.scene.fog = new THREE.Fog(0xdcdcdc, 450, 1000);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmrem.dispose();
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
    const hemi = new THREE.HemisphereLight(0xffffff, 0xcfcfcf, 0.5);
    hemi.name = "rig:hemi";   // rig:* = the default studio (scenes/presets.ts restyles or hides them)
    this.scene.add(hemi);
    // a large soft key from the front, a little to the side and high (as a studio softbox), so the face and the
    // garment are evenly lit and the body leaves a soft contact shadow at its feet
    const key = new THREE.DirectionalLight(0xfffaf4, 2.4);
    key.position.set(90, 300, 260);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);   // soft VSM shadow: 1024 and 8 samples look the same, cost a quarter
    key.shadow.camera.left = -130; key.shadow.camera.right = 130;
    key.shadow.camera.top = 200; key.shadow.camera.bottom = -30;
    key.shadow.camera.near = 50; key.shadow.camera.far = 700;
    key.shadow.radius = 7;
    key.shadow.blurSamples = 8;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.4;
    key.name = "rig:key";
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xf2f5ff, 0.8);
    fill.position.set(-220, 120, 120);
    fill.name = "rig:fill";
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 1.6);
    rim.position.set(-80, 220, -260);
    rim.name = "rig:rim";
    this.scene.add(rim);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(400, 64),
      new THREE.MeshStandardMaterial({ color: 0xe2e2e2, roughness: 1 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = "rig:floor";
    this.scene.add(floor);

    this.measurementsM = measurementsM;
    this.scene.add(this.stage);
    this.avatar = this.baseAvatar = makeAvatar(measurementsM, this.body, this.armDeg);
    this.avatarGroup = avatarMesh(this.avatar);
    this.stage.add(this.avatarGroup);
    this.stage.add(this.garment);
    queueMicrotask(() => this.refreshPerson());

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
    if (this.poseAnim) this.stepPose(dt);
    for (const f of this.tickers) f(dt);
    if (this.morph) this.stepMorph(dt);
    else this.onFrame?.(dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  /** Frames the garment (or the mannequin when empty) from a three-quarter angle. */
  frame() {
    const box = new THREE.Box3();
    for (const o of this.objects.values()) { o.mesh.geometry.computeBoundingBox(); box.union(o.mesh.geometry.boundingBox!); }
    if (box.isEmpty()) box.set(new THREE.Vector3(-70, 85, -20), new THREE.Vector3(70, 165, 20));
    box.max.y = Math.max(box.max.y, 162);   // keep the mannequin's neck in frame
    // a dress or trousers (or "full" asked): head to shoes, so the legs are never cut off
    if (this.framing === "full" || (this.framing === "auto" && box.min.y < 75)) {
      const top = (this.personMeasure?.height ?? 176) + 2;
      box.min.set(Math.min(box.min.x, -40), 0, Math.min(box.min.z, -20));
      box.max.set(Math.max(box.max.x, 40), Math.max(box.max.y, top), Math.max(box.max.z, 20));
    }
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const full = box.min.y < 1;   // head to shoes: a tighter margin (the floor and the head are the frame)
    const dist = Math.max((size.y / 2) / t, (size.x / 2) / (t * this.camera.aspect)) * (full ? 1.12 : 1.3) + size.z / 2;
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
    const sel = this.selectedIds, hov = this.hoveredId, fit = !!this.fitMat, wire = this.wireframe;
    try {
      this.selectedIds = []; this.hoveredId = null; this.applySelection();
      this.setFitMap(false);   // the photo shows the fabric, not the fit map
      this.setWireframe(false);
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
      this.selectedIds = sel; this.hoveredId = hov; this.applySelection();
      this.setFitMap(fit);
      this.setWireframe(wire);
    }
  }

  /** Renders a frame now and returns it as a PNG data URL. */
  capture(): string {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  /** Rebuilds what changed: flat meshes and textures of changed pieces, the wrap of all (it is cheap). */
  /** True once the realistic person is on screen (or when it is turned off). */
  get personReady() {
    const u = this.person?.userData;
    // the person built for what is asked now (not the old one kept on screen while the new one loads), and fitted
    return !this.showPerson || (!!u && u.body === this.body && u.pose === this.pose && u.outfit === this.outfit && this.avatar !== this.baseAvatar);
  }
  /** The realistic person's group as shown (checks read its skin), or null. */
  get personObject(): THREE.Group | null { return this.person; }
  /** The person's girths as shown (cm), once it is on screen. */
  get personMeasure(): Record<string, number> | null { return (this.person?.userData.measure as Record<string, number>) ?? null; }

  /** Rebuilds the realistic person for the current body and pose (async: the model loads once per body). */
  refreshPerson() {
    const body = this.body, av = this.baseAvatar, pose = this.pose, outfit = this.outfit;
    // the old person stays on screen until the new one is ready (no flash of the dress form)
    if (!this.showPerson) {
      this.dropPerson();
      // back on the dress form: the garment is laid on its own shapes again
      if (this.avatar !== this.baseAvatar && !this.poseAnim) {
        this.avatar = this.baseAvatar;
        if (this.lastInput) this.update({ ...this.lastInput, changed: [], texturesOnly: false });
      }
      return;
    }
    loadPerson(body).then((gltf) => {
      if (this.disposed || this.body !== body || this.baseAvatar !== av || this.pose !== pose || this.outfit !== outfit || !this.showPerson) return;
      this.dropPerson();
      this.person = personGroup(gltf, av, pose, outfit);
      Object.assign(this.person.userData, { body, pose, outfit });
      this.stage.add(this.person);
      this.avatarGroup.visible = false;
      // the garment is laid out and simulated on shapes fitted to this body (the body itself is never deformed)
      const fitted = this.person.userData.fitted as Avatar | undefined;
      if (fitted && !this.poseAnim) {
        this.avatar = fitted;
        if (this.lastInput) this.update({ ...this.lastInput, changed: [], texturesOnly: false });
      }
    }).catch((e) => console.warn("[3d] realistic person not loaded, showing the dress form:", e));
  }

  private dropPerson() {
    if (!this.person) return;
    this.person.removeFromParent();
    // the textures belong to the cached model: only our geometry and materials go
    this.person.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
    this.person = null;
    this.avatarGroup.visible = true;
  }

  /** Man or woman dress form: rebuilds the mannequin and drapes the garment again on it. */
  setBody(body: Body) {
    if (body === this.body) return;
    this.body = body;
    this.avatarGroup.removeFromParent();
    this.avatarGroup.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
    this.avatar = this.baseAvatar = makeAvatar(this.measurementsM, body, this.armDeg);
    this.dropPerson();
    this.avatarGroup = avatarMesh(this.avatar);
    this.stage.add(this.avatarGroup);
    this.refreshPerson();
    if (this.lastInput) this.update({ ...this.lastInput, changed: [], texturesOnly: false });
  }

  update(input: UpdateInput): string[] {
    // a colour, print or fabric change keeps the saved input current (a later body or pose change replays it)
    if (input.texturesOnly && this.lastInput) this.lastInput = { ...this.lastInput, pieces: input.pieces, spec: input.spec };
    if (!input.texturesOnly) {
      // a new garment: the camera frames the whole body again, even after the user turned it
      if (this.lastInput && this.lastInput.spec.garment !== input.spec.garment) this.userMoved = false;
      this.lastInput = input;
      // the dress form follows the pattern's body (a dress is drafted on the women's chart: chest 90, shoulder 39,
      // neck 35), so its shoulders and neck are the person's and not the men's M
      const mm = input.measurements;
      if (mm && mm.neck && mm.shoulder && mm.wrist && mm.backLength && mm.sleeve && !this.poseAnim) {
        const next = { chest: mm.chest, neck: mm.neck, backLength: mm.backLength, shoulder: mm.shoulder, sleeve: mm.sleeve, wrist: mm.wrist };
        const cur = this.measurementsM as Record<string, number>;
        if (Object.entries(next).some(([k, v]) => cur[k] !== v)) {
          this.measurementsM = next;
          this.avatarGroup.removeFromParent();
          this.avatarGroup.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
          this.avatar = this.baseAvatar = makeAvatar(this.measurementsM, this.body, this.armDeg);
          this.avatarGroup = avatarMesh(this.avatar);
          this.avatarGroup.visible = !this.person;
          this.stage.add(this.avatarGroup);
          this.refreshPerson();
        }
      }
      // what the person wears under the garment (encargo 17), and how the skin is fitted
      const g = input.spec.garment ?? "shirt";
      const next: Outfit = {
        slimHands: false,   // the hands keep their own shape (a cuff rests on the hand, as on a real wrist)
        fitLegs: ["trousers", "shorts", "jumpsuit"].includes(g) ? true : ["skirt", "dress"].includes(g) ? "thighs" : "hips",
        base: ["skirt", "trousers", "shorts"].includes(g) ? "tee" : ["dress", "jumpsuit"].includes(g) ? "none" : "pants",
        // a collar stand sits on the dress form's neck ring: the base of the neck is brought down to it
        ...(input.pieces.some((p) => p.pattern === "collar_stand") ? { collar: true } : {}),
        ...(this.proportions ? { proportions: this.proportions } : {}),
        // the pattern's body (B derives waist and hip from the chest when they are not given)
        ...(input.measurements ? { girths: {
          chest: input.measurements.chest, neck: input.measurements.neck, waist: input.measurements.waist ?? input.measurements.chest * 0.85, hip: input.measurements.hip ?? input.measurements.chest + 2,
        } } : this.outfit.girths ? { girths: this.outfit.girths } : {}),
      };
      if (JSON.stringify(next) !== JSON.stringify(this.outfit)) { this.outfit = next; this.refreshPerson(); }
    }
    const { pieces } = input;
    const { seams, spec, changed, texturesOnly } = input;
    const t0 = performance.now();
    // what is on screen now, for the blend to the new shape
    const before = new Map<string, { nx: Float32Array; pos: Float32Array }>();
    if (!texturesOnly) {
      this.onRebuildStart?.();
      for (const [id, o] of this.objects) {
        if (!o.mesh.visible) continue;
        const f = o.flat.flat, [x0, y0, x1, y1] = o.piece.bbox, nx = new Float32Array(f.length);
        for (let i = 0; i < f.length; i += 2) { nx[i] = (f[i] - x0) / (x1 - x0 || 1); nx[i + 1] = (f[i + 1] - y0) / (y1 - y0 || 1); }
        before.set(id, { nx, pos: (o.mesh.geometry.getAttribute("position").array as Float32Array).slice() });
      }
      this.morph = null;
    }
    this.seams = seams;
    const shown = shownPieceIds(pieces, seams);
    const all = changed.length === 0;
    const rebuilt: string[] = [];
    const morphs: { o: PieceObject; from: Float32Array }[] = [];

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
      this.rebuildGraphics();
      return [];
    }

    // the whole no-physics drape (placement, fallbacks, hidden pieces, relaxation) comes from layout.ts
    const reuse = new Map([...this.objects].map(([id, o]) => [id, o]));
    const lay = layoutGarment(pieces, seams, this.avatar, { cuff: spec.cuff },
      (p) => { const o = reuse.get(p.id); return o && o.piece.outline === p.outline ? o.flat : buildFlatMesh(p.outline, 2); });
    this.maps = lay.maps;
    this.hidden = lay.hidden;
    for (const n of lay.notes) console.warn(`[3d] ${n}`);

    for (const p of pieces) {
      const L = lay.laid.get(p.id);
      if (!L) {
        // not draped (no place yet, or hidden): never leave an old mesh of it on screen
        const old = this.objects.get(p.id);
        if (old) {
          this.garment.remove(old.mesh);
          old.mesh.geometry.dispose(); old.material.map?.dispose(); old.material.normalMap?.dispose(); old.material.dispose();
          this.objects.delete(p.id);
        }
        continue;
      }
      let o = this.objects.get(p.id);
      const geomChanged = all || changed.includes(p.id) || !o || o.piece !== p || o.flat !== L.flat;
      if (!o || geomChanged) {
        const flat = L.flat;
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
        // folded pieces (collar, stand, cuffs) show both faces from outside: no darker inside on them
        const material = o?.material ?? makeFabricMaterial(!/^(collar|collar_stand|cuff|neckband|lapel)/.test(p.pattern));
        material.wireframe = this.wireframe;
        const mesh = new THREE.Mesh(geo, material);
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.name = p.id;
        mesh.userData.pieceId = p.id;
        o = { piece: p, flat, mesh, material, rest: L.rest };
        this.objects.set(p.id, o);
        this.garment.add(mesh);
        this.setTexture(o, spec);
        rebuilt.push(p.id);
      }
      o.rest = L.rest;
      o.mesh.visible = true;
      if (rebuilt.includes(p.id)) this.orient(o);
      const from = before.get(p.id);
      const start = from && morphStart(from, o);
      if (start) morphs.push({ o, from: start });
      this.setPositions(o, start ?? o.rest);
    }
    this.weld = new SeamWeld(this.objects, seams);   // visible pieces only
    this.finishFrame();
    this.stitches?.dispose();
    this.stitches = new Stitches([...this.objects.values()].filter((o) => o.mesh.visible), seams);
    this.garment.add(this.stitches.lines);
    this.hems?.dispose();
    this.hems = new Hems(this.objects.values(), seams);
    this.hems.setVisible(!this.fitMat && !this.wireframe);
    this.garment.add(this.hems.group);
    this.buttons?.dispose();
    this.buttons = new Buttons(this.objects, pieces, seams, spec);
    this.garment.add(this.buttons.group);
    if (!this.userMoved) this.frame();
    this.applySelection();
    console.info(`[3d] rebuilt ${rebuilt.length} piece(s), wrapped ${this.objects.size} in ${(performance.now() - t0).toFixed(0)} ms`);
    const changedIds = all ? [...this.objects.keys()] : rebuilt;
    if (this.compareM) this.rebuildGhost();
    this.rebuildGraphics();
    if (this.fitMat) this.paintFitMap();   // new pieces show the fit map at once
    if (morphs.length && !texturesOnly) this.morph = { t: 0, items: morphs, changed: changedIds };
    else this.onRebuilt?.(changedIds);
    return rebuilt;
  }

  /** Moves to a pose: the arms and the turn change over 1.2 s, the cloth follows with the physics. */
  setPose(name: PoseName) {
    const p = POSES[name];
    if (!p) return;
    this.poseName = name;
    this.poseAnim = { from: this.armDeg, to: p.armDeg, rotFrom: this.stage.rotation.y, rotTo: p.turn, t: 0, bake: 0 };
  }

  private stepPose(dt: number) {
    const a = this.poseAnim!;
    a.t = Math.min(1, a.t + dt / 1.2);
    const k = a.t * a.t * (3 - 2 * a.t);
    this.armDeg = a.from + (a.to - a.from) * k;
    this.stage.rotation.y = a.rotFrom + (a.rotTo - a.rotFrom) * k;
    this.avatar = this.baseAvatar = makeAvatar(this.measurementsM, this.body, this.armDeg);
    const followed = this.onAvatar?.(this.avatar) ?? false;
    // no cloth simulating (physics off or failed): the body must not move on its own, so the pose changes at once
    if (!followed && a.t < 1) { a.t = 1; this.stepPose(0); return; }
    // the person follows a few times a second (a bake costs some ms), and exactly at the end
    a.bake += dt;
    if (a.bake > 0.2 || a.t >= 1) { a.bake = 0; this.refreshPerson(); }
    if (a.t >= 1) {
      this.poseAnim = null;
      // the garment is laid out again on the posed body (sleeves along the new arms): it blends there from where
      // the cloth followed the moving arms, then the physics settles it again
      if (this.lastInput) this.update({ ...this.lastInput, changed: [], texturesOnly: false });
      if (!followed) this.finishMorph();     // and the garment is on the new pose with it
      const vis = this.avatarGroup.visible;
      this.avatarGroup.removeFromParent();
      this.avatarGroup.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
      this.avatarGroup = avatarMesh(this.avatar);
      this.avatarGroup.visible = vis;
      this.stage.add(this.avatarGroup);
    }
  }

  /** Height and inseam asked in the studio (body.ts): the person and its shapes are stretched to them (people.ts). */
  private proportions: { height: number | null; inseam: number | null } | null = null;
  setProportions(height: number | null, inseam: number | null) {
    const next = height || inseam ? { height, inseam } : null;
    if (JSON.stringify(next) === JSON.stringify(this.proportions)) return;
    this.proportions = next;
    const { proportions: _drop, ...rest } = this.outfit;
    void _drop;
    this.outfit = next ? { ...rest, proportions: next } : rest;
    this.refreshPerson();
  }

  /** True while a pose change is running. */
  get posing() { return !!this.poseAnim; }
  /** Advances a running pose change by dt (scripted screenshots step it with the cloth). */
  advancePose(dt: number) { if (this.poseAnim) this.stepPose(dt); }

  /** Ends a running blend now (scripted screenshots: a headless GPU may draw no frame to advance it). */
  finishMorph() { if (this.morph) this.stepMorph(this.morphSeconds); }

  /** One frame of the blend to the new shape; at the end the physics (if on) drops the cloth from it. */
  private stepMorph(dt: number) {
    const m = this.morph!;
    m.t = Math.min(1, m.t + dt / this.morphSeconds);
    const k = m.t * m.t * (3 - 2 * m.t);   // smoothstep
    for (const { o, from } of m.items) {
      const P = o.mesh.geometry.getAttribute("position").array as Float32Array, R = o.rest;
      for (let i = 0; i < P.length; i++) P[i] = from[i] + (R[i] - from[i]) * k;
    }
    this.finishFrame();
    if (m.t >= 1) { this.morph = null; this.onRebuilt?.(m.changed); }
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
    this.hems?.update();
    this.buttons?.update();
    if (this.fitMat && this.fitTick++ % 3 === 0) this.paintFitMap();
  }

  setGraphicMode(mode: GraphicMode) {
    if (mode === this.graphicMode) return;
    this.graphicMode = mode;
    this.rebuildGraphics();
  }

  private rebuildGraphics() {
    for (const m of this.decals) disposeGraphicMesh(m);
    this.decals = [];
    for (const o of this.objects.values()) {
      if (!o.mesh.visible || !o.piece.graphics.length) continue;
      for (const m of graphicMeshes(o, this.graphicMode, () => {})) { m.visible = !this.fitMat && !this.wireframe; this.garment.add(m); this.decals.push(m); }
    }
  }

  /** Lays another size over the garment as a ghost (null: off). */
  setCompare(m: Omit<Measurements, "size"> | null) {
    if (m === this.compareM) return;
    this.compareM = m;
    this.rebuildGhost();
  }

  private rebuildGhost() {
    if (this.ghost) { disposeGhost(this.ghost); this.ghost = null; }
    const spec = this.lastInput?.spec;
    if (!this.compareM || !spec || !this.objects.size) return;
    this.ghost = sizeGhost(spec, this.compareM, this.avatar);
    this.stage.add(this.ghost);
  }

  /** Fit map on or off (the legend lives in the panel). */
  setFitMap(on: boolean) {
    if (on === !!this.fitMat) return;
    for (const m of this.decals) m.visible = !on && !this.wireframe;
    this.hems?.setVisible(!on && !this.wireframe);
    if (on) { this.fitMat = fitMaterial(); this.fitMat.wireframe = this.wireframe; this.paintFitMap(); return; }
    for (const o of this.objects.values()) o.mesh.material = o.material;
    this.fitMat?.dispose();
    this.fitMat = null;
  }

  /** Wireframe display on or off. */
  setWireframe(on: boolean) {
    if (on === this.wireframe) return;
    this.wireframe = on;
    for (const o of this.objects.values()) o.material.wireframe = on;
    if (this.fitMat) this.fitMat.wireframe = on;
    for (const m of this.decals) m.visible = !on && !this.fitMat;
    this.hems?.setVisible(!on && !this.fitMat);
  }

  private paintFitMap() {
    for (const o of this.objects.values()) {
      if (!o.mesh.visible) continue;
      paintFit(o.mesh.geometry, o.flat, this.avatar, o.piece.pattern);
      o.mesh.material = this.fitMat!;
    }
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

  /** Drops the cloth again from the wrapped positions (same pieces; e.g. a new fabric with other physics). */
  redrape() {
    if (this.morph) return;   // the blend under way starts the physics when it ends, with the new fabric
    this.onRebuildStart?.();
    this.showRest();
    this.onRebuilt?.([...this.objects.keys()]);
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

  setSelected(ids: string | string[] | null) {
    this.selectedIds = Array.isArray(ids) ? ids : ids ? [ids] : [];
    this.applySelection();
  }

  private outlines: THREE.LineLoop[] = [];

  private applySelection() {
    for (const line of this.outlines) {
      line.removeFromParent(); line.geometry.dispose(); (line.material as THREE.Material).dispose();
    }
    this.outlines = [];
    this.applyGlow();
    for (const [id, o] of this.objects) {
      const on = this.selectedIds.includes(id);
      if (on && o.mesh.visible) {
        // contour: the piece's own boundary loop, sharing its position buffer (so it follows the cloth)
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", o.mesh.geometry.getAttribute("position"));
        g.setIndex(Array.from(o.flat.boundary));
        const line = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: HIGHLIGHT, depthTest: false, transparent: true, opacity: 0.9 }));
        line.renderOrder = 10;
        line.raycast = () => {};
        this.outlines.push(line);
        this.garment.add(line);
      }
    }
  }

  /** The piece under the cursor (interact.ts): a soft glow, under the selection's. */
  setHovered(id: string | null) {
    if (id === this.hoveredId) return;
    this.hoveredId = id;
    this.applyGlow();
  }

  private applyGlow() {
    for (const [id, o] of this.objects) {
      const sel = this.selectedIds.includes(id), hov = id === this.hoveredId;
      o.material.emissive.copy(sel ? HIGHLIGHT : hov ? HOVER : BLACK);
      o.material.emissiveIntensity = sel ? 0.3 : hov ? 0.14 : 0;
    }
  }

  /** The user is handling the garment: no framing or slow turn until they leave it alone. */
  holdStill() {
    this.userMoved = true;
    this.controls.autoRotate = false;
    clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => { this.controls.autoRotate = this.autoTurn; }, 12000);
  }

  /** Closest raycast hit on the visible garment meshes, or null. */
  pickHit(clientX: number, clientY: number): THREE.Intersection | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    return ray.intersectObjects(this.garment.children.filter((c) => (c as THREE.Mesh).isMesh && c.visible), false)[0] ?? null;
  }

  /** Piece id under a client point, or null. */
  pick(clientX: number, clientY: number): string | null {
    return (this.pickHit(clientX, clientY)?.object.userData.pieceId as string | undefined) ?? null;
  }

  dispose() {
    this.dropPerson();
    this.disposed = true;
    clearTimeout(this.idleTimer);
    this.onRebuildStart = null; this.onRebuilt = null; this.onFrame = null; this.onAvatar = null;
    this.buttons?.dispose();
    this.stitches?.dispose();
    this.hems?.dispose();
    this.weld = null;
    for (const m of this.decals) disposeGraphicMesh(m);
    this.decals = [];
    if (this.ghost) { disposeGhost(this.ghost); this.ghost = null; }
    for (const line of this.outlines) { line.removeFromParent(); line.geometry.dispose(); (line.material as THREE.Material).dispose(); }
    this.outlines = [];
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    for (const o of this.objects.values()) {
      o.material.map?.dispose(); o.material.normalMap?.dispose(); o.material.dispose();
    }
    this.fitMat?.dispose(); this.fitMat = null;
    this.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.geometry) return;
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const mm = mat as THREE.MeshStandardMaterial;
        mm.map?.dispose(); mm.normalMap?.dispose(); mm.dispose();
      }
    });
    if (this.scene.background instanceof THREE.Texture) this.scene.background.dispose();
    this.scene.background = null;
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}



/**
 * Where each vertex of a re-laid piece starts its blend: the old on-screen position of the nearest vertex at the
 * same relative place in the pattern (pieces are matched by id, so a new size or a re-drafted sleeve morphs).
 * Null when nothing moves (same mesh already at its rest).
 */
function morphStart(old: { nx: Float32Array; pos: Float32Array }, o: PieceObject): Float32Array | null {
  const f = o.flat.flat, [x0, y0, x1, y1] = o.piece.bbox, nv = f.length / 2;
  const G = 24, cells = new Map<number, number[]>();
  const key = (u: number, v: number) => Math.max(0, Math.min(G - 1, Math.floor(u * G))) * G + Math.max(0, Math.min(G - 1, Math.floor(v * G)));
  for (let j = 0; j < old.nx.length / 2; j++) {
    const k = key(old.nx[2 * j], old.nx[2 * j + 1]);
    let c = cells.get(k);
    if (!c) cells.set(k, (c = []));
    c.push(j);
  }
  const out = new Float32Array(nv * 3);
  let moved = 0;
  for (let i = 0; i < nv; i++) {
    const u = (f[2 * i] - x0) / (x1 - x0 || 1), v = (f[2 * i + 1] - y0) / (y1 - y0 || 1);
    const cu = Math.floor(u * G), cv = Math.floor(v * G);
    let best = Infinity, bj = -1;
    for (let r = 0; r < G && bj < 0; r++)
      for (let a = cu - r; a <= cu + r; a++)
        for (let b = cv - r; b <= cv + r; b++) {
          if (Math.max(Math.abs(a - cu), Math.abs(b - cv)) !== r || a < 0 || b < 0 || a >= G || b >= G) continue;
          for (const j of cells.get(a * G + b) ?? []) {
            const d = (old.nx[2 * j] - u) ** 2 + (old.nx[2 * j + 1] - v) ** 2;
            if (d < best) { best = d; bj = j; }
          }
        }
    if (bj < 0) return null;
    out[3 * i] = old.pos[3 * bj]; out[3 * i + 1] = old.pos[3 * bj + 1]; out[3 * i + 2] = old.pos[3 * bj + 2];
    moved = Math.max(moved, Math.abs(out[3 * i] - o.rest[3 * i]), Math.abs(out[3 * i + 1] - o.rest[3 * i + 1]), Math.abs(out[3 * i + 2] - o.rest[3 * i + 2]));
  }
  return moved > 0.05 ? out : null;
}

/** A studio's grey sweep as the background: mid grey above, fading to near white at the bottom of the view. */
function studioBackdrop(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 4; c.height = 256;
  const g = c.getContext("2d");
  if (g) {
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "#a9abae");
    grad.addColorStop(0.55, "#cfd0d2");
    grad.addColorStop(1, "#e6e6e6");
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
