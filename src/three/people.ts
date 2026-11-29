// Realistic man and woman under the garment: MakeHuman bodies made with MPFB2 (CC0 assets, see models/README.md).
// The model is only what you see. The cloth still collides with the simple shapes of avatar.ts, so the person is
// posed with its own skeleton to match them (arms 45° down, legs on the dress form's legs), scaled to the dress
// form's shoulder height and then baked into plain meshes in cm, every body vertex that sticks out of the shapes
// pulled back just inside them: the garment never shows skin poking through.
import * as THREE from "three";
import { type GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type Avatar, type Section, type Body, type Capsule, sectionAt, type V3 } from "./avatar";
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
  /** The runway walk (anim/walk.ts): each foot's pitch about x (radians, + = toes down) from flat on the floor, by
   *  dress-form side (+1 = wearer's left). The foot is turned so, and its shoe is built flat and turned with it. */
  feet?: Partial<Record<1 | -1, number>>;
}

/** Bakes the person, posed and fitted to the dress form `av`, as a group of static meshes in cm. */
/** The base clothes worn under the garment (encargo 17): dark trousers and shoes under a top, a white T-shirt and
 *  shoes under a bottom, shoes alone with a dress. fitLegs: the garment covers the legs (trousers), so the leg skin
 *  is fitted inside the leg shapes; otherwise the legs keep the model's own shape. */
export interface Outfit {
  slimHands?: boolean; fitLegs?: boolean | "thighs" | "hips"; base?: "pants" | "tee" | "none";
  /** The body the pattern is drafted for (cm): the torso is shaped to these girths. */
  girths?: { chest: number; neck?: number; waist: number; hip: number };
  /** The garment has a collar stand: the base of the neck is brought down onto the dress form's (see collarNeck). */
  collar?: boolean;
  /** Height and inseam (cm, floor to crotch) asked in the studio; a missing one keeps the model's own. */
  proportions?: { height?: number | null; inseam?: number | null };
}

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
  // the model stands with its palms down: each palm's normal in its hand bone's own frame, for relaxHands
  const palmRest = new Map<string, THREE.Vector3>();
  const footRest = new Map<string, THREE.Quaternion>();   // each foot flat on the floor (the model's own stance)
  for (const s of ["_l", "_r"]) { const f = bones.get(`foot${s}`); if (f) footRest.set(s, f.getWorldQuaternion(new THREE.Quaternion())); }
  for (const s of ["_l", "_r"]) {
    const h = bones.get(`hand${s}`);
    if (h) palmRest.set(s, new THREE.Vector3(0, -1, 0).applyQuaternion(h.getWorldQuaternion(new THREE.Quaternion()).invert()));
  }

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
  // relaxed shoulders: the model stands with its clavicles raised for the T pose; with the arms down they drop a
  // little, so the neck looks its length and the trapezius slopes (not shrugged)
  for (const side of [1, -1] as const) {
    const s = sideName(side), c = bones.get(`clavicle${s}`);
    if (!c || !bones.get(`upperarm${s}`)) continue;
    const d = W(`upperarm${s}`).sub(W(`clavicle${s}`)).normalize();
    const ax = d.clone().cross(new THREE.Vector3(0, -1, 0));
    if (ax.lengthSq() < 0.25) continue;
    turnWorld(c, new THREE.Quaternion().setFromAxisAngle(ax.normalize(), (9 * Math.PI) / 180));
  }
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
  for (const [sd, pitch] of Object.entries(pose.feet ?? {})) {
    const s = sideName(Number(sd) as 1 | -1), f = bones.get(`foot${s}`), rest = footRest.get(s);
    if (!f || !rest || pitch === undefined) continue;
    const want = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch).multiply(rest);
    f.quaternion.copy(f.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(want));
    f.updateMatrixWorld(true);
  }
  relaxHands(bones, W, av, sideName, palmRest);
  for (const [name, r] of Object.entries(pose.bones ?? {})) {
    const b = bones.get(name);
    if (b) b.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)));
  }
  root.updateMatrixWorld(true);

  // metres → cm, the shoulder joint on the dress form's
  const k = av.arms[0].joint[1] / W(`upperarm${sideName(av.arms[0].side)}`).y;

  const out = new THREE.Group();
  out.name = "person";
  out.userData.measure = null as null | Record<string, number>;
  const kneeY = W(`calf${sideName(1)}`).y * k + 4;
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
  // free[i]: 0 = left as modelled, else the PART it is fitted into
  const baked: { src: THREE.SkinnedMesh; pos: Float32Array; free: Uint8Array; zone: Uint8Array; fitW: Float32Array; loose: Uint8Array }[] = [];
  const neckZ: number[] = [];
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
      // the body keeps its own shape (encargo 17, Boris): no limb or torso is squeezed into the collision shapes;
      // those shapes are fitted to the body instead (fitAvatarToPerson). Only the hands under long sleeves are
      // slimmed at the wrist, so a cuff closes over them.
      if (free[i] !== HAND_L && free[i] !== HAND_R) free[i] = 0;
      void kneeY; void fitW; void loose;
      if (isBody(m) && zone[i] === TORSO && Math.abs(v.y - 153) < 1.5 && Math.abs(v.x) < 6) neckZ.push(v.z);
    }
    baked.push({ src: m, pos, free, zone, fitW, loose });
  }
  if (opts.girths) {
    const sh = W(`upperarm${sideName(1)}`).y * k, hipJ = W(`thigh${sideName(1)}`).y * k;
    const jaw = bones.get("head") ? W("head").y * k : sh + 22;
    out.userData.sculpt = sculptTorso(baked.filter((b) => isBody(b.src)), sh, hipJ, jaw, opts.girths);
  }
  // the neck on the dress form's neck (z = -0.5): the collar is drafted to it; the torso sections follow the body
  const dz = neckZ.length ? -0.5 - (pct(neckZ, 0.02) + pct(neckZ, 0.98)) / 2 : 0;
  const dz0 = dz;   // (the walk's shoes, where dz is a local name)
  const p = { x: 0, y: 0, z: 0 };
  // underwear, painted on the skin by a smooth level set (positive inside), so its edges are clean curves
  const hipY = W(`thigh${sideName(1)}`).y * k, shoulderY = av.arms[0].joint[1];
  const woman = /woman|female/i.test(meshes.map((m) => (m.material as THREE.Material).name).join(" "));
  let bustY = shoulderY - 20, best = -Infinity;
  for (const { src, pos, zone } of baked) {
    if (!isBody(src)) continue;
    for (let i = 0; i < zone.length; i++) {
      const y = pos[3 * i + 1];
      if (zone[i] === TORSO && y > shoulderY - 35 && y < shoulderY - 8 && pos[3 * i + 2] > best) { best = pos[3 * i + 2]; bustY = y; }
    }
  }
  const underwear = (x: number, y: number, part: number) => {
    if (part !== TORSO && part !== LEG_L && part !== LEG_R) return -10;
    const top = hipY + (woman ? 4.5 : 6), s = Math.abs(x);
    // briefs for her (leg openings rising to the hip), short boxers for him
    const leg = woman ? hipY - 10 + 0.9 * Math.max(0, s - 3.5) : hipY - 13;
    let f = Math.min(top - y, y - leg);
    // the bra only where nothing else covers the bust (under a dress or a top it would show through any gap as a dark
    // mark; the garment hides the bust anyway)
    if (woman && part === TORSO && opts.base === "tee") f = Math.max(f, Math.min(y - (bustY - 7.5), bustY + 5.5 - y));
    return f;
  };
  // base clothes: one level set (positive inside) and its colour per vertex
  const ankleY = W(`foot${sideName(1)}`).y * k, waistY = hipY + 9, neckY = av.neckCenter[1] - 2;
  const PANTS = [0.07, 0.075, 0.09], TEE = [0.93, 0.93, 0.92], SHOES = [0.9, 0.9, 0.88]   // white ankle socks above the sneakers;
  // each foot's own ankle height (both the same standing; one lifted in the walk)
  const ankleR = W(`foot${sideName(-1)}`).y * k, ankleAt = (x: number) => (x >= 0 ? ankleY : ankleR);
  const floorAnkle = Math.min(ankleY, ankleR);   // the planted foot (standing: both)
  const baseCover = (x: number, y: number, z: number, part: number): [number, number[]] => {
    let f = -10, col = PANTS;
    const ankleY = ankleAt(x);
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
  const shellCloud: { x: number; y: number; z: number; zone: number; shell?: boolean }[] = [];
  // each leg's line from the knee to the ankle (view frame) and how wide the trouser leg falls from the knee down
  const legLines = ([1, -1] as const).map((side) => {
    const sn = sideName(side);
    const kn = W(`calf${sn}`).multiplyScalar(k), an = W(`foot${sn}`).multiplyScalar(k);
    kn.z += dz; an.z += dz;
    const at = (y: number) => { const t = (y - kn.y) / (an.y - kn.y || -1); return new THREE.Vector3(kn.x + (an.x - kn.x) * t, y, kn.z + (an.z - kn.z) * t); };
    const zoneOf = kn.x > 0 ? LEG_L : LEG_R;
    const ds: number[] = [];
    for (const { src, pos, zone } of baked) {
      if (!isBody(src)) continue;
      for (let i = 0; i < zone.length; i++) {
        if (zone[i] !== zoneOf) continue;
        const y = pos[3 * i + 1];
        if (y < kn.y + 8 || y > kn.y + 14) continue;   // the lower thigh: the trouser leg falls straight from there
        const c = at(y);
        ds.push(Math.hypot(pos[3 * i] - c.x, pos[3 * i + 2] + dz - c.z));
      }
    }
    ds.sort((a, b) => a - b);
    const R = (ds[Math.floor(ds.length * 0.9)] ?? 7) + 0.8;
    return { side, knee: kn, at, R };
  }).sort((a, b) => b.knee.x - a.knee.x);   // [left (+x), right]
  for (const { src, pos, free, zone, fitW, loose } of baked) {
    const under = isBody(src) ? new Float32Array(free.length) : null;
    if (under) for (let i = 0; i < free.length; i++) under[i] = underwear(pos[3 * i], pos[3 * i + 1], zone[i]);
    const cover = isBody(src) ? new Float32Array(free.length) : null, coverColor = cover ? new Float32Array(free.length * 3) : null;
    const kind = cover ? new Uint8Array(free.length) : null;   // 1 trousers, 2 shoes (real meshes over the skin)
    if (cover && coverColor && kind) for (let i = 0; i < free.length; i++) {
      const [f, c] = baseCover(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2], zone[i]);
      cover[i] = f; coverColor.set(c, 3 * i);
      kind[i] = f > -0.4 ? (c === PANTS && opts.base === "pants" ? 1 : c === SHOES ? 2 : 0) : 0;
    }
    const neckBase = opts.collar && isBody(src) ? collarNeck(av) : null;
    for (let i = 0; i < free.length; i++) {
      pos[3 * i + 2] += dz;
      if (neckBase && zone[i] === TORSO) pos[3 * i + 1] = neckBase(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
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
    if (kind) {
      const I = src.geometry.getIndex()!.array;
      // trousers: a charcoal shell 0.6 cm off the skin, the legs falling straight from the knee (as wide as the knee
      // plus ease), so they read as cloth with its own volume, not as paint
      const straight = (i: number, q: THREE.Vector3) => {
        // a clean hem: the last row of the leg (cut from the skin in a jagged line) drops to one level over the shoe
        const ay = ankleAt(q.x), hem = q.y < ay + 6.5;
        if (hem) q.y = 6.8 + (ay - floorAnkle);
        if (zone[i] !== LEG_L && zone[i] !== LEG_R && !hem) return;
        const leg = legLines[q.x > 0 ? 0 : 1];
        if (!leg || q.y > leg.knee.y + 26) return;
        const t = Math.min(1, (leg.knee.y + 26 - q.y) / 14) ** 1.5;   // fades in from mid-thigh, full from the lower thigh down
        const c = leg.at(q.y), dx = q.x - c.x, dz2 = q.z - c.z, d = Math.hypot(dx, dz2) || 1;
        const r = d + (Math.max(d, leg.R) - d) * t;
        q.x = c.x + (dx / d) * r; q.z = c.z + (dz2 / d) * r;
      };
      const trousers = shell(pos, I, (i) => kind[i] === 1, () => 0.6, straight);
      if (trousers) {
        const m = new THREE.Mesh(trousers, new THREE.MeshPhysicalMaterial({
          name: "base_trousers", color: 0x2e3034, roughness: 0.9, sheen: 0.6, sheenColor: new THREE.Color(0x6a6e76), sheenRoughness: 0.7, side: THREE.DoubleSide,
        }));
        m.name = "base_trousers"; m.castShadow = true; m.receiveShadow = true;
        out.add(m);
        const P = trousers.getAttribute("position");
        for (let i = 0; i < P.count; i++) shellCloud.push({ x: P.getX(i), y: P.getY(i), z: P.getZ(i), zone: P.getY(i) > hipY + 2 ? TORSO : P.getX(i) > 0 ? LEG_L : LEG_R, shell: true });
      }
      // shoes: a real shoe built round each foot (a last: rounded toe, heel, flat sole, instep), not the foot's skin
      const feet: V3[][] = [[], []];
      for (let i = 0; i < kind.length; i++) {
        if (kind[i] !== 2 || pos[3 * i + 1] > 9 + (ankleAt(pos[3 * i]) - floorAnkle)) continue;
        feet[pos[3 * i] > 0 ? 0 : 1].push([pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]);
      }
      const parts = feet.map((f, n) => {
        const side = n === 0 ? 1 : -1, pitch = pose.feet?.[side];
        if (pitch === undefined || f.length < 20) return shoeGeometry(f);
        // walking: the shoe is built round the foot laid flat (turned back about its ankle), then turned with it
        const j = W(`foot${sideName(side)}`).multiplyScalar(k), c = Math.cos(-pitch), sn = Math.sin(-pitch);
        const flat = f.map(([x, y, z]): V3 => { const dy = y - j.y, dz = z - (j.z + dz0); return [x, j.y + dy * c - dz * sn, j.z + dz0 + dy * sn + dz * c]; });
        const lift = Math.min(...flat.map((p) => p[1])) - 0.3;
        for (const p of flat) p[1] -= lift;
        const g = shoeGeometry(flat);
        if (!g) return null;
        const P = g.getAttribute("position"), c2 = Math.cos(pitch), s2 = Math.sin(pitch);
        for (let i = 0; i < P.count; i++) {
          const dy = P.getY(i) + lift - j.y, dz = P.getZ(i) - (j.z + dz0);
          P.setXYZ(i, P.getX(i), j.y + dy * c2 - dz * s2, j.z + dz0 + dy * s2 + dz * c2);
        }
        g.computeVertexNormals();
        return g;
      }).filter((g): g is THREE.BufferGeometry => !!g);
      const shoes = parts.length ? mergeGeometries(parts) : null;
      parts.forEach((g) => g.dispose());
      if (shoes) {
        // white leather sneakers on a light rubber sole (vertex colours, linear), matte
        const m = new THREE.Mesh(shoes, new THREE.MeshPhysicalMaterial({
          name: "base_shoes", vertexColors: true, roughness: 0.62, sheen: 0.2, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.8, side: THREE.DoubleSide,
        }));
        m.name = "base_shoes"; m.castShadow = true; m.receiveShadow = true;
        out.add(m);
      }
    }
  }
  // the collision shapes, grown to hold this body (the garment then fits the person, not the person the garment)
  const cloud: { x: number; y: number; z: number; zone: number; shell?: boolean }[] = [];
  for (const { src, pos, zone } of baked) {
    if (!isBody(src)) continue;
    for (let i = 0; i < zone.length; i++) if (zone[i]) cloud.push({ x: pos[3 * i], y: pos[3 * i + 1], z: pos[3 * i + 2], zone: zone[i] });
  }
  const bodyCloud = [...cloud];
  cloud.push(...shellCloud);   // the base trousers are worn under the garment: the shapes hold them too
  // the person's joints in the view's frame (cm, chest centred like the skin)
  const J = (n: string): V3 => { const w = W(n).multiplyScalar(k); return [w.x, w.y, w.z + dz]; };
  const joints: Joints = {};
  for (const side of [1, -1] as const) {
    const sn = sideName(side);
    joints[side] = { shoulder: J(`upperarm${sn}`), elbow: J(`lowerarm${sn}`), wrist: J(`hand${sn}`), hip: J(`thigh${sn}`), knee: J(`calf${sn}`), ankle: J(`foot${sn}`) };
  }
  out.userData.fitted = fitAvatarToPerson(av, cloud, joints);
  // the head with its hair, as an ellipsoid round every mesh above the jaw (a hood goes up over it)
  if (bones.get("head")) {
    const jawY = W("head").y * k, xs: number[] = [], ys: number[] = [], zs: number[] = [];
    for (const { pos } of baked) for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] > jawY - 3) { xs.push(pos[i]); ys.push(pos[i + 1]); zs.push(pos[i + 2]); }
    if (xs.length > 50) {
      const mid = (v: number[]) => (pct(v, 0.005) + pct(v, 0.995)) / 2, half = (v: number[]) => (pct(v, 0.995) - pct(v, 0.005)) / 2;
      out.userData.fitted = { ...out.userData.fitted, head: { c: [mid(xs), mid(ys), mid(zs)], r: [half(xs), half(ys), half(zs)] } };
    }
  }
  // the whole height (head and hair-free crown included) and the head from crown to the jaw (the head joint)
  let top = -Infinity, bottom = Infinity;
  for (const { src, pos } of baked) if (isBody(src)) for (let i = 1; i < pos.length; i += 3) { top = Math.max(top, pos[i]); bottom = Math.min(bottom, pos[i]); }
  const jaw = bones.get("head") ? W("head").y * k : top - 23;
  out.userData.measure = { height: top - bottom, head: top - jaw, ...measurePerson(bodyCloud, joints, out.userData.sculpt) };
  // inseam: floor to crotch, the lowest skin of the torso between the legs
  let crotch = Infinity;
  for (const q of bodyCloud) if (q.zone === TORSO && Math.abs(q.x) < 3 && q.y > 40) crotch = Math.min(crotch, q.y);
  if (Number.isFinite(crotch)) out.userData.measure.inseam = crotch - bottom;
  reshape(out, opts.proportions);
  return out;
}

/**
 * Taller or shorter, longer or shorter legs: every height y of the baked person and of its collision shapes is
 * mapped by f, which scales the legs (floor to crotch) by inseam/crotch and the rest by what is left of the height,
 * blended smoothly over a few cm at the crotch (no kink). Widths are untouched (the girths stay the pattern's).
 */
function reshape(out: THREE.Group, p: Outfit["proportions"]) {
  const m = out.userData.measure as Record<string, number>, H0 = m.height, c0 = m.inseam;
  if (!p || !c0 || (!p.height && !p.inseam)) return;
  const H = p.height ?? H0, I = p.inseam ?? c0;
  if (Math.abs(H - H0) < 0.3 && Math.abs(I - c0) < 0.3) return;
  const kL = I / c0, kT = (H - I) / (H0 - c0), w = 4;
  const sp = (x: number) => w * Math.log1p(Math.exp(x / w));
  const f = (y: number) => kL * y + (kT - kL) * (sp(y - c0) - sp(-c0));
  out.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const P = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < P.count; i++) P.setY(i, f(P.getY(i)));
    P.needsUpdate = true;
    mesh.geometry.computeBoundingSphere();
  });
  const av = out.userData.fitted as Avatar | undefined;
  if (av) out.userData.fitted = reshapeAvatar(av, f);
  out.userData.measure = { ...m, height: f(H0), inseam: f(c0) };
}

/** The collision shapes with every height mapped by f. */
export function reshapeAvatar(av: Avatar, f: (y: number) => number): Avatar {
  const v = (p: V3): V3 => [p[0], f(p[1]), p[2]];
  const legs = av.legs.map((l) => { const hip = v(l.hip), knee = v(l.knee), ankle = v(l.ankle); return { ...l, hip, knee, ankle, length: len3(sub3(knee, hip)) + len3(sub3(ankle, knee)) }; });
  return {
    ...av,
    torso: { kind: "loft", sections: av.torso.sections.map((s) => ({ ...s, y: f(s.y) })) },
    capsules: av.capsules.map((c) => ({ ...c, a: v(c.a), b: v(c.b) })),
    arms: av.arms.map((a) => ({ ...a, joint: v(a.joint) })),
    legs, neckPointY: f(av.neckPointY), neckCenter: v(av.neckCenter), waistY: f(av.waistY), hipY: f(av.hipY), crotchY: f(av.crotchY),
    ...(av.head ? { head: { c: v(av.head.c), r: av.head.r } } : {}),
    ...(av.skirtEnv ? { skirtEnv: av.skirtEnv.map((s) => ({ ...s, y: f(s.y) })) } : {}),
  };
}

/** p-th percentile of a list (0..1). */
const pct = (v: number[], p: number) => { if (!v.length) return 0; const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

type Joints = Partial<Record<1 | -1, { shoulder: V3; elbow: V3; wrist: V3; hip: V3; knee: V3; ankle: V3 }>>;
const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len3 = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm3 = (a: V3): V3 => { const l = len3(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** How far the skin of `zones` stands off the segment a→b (p97, in the middle of the segment), near and far half. */
function radiusAround(cloud: { x: number; y: number; z: number; zone: number; shell?: boolean }[], zones: number[], a: V3, b: V3, floor: number,
  from = 0.1, q = 0.9): [number, number] {
  const ab = sub3(b, a), L2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const head: number[] = [], tail: number[] = [];
  for (const p of cloud) {
    if (!zones.includes(p.zone)) continue;   // (the base trousers count: a shirt tail falls over them)
    const t = ((p.x - a[0]) * ab[0] + (p.y - a[1]) * ab[1] + (p.z - a[2]) * ab[2]) / L2;
    if (t < from || t > 0.9) continue;
    const d = Math.hypot(p.x - a[0] - ab[0] * t, p.y - a[1] - ab[1] * t, p.z - a[2] - ab[2] * t);
    if (d > 16) continue;
    (t < 0.5 ? head : tail).push(d);
  }
  return [Math.max(floor, pct(head, q)), Math.max(floor * 0.8, pct(tail, q))];
}

/** A limb's axis through the middle of its flesh: the centres of its slices near each end, carried out to a and b. */
function centredAxis(cloud: { x: number; y: number; z: number; zone: number }[], zones: number[], a: V3, b: V3): [V3, V3] | null {
  const ab = sub3(b, a), L2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const sum = [[0, 0, 0, 0], [0, 0, 0, 0]];
  for (const p of cloud) {
    if (!zones.includes(p.zone)) continue;
    const t = ((p.x - a[0]) * ab[0] + (p.y - a[1]) * ab[1] + (p.z - a[2]) * ab[2]) / L2;
    const k = t > 0.25 && t < 0.4 ? 0 : t > 0.7 && t < 0.85 ? 1 : -1;
    if (k < 0) continue;
    sum[k][0] += p.x - ab[0] * t; sum[k][1] += p.y - ab[1] * t; sum[k][2] += p.z - ab[2] * t; sum[k][3]++;
  }
  if (sum[0][3] < 10 || sum[1][3] < 10) return null;
  // each mean is the offset of that slice's centre from the joint line (moved back to t = 0)
  const o0 = sum[0].slice(0, 3).map((v) => v / sum[0][3]), o1 = sum[1].slice(0, 3).map((v) => v / sum[1][3]);
  const off0: V3 = [o0[0] - a[0], o0[1] - a[1], o0[2] - a[2]], off1: V3 = [o1[0] - a[0], o1[1] - a[1], o1[2] - a[2]];
  return [[a[0] + off0[0], a[1] + off0[1], a[2] + off0[2]], [b[0] + off1[0], b[1] + off1[1], b[2] + off1[2]]];
}

/**
 * The collision shapes rebuilt round the person (the body itself is never deformed): every torso section to the
 * body's girth and centre at that height, the arm and leg capsules on the person's own joints with the limbs'
 * own thickness, plus a little room. The garment is laid out and simulated on these, so it sits on the real body.
 */
export function fitAvatarToPerson(av: Avatar, cloud: { x: number; y: number; z: number; zone: number; shell?: boolean }[], joints: Joints): Avatar {
  const ROOM = 0.5;
  const last = av.torso.sections.length - 1;
  const shoulderY = joints[1]?.shoulder[1] ?? Infinity;
  // the thighs belong to a torso slice only below the hip joint (the skin over the hip is weighted to the thigh bone,
  // and would otherwise widen the waist slices to the hips)
  const hipJoint = joints[1]?.hip[1] ?? av.hipY;
  const sections = av.torso.sections.map((s, k) => {
    if (k === last) return s;   // the neck ring keeps the dress form's (the collar is drafted to it)
    const near = cloud.filter((p) => (p.zone === TORSO || ((p.zone === LEG_L || p.zone === LEG_R) && s.y > av.crotchY - 2 && s.y < hipJoint + 2))
      && Math.abs(p.y - s.y) < (k === 0 ? 1.5 : 3.5));   // overlapping bands: the girth between sections is covered too
    if (near.length < 12) return s;
    // the front and back extremes (a chest, the shoulder blades, the seat) all inside: they are what pokes through
    // in the bust band the front of the slice is the breastbone, not the bust: the bust has its own shapes (below), and
    // with its depth in the ellipse the slices under it stood ~3 cm off the body (a "third bust" under the real one)
    const bustBand = s.y > shoulderY - 26 && s.y < shoulderY - 4;
    const keel = bustBand ? near.filter((p) => Math.abs(p.x) < 2.5 && p.z > 0).map((p) => p.z) : [];
    const zAll = near.map((p) => p.z), z0 = pct(zAll, 0.005);
    const z1 = keel.length >= 6 ? Math.min(pct(zAll, 0.995), pct(keel, 0.6) + 1.5) : pct(zAll, 0.995), zc = (z0 + z1) / 2;
    const inBust = (p: { x: number; z: number }) => bustBand && p.z > z1 + 0.3;
    const low = s.y < av.waistY + 4;
    const room = low ? ROOM + 0.6 : ROOM;
    const a = pct(near.map((p) => Math.abs(p.x)), low ? 0.998 : 0.97) + room;
    // the ellipse must hold the chest's full depth away from the middle too (the pecs, the shoulder blades): the depth
    // each point needs at its own width, over the front and back (|x| < 0.7 a; a few points of the bust apex may stay out, the fabric spans them)
    const need = near.filter((p) => Math.abs(p.x) < (low ? 0.96 : 0.7) * a && !inBust(p)).map((p) => Math.abs(p.z - zc) / Math.sqrt(1 - (p.x / a) ** 2));
    // (never much deeper than the body itself: a squarer slice than an ellipse would otherwise blow the shape up into
    // a balloon below the chest; the bust and shoulder blades have their own shapes)
    const capped = s.y >= av.waistY - 2 && s.y < shoulderY - 10;   // between the waist and the chest; the hips keep it all
    const b = Math.max((z1 - z0) / 2, capped ? Math.min(pct(need, low ? 0.995 : 0.96), ((z1 - z0) / 2) * 1.08) : pct(need, low ? 0.995 : 0.96)) + room;
    // (the person's own shoulder line, a little room on the trapezius; never far inside the form's, the yoke is drafted to it)
    if (s.y > shoulderY + 1) return { y: s.y, a: Math.max(a + 0.6, s.a * 0.95), b: Math.max(b + 0.8, s.b * 0.95), zc };
    return { y: s.y, a: Math.max(a, s.a * 0.85), b: Math.max(b, s.b * 0.85), zc };
  });
  const capsules = av.capsules.map((c) => ({ ...c }));
  const set = (name: string, a: V3, b: V3, r: [number, number]) => {
    const c = capsules.find((q) => q.name === name);
    if (c) { c.a = a; c.b = b; c.ra = r[0] + ROOM; c.rb = r[1] + ROOM; }
  };
  const arms = av.arms.map((arm) => {
    const j = joints[arm.side];
    if (!j) return arm;
    const side = arm.side > 0 ? "left" : "right", zones = [arm.side > 0 ? ARM_L : ARM_R];
    const up = radiusAround(cloud, zones, j.shoulder, j.elbow, 3.5, 0.05, 0.95), fore = radiusAround(cloud, zones, j.elbow, j.wrist, 2.6);
    // the upper arm's shape starts a little down the arm: from the joint itself its round top stood above the real
    // shoulder and the sleeve cap rested on it like a shoulder pad (the torso's top slices hold the shoulder)
    const dArm = norm3(sub3(j.elbow, j.shoulder));
    set(`upper_arm_${side}`, [j.shoulder[0] + dArm[0] * 1.5, j.shoulder[1] + dArm[1] * 1.5, j.shoulder[2] + dArm[2] * 1.5], j.elbow, up);
    set(`forearm_${side}`, j.elbow, j.wrist, fore);
    const dir = norm3(sub3(j.wrist, j.shoulder));
    const hand = capsules.find((q) => q.name === `hand_${side}`);
    if (hand) {
      hand.a = [j.wrist[0] + dir[0] * 2, j.wrist[1] + dir[1] * 2, j.wrist[2] + dir[2] * 2];
      hand.b = [j.wrist[0] + dir[0] * 14, j.wrist[1] + dir[1] * 14, j.wrist[2] + dir[2] * 14];
      hand.ra = 5.2; hand.rb = 5;   // the relaxed hand, palm and curled fingers (a skirt or tail falls outside it)
    }
    const lu = Math.max(1, len3(sub3(j.elbow, j.shoulder))), lf = Math.max(1, len3(sub3(j.wrist, j.elbow)));   // never 0 (no NaN radius)
    const upv = norm3([arm.side * -dir[1], Math.abs(dir[0]), 0]);
    const ru = [up[0] + ROOM, up[1] + ROOM], rf = [fore[0] + ROOM, fore[1] + ROOM];
    return {
      ...arm, joint: j.shoulder, dir, up: upv, length: lu + lf,
      radius: (t: number) => t <= lu ? ru[0] + (ru[1] - ru[0]) * (t / lu) : rf[0] + (rf[1] - rf[0]) * Math.min(1, (t - lu) / lf),
    };
  });
  const legs = av.legs.map((leg) => {
    const j = joints[leg.side];
    if (!j) return leg;
    const side = leg.side > 0 ? "left" : "right", zones = [leg.side > 0 ? LEG_L : LEG_R];
    // below the seat (the torso holds the hips); with base trousers under a top, from the hip down and all of
    // them inside (a shirt tail falls over the thighs)
    const under = cloud.some((p) => p.shell);
    const th = radiusAround(cloud, zones, j.hip, j.knee, 5, under ? 0.15 : 0.3, under ? 0.98 : 0.9),
      sh = radiusAround(cloud, zones, j.knee, j.ankle, 3.5);
    // the thigh's capsule on the thigh itself: its axis through the middle of the flesh (the hip joint sits to one
    // side of it), so it does not stand out past the hip
    // (only under a top: trouser legs, shorts and a jumpsuit need the shape on the joint line, or they tear at the crotch)
    const axis = under ? centredAxis(cloud, zones, j.hip, j.knee) : null;
    if (axis) {
      const r = radiusAround(cloud, zones, axis[0], axis[1], 5, 0.2, 0.995);   // all of the thigh and the base trousers: a shirt tail's corners fall over them
      set(`thigh_${side}`, axis[0], axis[1], r);
    } else set(`thigh_${side}`, j.hip, j.knee, th);
    set(`shin_${side}`, j.knee, j.ankle, sh);
    const l1 = Math.max(1, len3(sub3(j.knee, j.hip))), l2 = Math.max(1, len3(sub3(j.ankle, j.knee)));
    // the foot capsule moves with the person's own ankle (the shoes are drawn on its feet)
    const foot = capsules.find((q) => q.name === `foot_${side}`), base = av.legs.find((l) => l.side === leg.side);
    if (foot && base) {
      const d = sub3(j.ankle, base.ankle);
      foot.a = [foot.a[0] + d[0], foot.a[1], foot.a[2] + d[2]]; foot.b = [foot.b[0] + d[0], foot.b[1], foot.b[2] + d[2]];
    }
    const rt = [th[0] + ROOM, th[1] + ROOM], rs = [sh[0] + ROOM, sh[1] + ROOM];
    return {
      ...leg, hip: j.hip, knee: j.knee, ankle: j.ankle, length: l1 + l2,
      radius: (t: number) => t <= l1 ? rt[0] + (rt[1] - rt[0]) * (t / l1) : rs[0] + (rs[1] - rs[0]) * Math.min(1, (t - l1) / l2),
    };
  });
  // the bust (or a man's pecs) where it stands out of the elliptic sections: a rounded shape over each side, so the
  // fabric spans the bust and falls from it instead of the whole torso being blown up to its depth
  const torso: Avatar["torso"] = { kind: "loft", sections };
  // (and the same behind: the shoulder blades, where the back of a bodice would otherwise show skin)
  // (and the seat: the buttocks, which a skirt or a dress would otherwise show through)
  const hipJ = joints[1]?.hip[1] ?? av.hipY;
  for (const [side, front, part] of [[1, true, "bust"], [-1, true, "bust"], [1, false, "blade"], [-1, false, "blade"], [1, false, "seat"], [-1, false, "seat"], [1, false, "trap"], [-1, false, "trap"]] as const) {
    const [ylo, yhi] = part === "bust" ? [shoulderY - 24, shoulderY - 6] : part === "blade" ? [shoulderY - 18, shoulderY + 3]
      : part === "trap" ? [shoulderY + 3, shoulderY + 10] : [hipJ - 10, hipJ + 10];
    const out = cloud.filter((p) => {
      if ((p.zone !== TORSO && !(part === "seat" && (p.zone === LEG_L || p.zone === LEG_R))) || (p as { shell?: boolean }).shell) return false;
      if (Math.sign(p.x) !== side || p.y > yhi || p.y < ylo || (p.z > 0) !== front) return false;
      const s = sectionAt(torso, p.y);
      return !!s && (p.x / s.a) ** 2 + ((p.z - s.zc) / s.b) ** 2 > 1;
    });
    if (out.length < 6) continue;
    const apex = out.reduce((m, p) => ((front ? p.z > m.z : p.z < m.z) ? p : m));
    const R = part === "trap" ? 3 : 7, c: V3 = [apex.x, apex.y - (part === "trap" ? 0 : 1), apex.z + (front ? -R : R)];
    const near = out.filter((p) => Math.hypot(p.x - apex.x, p.y - apex.y, p.z - apex.z) < 9);   // that breast, not the armpit
    // (the trapezius: just its top point covered, a small ball, or the shoulders of a top would sit on it like pads)
    const r = part === "trap" ? R + ROOM : Math.min(R + 3, Math.max(R, ...near.map((p) => Math.hypot(p.x - c[0], p.y - c[1], p.z - c[2])))) + ROOM;
    capsules.push({ kind: "capsule", name: `${part}_${side > 0 ? "left" : "right"}`, a: [c[0], c[1] + 1, c[2]], b: [c[0], c[1] - 1, c[2]], ra: r, rb: r });
  }
  // the envelope a skirt hangs over, from the legs' own skin: each 4 cm below the crotch, the ellipse that just holds
  // both legs (the leg capsules' radius stood ~3 cm off the knees: a straight skirt's hem stood round like a hoop there)
  const skirtEnv: Section[] = [];
  for (let y = av.crotchY - 2; y >= 6; y -= 4) {
    const pts = cloud.filter((p) => (p.zone === LEG_L || p.zone === LEG_R) && !p.shell && Math.abs(p.y - y) < 2);
    if (pts.length < 20) continue;
    let z0 = Infinity, z1 = -Infinity, ax = 0;
    for (const p of pts) { z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); ax = Math.max(ax, Math.abs(p.x)); }
    const zc = (z0 + z1) / 2, a = ax + 1.2;
    let b = 0;
    for (const p of pts) b = Math.max(b, Math.abs(p.z - zc) / Math.sqrt(Math.max(0.08, 1 - (p.x / a) ** 2)));
    skirtEnv.unshift({ y, a, b: b + 0.5, zc });
  }
  return { ...av, torso, capsules, arms, legs, ...(skirtEnv.length >= 3 ? { skirtEnv } : {}) };
}

/** The person's girths as the view shows it (cm): chest, upper arm, thigh, calf, and height. */
function measurePerson(cloud: { x: number; y: number; z: number; zone: number }[], joints: Joints,
  lines?: { waistY: number; hipY: number; neckY?: number } | null): Record<string, number> {
  // (with the torso shaped to the pattern, waist and hip are read on the lines it was shaped at)
  const hull = (pts: [number, number][]) => {
    const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (P.length < 3) return 0;
    const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo: number[][] = [], hi: number[][] = [];
    for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of [...P].reverse()) { while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    const h = [...lo.slice(0, -1), ...hi.slice(0, -1)];
    let per = 0;
    for (let i = 0; i < h.length; i++) per += Math.hypot(h[i][0] - h[(i + 1) % h.length][0], h[i][1] - h[(i + 1) % h.length][1]);
    return per;
  };
  const ringAt = (o: V3, axis: V3, zones: number[], R: number) => {
    const n = norm3(axis), u = norm3(Math.abs(n[1]) < 0.9 ? [n[2], 0, -n[0]] : [1, 0, 0]);
    const w: V3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const pts: [number, number][] = [];
    for (const p of cloud) {
      if (!zones.includes(p.zone)) continue;
      const d: V3 = [p.x - o[0], p.y - o[1], p.z - o[2]];
      if (Math.abs(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) > 1.2 || len3(d) > R) continue;
      pts.push([d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * w[0] + d[1] * w[1] + d[2] * w[2]]);
    }
    return hull(pts);
  };
  const L = joints[1];
  if (!L) return {};
  let chest = 0;
  for (let y = L.shoulder[1] - 22; y < L.shoulder[1] - 6; y += 1) chest = Math.max(chest, ringAt([0, y, 0], [0, 1, 0], [TORSO], 40));
  const mid = (a: V3, b: V3, f: number): V3 => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  // waist: the narrowest torso slice above the hips; hip: the widest slice round the seat (both legs in)
  const sliceAt = (y: number, zones: number[]) => hull(cloud.filter((p) => zones.includes(p.zone) && Math.abs(p.y - y) < 0.8).map((p) => [p.x, p.z]));
  let waist = Infinity, hip = 0;
  const hy = lines?.hipY ?? L.hip[1];
  if (lines) waist = sliceAt(lines.waistY, [TORSO]);
  else for (let y = hy + 10; y < L.shoulder[1] - 30; y += 1) { const g = sliceAt(y, [TORSO]); if (g > 0) waist = Math.min(waist, g); }
  for (let y = hy - 4; y <= hy + 4; y += 1) hip = Math.max(hip, sliceAt(y, [TORSO, LEG_L, LEG_R]));
  return {
    ...(lines?.neckY ? { neck: sliceAt(lines.neckY, [TORSO]) } : {}),
    chest,
    waist: Number.isFinite(waist) ? waist : 0,
    hip,
    forearm: Math.max(...[0.2, 0.3].map((f) => ringAt(mid(L.elbow, L.wrist, f), sub3(L.wrist, L.elbow), [ARM_L], 8))),
    upperArm: ringAt(mid(L.shoulder, L.elbow, 0.5), sub3(L.elbow, L.shoulder), [ARM_L], 9),
    thigh: Math.max(...[0.12, 0.18, 0.24].map((f) => ringAt(mid(L.hip, L.knee, f), sub3(L.knee, L.hip), [LEG_L], 13))),
    calf: Math.max(...[0.2, 0.3, 0.4].map((f) => ringAt(mid(L.knee, L.ankle, f), sub3(L.ankle, L.knee), [LEG_L], 10))),
  };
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

/** A tiling relief of skin pores (a normal map drawn once): small random dimples over a soft larger grain. */
let pores: THREE.Texture | null = null;
function poreNormals(): THREE.Texture | null {
  if (pores) return pores;
  if (typeof document === "undefined") return null;
  const N = 256, h = new Float32Array(N * N);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // dimples: a few thousand small pits, wrapped round the edges so the tile repeats seamlessly
  for (let k = 0; k < 2600; k++) {
    const cx = rnd() * N, cy = rnd() * N, r = 0.8 + rnd() * 1.6, d = 0.4 + rnd() * 0.6;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const x = (Math.floor(cx) + dx + N) % N, y = (Math.floor(cy) + dy + N) % N;
      const q = Math.hypot(Math.floor(cx) + dx - cx, Math.floor(cy) + dy - cy) / r;
      if (q < 1) h[y * N + x] -= d * (1 - q * q);
    }
  }
  const c = document.createElement("canvas");
  c.width = N; c.height = N;
  const g = c.getContext("2d");
  if (!g) return null;
  const img = g.createImageData(N, N);
  const at = (x: number, y: number) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * 0.8, ny = (at(x, y - 1) - at(x, y + 1)) * 0.8, l = Math.hypot(nx, ny, 1);
    const o = 4 * (y * N + x);
    img.data[o] = 128 + (127 * nx) / l; img.data[o + 1] = 128 + (127 * ny) / l; img.data[o + 2] = 128 + 127 / l; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  pores = new THREE.CanvasTexture(c);
  pores.wrapS = pores.wrapT = THREE.RepeatWrapping;
  pores.repeat.set(14, 14);
  return pores;
}

/**
 * Materials that do not look like plastic: skin with a soft reddish sheen (light scattered under the skin) and a
 * low specular; hair, brows and lashes cut out by their alpha (no sorting trouble); eyes glossy.
 */
function personMaterial(sm: THREE.MeshStandardMaterial): THREE.Material {
  const name = sm.name;
  if (/_skin$/.test(name)) {
    const m = new THREE.MeshPhysicalMaterial({
      name, map: sm.map, roughness: 0.6, metalness: 0, specularIntensity: 0.28,
      // fine pores and creases in the skin's surface (a tiled relief), so the light breaks up as on real skin
      normalMap: poreNormals(), normalScale: new THREE.Vector2(0.35, 0.35),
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

/** Perimeter of the convex hull of 2D points: what a tape measure reads round a body slice. */
function hullPerimeter(pts: [number, number][]): number {
  const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return 0;
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: number[][] = [], hi: number[][] = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of [...P].reverse()) { while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  const h = [...lo.slice(0, -1), ...hi.slice(0, -1)];
  let per = 0;
  for (let i = 0; i < h.length; i++) per += Math.hypot(h[i][0] - h[(i + 1) % h.length][0], h[i][1] - h[(i + 1) % h.length][1]);
  return per;
}

/**
 * The torso shaped to the pattern's body: at the chest, waist and hip lines each horizontal slice of the skin is
 * scaled about its own centre so the tape there reads the pattern's girth; between the lines the scale blends, and it
 * fades out towards the armpits and down the thighs, so the arms, neck, head and lower legs are untouched.
 * Returns the lines and the scale used at each.
 */
/**
 * Under a collar stand, the skin at the base of the neck is brought down onto the dress form's shoulder-to-neck line.
 * The model's trapezius rises about 3 cm higher than the form's: the stand, sewn to the form's neck ring, sat inside it
 * and the skin showed beside the neck, front and back (and the yoke, pulled up by the stand, buzzed). Each point
 * outside the ring (q > 1, q its elliptic radius in ring radii) may stand at most at the form's height for that q, less
 * 0.8 cm; the neck column itself (q <= 1) keeps its shape, and towards the shoulder (q from 2.3 to 2.9) it fades out.
 */
function collarNeck(av: Avatar): ((x: number, y: number, z: number) => number) | null {
  const S = av.torso.sections, last = S.length - 1, ring = S[last];
  if (last < 4) return null;
  // the form's line: elliptic radius (in ring radii, along x) against height, from the ring down
  const line = S.slice(last - 4).reverse().map((s) => [s.a / ring.a, s.y] as [number, number]);
  const yAt = (q: number) => {
    for (let k = 1; k < line.length; k++) {
      const [q0, y0] = line[k - 1], [q1, y1] = line[k];
      if (q <= q1) return y0 + (y1 - y0) * (q - q0) / Math.max(1e-6, q1 - q0);
    }
    return line[line.length - 1][1];
  };
  const low = S[last - 3].y;
  return (x, y, z) => {
    if (y <= low) return y;
    const q = Math.hypot(x / ring.a, (z - ring.zc) / ring.b);
    if (q <= 1) return y;
    const w = q <= 2.3 ? 1 : q >= 2.9 ? 0 : (2.9 - q) / 0.6;
    const top = Math.max(low - 1, yAt(q) - 0.8);
    return y > top ? y - (y - top) * w : y;
  };
}

function sculptTorso(body: { pos: Float32Array; zone: Uint8Array }[], sh: number, hipJ: number, jaw: number,
  want: { chest: number; neck?: number; waist: number; hip: number }) {
  const inTorso = (z: number, y: number) => z === TORSO || ((z === LEG_L || z === LEG_R) && y > hipJ - 14);
  const slice = (y: number, legs: boolean) => {
    const pts: [number, number][] = [];
    for (const { pos, zone } of body) for (let i = 0; i < zone.length; i++) {
      const py = pos[3 * i + 1];
      if (Math.abs(py - y) < 1.2 && (zone[i] === TORSO || (legs && (zone[i] === LEG_L || zone[i] === LEG_R)))) pts.push([pos[3 * i], pos[3 * i + 2]]);
    }
    return pts;
  };
  const girth = (y: number, legs = false) => hullPerimeter(slice(y, legs));
  const scan = (y0: number, y1: number, legs: boolean, best: (a: number, b: number) => boolean) => {
    let by = y0, bg = girth(y0, legs);
    for (let y = y0; y <= y1; y += 1) { const g = girth(y, legs); if (g > 0 && best(g, bg)) { bg = g; by = y; } }
    return { y: by, g: bg };
  };
  const chest = scan(sh - 22, sh - 6, false, (a, b) => a > b);
  const hip = scan(hipJ - 12, hipJ + 4, true, (a, b) => a > b);
  const waist = scan(hip.y + 10, chest.y - 10, false, (a, b) => a < b);
  if (!chest.g || !waist.g || !hip.g) return null;
  const fc = want.chest / chest.g, fw = want.waist / waist.g, fh = want.hip / hip.g;
  const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));
  // the neck: a shirt's collar size is the neck plus about 2 cm; the neck is shaped between the shoulders and the jaw
  const neckY = (sh + 9 + jaw - 3) / 2, neckG = want.neck ? girth(neckY) : 0;
  const fn = neckG ? Math.max(0.85, Math.min(1.3, (want.neck! - 2) / neckG)) : 1;
  const f = (y: number) =>
    y >= sh + 3 ? (y >= jaw ? 1 : y > jaw - 3 ? lerp(fn, 1, (y - (jaw - 3)) / 3) : lerp(1, fn, (y - (sh + 3)) / 6))
    : y >= chest.y ? lerp(fc, 1, (y - chest.y) / Math.max(1, sh - 3 - chest.y))
      : y >= waist.y ? lerp(fw, fc, (y - waist.y) / (chest.y - waist.y))
        : y >= hip.y ? lerp(fh, fw, (y - hip.y) / (waist.y - hip.y))
          : lerp(fh, 1, (hip.y - y) / 14);
  // each 1 cm band's centre (front-back), so a slice grows about itself
  const zc = new Map<number, [number, number]>();
  for (const { pos, zone } of body) for (let i = 0; i < zone.length; i++) {
    const y = pos[3 * i + 1];
    if (!inTorso(zone[i], y)) continue;
    const key = Math.round(y), r = zc.get(key), z = pos[3 * i + 2];
    if (r) { r[0] = Math.min(r[0], z); r[1] = Math.max(r[1], z); } else zc.set(key, [z, z]);
  }
  for (const { pos, zone } of body) for (let i = 0; i < zone.length; i++) {
    const y = pos[3 * i + 1];
    if (!inTorso(zone[i], y)) continue;
    const s = f(y), r = zc.get(Math.round(y));
    if (!r || Math.abs(s - 1) < 1e-4) continue;
    const c = (r[0] + r[1]) / 2;
    pos[3 * i] *= s; pos[3 * i + 2] = c + (pos[3 * i + 2] - c) * s;
  }
  return { chestY: chest.y, waistY: waist.y, hipY: hip.y, neckY, scale: { chest: fc, waist: fw, hip: fh, neck: fn } };
}

/**
 * A plain low sneaker round one foot's skin points (cm): along the foot's own axis (heel to toe), each cross-section a
 * rounded box as wide as the foot there plus the leather, its height following a shoe's profile (the heel counter
 * and collar at the back, the instep, a low toe box), the toe and heel rounded off, the sole flat on the floor.
 */
function shoeGeometry(pts: V3[]): THREE.BufferGeometry | null {
  if (pts.length < 20) return null;
  // the foot's axis in the floor plane: from its centre along the direction of greatest spread
  let mx = 0, mz = 0;
  for (const p of pts) { mx += p[0]; mz += p[2]; }
  mx /= pts.length; mz /= pts.length;
  let sxx = 0, szz = 0, sxz = 0;
  for (const p of pts) { const dx = p[0] - mx, dz = p[2] - mz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  let ax = Math.cos(ang), az = Math.sin(ang);
  if (az < 0) { ax = -ax; az = -az; }   // pointing forwards (+z)
  const px = az, pz = -ax;              // across the foot
  const t = pts.map((p) => (p[0] - mx) * ax + (p[2] - mz) * az);
  const t0 = Math.min(...t) - 1.2, t1 = Math.max(...t) + 1.6, L = t1 - t0;
  // half-width and centre offset along the foot, from the skin (with the leather), over 3 cm windows
  const NU = 28, NV = 28;
  const half = new Float32Array(NU + 1), mid = new Float32Array(NU + 1);
  for (let u = 0; u <= NU; u++) {
    const tc = t0 + (L * u) / NU;
    let lo = Infinity, hi = -Infinity;
    pts.forEach((p, i) => {
      if (Math.abs(t[i] - tc) > 1.5 || p[1] > 6) return;
      const c = (p[0] - mx) * px + (p[2] - mz) * pz;
      lo = Math.min(lo, c); hi = Math.max(hi, c);
    });
    half[u] = Number.isFinite(lo) ? (hi - lo) / 2 + 0.9 : 0;
    mid[u] = Number.isFinite(lo) ? (hi + lo) / 2 : 0;
  }
  const wMax = Math.max(...half);
  for (let u = 0; u <= NU; u++) if (!half[u]) { half[u] = wMax * 0.6; mid[u] = 0; }
  // height profile (cm): collar 7.5 at the heel, instep 6.5, a low toe box
  const height = (f: number) => f < 0.3 ? 7.2 - f * 2.5 : f < 0.6 ? 6.45 - (f - 0.3) * 9 : Math.max(1.7, 3.75 - (f - 0.6) * 5);
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  for (let u = 0; u <= NU; u++) {
    const f = u / NU, tc = t0 + L * f;
    // rounded ends: the toe in plan view (a half-ellipse over the last 22 %), the heel over the first 14 %
    const env = f > 0.78 ? Math.sqrt(Math.max(0, 1 - ((f - 0.78) / 0.22) ** 2)) : f < 0.14 ? Math.sqrt(Math.max(0, 1 - ((0.14 - f) / 0.14) ** 2)) : 1;
    const w = half[u] * (0.05 + 0.95 * env), h = height(f) * (f > 0.9 ? 0.6 + 0.4 * env : f < 0.05 ? 0.6 + 0.4 * env : 1);
    const cx = mx + ax * tc + px * mid[u], cz = mz + az * tc + pz * mid[u];
    for (let v = 0; v < NV; v++) {
      const th = (2 * Math.PI * v) / NV, c = Math.cos(th), sn = Math.sin(th);
      const ex = Math.sign(c) * Math.abs(c) ** 0.7, ey = Math.sign(sn) * Math.abs(sn) ** (sn < 0 ? 0.35 : 0.9);   // a flat sole, a rounded upper
      // the toe springs up a little off the floor, as a worn shoe's does
      const spring = f > 0.85 ? ((f - 0.85) / 0.15) ** 2 * 0.9 : 0;
      const y = Math.max(0.05, h / 2 + (h / 2) * ey) + spring * (1 - (ey + 1) / 2);
      const sole = y < 1.4 + spring, ww = w * (sole ? 1.04 : 1);
      pos.push(cx + px * ex * ww, y, cz + pz * ex * ww);
      // white leather sneakers (linear colours): off-white uppers, a light grey rubber sole with a thin darker welt line
      // a gum-grey outsole, a white midsole with a thin darker welt line, off-white leather uppers
      col.push(...(sn < -0.75 ? [0.09, 0.085, 0.08] : sn < -0.3 ? [0.6, 0.6, 0.58] : sn < -0.2 ? [0.16, 0.16, 0.15] : [0.84, 0.83, 0.8]));
    }
  }
  for (let u = 0; u < NU; u++)
    for (let v = 0; v < NV; v++) {
      const a = u * NV + v, b = u * NV + ((v + 1) % NV), c = a + NV, d = b + NV;
      idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Turns a bone by a rotation given in world space (its children follow). */
function turnWorld(b: THREE.Bone, q: THREE.Quaternion) {
  const bw = b.getWorldQuaternion(new THREE.Quaternion()), pw = b.parent!.getWorldQuaternion(new THREE.Quaternion());
  b.quaternion.copy(pw.invert().multiply(q).multiply(bw));
  b.updateMatrixWorld(true);
}

/**
 * Relaxed hands, as a model stands: each palm turned to face the thigh (thumb forward), the fingers drawn together
 * and gently curled (more at the middle joints), the thumb resting along the index finger.
 */
function relaxHands(bones: Map<string, THREE.Bone>, W: (n: string) => THREE.Vector3, av: Avatar,
  sideName: (side: 1 | -1) => string, palmRest: Map<string, THREE.Vector3>) {
  const deg = Math.PI / 180;
  for (const arm of av.arms) {
    const s = sideName(arm.side), hand = bones.get(`hand${s}`), rest = palmRest.get(s);
    if (!hand || !rest) continue;
    // the palm's normal from the hand itself: across the knuckles × along the hand, on the side the thumb folds to
    const palm = () => {
      if (!bones.get(`index_01${s}`) || !bones.get(`pinky_01${s}`) || !bones.get(`middle_01${s}`)) {
        return rest.clone().applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion())).normalize();
      }
      const across = W(`index_01${s}`).sub(W(`pinky_01${s}`)), along = W(`middle_01${s}`).sub(W(`hand${s}`));
      const n = across.cross(along).normalize();
      const thumb = bones.get(`thumb_03${s}`) ? W(`thumb_03${s}`).sub(W(`middle_01${s}`)) : null;
      return thumb && n.dot(thumb) < 0 ? n.negate() : n;
    };
    // twist about the forearm so the palm faces the body's centre line
    const axis = W(`hand${s}`).sub(W(`lowerarm${s}`)).normalize();
    const flat = (v: THREE.Vector3) => v.clone().addScaledVector(axis, -v.dot(axis)).normalize();
    const want = flat(new THREE.Vector3(-arm.side, 0, 0)), now = flat(palm());
    const ang = Math.atan2(now.clone().cross(want).dot(axis), now.dot(want));
    turnWorld(hand, new THREE.Quaternion().setFromAxisAngle(axis, ang * 0.85));   // not quite flat on the thigh
    hand.scale.setScalar(0.93); hand.updateMatrixWorld(true);   // the model's hands read a little large at this scale
    const P = palm();
    // fingers together: each finger's root turned towards the middle finger's direction (in the palm's plane)
    const mid = bones.get(`middle_01${s}`), midDir = mid ? W(`middle_02${s}`).sub(W(`middle_01${s}`)).normalize() : null;
    for (const f of ["index", "ring", "pinky"]) {
      const b = bones.get(`${f}_01${s}`);
      if (!b || !midDir || !bones.get(`${f}_02${s}`)) continue;
      const d = W(`${f}_02${s}`).sub(W(`${f}_01${s}`)).normalize();
      const a = Math.atan2(d.clone().cross(midDir).dot(P), d.dot(midDir));
      turnWorld(b, new THREE.Quaternion().setFromAxisAngle(P, a * 0.9));
    }
    // curl: each joint bends its finger towards the palm
    const CURL: Record<string, number[]> = { index: [16, 30, 20], middle: [20, 34, 22], ring: [24, 36, 22], pinky: [28, 38, 24], thumb: [6, 14, 16] };
    for (const [f, angles] of Object.entries(CURL)) {
      for (let j = 0; j < 3; j++) {
        const name = `${f}_0${j + 1}${s}`, child = j < 2 ? `${f}_0${j + 2}${s}` : null, b = bones.get(name);
        if (!b || !angles[j]) continue;
        const tip = child && bones.get(child) ? W(child) : null;
        const d = tip ? tip.sub(W(name)).normalize() : b.getWorldDirection(new THREE.Vector3());
        const ax = d.clone().cross(P).normalize();
        if (ax.lengthSq() < 0.5) continue;
        turnWorld(b, new THREE.Quaternion().setFromAxisAngle(ax, angles[j] * deg));
      }
    }
  }
}

/**
 * A garment shell over part of the skin: the triangles whose three corners pass `keep`, each corner pushed out along
 * the skin's normal (welded across UV seams, so the shell has no cracks) by `off(i)` cm, then `shape` may move it.
 */
function shell(pos: Float32Array, index: ArrayLike<number>, keep: (i: number) => boolean, off: (i: number) => number,
  shape?: (i: number, q: THREE.Vector3) => void): THREE.BufferGeometry | null {
  const key = (i: number) => `${Math.round(pos[3 * i] * 50)},${Math.round(pos[3 * i + 1] * 50)},${Math.round(pos[3 * i + 2] * 50)}`;
  const tris: number[] = [];
  for (let t = 0; t < index.length; t += 3) if (keep(index[t]) && keep(index[t + 1]) && keep(index[t + 2])) tris.push(index[t], index[t + 1], index[t + 2]);
  if (!tris.length) return null;
  const nrm = new Map<string, THREE.Vector3>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < tris.length; t += 3) {
    a.fromArray(pos, 3 * tris[t]); b.fromArray(pos, 3 * tris[t + 1]); c.fromArray(pos, 3 * tris[t + 2]);
    const fn = b.sub(a).cross(c.sub(a));   // area-weighted
    for (let j = 0; j < 3; j++) { const kk = key(tris[t + j]); const v = nrm.get(kk); if (v) v.add(fn); else nrm.set(kk, fn.clone()); }
  }
  const remap = new Map<number, number>(), out: number[] = [], idx: number[] = [];
  const q = new THREE.Vector3();
  for (const i of tris) {
    let j = remap.get(i);
    if (j === undefined) {
      j = out.length / 3; remap.set(i, j);
      const n = nrm.get(key(i))!.clone().normalize();
      q.fromArray(pos, 3 * i).addScaledVector(n, off(i));
      shape?.(i, q);
      out.push(q.x, q.y, q.z);
    }
    idx.push(j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(out), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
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
