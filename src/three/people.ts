// Realistic man and woman under the garment: MakeHuman bodies made with MPFB2 (CC0 assets, see models/README.md).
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
const FREE = /^(head|hand_|thumb_|index_|middle_|ring_|pinky_|foot_|ball_)/i;
/** The body's own skin (and the underwear painted on it): the only meshes fitted to the shapes. */
const isBody = (m: THREE.Mesh) => /_(skin|underwear)$/.test((m.material as THREE.Material).name);
/** How far inside the collision shapes the clamped skin ends (cm). */
const INSET = 1.0;

export interface Pose {
  /** Extra rotation of each named bone (local, applied after the A pose), in radians: [x, y, z]. */
  bones?: Record<string, [number, number, number]>;
}

/** Bakes the person, posed and fitted to the dress form `av`, as a group of static meshes in cm. */
/** The base clothes worn under the garment (encargo 17): dark trousers and shoes under a top, a white T-shirt and
 *  shoes under a bottom, shoes alone with a dress. fitLegs: the garment covers the legs (trousers), so the leg skin
 *  is fitted inside the leg shapes; otherwise the legs keep the model's own shape. */
export interface Outfit { slimHands?: boolean; fitLegs?: boolean | "thighs" | "hips"; base?: "pants" | "tee" | "none" }

export function personGroup(gltf: GLTF, av: Avatar, pose: Pose = {}, opts: Outfit = {}): THREE.Group {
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
  const kneeY = W(`calf${sideName(1)}`).y * k + 4;
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
  // free[i]: 0 = left as modelled, else the PART it is fitted into
  const baked: { src: THREE.SkinnedMesh; pos: Float32Array; free: Uint8Array; zone: Uint8Array; fitW: Float32Array; loose: Uint8Array }[] = [];
  let zSum = 0, zN = 0;
  for (const m of meshes) {
    m.skeleton.update();
    const g = m.geometry, P = g.getAttribute("position"), n = P.count;
    const SI = g.getAttribute("skinIndex"), SW = g.getAttribute("skinWeight");
    const pos = new Float32Array(n * 3), free = new Uint8Array(n), zone = new Uint8Array(n), fitW = new Float32Array(n).fill(1), loose = new Uint8Array(n);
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
      free[i] = !isBody(m) ? 0 : /^(hand|thumb|index|middle|ring|pinky)_/.test(jn) ? !opts.slimHands ? 0 : (/_l$/.test(jn) === (flip > 0) ? HAND_L : HAND_R)
        : FREE.test(jn) ? 0 : partOf(jn);
      // where the skin is for the base clothes: its body part, or FOOT
      zone[i] = /^(foot|ball)_/.test(jn) ? FOOT : FREE.test(jn) ? 0 : partOf(jn);
      // legs keep their own shape unless the garment covers them; under a skirt only the hips and thighs are fitted
      // (the skirt falls over them), the calves stay as modelled
      // (under a top, only the seat and hips, which a shirt tail covers)
      // the fit fades out over 10 cm below its line, so the leg has no step
      if (free[i] === LEG_L || free[i] === LEG_R) {
        const line = opts.fitLegs === true ? -Infinity : opts.fitLegs === "thighs" ? kneeY : opts.fitLegs === "hips" ? av.crotchY - 2 : Infinity;
        fitW[i] = Math.max(0, Math.min(1, (v.y - (line - 10)) / 10));
        // under a skirt the calves are only kept within the skirt's room round the legs (a looser fit, below)
        if (opts.fitLegs === "thighs" && fitW[i] < 1) { fitW[i] = 1; loose[i] = 1; }
        if (fitW[i] <= 0) free[i] = 0;
      }
      if (free[i] === TORSO && Math.abs(v.y - 127) < 6) { zSum += v.z; zN++; }
    }
    baked.push({ src: m, pos, free, zone, fitW, loose });
  }
  // the chest centred on the dress form's (z = 0)
  const dz = zN ? -zSum / zN : 0;
  const p = { x: 0, y: 0, z: 0 };
  // underwear, painted on the skin by a smooth level set (positive inside), so its edges are clean curves
  const hipY = W(`thigh${sideName(1)}`).y * k, shoulderY = av.arms[0].joint[1];
  const woman = /woman|female/i.test(meshes.map((m) => (m.material as THREE.Material).name).join(" "));
  let bustY = shoulderY - 20, best = -Infinity;
  for (const { src, pos, free } of baked) {
    if (!isBody(src)) continue;
    for (let i = 0; i < free.length; i++) {
      const y = pos[3 * i + 1];
      if (free[i] === TORSO && y > shoulderY - 35 && y < shoulderY - 8 && pos[3 * i + 2] > best) { best = pos[3 * i + 2]; bustY = y; }
    }
  }
  const underwear = (x: number, y: number, part: number) => {
    if (part !== TORSO && part !== LEG_L && part !== LEG_R) return -10;
    const top = hipY + (woman ? 4.5 : 6), s = Math.abs(x);
    // briefs for her (leg openings rising to the hip), short boxers for him
    const leg = woman ? hipY - 10 + 0.9 * Math.max(0, s - 3.5) : hipY - 13;
    let f = Math.min(top - y, y - leg);
    if (woman && part === TORSO) f = Math.max(f, Math.min(y - (bustY - 7.5), bustY + 5.5 - y));
    return f;
  };
  // base clothes: one level set (positive inside) and its colour per vertex
  const ankleY = W(`foot${sideName(1)}`).y * k, waistY = hipY + 9, neckY = av.neckCenter[1] - 2;
  const PANTS = [0.07, 0.075, 0.09], TEE = [0.93, 0.93, 0.92], SHOES = [0.05, 0.045, 0.045];
  const baseCover = (x: number, y: number, z: number, part: number): [number, number[]] => {
    let f = -10, col = PANTS;
    const take = (g: number, c: number[]) => { if (g > f) { f = g; col = c; } };
    if (part === FOOT || part === LEG_L || part === LEG_R) take(ankleY + 3 - y, SHOES);
    if (opts.base === "pants" && (part === TORSO || part === LEG_L || part === LEG_R)) take(Math.min(waistY - y, y - (ankleY + 3)), PANTS);
    if (opts.base === "tee") {
      if (part === TORSO) take(Math.min(y - (hipY + 1), neckY - y), TEE);
      if (part === ARM_L || part === ARM_R) {
        const arm = av.arms.find((a) => a.side === (part === ARM_L ? 1 : -1))!;
        take(16 - Math.hypot(x - arm.joint[0], y - arm.joint[1], z - arm.joint[2]), TEE);   // short sleeves
      }
    }
    return [f, col];
  };
  for (const { src, pos, free, zone, fitW, loose } of baked) {
    const under = isBody(src) ? new Float32Array(free.length) : null;
    if (under) for (let i = 0; i < free.length; i++) under[i] = underwear(pos[3 * i], pos[3 * i + 1], zone[i]);
    const cover = isBody(src) ? new Float32Array(free.length) : null, coverColor = cover ? new Float32Array(free.length * 3) : null;
    if (cover && coverColor) for (let i = 0; i < free.length; i++) {
      const [f, c] = baseCover(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2], zone[i]);
      cover[i] = f; coverColor.set(c, 3 * i);
    }
    for (let i = 0; i < free.length; i++) {
      pos[3 * i + 2] += dz;
      if (!free[i]) continue;
      p.x = pos[3 * i]; p.y = pos[3 * i + 1]; p.z = pos[3 * i + 2];
      if (free[i] === HAND_L || free[i] === HAND_R) { if (slimWrist(av, p, free[i] === HAND_L ? 1 : -1)) { pos[3 * i] = p.x; pos[3 * i + 1] = p.y; pos[3 * i + 2] = p.z; } continue; }
      if (fitInside(av, p, free[i] as Part, loose[i] ? 3.6 : 0)) {
        const w = fitW[i];
        pos[3 * i] += (p.x - pos[3 * i]) * w; pos[3 * i + 1] += (p.y - pos[3 * i + 1]) * w; pos[3 * i + 2] += (p.z - pos[3 * i + 2]) * w;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const uv = src.geometry.getAttribute("uv");
    if (uv) g.setAttribute("uv", uv);
    g.setIndex(src.geometry.getIndex());
    if (cover && coverColor) {
      g.setAttribute("cover", new THREE.BufferAttribute(cover, 1));
      g.setAttribute("coverColor", new THREE.BufferAttribute(coverColor, 3));
    }
    if (under) {
      g.setAttribute("under", new THREE.BufferAttribute(under, 1));
      if (woman) smoothBra(pos, under, src.geometry.getIndex()!, hipY + 20);
    }
    const geo = toCreasedNormals(g, Math.PI / 2.5);
    g.dispose();
    const mat = personMaterial(src.material as THREE.MeshStandardMaterial);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = src.name;
    mesh.castShadow = true; mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

// ---------- fitting the skin inside the collision shapes ----------

const TORSO = 1, ARM_L = 2, ARM_R = 3, LEG_L = 4, LEG_R = 5, HAND_L = 6, HAND_R = 7, FOOT = 8;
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
function fitInside(av: Avatar, p: { x: number; y: number; z: number }, part: Part, grow = 0): boolean {
  const { torso, caps } = shapesOf(av, part);
  // round the armpits the cloth bridges from the body to the sleeve and can dip a little into the shapes there:
  // the skin keeps up to 2.5 cm further in
  let pit = 0;
  for (const arm of av.arms) {
    const d = Math.hypot(p.x - arm.joint[0], p.y - (arm.joint[1] - 4), p.z - arm.joint[2]);
    pit = Math.max(pit, 2.5 * Math.max(0, Math.min(1, (16 - d) / 8)));
  }
  const INS = INSET + pit - grow;
  let best = Infinity, fix: (() => void) | null = null;
  const s = torso ? sectionAt(av.torso, p.y) : null;
  if (s) {
    const A = Math.max(0.5, s.a - INS), B = Math.max(0.5, s.b - INS), dz = p.z - s.zc;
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
    const r = Math.max(0.5, c.ra + (c.rb - c.ra) * t - INS);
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
  if (t > 15) return false;
  const cx = wx + d[0] * t, cy = wy + d[1] * t, cz = wz + d[2] * t;
  const rx = p.x - cx, ry = p.y - cy, rz = p.z - cz, r = Math.hypot(rx, ry, rz);
  const R0 = arm.radius(L) - INSET;
  const R = t <= 9 ? R0 : R0 + ((t - 9) / 6) * Math.max(0, r - R0);   // eases back to the modelled hand by 12 cm
  if (r <= R || r < 1e-6) return false;
  const k = R / r;
  p.x = cx + rx * k; p.y = cy + ry * k; p.z = cz + rz * k;
  return true;
}

/**
 * Materials that do not look like plastic: skin with a soft reddish sheen (light scattered under the skin) and a
 * low specular; hair, brows and lashes cut out by their alpha (no sorting trouble); eyes glossy.
 */
function personMaterial(sm: THREE.MeshStandardMaterial): THREE.Material {
  const name = sm.name;
  if (/_skin$/.test(name)) {
    const m = new THREE.MeshPhysicalMaterial({
      name, map: sm.map, roughness: 0.52, metalness: 0, specularIntensity: 0.35,
      sheen: 0.45, sheenColor: new THREE.Color(0xff9c85), sheenRoughness: 0.55,
    });
    // the underwear: dark jersey wherever the "under" level set is positive, a crisp antialiased edge
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float under;\nvarying float vUnder;\nattribute float cover;\nattribute vec3 coverColor;\nvarying float vCover;\nvarying vec3 vCoverColor;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvUnder = under;\nvCover = cover;\nvCoverColor = coverColor;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vUnder;\nvarying float vCover;\nvarying vec3 vCoverColor;")
        .replace("#include <map_fragment>", "#include <map_fragment>\nfloat uw = smoothstep(-0.12, 0.12, vUnder);\n" +
          "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.055, 0.06) * (vUnder < 1.0 ? 0.75 : 1.0), uw);\n" +
          "float cw = smoothstep(-0.12, 0.12, vCover);\ndiffuseColor.rgb = mix(diffuseColor.rgb, vCoverColor * (vCover < 0.8 ? 0.8 : 1.0), cw);")
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, max(smoothstep(-0.12, 0.12, vUnder), smoothstep(-0.12, 0.12, vCover)));")
        .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.sheenColor *= 1.0 - max(smoothstep(-0.12, 0.12, vUnder), smoothstep(-0.12, 0.12, vCover));");
    };
    return m;
  }
  if (/_underwear$/.test(name)) return new THREE.MeshPhysicalMaterial({ name, color: sm.color, roughness: 0.85, sheen: 0.5, sheenColor: new THREE.Color(0x555560), sheenRoughness: 0.8 });
  if (/hair|brow|lash/i.test(name))
    return new THREE.MeshStandardMaterial({ name, map: sm.map, color: /woman_hair/.test(name) ? new THREE.Color(0x7a5236) : sm.color, roughness: 0.65, alphaTest: /lash/i.test(name) ? 0.3 : 0.45, side: THREE.DoubleSide });
  return new THREE.MeshPhysicalMaterial({ name, map: sm.map, color: sm.color, roughness: 0.15, clearcoat: 0.6, alphaTest: 0.3 });
}

/** Under the bra the skin is smoothed a little (fabric over the bust, no nipples showing through). */
function smoothBra(pos: Float32Array, under: Float32Array, index: THREE.BufferAttribute, minY: number) {
  const n = under.length, I = index.array;
  const on = (i: number) => under[i] > 1.2 && pos[3 * i + 1] > minY;   // inside the band, clear of its edges
  const nb: number[][] = Array.from({ length: n }, () => []);
  for (let t = 0; t < I.length; t += 3)
    for (let k = 0; k < 3; k++) { const a = I[t + k], b = I[t + ((k + 1) % 3)]; if (on(a) || on(b)) { nb[a].push(b); nb[b].push(a); } }
  for (let it = 0; it < 4; it++) {
    const next = pos.slice();
    for (let i = 0; i < n; i++) {
      if (!on(i) || !nb[i].length) continue;
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (const j of nb[i]) s += pos[3 * j + c];
        next[3 * i + c] = pos[3 * i + c] * 0.5 + (s / nb[i].length) * 0.5;
      }
    }
    pos.set(next);
  }
}
