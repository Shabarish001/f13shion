// The garment as the 3D shows it, written to a .glb for the phone (gallery and AR).
//
// The live scene is never touched: every mesh is copied into a clean export scene, in metres, standing on
// y = 0 and centred, so AR puts it on the table at real size. Phone viewers (Scene Viewer, Quick Look) are
// stricter than our renderer, so the copy only uses what they all draw:
//   - cloth: one outward mesh and one darker inward mesh per piece (glTF cannot darken a back face)
//   - buttons: the instanced meshes baked into ordinary geometry
//   - topstitching: drawn into the piece textures (phones do not draw lines)
//   - the person: the underwear and base clothes the 3D paints with a shader become real geometry (never export
//     without them), and two-sided hair and lashes get a second face (Quick Look draws one side only)
// The 3D view offers itself through registerGarmentExport(), like renderNow.ts's registerCapture().
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { usePhysics } from "../three/physics";
import type { PieceObject, ShirtView } from "../three/scene";
import { Stitches } from "../three/stitch";

export interface ExportOptions {
  /** Include the person (default: the garment alone). */
  includeBody?: boolean;
  /** Lighter body textures, for sending to phones over and over. */
  compact?: boolean;
}

export type GarmentExport = (opts?: ExportOptions) => Promise<ArrayBuffer>;

const CM = 0.01;                 // scene units are cm, glTF units are metres
const MAX_TEXTURE = 1024;        // px, longest side
const COMPACT_TEXTURE = 512;     // px, the body's textures when the file is sent to phones
const PERSON_WAIT_MS = 5000;
const INSIDE_SHADE = 0.74;       // the same darkening fabric.ts gives the inside face
const INSIDE_GAP = 0.02;         // cm between the two faces, so a viewer that draws both sides does not flicker
const DRAWING_LIFT = 0.1;        // cm a drawing's patch stands off the cloth
const SETTLE_TIMEOUT_MS = 30_000;

let current: GarmentExport | null = null;

/** The 3D view calls this on mount; the returned function unregisters it. */
export function registerGarmentExport(fn: GarmentExport): () => void {
  current = fn;
  return () => { if (current === fn) current = null; };
}

/**
 * The 3D view offers itself when it mounts. A view that has already closed is ignored: this module loads on
 * demand, and in dev React mounts the view twice, so the closed one must never replace the open one.
 */
export function registerView(view: ShirtView): () => void {
  if (!view.renderer.domElement.isConnected) return () => {};
  return registerGarmentExport((opts) => exportView(view, opts));
}

/** True when a live 3D view is registered for GLB export. */
export function hasGarmentView(): boolean {
  return current !== null;
}

/** The current garment as a .glb. Throws when no 3D view is open or it shows no garment. */
export function exportCurrentGarment(opts?: ExportOptions): Promise<ArrayBuffer> {
  if (!current) return Promise.reject(new Error("The 3D view is not open"));
  return current(opts);
}

/** Waits for the cloth to stop falling, then writes what the view shows. */
export async function exportView(view: ShirtView, opts: ExportOptions = {}): Promise<ArrayBuffer> {
  // a change of design first blends into its new shape; only then does the cloth start to fall
  await new Promise((resolve) => setTimeout(resolve, view.morphSeconds * 1000 + 100));
  await settled();
  if (opts.includeBody) await personLoaded(view);
  if (!view.renderer.domElement.isConnected) throw new Error("The 3D view is not open");
  const { scene, dispose } = buildExportScene(view, opts);
  try {
    const out = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true, maxTextureSize: MAX_TEXTURE });
    return out as ArrayBuffer;
  } finally {
    dispose();
  }
}

/** The realistic person arrives a moment after the view or a body change; until then there is the dress form. */
async function personLoaded(view: ShirtView) {
  const until = Date.now() + PERSON_WAIT_MS;
  while (!view.personReady && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
}

/** Resolves when physics is off, settled or failed (or after a timeout: then the cloth is exported as it is). */
function settled(): Promise<void> {
  const busy = () => usePhysics.getState().status === "running";
  if (!busy()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); off(); resolve(); };
    const timer = setTimeout(() => { console.warn("[ar] the cloth is still moving: exporting it as it is"); done(); }, SETTLE_TIMEOUT_MS);
    const off = usePhysics.subscribe(() => { if (!busy()) done(); });
  });
}

/** Copies of the visible garment (and, if asked, the dress form), ready for the exporter. */
function buildExportScene(view: ShirtView, opts: ExportOptions): { scene: THREE.Scene; dispose: () => void } {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.name = "garment";
  scene.add(root);
  const owned: { dispose(): void }[] = [];
  const textures = new TextureCopies(owned);
  const pieces = new Map<THREE.Object3D, PieceObject>([...view.objects.values()].map((o) => [o.mesh, o]));

  view.scene.updateMatrixWorld(true);
  const shown: THREE.Mesh[] = [];
  view.garment.traverseVisible((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;                       // lines (stitches, selection outline) are handled elsewhere
    shown.push(mesh);
  });
  // pieces first: what rides on them (the hem bands) then shares their exported picture instead of adding one
  shown.sort((a, b) => Number(pieces.has(b)) - Number(pieces.has(a)));
  for (const mesh of shown) {
    const piece = pieces.get(mesh);
    if (mesh.name.startsWith("graphic:")) addDrawing(root, mesh, textures, owned);
    else if (piece) addPiece(root, view, piece, textures, owned);
    else if ((mesh as THREE.InstancedMesh).isInstancedMesh) addInstances(root, mesh as THREE.InstancedMesh, textures, owned);
    else addPlain(root, mesh, textures, owned);
  }
  if (!root.children.length) throw new Error("The 3D view shows no garment yet");
  if (opts.includeBody) {
    // the realistic person once it has loaded and only if it comes out dressed; otherwise the dress form
    const light = opts.compact ? new TextureCopies(owned, COMPACT_TEXTURE, "image/jpeg") : textures;
    const person = view.scene.getObjectByName("person");
    const body = person && hasUnderwear(person) ? person : view.scene.getObjectByName("avatar");
    if (person && body !== person) console.warn("[ar] cannot tell how this person's underwear is drawn: exporting the dress form");
    body?.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) addPlain(root, node as THREE.Mesh, light, owned);
    });
  }

  // cm to metres, standing on the floor (y = 0), centred
  const box = new THREE.Box3();
  for (const child of root.children) {
    const g = (child as THREE.Mesh).geometry;
    g.computeBoundingBox();
    box.union(g.boundingBox!);
  }
  const c = box.getCenter(new THREE.Vector3());
  const toMetres = new THREE.Matrix4().makeScale(CM, CM, CM).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z));
  const moved = new Set<THREE.BufferAttribute>();    // the two faces of a piece share their position buffer
  for (const child of root.children) {
    const g = (child as THREE.Mesh).geometry;
    const pos = g.getAttribute("position") as THREE.BufferAttribute;
    if (!moved.has(pos)) { pos.applyMatrix4(toMetres); moved.add(pos); }
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }
  return { scene, dispose: () => { for (const o of owned) o.dispose(); } };
}

/** One pattern piece: its outward face and its darker inward face. */
function addPiece(root: THREE.Group, view: ShirtView, o: PieceObject, textures: TextureCopies, owned: { dispose(): void }[]) {
  const source = o.mesh.geometry;
  const P = world(source.getAttribute("position") as THREE.BufferAttribute, o.mesh.matrixWorld);
  const N = normals(source.getAttribute("normal") as THREE.BufferAttribute, o.mesh.matrixWorld);
  const uv = (source.getAttribute("uv") as THREE.BufferAttribute).clone();
  const index = source.index!.array;

  const map = textures.stitched(o, view);
  const outward = fabricCopy(o.material, map, textures);
  outward.name = `${o.piece.id}_outside`;
  const inward = outward.clone();
  inward.name = `${o.piece.id}_inside`;
  inward.color.multiplyScalar(INSIDE_SHADE);

  const outG = geometry(new THREE.BufferAttribute(P, 3), new THREE.BufferAttribute(N, 3), uv, index);
  // the inside: the same cloth, a hair under it, wound and lit the other way round
  const inP = new Float32Array(P.length), inN = new Float32Array(N.length);
  for (let i = 0; i < P.length; i++) { inP[i] = P[i] - N[i] * INSIDE_GAP; inN[i] = -N[i]; }
  const inG = geometry(new THREE.BufferAttribute(inP, 3), new THREE.BufferAttribute(inN, 3), uv, reversed(index));

  for (const [g, m, name] of [[outG, outward, o.piece.id], [inG, inward, `${o.piece.id}_inside`]] as const) {
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    root.add(mesh);
    owned.push(g, m);
  }
}

/**
 * A drawing's sharp patch (graphics.ts): only the corners it uses, lifted a millimetre off the cloth so phones
 * never flicker between the two, cut out by its alpha.
 */
function addDrawing(root: THREE.Group, source: THREE.Mesh, textures: TextureCopies, owned: { dispose(): void }[]) {
  const g = source.geometry, m = source.material as THREE.MeshPhysicalMaterial, index = g.index?.array;
  if (!index?.length || !m.map?.image) return;
  const P = g.getAttribute("position") as THREE.BufferAttribute, N = g.getAttribute("normal") as THREE.BufferAttribute, U = g.getAttribute("uv") as THREE.BufferAttribute;
  const used = new Map<number, number>();
  const corners = Array.from(index, (v) => { let k = used.get(v); if (k === undefined) { k = used.size; used.set(v, k); } return k; });
  const position = new Float32Array(used.size * 3), normal = new Float32Array(used.size * 3), uv = new Float32Array(used.size * 2);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(source.matrixWorld);
  for (const [v, k] of used) {
    n.fromBufferAttribute(N, v).applyMatrix3(nm).normalize();
    p.fromBufferAttribute(P, v).applyMatrix4(source.matrixWorld).addScaledVector(n, DRAWING_LIFT).toArray(position, 3 * k);
    n.toArray(normal, 3 * k);
    uv[2 * k] = U.getX(v);
    uv[2 * k + 1] = U.getY(v);
  }
  const out = geometry(new THREE.BufferAttribute(position, 3), new THREE.BufferAttribute(normal, 3), new THREE.BufferAttribute(uv, 2), corners);
  const material = new THREE.MeshStandardMaterial({ name: "drawing", map: textures.copy(m.map, true), alphaTest: 0.35, roughness: m.roughness, metalness: 0 });
  if (m.normalMap?.image) {            // embroidery: the stitches' relief
    material.normalMap = textures.normalMap(m.normalMap);
    material.normalScale.set(m.normalScale.x, -m.normalScale.y);
  }
  const mesh = new THREE.Mesh(out, material);
  mesh.name = source.name;
  root.add(mesh);
  owned.push(out, material);
}

/** Buttons and their holes: one ordinary mesh per instanced mesh and material. */
function addInstances(root: THREE.Group, inst: THREE.InstancedMesh, textures: TextureCopies, owned: { dispose(): void }[]) {
  if (!inst.count) return;
  const g = inst.geometry;
  const materials = Array.isArray(inst.material) ? inst.material : [inst.material];
  const groups = Array.isArray(inst.material) ? g.groups : [{ start: 0, count: g.index ? g.index.count : g.getAttribute("position").count, materialIndex: 0 }];
  const index = g.index ? g.index.array : Uint32Array.from({ length: g.getAttribute("position").count }, (_, i) => i);
  const m = new THREE.Matrix4();
  for (const group of groups) {
    // only the vertices this group draws
    const remap = new Map<number, number>();
    const local: number[] = [];
    for (let i = group.start; i < group.start + group.count; i++) {
      const v = index[i];
      let k = remap.get(v);
      if (k === undefined) { k = remap.size; remap.set(v, k); }
      local.push(k);
    }
    const used = [...remap.keys()], nv = used.length;
    const P = new Float32Array(inst.count * nv * 3), N = new Float32Array(inst.count * nv * 3);
    const uvSource = g.getAttribute("uv") as THREE.BufferAttribute | undefined;
    const U = uvSource ? new Float32Array(inst.count * nv * 2) : null;
    const I: number[] = [];
    for (let n = 0; n < inst.count; n++) {
      inst.getMatrixAt(n, m);
      m.premultiply(inst.matrixWorld);
      const nm = new THREE.Matrix3().getNormalMatrix(m);
      const p = new THREE.Vector3();
      used.forEach((v, k) => {
        const at = (n * nv + k) * 3;
        p.fromBufferAttribute(g.getAttribute("position") as THREE.BufferAttribute, v).applyMatrix4(m).toArray(P, at);
        p.fromBufferAttribute(g.getAttribute("normal") as THREE.BufferAttribute, v).applyMatrix3(nm).normalize().toArray(N, at);
        if (U && uvSource) { U[(n * nv + k) * 2] = uvSource.getX(v); U[(n * nv + k) * 2 + 1] = uvSource.getY(v); }
      });
      // a mirrored placement turns the triangles inside out: wind them back
      const flip = m.determinant() < 0;
      for (let i = 0; i < local.length; i += 3)
        I.push(n * nv + local[i], n * nv + local[flip ? i + 2 : i + 1], n * nv + local[flip ? i + 1 : i + 2]);
    }
    const out = geometry(new THREE.BufferAttribute(P, 3), new THREE.BufferAttribute(N, 3), U ? new THREE.BufferAttribute(U, 2) : null, I);
    const material = plainCopy(materials[group.materialIndex ?? 0], textures);
    const mesh = new THREE.Mesh(out, material);
    mesh.name = "buttons";
    root.add(mesh);
    owned.push(out, material);
  }
}

/** Any other mesh (the person, the dress form, or whatever the 3D adds later): copied in world space. */
function addPlain(root: THREE.Group, source: THREE.Mesh, textures: TextureCopies, owned: { dispose(): void }[]) {
  const g = source.geometry;
  if (!g.getAttribute("position")) return;
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  const materials = Array.isArray(source.material) ? source.material : [source.material];
  if ((g.getAttribute("under") || g.getAttribute("cover")) && !Array.isArray(source.material)) {
    // painted clothes (people.ts): cut them out as real geometry, in the colours its skin shader uses
    for (const layer of skinLayers(g)) {
      const material = layer.color
        ? new THREE.MeshStandardMaterial({ name: layer.name, color: new THREE.Color().setRGB(...layer.color), roughness: 0.85 })
        : plainCopy(materials[0], textures);
      addCopy(root, source, layer.geometry, [material], false, owned);
      layer.geometry.dispose();
    }
    return;
  }
  addCopy(root, source, g, materials.map((m) => plainCopy(m, textures)), materials.some((m) => m.side === THREE.DoubleSide), owned);
}

/** One geometry of a mesh, in world space, with its export materials; a second face when it shows both sides. */
function addCopy(root: THREE.Group, source: THREE.Mesh, g: THREE.BufferGeometry, materials: THREE.Material[], twoSided: boolean, owned: { dispose(): void }[]) {
  const position = g.getAttribute("position") as THREE.BufferAttribute;
  const uv = g.getAttribute("uv") as THREE.BufferAttribute | undefined;
  const index = g.index ? g.index.array : Uint32Array.from({ length: position.count }, (_, i) => i);
  const mirrored = source.matrixWorld.determinant() < 0;
  const grouped = materials.length > 1;
  // colours painted on the corners (the shoes) travel only when a material draws with them
  const paint = materials.some((m) => m.vertexColors) ? (g.getAttribute("color") as THREE.BufferAttribute | undefined) : undefined;
  let out = geometry(
    new THREE.BufferAttribute(world(position, source.matrixWorld), 3),
    new THREE.BufferAttribute(normals(g.getAttribute("normal") as THREE.BufferAttribute, source.matrixWorld), 3),
    uv ? uv.clone() : null,
    mirrored ? reversed(index) : index,
  );
  if (paint) out.setAttribute("color", paint.clone());
  if (!g.index && !grouped) {
    // every triangle brought its own corners (the person's creased normals): write each shared corner once
    const shared = mergeVertices(out);
    out.dispose();
    out = geometry(shared.getAttribute("position") as THREE.BufferAttribute, shared.getAttribute("normal") as THREE.BufferAttribute,
      (shared.getAttribute("uv") as THREE.BufferAttribute | undefined) ?? null, shared.index!.array);
    if (paint) out.setAttribute("color", shared.getAttribute("color"));
  }
  if (grouped) for (const gr of g.groups) out.addGroup(gr.start, gr.count, gr.materialIndex);
  const faces = [out];
  if (twoSided && !grouped) {
    const P = (out.getAttribute("position") as THREE.BufferAttribute).array as Float32Array;
    const N = (out.getAttribute("normal") as THREE.BufferAttribute).array as Float32Array;
    const backP = new Float32Array(P.length), backN = new Float32Array(N.length);
    for (let i = 0; i < P.length; i++) { backP[i] = P[i] - N[i] * INSIDE_GAP; backN[i] = -N[i]; }
    const back = geometry(new THREE.BufferAttribute(backP, 3), new THREE.BufferAttribute(backN, 3),
      (out.getAttribute("uv") as THREE.BufferAttribute | undefined) ?? null, reversed(out.index!.array));
    if (paint) back.setAttribute("color", out.getAttribute("color"));
    faces.push(back);
  }
  for (const face of faces) {
    const mesh = new THREE.Mesh(face, grouped ? materials : materials[0]);
    mesh.name = source.name || "part";
    root.add(mesh);
    owned.push(face);
  }
  owned.push(...materials);
}

/** True when we know the person comes out dressed: painted underwear we can cut out, or a mesh of its own. */
function hasUnderwear(person: THREE.Object3D): boolean {
  let found = false;
  person.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const under = m.geometry.getAttribute("under") as THREE.BufferAttribute | undefined;
    if (under && (under.array as Float32Array).some((v) => v >= 1)) found = true;
    if (/_underwear$/.test((m.material as THREE.Material).name)) found = true;
  });
  return found;
}

/** One flat-coloured part of the person (colour in linear RGB), or the bare skin when it has no colour. */
interface SkinLayer { name: string; color: [number, number, number] | null; geometry: THREE.BufferGeometry }

/** A corner while cutting: x y z, nx ny nz, u v, under, cover, cover red, green, blue. */
const UNDER = 8, COVER = 9, PAINT = 10;

/**
 * The skin cut along the level sets of people.ts: the base clothes ("cover", on top; edge band below 0.8) and the
 * underwear ("under"; edge band below 1) become their own pieces, the rest stays skin. Triangles that cross a level
 * are cut there, so the edges stay clean curves. The colours are the shader's.
 */
function skinLayers(source: THREE.BufferGeometry): SkinLayer[] {
  const g = source.index ? source.toNonIndexed() : source;
  const P = g.getAttribute("position"), N = g.getAttribute("normal"), U = g.getAttribute("uv");
  const under = g.getAttribute("under"), cover = g.getAttribute("cover"), paint = g.getAttribute("coverColor");
  const layers = new Map<string, { color: SkinLayer["color"]; name: string; data: number[] }>();
  const cut = (polygon: number[][], at: number, level: number, above: boolean) => {
    const out: number[][] = [];
    polygon.forEach((a, i) => {
      const b = polygon[(i + 1) % polygon.length];
      const da = (a[at] - level) * (above ? 1 : -1), db = (b[at] - level) * (above ? 1 : -1);
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) { const t = da / (da - db); out.push(a.map((x, k) => x + (b[k] - x) * t)); }
    });
    return out;
  };
  const put = (name: string, color: SkinLayer["color"], polygon: number[][]) => {
    if (polygon.length < 3) return;
    const key = `${name} ${color?.map((c) => c.toFixed(3)).join(",") ?? ""}`;
    let layer = layers.get(key);
    if (!layer) layers.set(key, (layer = { name, color, data: [] }));
    for (let k = 1; k + 1 < polygon.length; k++) for (const corner of [polygon[0], polygon[k], polygon[k + 1]]) for (let i = 0; i < 8; i++) layer.data.push(corner[i]);
  };
  const shorts = (k: number): [number, number, number] => [0.055 * k, 0.055 * k, 0.06 * k];
  for (let i = 0; i + 2 < P.count; i += 3) {
    const triangle = [i, i + 1, i + 2].map((v) => [
      P.getX(v), P.getY(v), P.getZ(v), N.getX(v), N.getY(v), N.getZ(v), U ? U.getX(v) : 0, U ? U.getY(v) : 0,
      under ? under.getX(v) : -10, cover ? cover.getX(v) : -10, paint ? paint.getX(v) : 0, paint ? paint.getY(v) : 0, paint ? paint.getZ(v) : 0,
    ] as number[]);
    // the base clothes, on top: one colour per triangle, that of its most covered corner
    const most = triangle.reduce((a, b) => (b[COVER] > a[COVER] ? b : a));
    const colour = (k: number) => [most[PAINT] * k, most[PAINT + 1] * k, most[PAINT + 2] * k] as [number, number, number];
    put("clothes", colour(0.8), cut(cut(triangle, COVER, 0, true), COVER, 0.8, false));
    put("clothes", colour(1), cut(triangle, COVER, 0.8, true));
    // what they leave bare: skin, and the underwear on it
    const bare = cut(triangle, COVER, 0, false);
    if (bare.length < 3) continue;
    put("skin", null, cut(bare, UNDER, 0, false));
    put("underwear", shorts(0.75), cut(cut(bare, UNDER, 0, true), UNDER, 1, false));
    put("underwear", shorts(1), cut(bare, UNDER, 1, true));
  }
  if (g !== source) g.dispose();
  return [...layers.values()].filter((l) => l.data.length).map(({ name, color, data }) => {
    const n = data.length / 8, position = new Float32Array(n * 3), normal = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    for (let v = 0; v < n; v++) {
      for (let k = 0; k < 3; k++) { position[3 * v + k] = data[8 * v + k]; normal[3 * v + k] = data[8 * v + 3 + k]; }
      uv[2 * v] = data[8 * v + 6];
      uv[2 * v + 1] = data[8 * v + 7];
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    if (U) geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    return { name, color, geometry };
  });
}

/** A geometry with nothing but what the viewer reads; 16-bit indices when they fit. */
function geometry(position: THREE.BufferAttribute, normal: THREE.BufferAttribute, uv: THREE.BufferAttribute | null, index: ArrayLike<number>): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", position);
  g.setAttribute("normal", normal);
  if (uv) g.setAttribute("uv", uv);
  const Index = position.count < 65535 ? Uint16Array : Uint32Array;
  g.setIndex(new THREE.BufferAttribute(Index.from(index), 1));
  return g;
}

function world(attribute: THREE.BufferAttribute, matrix: THREE.Matrix4): Float32Array {
  const out = new Float32Array(attribute.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < attribute.count; i++) v.fromBufferAttribute(attribute, i).applyMatrix4(matrix).toArray(out, 3 * i);
  return out;
}

function normals(attribute: THREE.BufferAttribute, matrix: THREE.Matrix4): Float32Array {
  const out = new Float32Array(attribute.count * 3), v = new THREE.Vector3();
  const nm = new THREE.Matrix3().getNormalMatrix(matrix);
  for (let i = 0; i < attribute.count; i++) {
    v.fromBufferAttribute(attribute, i).applyMatrix3(nm).normalize();
    if (!(v.lengthSq() > 0.5)) v.set(0, 0, 1);        // a degenerate vertex still needs a unit normal
    v.toArray(out, 3 * i);
  }
  return out;
}

function reversed(index: ArrayLike<number>): Uint32Array {
  const out = Uint32Array.from(index);
  for (let i = 0; i < out.length; i += 3) { const t = out[i + 1]; out[i + 1] = out[i + 2]; out[i + 2] = t; }
  return out;
}

/** The cloth material as glTF can say it. */
function fabricCopy(m: THREE.MeshPhysicalMaterial, map: THREE.Texture | null, textures: TextureCopies): THREE.MeshPhysicalMaterial {
  const out = new THREE.MeshPhysicalMaterial({
    side: THREE.FrontSide, color: m.color.clone(), map, roughness: m.roughness, metalness: m.metalness,
    // glTF has no sheen strength: it goes into the sheen colour
    sheen: m.sheen > 0 ? 1 : 0, sheenColor: m.sheenColor.clone().multiplyScalar(m.sheen), sheenRoughness: m.sheenRoughness,
  });
  if (m.normalMap) {
    out.normalMap = textures.normalMap(m.normalMap);
    // negative y: the green channel is already flipped in the copy, so the exporter leaves the image alone
    out.normalScale.set(m.normalScale.x, -m.normalScale.y);
  }
  return out;
}

/** Buttons, the person, the dress form: colour, shine, picture, and the holes the picture cuts. */
function plainCopy(source: THREE.Material, textures: TextureCopies): THREE.MeshStandardMaterial {
  const m = source as THREE.MeshPhysicalMaterial;
  const cutout = m.transparent || m.alphaTest > 0;      // hair, lashes, eyes: the picture's holes must survive
  const map = m.map ? textures.copy(m.map, cutout) : null;
  const base = {
    side: THREE.FrontSide, color: m.color?.clone() ?? new THREE.Color(0xffffff), map, roughness: m.roughness ?? 0.8, metalness: m.metalness ?? 0,
    transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, vertexColors: m.vertexColors,
  };
  if (!m.isMeshPhysicalMaterial) return new THREE.MeshStandardMaterial(base);
  return new THREE.MeshPhysicalMaterial({
    ...base, clearcoat: m.clearcoat, clearcoatRoughness: m.clearcoatRoughness, specularIntensity: m.specularIntensity,
    sheen: m.sheen > 0 ? 1 : 0, sheenColor: m.sheenColor.clone().multiplyScalar(m.sheen), sheenRoughness: m.sheenRoughness,
  });
}

/** Export textures: at most MAX_TEXTURE px, the same source image written once, stitches drawn on the cloth. */
class TextureCopies {
  private plain = new Map<THREE.Texture, THREE.Texture>();
  private flipped = new Map<unknown, HTMLCanvasElement>();
  constructor(private owned: { dispose(): void }[], private max = MAX_TEXTURE, private mimeType?: string) {}

  copy(source: THREE.Texture, keepAlpha = false): THREE.Texture {
    let t = this.plain.get(source);
    if (!t) {
      t = this.keep(source, canvasOf(source.image as CanvasImageSource & Size, this.max));
      if (this.mimeType && !keepAlpha) t.userData.mimeType = this.mimeType;
      this.plain.set(source, t);
    }
    return t;
  }

  /** The piece's own texture with its topstitching drawn on it. */
  stitched(o: PieceObject, view: ShirtView): THREE.Texture | null {
    const source = o.material.map;
    if (!source?.image) return null;
    const canvas = canvasOf(source.image as CanvasImageSource & Size);
    drawStitches(canvas, o, view);
    const stitched = this.keep(source, canvas);
    this.plain.set(source, stitched);
    return stitched;
  }

  /** A weave normal map with the green channel flipped; pieces that share a weave share one image. */
  normalMap(source: THREE.Texture): THREE.Texture {
    const image = source.image as CanvasImageSource & Size;
    let canvas = this.flipped.get(image);
    if (!canvas) {
      canvas = canvasOf(image);
      const g = canvas.getContext("2d")!;
      const data = g.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 1; i < data.data.length; i += 4) data.data[i] = 255 - data.data[i];
      g.putImageData(data, 0, 0);
      this.flipped.set(image, canvas);
    }
    return this.keep(source, canvas);
  }

  private keep(source: THREE.Texture, canvas: HTMLCanvasElement): THREE.Texture {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = source.colorSpace;
    t.wrapS = source.wrapS;
    t.wrapT = source.wrapT;
    t.flipY = source.flipY;
    t.repeat.copy(source.repeat);
    t.offset.copy(source.offset);
    this.owned.push(t);
    return t;
  }
}

type Size = { width: number; height: number };

function canvasOf(image: CanvasImageSource & Size, max = MAX_TEXTURE): HTMLCanvasElement {
  const k = Math.min(1, max / Math.max(image.width, image.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(image.width * k));
  c.height = Math.max(1, Math.round(image.height * k));
  c.getContext("2d", { willReadFrequently: true })!.drawImage(image, 0, 0, c.width, c.height);
  return c;
}

/** Stitches asked to ride on the flat piece (x, y, 0) give their dashes in pattern cm: draw those. */
function drawStitches(canvas: HTMLCanvasElement, o: PieceObject, view: ShirtView) {
  const f = o.flat.flat, flat = new Float32Array((f.length / 2) * 3);
  for (let i = 0; i < f.length / 2; i++) { flat[3 * i] = f[2 * i]; flat[3 * i + 1] = f[2 * i + 1]; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(flat, 3));
  const stitches = new Stitches([{ ...o, mesh: new THREE.Mesh(geo) }], view.seams);
  const seg = stitches.dashSegments();   // thread dashes as point pairs (C, 3D cloth: stitch.ts)
  const dashes = { count: seg.length / 3, getX: (i: number) => seg[3 * i], getY: (i: number) => seg[3 * i + 1] };
  const [x0, y0, x1, y1] = o.piece.bbox;
  const sx = canvas.width / (x1 - x0), sy = canvas.height / (y1 - y0);
  const g = canvas.getContext("2d")!;
  g.save();
  g.strokeStyle = "rgba(0, 0, 0, 0.24)";
  g.lineWidth = Math.max(1, 0.1 * sx);
  g.beginPath();
  for (let i = 0; i + 1 < dashes.count; i += 2) {
    g.moveTo((dashes.getX(i) - x0) * sx, (dashes.getY(i) - y0) * sy);
    g.lineTo((dashes.getX(i + 1) - x0) * sx, (dashes.getY(i + 1) - y0) * sy);
  }
  g.stroke();
  g.restore();
  stitches.dispose();
  geo.dispose();
}
