// Buttons in 3D, from B's construction marks (pieceMarks in src/pattern/marks.ts): where the pattern has a
// buttonhole on the top layer (the left front's placket, a button-down collar's points) a button shows through
// it; cuffs get theirs at the underlap end. No marks, no buttons: a pullover or zipped front has none.
// Each button is fixed once in a triangle of its piece's flat mesh and follows the cloth every frame.
import * as THREE from "three";
import type { Piece, Seam, Spec } from "../contract";
import { pieceMarks } from "../pattern/marks";
import type { PieceObject } from "./scene";

const R = 0.55;          // button radius, cm (1.1 cm across)
const LIFT = 0.18;       // cm off the cloth
const SLIT = 1.5;        // buttonhole length, cm

interface Anchor { obj: PieceObject; tri: [number, number, number]; w: [number, number, number]; tan: [number, number, number]; tw: [number, number, number]; vertical: boolean }

export class Buttons {
  readonly group = new THREE.Group();
  private anchors: Anchor[] = [];
  private buttons: THREE.InstancedMesh;
  private slits: THREE.InstancedMesh;

  constructor(objs: Map<string, PieceObject>, pieces: Piece[], seams: Seam[], spec: Spec) {
    const shown = new Map([...objs].filter(([, o]) => o.mesh.visible));
    let marks: ReturnType<typeof pieceMarks>;
    try { marks = pieceMarks(pieces, seams, spec.collar, spec.features?.closure, spec.cuff); }
    catch (e) { console.warn("[3d] pieceMarks failed: no buttons", e); marks = new Map(); }
    for (const [id, list] of marks) {
      const o = shown.get(id);
      if (!o) continue;
      // a closed button shows where its buttonhole is (front, stand, collar points, waistband); the cuffs' own
      // buttons sit at their underlap end with no hole on the same piece
      for (const m of list) {
        if (m.kind === "hole") this.add(o, m.x, m.y, m.vertical);
        else if (m.kind === "button" && o.piece.pattern === "cuff") this.add(o, m.x, m.y, false);
      }
    }
    // cuffs the pattern gives no buttons (no sleeve placket drafted): one (barrel-1) or two (barrel-2), none for
    // french (cufflinks)
    if (spec.cuff !== "french" && spec.cuff !== "none") {
      for (const o of shown.values()) {
        if (o.piece.pattern !== "cuff" || marks.get(o.piece.id)?.some((m) => m.kind === "button")) continue;
        const [x0, y0, x1, y1] = o.piece.bbox;
        const xb = o.piece.side === "right" ? x1 - 1.6 : x0 + 1.6;
        const n = spec.cuff === "barrel-2" ? 2 : 1;
        for (let i = 1; i <= n; i++) this.add(o, xb, y0 + ((y1 - y0) * i) / (n + 1), false);
      }
    }
    const n = Math.max(1, this.anchors.length);
    this.buttons = new THREE.InstancedMesh(buttonGeometry(), buttonMaterials(), n);
    this.slits = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.05, 0.14), new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: 0.8 }), n);
    for (const m of [this.buttons, this.slits]) { m.count = this.anchors.length; m.castShadow = true; m.raycast = () => {}; this.group.add(m); }
    this.update();
  }

  get count() { return this.anchors.length; }

  private add(o: PieceObject, x: number, y: number, vertical: boolean) {
    const a = locate(o, x, y), b = locate(o, vertical ? x : x + 0.5, vertical ? y + 0.5 : y);
    if (!a || !b) return;
    this.anchors.push({ obj: o, tri: a.t, w: a.w, tan: b.t, tw: b.w, vertical });
  }

  /** Re-places every button on the current cloth (after positions and normals are final). */
  update() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3(), x = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0), basis = new THREE.Matrix4();
    this.anchors.forEach((a, i) => {
      const P = (a.obj.mesh.geometry.getAttribute("position") as THREE.BufferAttribute).array as Float32Array;
      const N = (a.obj.mesh.geometry.getAttribute("normal") as THREE.BufferAttribute).array as Float32Array;
      bary(P, a.tri, a.w, p); bary(N, a.tri, a.w, n);
      bary(P, a.tan, a.tw, t);
      n.normalize();
      // outward: front faces were wound to look away from the body
      t.sub(p); t.addScaledVector(n, -t.dot(n)).normalize();           // slit direction along the cloth
      p.addScaledVector(n, LIFT);
      q.setFromUnitVectors(up, n);
      m.compose(p, q, s);
      this.buttons.setMatrixAt(i, m);
      x.crossVectors(n, t).normalize();
      basis.makeBasis(t, n, x);                                         // box x along the slit, y along the normal
      basis.setPosition(p.clone().addScaledVector(n, -LIFT + 0.03));
      basis.multiply(new THREE.Matrix4().makeScale(SLIT, 1, 1));
      this.slits.setMatrixAt(i, basis);
    });
    this.buttons.instanceMatrix.needsUpdate = true;
    this.slits.instanceMatrix.needsUpdate = true;
    this.buttons.computeBoundingSphere();
    this.slits.computeBoundingSphere();
  }

  dispose() {
    this.group.removeFromParent();
    for (const m of [this.buttons, this.slits]) {
      m.geometry.dispose();
      // the shared button face texture lives on (other views and the next rebuild use it)
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
      m.dispose();
    }
  }
}

function bary(A: Float32Array, t: [number, number, number], w: [number, number, number], out: THREE.Vector3) {
  out.set(0, 0, 0);
  for (let k = 0; k < 3; k++) out.x += A[3 * t[k]] * w[k], out.y += A[3 * t[k] + 1] * w[k], out.z += A[3 * t[k] + 2] * w[k];
  return out;
}

function locate(o: PieceObject, x: number, y: number): { t: [number, number, number]; w: [number, number, number] } | null {
  const f = o.flat.flat, T = o.flat.tris;
  let best: { t: [number, number, number]; w: [number, number, number] } | null = null, bestMin = -Infinity;
  for (let i = 0; i < T.length; i += 3) {
    const p = T[i], q = T[i + 1], r = T[i + 2];
    const ax = f[2 * p], ay = f[2 * p + 1], bx = f[2 * q], by = f[2 * q + 1], cx = f[2 * r], cy = f[2 * r + 1];
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-12) continue;
    const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
    const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
    const mn = Math.min(u, v, 1 - u - v);
    if (mn > bestMin) { bestMin = mn; best = { t: [p, q, r], w: [u, v, 1 - u - v] }; }
    if (mn >= 0) break;
  }
  return best && bestMin > -0.3 ? best : null;
}

/** A shirt button: a short disc, slightly domed rim, top face with four holes (canvas texture). */
function buttonGeometry(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(R, R * 0.96, 0.2, 24, 1);
}

let face: THREE.CanvasTexture | null = null;
function buttonMaterials(): THREE.Material[] {
  if (!face) {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    grad.addColorStop(0, "#f7f4ee"); grad.addColorStop(0.8, "#ebe5da"); grad.addColorStop(1, "#d6cfc2");
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "rgba(120,110,95,0.45)"; g.lineWidth = 6;
    g.beginPath(); g.arc(64, 64, 50, 0, Math.PI * 2); g.stroke();                 // the rim's inner edge
    g.fillStyle = "#6d655a";
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { g.beginPath(); g.arc(64 + dx * 15, 64 + dy * 15, 7.5, 0, Math.PI * 2); g.fill(); }
    face = new THREE.CanvasTexture(c);
    face.colorSpace = THREE.SRGBColorSpace;
  }
  const nacre = { color: 0xf3efe6, roughness: 0.3, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.25, sheen: 0.4 };
  return [
    new THREE.MeshPhysicalMaterial(nacre),                       // side
    new THREE.MeshPhysicalMaterial({ ...nacre, map: face }),    // top (outside)
    new THREE.MeshPhysicalMaterial(nacre),                       // bottom
  ];
}
