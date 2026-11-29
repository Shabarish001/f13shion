// The mannequin: a fixed size-M dress form built from simple shapes, 1 unit = 1 cm, y up, facing +z,
// wearer's left at +x. The same shapes drive the rendered mesh, the no-physics wrap (push-out) and the
// cloth collisions (task 3), so they are exported as plain geometry, not just a mesh.
import * as THREE from "three";
import type { Measurements } from "../contract";

export type V3 = [number, number, number];

/** Elliptic cross-section of the torso at height y, centred on (0, y, zc). */
export interface Section { y: number; a: number; b: number; zc: number }

/** Torso: a stack of elliptic sections, smoothly interpolated (Catmull-Rom) between them. */
export interface Loft { kind: "loft"; sections: Section[] }

/** Tapered capsule: segment a→b, radius ra at a and rb at b. */
export interface Capsule { kind: "capsule"; name: string; a: V3; b: V3; ra: number; rb: number }

export interface Avatar {
  torso: Loft;
  capsules: Capsule[];             // neck, upper arms, forearms
  /** Key landmarks the wrap uses. */
  neckPointY: number;              // height of the shoulder line at the side of the neck
  neckCenter: V3;                  // base of the neck, on its axis
  neckRadius: number;
  shoulderSlope: number;           // drop in y per cm out along the shoulder
  arms: { side: 1 | -1; joint: V3; dir: V3; up: V3; fwd: V3; length: number; radius: (t: number) => number }[];
  /** Legs (hip joint → knee → ankle) for skirts, dresses and trousers. */
  legs: { side: 1 | -1; hip: V3; knee: V3; ankle: V3; radius: (t: number) => number; length: number }[];
  waistY: number;
  hipY: number;
  crotchY: number;
  /** On a body fitted to a person: the head with its hair as an ellipsoid (centre, radii in cm), for a hood up. */
  head?: { c: V3; r: V3 };
  /** On a body fitted to a person: the ellipses that just hold both legs, below the crotch (the skirt envelope). */
  skirtEnv?: Section[];
}

const M_CHEST = 104;

/** Builds the size-M dress form from its measurements (grading.M). */
export type Body = "man" | "woman";

/** Builds the dress form: a man (size M, from grading.M) or a woman (bust, narrower waist and shoulders, hips). */
export function makeAvatar(m: Omit<Measurements, "size">, body: Body = "man", armDeg = 45): Avatar {
  const k = m.chest / M_CHEST;          // width scale
  const kn = m.neck / 40;
  const np = 150;                       // neck point height (cm above the floor)
  const s = (y: number, a: number, b: number, zc = 0): Section => ({ y, a: a * k, b: b * k, zc });
  const neckR = (m.neck / (2 * Math.PI)) * (body === "woman" ? 0.9 : 0.98);
  const sections: Section[] = body === "woman" ? [
    s(68.5, 10.5, 8.0),
    s(71, 17.0, 12.8),
    s(75, 19.0, 14.2),        // hips
    s(84, 18.6, 13.4),
    s(100, 14.4, 10.4),       // waist
    s(114, 15.6, 11.8),
    s(124, 17.6, 14.0),       // bust
    s(134, 17.4, 12.4),
    s(141.5, 17.6, 10.8),
    s(145.5, 15.6, 9.2),
    s(147.8, 11.8, 7.8),
    s(149.4, 8.0, 6.6, -0.3),
    { y: 150.6, a: neckR * 0.95 * kn, b: neckR * 0.92 * kn, zc: -0.5 },
  ] : [
    s(69, 10.5, 8.0),
    s(72, 16.5, 12.0),
    s(76, 18.0, 13.0),
    s(86, 17.8, 12.6),
    s(100, 16.2, 11.4),
    s(114, 17.2, 12.2),
    s(127, 19.0, 13.5),
    s(137, 19.6, 12.9),
    s(142.5, 19.4, 11.6),
    s(145.5, 17.6, 10.0),
    s(147.8, 13.2, 8.4),
    s(149.4, 9.0, 7.2, -0.3),
    { y: 150.6, a: neckR * 1.02 * kn, b: neckR * 0.98 * kn, zc: -0.5 },
  ];

  const neckCenter: V3 = [0, 149, -0.5];
  const capsules: Capsule[] = [
    { kind: "capsule", name: "neck", a: [0, 147, -0.5], b: [0, 162, -1.2], ra: neckR, rb: neckR * 0.95 },
  ];

  // Arms in an A pose, 45° out from the body (lower for the runway poses, encargo 10).
  const ang = (armDeg * Math.PI) / 180;
  const upperLen = 31, foreLen = 31;
  const clear = Math.max(0, (35 - armDeg) / 15) * 2.2 * k;
  const arms: Avatar["arms"] = [];
  for (const side of [1, -1] as const) {
    const joint: V3 = [side * ((body === "woman" ? 16.4 : 18.2) * k + clear), body === "woman" ? 140.4 : 141.0, 0];
    const dir: V3 = [side * Math.sin(ang), -Math.cos(ang), 0];
    const up: V3 = [side * Math.cos(ang), Math.sin(ang), 0];      // away from the body, perpendicular to dir
    const fwd: V3 = [0, 0, 1];
    const thin = body === "woman" ? 0.86 : 1;
    const rShoulder = 5.6 * k * thin, rElbow = 4.1 * k * thin, rWrist = (m.wrist / (2 * Math.PI)) * 0.98;
    const elbow = add(joint, scale(dir, upperLen));
    const wrist = add(elbow, scale(dir, foreLen));
    capsules.push({ kind: "capsule", name: side > 0 ? "upper_arm_left" : "upper_arm_right", a: joint, b: elbow, ra: rShoulder, rb: rElbow });
    capsules.push({ kind: "capsule", name: side > 0 ? "forearm_left" : "forearm_right", a: elbow, b: wrist, ra: rElbow, rb: rWrist });
    // Hand: a short flat-ish capsule past the wrist.
    capsules.push({ kind: "capsule", name: side > 0 ? "hand_left" : "hand_right", a: add(wrist, scale(dir, 2)), b: add(wrist, scale(dir, 10)), ra: rWrist * 1.05, rb: rWrist * 0.8 });
    const radius = (t: number) =>
      t <= upperLen ? lerp(rShoulder, rElbow, t / upperLen) : lerp(rElbow, rWrist, Math.min(1, (t - upperLen) / foreLen));
    arms.push({ side, joint, dir, up, fwd, length: upperLen + foreLen, radius });
  }

  // Legs, slightly apart, standing on the base.
  const legs: Avatar["legs"] = [];
  const hx = body === "woman" ? 9.0 : 9.6;   // thighs never overlap (the push-out would depend on their order)
  for (const side of [1, -1] as const) {
    // a relaxed stance: the feet a little apart, about hip width (Boris: "legs straight, at hip width")
    const hip: V3 = [side * hx * k, 74, 0.4], knee: V3 = [side * (hx + 1.5) * k, 44, 1.2], ankle: V3 = [side * (hx + 3.5) * k, 7.5, -0.5];
    const rT = (body === "woman" ? 7.4 : 7.6) * k, rK = 5.3 * k, rA = 3.5 * k;
    capsules.push({ kind: "capsule", name: side > 0 ? "thigh_left" : "thigh_right", a: hip, b: knee, ra: rT, rb: rK });
    capsules.push({ kind: "capsule", name: side > 0 ? "shin_left" : "shin_right", a: knee, b: ankle, ra: rK, rb: rA });
    capsules.push({ kind: "capsule", name: side > 0 ? "foot_left" : "foot_right", a: [ankle[0], 4, ankle[2] - 2], b: [ankle[0], 3.2, ankle[2] + 13], ra: 3.4, rb: 2.6 });
    const l1 = Math.hypot(...sub(knee, hip)), l2 = Math.hypot(...sub(ankle, knee));
    legs.push({ side, hip, knee, ankle, length: l1 + l2, radius: (t) => (t <= l1 ? lerp(rT, rK, t / l1) : lerp(rK, rA, Math.min(1, (t - l1) / l2))) });
  }

  return {
    legs, waistY: 100, hipY: body === "woman" ? 76 : 80, crotchY: 70,
    torso: { kind: "loft", sections },
    capsules,
    neckPointY: np,
    neckCenter,
    neckRadius: neckR,
    shoulderSlope: 0.285,
    arms,
  };
}

/**
 * The body a skirt sees: the two legs wrapped in one envelope (an elliptic section per height that holds both
 * legs, continuing the hips down to the ankles). A skirt then falls loose from the hips like a real one, instead
 * of wrapping each leg.
 */
export function skirtAvatar(av: Avatar): Avatar {
  if (!av.legs.length) return av;
  const above = av.torso.sections.filter((s) => s.y >= av.crotchY + 1);
  const hip = sectionAt(av.torso, av.hipY);
  const env: Section[] = [];
  // a person's own legs (fitAvatarToPerson): the skirt hangs over them, not over the wider leg shapes
  if (av.skirtEnv?.length) for (const e of av.skirtEnv) {
    let { a, b } = e;
    if (hip && e.y > av.crotchY - 12) { a = Math.max(a, hip.a * 0.92); b = Math.max(b, hip.b * 0.85); }
    env.unshift({ ...e, a, b });
  }
  if (!env.length) for (let y = av.crotchY; y >= 6; y -= 8) {
    let a = 0, b = 0, zc = 0;
    for (const l of av.legs) {
      const [u, v] = y > l.knee[1] ? [l.hip, l.knee] : [l.knee, l.ankle];
      const t = Math.max(0, Math.min(1, (y - u[1]) / (v[1] - u[1] || 1)));
      const x = u[0] + (v[0] - u[0]) * t, z = u[2] + (v[2] - u[2]) * t;
      const len = Math.hypot(...sub(l.knee, l.hip));
      const r = l.radius(y > l.knee[1] ? t * len : len + t * Math.hypot(...sub(l.ankle, l.knee)));
      // above the knee the envelope hugs the thighs (it was 2.6 cm wider and 5 cm deeper there: a straight crêpe skirt
      // stood off the legs like a barrel at the thighs and knees, Boris); below it there is room for the real calves
      // (the person's legs keep their own shape there, wider than the capsules, and bulge backwards)
      const calf = Math.max(0, Math.min(1, (l.knee[1] - 3 - y) / 10));
      a = Math.max(a, Math.abs(x) + r + 0.8 + 1.8 * calf); b = Math.max(b, r + 2 + 3 * calf); zc += (z - 1.5 * calf) / av.legs.length;
    }
    // never narrower than the hips just above the thighs part
    if (hip && y > av.crotchY - 12) { a = Math.max(a, hip.a * 0.92); b = Math.max(b, hip.b * 0.85); }
    env.push({ y, a, b, zc });
  }
  return {
    ...av,
    torso: { kind: "loft", sections: [...env.reverse(), ...above] },
    capsules: av.capsules.filter((c) => !/^(thigh|shin|foot)_/.test(c.name)),
  };
}

// ---------- shape queries ----------

/** Torso section at height y (Catmull-Rom between the sections), or null outside the torso. */
export function sectionAt(loft: Loft, y: number): Section | null {
  const S = loft.sections;
  if (y < S[0].y || y > S[S.length - 1].y) return null;
  let i = 0;
  while (i < S.length - 2 && y > S[i + 1].y) i++;
  const p0 = S[Math.max(0, i - 1)], p1 = S[i], p2 = S[i + 1], p3 = S[Math.min(S.length - 1, i + 2)];
  const t = (y - p1.y) / (p2.y - p1.y);
  const cr = (a: number, b: number, c: number, d: number) =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  return {
    y,
    a: Math.max(0.5, cr(p0.a, p1.a, p2.a, p3.a)),
    b: Math.max(0.5, cr(p0.b, p1.b, p2.b, p3.b)),
    zc: cr(p0.zc, p1.zc, p2.zc, p3.zc),
  };
}

function loftF(loft: Loft, x: number, y: number, z: number, margin: number): number | null {
  const s = sectionAt(loft, y);
  if (!s) return null;
  const A = s.a + margin, B = s.b + margin, dz = z - s.zc;
  return Math.sqrt((x / A) ** 2 + (dz / B) ** 2) - 1;
}

/**
 * Pushes p (in place) out of every avatar shape, plus `margin` cm. Returns true if it moved.
 * Torso: Newton steps along the gradient of the normalised elliptic radius, so shoulders support from above.
 */
export function pushOut(av: Avatar, p: THREE.Vector3 | { x: number; y: number; z: number }, margin: number): boolean {
  let moved = false;
  // torso
  for (let it = 0; it < 3; it++) {
    const f = loftF(av.torso, p.x, p.y, p.z, margin);
    if (f === null || f >= 0) break;
    const h = 0.05;
    let gx = ((loftF(av.torso, p.x + h, p.y, p.z, margin) ?? f) - (loftF(av.torso, p.x - h, p.y, p.z, margin) ?? f)) / (2 * h);
    let gy = ((loftF(av.torso, p.x, p.y + h, p.z, margin) ?? f) - (loftF(av.torso, p.x, p.y - h, p.z, margin) ?? f)) / (2 * h);
    let gz = ((loftF(av.torso, p.x, p.y, p.z + h, margin) ?? f) - (loftF(av.torso, p.x, p.y, p.z - h, margin) ?? f)) / (2 * h);
    let g2 = gx * gx + gy * gy + gz * gz;
    if (g2 < 1e-10) { gx = 0; gy = 0; gz = 1; g2 = 1; }
    const step = -f / g2;
    p.x += gx * step * 1.02; p.y += gy * step * 1.02; p.z += gz * step * 1.02;
    moved = true;
  }
  for (const c of av.capsules) {
    const ab = sub(c.b, c.a);
    const ap: V3 = [p.x - c.a[0], p.y - c.a[1], p.z - c.a[2]];
    const L2 = dot(ab, ab);
    const t = Math.max(0, Math.min(1, dot(ap, ab) / L2));
    const cx = c.a[0] + ab[0] * t, cy = c.a[1] + ab[1] * t, cz = c.a[2] + ab[2] * t;
    const r = lerp(c.ra, c.rb, t) + margin;
    let dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
    const d = Math.hypot(dx, dy, dz);
    if (d >= r) continue;
    if (d < 1e-6) { dx = 0; dy = 0; dz = 1; } else { dx /= d; dy /= d; dz /= d; }
    p.x = cx + dx * r; p.y = cy + dy * r; p.z = cz + dz * r;
    moved = true;
  }
  return moved;
}

// ---------- rendered mesh ----------

export function avatarMesh(av: Avatar): THREE.Group {
  const g = new THREE.Group();
  g.name = "avatar";
  const mat = new THREE.MeshStandardMaterial({ color: 0xdcd7cf, roughness: 0.95, metalness: 0 });   // matte, neutral: never competes with the garment

  // Torso loft as a lathe-like surface of elliptic rings.
  const S = av.torso.sections;
  const y0 = S[0].y, y1 = S[S.length - 1].y;
  const rings = 80, segs = 48;
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const y = y0 + ((y1 - y0) * i) / rings;
    const s = sectionAt(av.torso, y)!;
    for (let j = 0; j <= segs; j++) {
      const th = (j / segs) * Math.PI * 2;
      pos.push(Math.sin(th) * s.a, y, s.zc + Math.cos(th) * s.b);
    }
  }
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j, b = a + segs + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  tg.setIndex(idx);
  tg.computeVertexNormals();
  g.add(new THREE.Mesh(tg, mat));
  // bottom cap
  const sb = S[0];
  const cap = new THREE.Mesh(new THREE.CircleGeometry(1, 48), mat);
  cap.scale.set(sb.a, sb.b, 1);
  cap.rotation.x = Math.PI / 2;
  cap.position.set(0, sb.y, sb.zc);
  g.add(cap);

  for (const c of av.capsules) g.add(taperedCapsule(c, mat));

  // Base under the feet (the legs stand on it).
  const metal = new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 0.4, metalness: 0.6 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(26, 28, 1.2, 64), metal);
  base.position.set(0, 0.6, 0);
  g.add(base);
  // neck cap
  const top = av.capsules[0];
  const nc = new THREE.Mesh(new THREE.CylinderGeometry(top.rb, top.rb, 0.4, 32), new THREE.MeshStandardMaterial({ color: 0x6b5f52, roughness: 0.7 }));
  nc.position.set(top.b[0], top.b[1] + top.rb * 0.2, top.b[2]);
  g.add(nc);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

function taperedCapsule(c: Capsule, mat: THREE.Material): THREE.Mesh {
  const a = new THREE.Vector3(...c.a), b = new THREE.Vector3(...c.b);
  const len = a.distanceTo(b);
  // A lathe profile: hemisphere ra, cone, hemisphere rb, along +y, then oriented a→b.
  const pts: THREE.Vector2[] = [];
  const n = 10;
  for (let i = 0; i <= n; i++) { const t = -Math.PI / 2 + (i / n) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.cos(t) * c.ra, Math.sin(t) * c.ra)); }
  for (let i = 0; i <= n; i++) { const t = (i / n) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.cos(t) * c.rb, len + Math.sin(t) * c.rb)); }
  const geo = new THREE.LatheGeometry(pts, 32);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}

// ---------- small vector helpers ----------
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------- fast collider for the cloth (same shapes, tabulated) ----------

/** Returns collide(P, k): pushes the point at P[k..k+2] out of the mannequin (+margin), true if it moved. */
const CROTCH_FLOOR = 6;     // cm at the bottom of the torso over which it narrows (the crotch)

/** Pushes point k out of the body. Returns 0 (free), 1 (touching) or 2 (pinched between two capsules: the thighs
 *  at the crotch, an arm on the side; one push lands it in the other, so the caller stops it instead). */
export function makeCollider(av: Avatar, margin: number): (P: Float32Array, k: number) => number {
  const S = av.torso.sections;
  const y0 = S[0].y, y1 = S[S.length - 1].y, dy = 0.25;
  const N = Math.ceil((y1 - y0) / dy) + 1;
  const A = new Float32Array(N), B = new Float32Array(N), Z = new Float32Array(N);
  let maxA = 0, maxB = 0;
  for (let i = 0; i < N; i++) {
    const s = sectionAt(av.torso, Math.min(y1, y0 + i * dy))!;
    A[i] = s.a + margin; B[i] = s.b + margin; Z[i] = s.zc;
    maxA = Math.max(maxA, A[i]); maxB = Math.max(maxB, B[i]);
  }
  const caps = av.capsules.map((c) => {
    const ab = sub(c.b, c.a);
    const r = Math.max(c.ra, c.rb) + margin;
    return {
      ax: c.a[0], ay: c.a[1], az: c.a[2], bx: ab[0], by: ab[1], bz: ab[2], inv: 1 / dot(ab, ab), ra: c.ra + margin, rb: c.rb + margin,
      lo: [Math.min(c.a[0], c.b[0]) - r, Math.min(c.a[1], c.b[1]) - r, Math.min(c.a[2], c.b[2]) - r],
      hi: [Math.max(c.a[0], c.b[0]) + r, Math.max(c.a[1], c.b[1]) + r, Math.max(c.a[2], c.b[2]) + r],
    };
  });
  const sample = (y: number) => {
    const f = Math.max(0, Math.min(N - 1.001, (y - y0) / dy));
    const i = f | 0, t = f - i;
    return [A[i] + (A[i + 1] - A[i]) * t, B[i] + (B[i + 1] - B[i]) * t, Z[i] + (Z[i + 1] - Z[i]) * t, (A[i + 1] - A[i]) / dy, (B[i + 1] - B[i]) / dy];
  };
  return (P, k) => {
    let moved = false;
    let x = P[k], y = P[k + 1], z = P[k + 2];
    if (y >= y0 && y <= y1 && Math.abs(x) < maxA && Math.abs(z) < maxB + 2) {
      // the bottom of the torso (the crotch) narrows over CROTCH_FLOOR cm: with a full-size cut-off ellipse there,
      // a trouser crotch pulled up by its seams was pushed sideways, up or down by turns and flipped 2-3 cm every
      // substep (1,600-1,900 cm/s, never settling). The thighs still hold it; the visible body sits inside.
      for (let it = 0; it < 3; it++) {
        const [a0, b0, zc, da0, db0] = sample(y);
        // tapered, not cut: the section shrinks smoothly into the crotch, so there is no edge to flip across
        const tq = Math.min(1, (y - y0) / CROTCH_FLOOR), sh = 0.05 + 0.95 * tq * tq * (3 - 2 * tq);
        const a = a0 * sh, b = b0 * sh, da = da0 * sh, db = db0 * sh;
        const dz = z - zc;
        const q = Math.sqrt((x / a) ** 2 + (dz / b) ** 2);
        if (q >= 1) break;
        if (q < 1e-6) { z = zc + b; moved = true; break; }
        const gx = x / (a * a * q), gz = dz / (b * b * q);
        const gy = -((x * x * da) / (a * a * a) + (dz * dz * db) / (b * b * b)) / q;
        const g2 = gx * gx + gy * gy + gz * gz;
        const s = ((1 - q) / g2) * 1.02;
        x += gx * s; y += gy * s; z += gz * s;
        if (y < y0 || y > y1) break;
        moved = true;
      }
    }
    // the torso counts as one part: a point pushed out of it and then out of an arm hanging against it (arms
    // down) is pinched between the two, like one between the thighs
    let hits = moved ? 1 : 0;
    for (const c of caps) {
      if (x < c.lo[0] || y < c.lo[1] || z < c.lo[2] || x > c.hi[0] || y > c.hi[1] || z > c.hi[2]) continue;
      const px = x - c.ax, py = y - c.ay, pz = z - c.az;
      const t = Math.max(0, Math.min(1, (px * c.bx + py * c.by + pz * c.bz) * c.inv));
      const cx = c.ax + c.bx * t, cy = c.ay + c.by * t, cz = c.az + c.bz * t;
      const r = c.ra + (c.rb - c.ra) * t;
      let dx = x - cx, dy2 = y - cy, dz = z - cz;
      const d = Math.sqrt(dx * dx + dy2 * dy2 + dz * dz);
      if (d >= r) continue;
      if (d < 1e-6) { dx = 0; dy2 = 0; dz = 1; } else { dx /= d; dy2 /= d; dz /= d; }
      x = cx + dx * r; y = cy + dy2 * r; z = cz + dz * r;
      moved = true; hits++;
    }
    if (moved) { P[k] = x; P[k + 1] = y; P[k + 2] = z; }
    return hits > 1 ? 2 : moved ? 1 : 0;
  };
}

/**
 * Pulls p (in place) back to at most `maxGap` cm off the body, measured from the nearest part (torso, neck or
 * an arm). A hand-dragged spike in a pattern then lies on the body instead of standing out like a wing.
 */
export function pullIn(av: Avatar, p: { x: number; y: number; z: number }, maxGap: number): boolean {
  // distance to the torso surface (approximate, along the normalised radius)
  let best = Infinity, fix: (() => void) | null = null;
  const s = sectionAt(av.torso, p.y);
  if (s) {
    const dz = p.z - s.zc;
    const q = Math.sqrt((p.x / s.a) ** 2 + (dz / s.b) ** 2);
    const d = (q - 1) * Math.sqrt(s.a * s.b);
    if (d < best) {
      best = d;
      fix = () => {
        const A = s.a + maxGap, B = s.b + maxGap, qq = Math.sqrt((p.x / A) ** 2 + (dz / B) ** 2);
        if (qq > 1) { p.x /= qq; p.z = s.zc + dz / qq; }
      };
    }
  }
  for (const c of av.capsules) {
    const ab = sub(c.b, c.a);
    const t = Math.max(0, Math.min(1, ((p.x - c.a[0]) * ab[0] + (p.y - c.a[1]) * ab[1] + (p.z - c.a[2]) * ab[2]) / dot(ab, ab)));
    const cx = c.a[0] + ab[0] * t, cy = c.a[1] + ab[1] * t, cz = c.a[2] + ab[2] * t;
    const r = lerp(c.ra, c.rb, t);
    const L = Math.hypot(p.x - cx, p.y - cy, p.z - cz);
    const d = L - r;
    if (d < best) {
      best = d;
      fix = () => { const k = (r + maxGap) / L; p.x = cx + (p.x - cx) * k; p.y = cy + (p.y - cy) * k; p.z = cz + (p.z - cz) * k; };
    }
  }
  if (best > maxGap && fix) { fix(); return true; }
  return false;
}
