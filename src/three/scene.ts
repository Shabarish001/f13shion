// The 3D view: renderer, soft light, floor, orbit camera, the mannequin and one mesh per pattern piece.
// 1 unit = 1 cm. Used by /dev/3d and the app's 3D panel; src/three/sync.ts feeds it from the store.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Measurements, Piece, Seam, Spec } from "../contract";
import { type Avatar, avatarMesh, makeAvatar } from "./avatar";
import { buildFlatMesh, type FlatMesh } from "./mesh";
import { makePieceTexture } from "./texture";
import { type Mapper, placePieces, shownPieceIds } from "./wrap";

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
  readonly avatar: Avatar;
  readonly garment = new THREE.Group();
  readonly objects = new Map<string, PieceObject>();
  maps = new Map<string, Mapper>();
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

  constructor(private host: HTMLElement, measurementsM: Omit<Measurements, "size">) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";

    this.scene.background = new THREE.Color(0xf3f1ed);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;

    this.camera = new THREE.PerspectiveCamera(32, 1, 5, 2000);
    this.camera.position.set(40, 135, 260);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 112, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = 60;
    this.controls.maxDistance = 600;
    this.controls.update();
    this.controls.addEventListener("start", () => { this.userMoved = true; });

    const hemi = new THREE.HemisphereLight(0xffffff, 0xd8d2c8, 0.9);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(120, 260, 180);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -120; key.shadow.camera.right = 120;
    key.shadow.camera.top = 200; key.shadow.camera.bottom = -20;
    key.shadow.camera.near = 50; key.shadow.camera.far = 600;
    key.shadow.radius = 6;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.6;
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xfff4e8, 0.5);
    fill.position.set(-160, 120, -80);
    this.scene.add(fill);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(400, 64),
      new THREE.MeshStandardMaterial({ color: 0xe7e3dc, roughness: 1 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.avatar = makeAvatar(measurementsM);
    this.scene.add(avatarMesh(this.avatar));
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
    // Narrow panels: step back so the arms stay in view, until the user moves the camera.
    if (!this.userMoved) {
      const dir = this.camera.position.clone().sub(this.controls.target).normalize();
      this.camera.position.copy(this.controls.target).addScaledVector(dir, 260 / Math.min(1, this.camera.aspect / 1.15));
    }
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

  /** Moves the camera (dev helper and screenshots). */
  setView(pos: [number, number, number], target: [number, number, number]) {
    this.userMoved = true;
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
  update({ pieces, seams, spec, changed, texturesOnly }: UpdateInput): string[] {
    const t0 = performance.now();
    this.seams = seams;
    const shown = shownPieceIds(pieces, seams);
    const all = changed.length === 0;
    const rebuilt: string[] = [];

    // removed pieces
    for (const [id, o] of this.objects) {
      if (!shown.has(id) || !pieces.some((p) => p.id === id)) {
        this.garment.remove(o.mesh);
        o.mesh.geometry.dispose(); o.material.map?.dispose(); o.material.dispose();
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

    const placement = placePieces(pieces, seams, this.avatar);
    this.maps = placement.maps;
    for (const id of placement.skipped) {
      const pc = pieces.find((q) => q.id === id);
      console.warn(`[3d] piece "${id}" (${pc?.pattern}) has no place on the mannequin yet: skipped`);
    }

    for (const p of pieces) {
      if (!shown.has(p.id)) continue;
      const map = placement.maps.get(p.id);
      if (!map) continue;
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
        geo.setIndex(new THREE.BufferAttribute(flat.tris, 1));
        const material = o?.material ?? new THREE.MeshPhysicalMaterial({
          side: THREE.DoubleSide, roughness: 0.82, metalness: 0, sheen: 0.6, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xffffff),
        });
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
      this.setPositions(o, pos);
    }
    this.applySelection();
    console.info(`[3d] rebuilt ${rebuilt.length} piece(s), wrapped ${this.objects.size} in ${(performance.now() - t0).toFixed(0)} ms`);
    this.onRebuilt?.(all ? [...this.objects.keys()] : rebuilt);
    return rebuilt;
  }

  setPositions(o: PieceObject, pos: Float32Array) {
    const attr = o.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    (attr.array as Float32Array).set(pos);
    attr.needsUpdate = true;
    o.mesh.geometry.computeVertexNormals();
    o.mesh.geometry.computeBoundingSphere();
  }

  /** Puts every piece back on its wrapped (no-physics) positions. */
  showRest() { for (const o of this.objects.values()) this.setPositions(o, o.rest); }

  private setTexture(o: PieceObject, spec: Spec) {
    const old = o.material.map;
    o.material.map = makePieceTexture(o.piece, spec, () => { o.material.needsUpdate = true; });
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
      if (on) {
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
    const hit = ray.intersectObjects(this.garment.children.filter((c) => (c as THREE.Mesh).isMesh), false)[0];
    return (hit?.object.userData.pieceId as string | undefined) ?? null;
  }

  dispose() {
    this.disposed = true;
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
