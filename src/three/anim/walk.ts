// The runway walk: a procedural walk cycle (hip, knee, ankle and arm swing, keyed on the dress form's shapes), the
// person baked once per key (people.ts, ~45 ms each) and blended vertex by vertex between keys every frame, and
// the collision shapes blended the same way and handed to the cloth each frame (ShirtView.setLiveAvatar ->
// Cloth.setAvatar): the garment simulates through the motion, nothing is re-wrapped between frames.
// The model walks a path toward the camera, turns, walks back and turns again (a loop); pause holds the frame.
import * as THREE from "three";
import { type Avatar, type Capsule, type V3, add } from "../avatar";
import { loadPerson, personGroup } from "../people";
import type { ShirtView } from "../scene";

/** One cycle = two steps. */
export const CYCLE_S = 1.15;
const KEYS = 16;
const STANCE = 0.6;
const THIGH_FWD = 22, THIGH_BACK = 17, KNEE_SWING = 58, KNEE_LOAD = 9, ARM_SWING = 13;   // degrees

const deg = Math.PI / 180;
const rotX = (v: V3, a: number): V3 => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Thigh angle forward (deg) and knee flexion (deg) at phase p of one leg (0 = heel strike). */
export function legAngles(p: number): { thigh: number; knee: number } {
  p = ((p % 1) + 1) % 1;
  if (p < STANCE) {
    const t = p / STANCE;
    return { thigh: THIGH_FWD + (-THIGH_BACK - THIGH_FWD) * t, knee: KNEE_LOAD * Math.sin(Math.PI * t) };
  }
  const t = (p - STANCE) / (1 - STANCE);
  return { thigh: -THIGH_BACK + (THIGH_FWD + THIGH_BACK) * smooth(t), knee: KNEE_SWING * Math.sin(Math.PI * Math.min(1, t * 1.15)) };
}

/** Foot pitch (rad, + = toes down): flat in stance, toes down after toe-off, heel first at the strike. */
function footPitch(p: number, shin: number): number {
  p = ((p % 1) + 1) % 1;
  const w = p < 0.12 ? 1 - p / 0.12 : p < STANCE - 0.06 ? 0 : Math.min(1, (p - (STANCE - 0.06)) / 0.1);
  return w * shin * 0.7;
}

/** The dress form at walk phase `phase` (0..1): legs and arms swung, feet placed. `drop` (cm, ≤ 0): how far the
 *  whole body sits lower than standing so the lower foot is on the floor. */
export function walkPose(av: Avatar, phase: number, amp = 1): { av: Avatar; feet: Record<1 | -1, number>; drop: number } {
  const caps = new Map(av.capsules.map((c) => [c.name, c]));
  // the moved shapes replace the standing ones in place (same order: walk keys and the standing body blend)
  const moved = new Map<string, Capsule>();
  const out = { push: (c: Capsule) => moved.set(c.name, c) };
  const feet = {} as Record<1 | -1, number>;
  const legs: Avatar["legs"] = [];
  let lowest = Infinity;
  const restAnkle = Math.min(...av.legs.map((l) => l.ankle[1]));
  const legPhase = (side: 1 | -1) => phase + (side > 0 ? 0 : 0.5);
  for (const leg of av.legs) {
    const n = leg.side > 0 ? "left" : "right", la = legAngles(legPhase(leg.side)), thigh = la.thigh * amp, knee = la.knee * amp;
    const a1 = -thigh * deg, a2 = (-thigh + knee) * deg;
    const kneeP = add(leg.hip, rotX(sub(leg.knee, leg.hip), a1)), ankle = add(kneeP, rotX(sub(leg.ankle, leg.knee), a2));
    const pitch = footPitch(legPhase(leg.side), a2) * amp;
    feet[leg.side] = pitch;
    lowest = Math.min(lowest, ankle[1]);
    legs.push({ ...leg, knee: kneeP, ankle });
    const th = caps.get(`thigh_${n}`), sh = caps.get(`shin_${n}`), ft = caps.get(`foot_${n}`);
    if (th) out.push({ ...th, a: leg.hip, b: kneeP });
    if (sh) out.push({ ...sh, a: kneeP, b: ankle });
    if (ft) {
      out.push({ ...ft, a: add(ankle, rotX(sub(ft.a, leg.ankle), pitch)), b: add(ankle, rotX(sub(ft.b, leg.ankle), pitch)) });
    }
  }
  // arms swing against the legs: the left arm forward with the right leg
  const arms: Avatar["arms"] = av.arms.map((arm) => {
    const other = legAngles(legPhase(arm.side > 0 ? -1 : 1)).thigh;
    const a = -(other / THIGH_FWD) * ARM_SWING * deg * amp;
    const dir = rotX(arm.dir, a), up = rotX(arm.up, a), fwd = rotX(arm.fwd, a);
    const n = arm.side > 0 ? "left" : "right";
    const ua = caps.get(`upper_arm_${n}`), fa = caps.get(`forearm_${n}`), hd = caps.get(`hand_${n}`);
    const at = (p: V3): V3 => add(arm.joint, rotX(sub(p, arm.joint), a));
    if (ua) out.push({ ...ua, a: at(ua.a), b: at(ua.b) });
    if (fa) out.push({ ...fa, a: at(fa.a), b: at(fa.b) });
    if (hd) out.push({ ...hd, a: at(hd.a), b: at(hd.b) });
    return { ...arm, dir, up, fwd };
  });
  const capsules = av.capsules.map((c) => moved.get(c.name) ?? { ...c });
  return { av: { ...av, capsules, legs, arms }, feet, drop: Math.min(0, restAnkle - lowest) };
}

/** Blends two dress forms of the same build (same shapes in the same order). */
export function lerpAvatar(A: Avatar, B: Avatar, t: number): Avatar {
  const l3 = (a: V3, b: V3): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const ln = (a: number, b: number) => a + (b - a) * t;
  const nrm = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  if (A.capsules.length !== B.capsules.length) return t < 0.5 ? A : B;
  return {
    ...A,
    torso: { kind: "loft", sections: A.torso.sections.map((s, i) => { const o = B.torso.sections[i] ?? s; return { y: ln(s.y, o.y), a: ln(s.a, o.a), b: ln(s.b, o.b), zc: ln(s.zc, o.zc) }; }) },
    capsules: A.capsules.map((c, i) => { const d = B.capsules[i]; return { ...c, a: l3(c.a, d.a), b: l3(c.b, d.b), ra: ln(c.ra, d.ra), rb: ln(c.rb, d.rb) }; }),
    arms: A.arms.map((a, i) => { const b = B.arms[i]; return { ...a, joint: l3(a.joint, b.joint), dir: nrm(l3(a.dir, b.dir)), up: nrm(l3(a.up, b.up)), fwd: nrm(l3(a.fwd, b.fwd)) }; }),
    legs: A.legs.map((a, i) => { const b = B.legs[i]; return { ...a, hip: l3(a.hip, b.hip), knee: l3(a.knee, b.knee), ankle: l3(a.ankle, b.ankle) }; }),
  };
}

interface Key { fitted: Avatar; drop: number; meshes: Map<string, { geo: THREE.BufferGeometry; pos: Float32Array; nrm: Float32Array }> }

export type WalkPath = { from: number; to: number };

/** Drives one view's walk. prepare() bakes the keys; start()/pause()/stop(). */
export class Walker {
  private keys: Key[] = [];
  /** The body standing (no swing): the walk eases in from it and back to it. */
  private stand: Key | null = null;
  /** 0 standing .. 1 full stride. */
  private amp = 0;
  private ending = false;
  private live: THREE.Group | null = null;
  private blend = new Map<string, { mesh: THREE.Mesh; lerp: boolean }>();
  private phase = 0;
  private heading = 0;            // 0: toward +z (the camera), π: away
  private turning: { from: number; to: number; t: number } | null = null;
  private pos = new THREE.Vector3();
  private stride = 120;           // cm per cycle, measured from the keys
  private saved: { rot: number; autoRotate: boolean; autoTurn: boolean; fitted: Avatar; maxDist: number } | null = null;
  private tick = (dt: number) => this.step(dt);
  playing = false;
  /** Stride (1 = full): trouser legs take a shorter one (their cloth is pulled hardest by the swing). */
  stride0 = 1;
  private bakedStride = 1;
  /** The camera keeps looking at the model (it stays where it is, as a photographer at the end of the runway). */
  follow = true;
  private look = new THREE.Vector3();
  /** Seconds of the walk advanced so far (the recorder uses it). */
  time = 0;

  constructor(private view: ShirtView, public path: WalkPath = { from: -260, to: 60 }) {}

  get ready() { return this.keys.length === KEYS && !!this.stand && this.bakedStride === this.stride0; }

  /** Bakes the person at every key of the cycle (about 1 s), in small slices so the page keeps drawing. */
  async prepare(onProgress?: (k: number) => void): Promise<void> {
    const src = this.view.walkSource();
    const gltf = await loadPerson(src.body);
    this.dropKeys();
    for (let i = 0; i <= KEYS; i++) {
      const w = i < KEYS ? walkPose(src.base, i / KEYS, this.stride0) : walkPose(src.base, 0, 0);
      const g = personGroup(gltf, w.av, { ...src.pose, feet: w.feet }, src.outfit);
      const meshes: Key["meshes"] = new Map();
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const geo = m.geometry;
        meshes.set(m.name, { geo, pos: geo.getAttribute("position").array as Float32Array, nrm: geo.getAttribute("normal").array as Float32Array });
      });
      if (i === KEYS) {   // the standing key
        g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) (m.material as THREE.Material).dispose(); });
        this.stand = { fitted: g.userData.fitted as Avatar, drop: w.drop, meshes };
        continue;
      }
      if (i === 0) this.live = g;   // the first key's meshes are the ones on screen (their buffers are rewritten)
      else g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) (m.material as THREE.Material).dispose(); });
      this.keys.push({ fitted: g.userData.fitted as Avatar, drop: w.drop, meshes });
      onProgress?.((i + 1) / (KEYS + 1));
      await new Promise((r) => setTimeout(r, 0));
    }
    // key 0's arrays are about to be overwritten on screen: keep a copy as the key
    const k0 = this.keys[0];
    for (const [name, m] of k0.meshes) {
      const live = new THREE.BufferGeometry().copy(m.geo);
      live.setAttribute("position", new THREE.BufferAttribute(m.pos.slice(), 3));
      live.setAttribute("normal", new THREE.BufferAttribute(m.nrm.slice(), 3));
      const mesh = this.live!.getObjectByName(name) as THREE.Mesh;
      mesh.geometry = live;
      // a mesh blends if every key has it with the same vertex count; else it switches to the nearest key's
      const lerp = [...this.keys, this.stand!].every((k) => k.meshes.get(name)?.pos.length === m.pos.length);
      this.blend.set(name, { mesh, lerp });
      mesh.frustumCulled = false;
    }
    // stride: how far the planted foot travels back during the stance (no sliding at this speed)
    this.bakedStride = this.stride0;
    const a = walkPose(src.base, 0.02, this.stride0), b = walkPose(src.base, STANCE - 0.02, this.stride0);
    const fa = a.av.legs.find((l) => l.side === 1)!, fb = b.av.legs.find((l) => l.side === 1)!;
    this.stride = Math.max(60, ((fa.ankle[2] - fb.ankle[2]) / (STANCE - 0.04)) * 1.0);
    this.saved = null;
  }

  start() {
    if (!this.ready || !this.live) return;
    const v = this.view;
    if (!this.saved) {
      this.saved = { rot: v.stage.rotation.y, autoRotate: v.controls.autoRotate, autoTurn: v.autoTurn, fitted: v.walkSource().fitted, maxDist: v.controls.maxDistance };
      v.controls.maxDistance = 3000;   // the camera stays put while the model is far down the runway
      this.pos.set(0, 0, this.path.from); this.heading = 0; this.phase = 0; this.time = 0; this.turning = null; this.amp = 0;
      v.setWalkPerson(this.live);
    }
    v.autoTurn = false; v.controls.autoRotate = false;
    this.ending = false;
    this.playing = true;
    v.tickers.add(this.tick);
  }

  pause() { this.playing = false; this.view.tickers.delete(this.tick); }

  /** Eases the stride down to standing (about 0.8 s), then stops. */
  finish() {
    if (!this.saved || !this.playing) { this.stop(); return; }
    this.ending = true;
  }

  /** Back to standing where it was: the pose's person, its shapes (the cloth settles on them), no offset. */
  stop() {
    this.ending = false;
    this.pause();
    const v = this.view, s = this.saved;
    if (!s) return;
    v.stage.position.set(0, 0, 0);
    v.stage.rotation.y = s.rot;
    v.setWalkPerson(null);
    v.setLiveAvatar(s.fitted);
    v.autoTurn = s.autoTurn; v.controls.autoRotate = s.autoRotate; v.controls.maxDistance = s.maxDist;
    v.controls.target.set(0, v.controls.target.y, 0);
    v.camera.zoom = 1; v.camera.updateProjectionMatrix();
    this.saved = null;
  }

  dispose() {
    this.stop();
    this.dropKeys();
  }

  /** Advances the walk by dt seconds (also used to render a clip frame by frame). */
  step(dt: number) {
    if (!this.ready) return;
    this.time += dt;
    // ease in from standing (the cloth must not be hit by a whole stride at once) and out at the end
    this.amp = this.ending ? Math.max(0, this.amp - dt / 0.8) : Math.min(1, this.amp + dt / 1.0);
    if (this.ending && this.amp <= 0) { this.stop(); return; }
    this.phase = (this.phase + dt / CYCLE_S) % 1;
    // the path: forward along the heading; at an end of the runway a U-turn over one cycle
    const speed = (this.stride / CYCLE_S) * smooth(this.amp);
    if (!this.turning) {
      const fwd = Math.cos(this.heading) > 0;
      if ((fwd && this.pos.z > this.path.to) || (!fwd && this.pos.z < this.path.from)) this.turning = { from: this.heading, to: this.heading + Math.PI, t: 0 };
    }
    let k = 1;
    if (this.turning) {
      const tr = this.turning;
      tr.t = Math.min(1, tr.t + dt / (CYCLE_S * 1.2));
      this.heading = tr.from + (tr.to - tr.from) * smooth(tr.t);
      k = 0.35;   // slow down through the turn
      if (tr.t >= 1) { this.heading = tr.to % (2 * Math.PI); this.turning = null; }
    }
    this.pos.x += Math.sin(this.heading) * speed * k * dt;
    this.pos.z += Math.cos(this.heading) * speed * k * dt;
    this.apply();
  }

  /** Puts the body, its shapes and the stage at the current phase and place. */
  private apply() {
    const v = this.view, f = this.phase * KEYS, i = Math.floor(f) % KEYS, j = (i + 1) % KEYS, t = f - Math.floor(f);
    const A = this.keys[i], B = this.keys[j], S = this.stand!, r = smooth(this.amp);
    const wa = (1 - t) * r, wb = t * r, ws = 1 - r;
    for (const [name, b] of this.blend) {
      const geo = b.mesh.geometry, P = geo.getAttribute("position") as THREE.BufferAttribute, N = geo.getAttribute("normal") as THREE.BufferAttribute;
      const a = A.meshes.get(name), c = B.meshes.get(name), st = S.meshes.get(name);
      if (b.lerp && a && c && st) {
        const p = P.array as Float32Array, n = N.array as Float32Array, pa = a.pos, pb = c.pos, ps = st.pos, na = a.nrm, nb = c.nrm, ns = st.nrm;
        for (let q = 0; q < p.length; q++) { p[q] = pa[q] * wa + pb[q] * wb + ps[q] * ws; n[q] = na[q] * wa + nb[q] * wb + ns[q] * ws; }
        P.needsUpdate = true; N.needsUpdate = true;
        geo.computeBoundingSphere();
      } else {
        const near = (r < 0.5 ? st : t < 0.5 ? a : c) ?? a ?? c;
        if (near && b.mesh.geometry !== near.geo) b.mesh.geometry = near.geo;
        b.mesh.visible = !!near;
      }
    }
    const drop = A.drop * wa + B.drop * wb + S.drop * ws;
    v.stage.position.set(this.pos.x, drop, this.pos.z);
    v.stage.rotation.y = this.heading;
    v.setLiveAvatar(lerpAvatar(S.fitted, lerpAvatar(A.fitted, B.fitted, t), r));
    if (this.follow) {
      this.look.set(this.pos.x, v.controls.target.y, this.pos.z);
      v.controls.target.lerp(this.look, 0.2);
      // a long lens: the model stays about the same size on screen all down the runway
      const zoom = Math.min(3, Math.max(1, v.camera.position.distanceTo(this.look) / 440));
      if (Math.abs(v.camera.zoom - zoom) > 0.002) { v.camera.zoom = zoom; v.camera.updateProjectionMatrix(); }
    }
  }

  private dropKeys() {
    const live = new Set<THREE.BufferGeometry>();
    this.live?.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) live.add(m.geometry); });
    for (const k of this.keys) for (const m of k.meshes.values()) if (!live.has(m.geo)) m.geo.dispose();
    if (this.live) {
      this.live.removeFromParent();
      this.live.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
    }
    if (this.stand) for (const m of this.stand.meshes.values()) if (!live.has(m.geo)) m.geo.dispose();
    this.keys = []; this.stand = null; this.live = null; this.blend.clear();
  }
}
