// Realistic man and woman under the garment: Quaternius «Universal Base Characters» (CC0, see models/README.md).
// The model is only what you see. The cloth still collides with the simple shapes of avatar.ts, so the person is
// posed with its own skeleton to match them (arms 45° down, legs on the dress form's legs), scaled to the dress
// form's shoulder height and then baked into plain meshes in cm, every body vertex that sticks out of the shapes
// pulled back just inside them: the garment never shows skin poking through.
import * as THREE from "three";
import { type GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type Avatar, type Body, type Capsule, sectionAt, type V3 } from "./avatar";
import manUrl from "./models/man.glb?url";
import womanUrl from "./models/woman.glb?url";

const URLS: Record<Body, string> = { man: manUrl, woman: womanUrl };
const cache = new Map<Body, Promise<GLTF>>();

export function loadPerson(body: Body): Promise<GLTF> {
  let p = cache.get(body);
  if (!p) {
    p = new GLTFLoader().loadAsync(URLS[body]);
    p.catch(() => cache.delete(body));
    cache.set(body, p);
  }
  return p;
}

/** Joints whose skin is left as modelled (not under any garment, or not in the collision shapes). */
const FREE = /^(Head|hand_|thumb_|index_|middle_|ring_|pinky_|foot_|ball_)/;
/** How far inside the collision shapes the clamped skin ends (cm). */
const INSET = 0.4;

export interface Pose {
  /** Extra rotation of each named bone (local, applied after the A pose), in radians: [x, y, z]. */
  bones?: Record<string, [number, number, number]>;
}

/** Bakes the person, posed and fitted to the dress form `av`, as a group of static meshes in cm. */
export function personGroup(gltf: GLTF, av: Avatar, pose: Pose = {}, opts: { slimHands?: boolean } = {}): THREE.Group {
  const root = gltf.scene;
  const bones = new Map<string, THREE.Bone>();
  root.traverse((o) => { if ((o as THREE.Bone).isBone) bones.set(o.name, o as THREE.Bone); });
  // back to the rest pose (a previous bake may have moved the bones)
  for (const b of bones.values()) {
    if (!b.userData.rest) b.userData.rest = b.quaternion.clone();
    b.quaternion.copy(b.userData.rest);
  }
  root.updateMatrixWorld(true);
  const W = (n: string) => bones.get(n)!.getWorldPosition(new THREE.Vector3());

  // the dress form's sides: wearer's left is +x; find which model side that is
  const flip = W("upperarm_l").x < 0 ? -1 : 1;     // 1 when the model's _l bones are at +x
  const sideName = (side: 1 | -1) => (side * flip > 0 ? "_l" : "_r");

  // A pose: each upper arm and forearm along the dress form's arm, each thigh and shin along its leg
  const align = (name: string, child: string, dir: V3) => {
    const b = bones.get(name)!;
    const cur = W(child).sub(W(name)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(cur, new THREE.Vector3(...dir).normalize());
    const bw = b.getWorldQuaternion(new THREE.Quaternion());
    const pw = b.parent!.getWorldQuaternion(new THREE.Quaternion());
    b.quaternion.copy(pw.invert().multiply(q).multiply(bw));
    b.updateMatrixWorld(true);
  };
  for (const arm of av.arms) {
    const s = sideName(arm.side);
    align(`upperarm${s}`, `lowerarm${s}`, arm.dir);
    align(`lowerarm${s}`, `hand${s}`, arm.dir);
  }
  for (const leg of av.legs) {
    const s = sideName(leg.side);
    const d = (a: V3, b: V3): V3 => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    align(`thigh${s}`, `calf${s}`, d(leg.hip, leg.knee));
    align(`calf${s}`, `foot${s}`, d(leg.knee, leg.ankle));
  }
  for (const [name, r] of Object.entries(pose.bones ?? {})) {
    const b = bones.get(name);
    if (b) b.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)));
  }
  root.updateMatrixWorld(true);

  // metres → cm, the shoulder joint on the dress form's
  const k = av.arms[0].joint[1] / W(`upperarm${sideName(av.arms[0].side)}`).y;

  const out = new THREE.Group();
  out.name = "person";
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
  // free[i]: 0 = left as modelled, else the PART it is fitted into
  const baked: { src: THREE.SkinnedMesh; pos: Float32Array; free: Uint8Array }[] = [];
  let zSum = 0, zN = 0;
  for (const m of meshes) {
    m.skeleton.update();
    const g = m.geometry, P = g.getAttribute("position"), n = P.count;
    const SI = g.getAttribute("skinIndex"), SW = g.getAttribute("skinWeight");
    const pos = new Float32Array(n * 3), free = new Uint8Array(n);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(P, i);
      m.applyBoneTransform(i, v);
      v.applyMatrix4(m.matrixWorld).multiplyScalar(k);
      pos[3 * i] = v.x; pos[3 * i + 1] = v.y; pos[3 * i + 2] = v.z;
      // dominant joint decides whether this skin is fitted to the shapes
      let best = 0, bj = 0;
      for (let c = 0; c < 4; c++) { const w = SW.getComponent(i, c); if (w > best) { best = w; bj = SI.getComponent(i, c); } }
      const jn = m.skeleton.bones[bj]?.name ?? "";
      free[i] = !/Superhero|Retopology/i.test(m.name) ? 0 : /^(hand|thumb|index|middle|ring|pinky)_/.test(jn) ? !opts.slimHands ? 0 : (/_l$/.test(jn) === (flip > 0) ? HAND_L : HAND_R)
        : FREE.test(jn) ? 0 : partOf(jn);
      if (free[i] === TORSO && Math.abs(v.y - 127) < 6) { zSum += v.z; zN++; }
    }
    baked.push({ src: m, pos, free });
  }
  // the chest centred on the dress form's (z = 0)
  const dz = zN ? -zSum / zN : 0;
  const p = { x: 0, y: 0, z: 0 };
  for (const { src, pos, free } of baked) {
    for (let i = 0; i < free.length; i++) {
      pos[3 * i + 2] += dz;
      if (!free[i]) continue;
      p.x = pos[3 * i]; p.y = pos[3 * i + 1]; p.z = pos[3 * i + 2];
      if (free[i] === HAND_L || free[i] === HAND_R) { if (slimWrist(av, p, free[i] === HAND_L ? 1 : -1)) { pos[3 * i] = p.x; pos[3 * i + 1] = p.y; pos[3 * i + 2] = p.z; } continue; }
      if (fitInside(av, p, free[i] as Part)) { pos[3 * i] = p.x; pos[3 * i + 1] = p.y; pos[3 * i + 2] = p.z; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const uv = src.geometry.getAttribute("uv");
    if (uv) g.setAttribute("uv", uv);
    g.setIndex(src.geometry.getIndex());
    const geo = toCreasedNormals(g, Math.PI / 2.5);
    g.dispose();
    const sm = src.material as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshStandardMaterial({ map: sm.map, color: sm.color, roughness: /Eye/i.test(sm.name) ? 0.3 : 0.72, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = src.name;
    mesh.castShadow = true; mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

// ---------- fitting the skin inside the collision shapes ----------

const TORSO = 1, ARM_L = 2, ARM_R = 3, LEG_L = 4, LEG_R = 5, HAND_L = 6, HAND_R = 7;
type Part = typeof TORSO | typeof ARM_L | typeof ARM_R | typeof LEG_L | typeof LEG_R;

/** The part a joint's skin belongs to (model sides: _l is the wearer's left). */
function partOf(joint: string): Part {
  if (/^(upperarm|lowerarm)_l/.test(joint)) return ARM_L;
  if (/^(upperarm|lowerarm)_r/.test(joint)) return ARM_R;
  if (/^(thigh|calf)_l/.test(joint)) return LEG_L;
  if (/^(thigh|calf)_r/.test(joint)) return LEG_R;
  return TORSO;
}

/** Shapes a part's skin may sit in: its own, and the torso for the top of an arm or a leg. */
function shapesOf(av: Avatar, part: Part): { torso: boolean; caps: Capsule[] } {
  const side = part === ARM_L || part === LEG_L ? "left" : "right";
  // the torso's skin below the torso shape (the seat, the crotch) belongs in the thighs
  if (part === TORSO) return { torso: true, caps: av.capsules.filter((c) => c.name === "neck" || c.name.startsWith("thigh_")) };
  if (part === ARM_L || part === ARM_R) return { torso: true, caps: av.capsules.filter((c) => c.name === `upper_arm_${side}` || c.name === `forearm_${side}`) };
  return { torso: true, caps: av.capsules.filter((c) => c.name === `thigh_${side}` || c.name === `shin_${side}`) };
}

/**
 * Moves p (in place) INSET inside the nearest of its part's shapes, unless it is already inside one of them.
 * Torso skin goes back into the torso (or the neck) only, so a broad back never flares out over the arms.
 */
function fitInside(av: Avatar, p: { x: number; y: number; z: number }, part: Part): boolean {
  const { torso, caps } = shapesOf(av, part);
  let best = Infinity, fix: (() => void) | null = null;
  const s = torso ? sectionAt(av.torso, p.y) : null;
  if (s) {
    const A = Math.max(0.5, s.a - INSET), B = Math.max(0.5, s.b - INSET), dz = p.z - s.zc;
    const q = Math.sqrt((p.x / A) ** 2 + (dz / B) ** 2);
    if (q <= 1) return false;
    const d = (q - 1) * Math.sqrt(A * B);
    // arm and leg skin goes to its own capsule unless the torso is clearly nearer
    const bias = part === TORSO ? 0 : 3;
    if (d + bias < best) { best = d + bias; fix = () => { p.x /= q; p.z = s.zc + dz / q; }; }
  }
  for (const c of caps) {
    const ab = [c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]];
    const L2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
    const t = Math.max(0, Math.min(1, ((p.x - c.a[0]) * ab[0] + (p.y - c.a[1]) * ab[1] + (p.z - c.a[2]) * ab[2]) / L2));
    const cx = c.a[0] + ab[0] * t, cy = c.a[1] + ab[1] * t, cz = c.a[2] + ab[2] * t;
    const r = Math.max(0.5, c.ra + (c.rb - c.ra) * t - INSET);
    const L = Math.hypot(p.x - cx, p.y - cy, p.z - cz);
    if (L <= r) return false;
    if (L - r < best) { best = L - r; fix = () => { const k = r / L; p.x = cx + (p.x - cx) * k; p.y = cy + (p.y - cy) * k; p.z = cz + (p.z - cz) * k; }; }
  }
  if (!fix) return false;
  fix();
  return true;
}

/**
 * The heel of the hand and the thumb's root squeezed round the wrist, so a long sleeve or a cuff closes over
 * them: within 7 cm of the wrist the skin stays inside the wrist's radius, the fingers further out as modelled.
 */
function slimWrist(av: Avatar, p: { x: number; y: number; z: number }, side: 1 | -1): boolean {
  const arm = av.arms.find((a) => a.side === side);
  if (!arm) return false;
  const d = arm.dir, L = arm.length;
  const wx = arm.joint[0] + d[0] * L, wy = arm.joint[1] + d[1] * L, wz = arm.joint[2] + d[2] * L;
  const t = (p.x - wx) * d[0] + (p.y - wy) * d[1] + (p.z - wz) * d[2];
  if (t > 12) return false;
  const cx = wx + d[0] * t, cy = wy + d[1] * t, cz = wz + d[2] * t;
  const rx = p.x - cx, ry = p.y - cy, rz = p.z - cz, r = Math.hypot(rx, ry, rz);
  const R0 = arm.radius(L) - INSET;
  const R = t <= 7 ? R0 : R0 + ((t - 7) / 5) * Math.max(0, r - R0);   // eases back to the modelled hand by 12 cm
  if (r <= R || r < 1e-6) return false;
  const k = R / r;
  p.x = cx + rx * k; p.y = cy + ry * k; p.z = cz + rz * k;
  return true;
}
