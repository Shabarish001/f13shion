// Paint a mark on the 3D garment, and draw the marks on the cloth.
//   - right button + drag on the garment, or (MARK mode) left button + drag, or (touch) press and hold ~0.45 s then
//     drag: a brush paints the cloth under the pointer; dabs are kept in piece cm (markState.ts).
//   - each marked piece gets an overlay mesh that shares the cloth's position buffer, with the triangles under the
//     brush: it rides on the drape, the pose and the orbit, and is rebuilt when the pattern is.
// Listens on the canvas's parent in the capture phase, so the orbit (OrbitControls) and the cloth pull
// (src/three/interact.ts) never see a press that paints. Nothing in src/three changes.
import * as THREE from "three";
import type { ShirtView, PieceObject } from "../three/scene";
import { pickPoint } from "../agent/comments3dState";
import { addDab, addDabR, beginMark, endMark, markUi, useMark, zonesNow, FLASH_MS, type Dab } from "./markState";

const HOLD_MS = 450;
export const MARK_COLOR = new THREE.Color(0xe0218a);
const REC_COLOR = new THREE.Color(0xff9a1f);
const FLASH_COLOR = new THREE.Color(0x22c55e);

export function attachPaint(view: ShirtView): () => void {
  const canvas = view.renderer.domElement;
  const host = canvas.parentElement ?? canvas;
  let painting: { pointer: number; lx: number; ly: number; x0: number; y0: number } | null = null;
  let hold: { pointer: number; x: number; y: number; timer: number } | null = null;

  const dabAt = (x: number, y: number) => {
    const p = pickPoint(view, x, y);
    if (p) addDab(p.pieceId, p.x, p.y);
    return !!p;
  };
  const start = (e: { pointerId: number; clientX: number; clientY: number }) => {
    beginMark("3d");
    const x = e.clientX, y = e.clientY;
    useMark.setState((st) => ({ mark: st.mark && { ...st.mark, rect: { x0: x, y0: y, x1: x, y1: y } } }));
    painting = { pointer: e.pointerId, lx: x, ly: y, x0: x, y0: y };
    view.controls.enabled = false;
    view.holdStill();
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    return true;
  };

  /** Everything of the garment the box covers: rays on a grid over it, each hit a dab (visible cloth only). */
  const fillBox = (x0: number, y0: number, x1: number, y1: number) => {
    const w = x1 - x0, h = y1 - y0;
    if (w < 6 && h < 6) { dabAt((x0 + x1) / 2, (y0 + y1) / 2); return; }
    const step = Math.max(5, Math.sqrt((w * h) / 450));
    // cm per screen px at the garment, so neighbouring dabs overlap
    const r = view.renderer.domElement.getBoundingClientRect();
    const dist = view.camera.position.distanceTo(view.controls.target);
    const cmPerPx = (2 * dist * Math.tan((view.camera.fov * Math.PI) / 360)) / r.height;
    const rad = Math.max(1.6, step * cmPerPx * 0.8);
    for (let y = y0 + step / 2; y <= y1; y += step) for (let x = x0 + step / 2; x <= x1; x += step) {
      const p = pickPoint(view, x, y);
      if (p) addDabR(p.pieceId, p.x, p.y, rad);
    }
  };
  const onDown = (e: PointerEvent) => {
    if (painting) return;
    const paintsNow = e.button === 2 || (markUi().mode && e.button === 0 && e.pointerType !== "touch");
    if (paintsNow) {
      if (e.button !== 2 && !pickPoint(view, e.clientX, e.clientY)) return;   // MARK + drag on empty space: orbit as usual
      e.stopPropagation(); e.preventDefault();
      start(e);
      return;
    }
    if (e.pointerType === "touch" && e.isPrimary) {
      // press and hold on the cloth, then drag
      if (!pickPoint(view, e.clientX, e.clientY)) return;
      if (markUi().mode) { e.stopPropagation(); e.preventDefault(); start(e); return; }
      const h = { pointer: e.pointerId, x: e.clientX, y: e.clientY, timer: 0 };
      h.timer = window.setTimeout(() => {
        if (hold !== h) return;
        hold = null;
        window.removeEventListener("pointermove", onHoldMove, true);
        if (start({ pointerId: h.pointer, clientX: h.x, clientY: h.y })) navigator.vibrate?.(12);
      }, HOLD_MS);
      hold = h;
      window.addEventListener("pointermove", onHoldMove, true);
    }
  };
  const onHoldMove = (e: PointerEvent) => {
    if (!hold || e.pointerId !== hold.pointer) return;
    if (Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) cancelHold();   // moved first: it was an orbit
    else { hold.x = e.clientX; hold.y = e.clientY; }
  };
  const cancelHold = () => {
    if (!hold) return;
    clearTimeout(hold.timer);
    hold = null;
    window.removeEventListener("pointermove", onHoldMove, true);
  };
  const onMove = (e: PointerEvent) => {
    if (!painting || e.pointerId !== painting.pointer) return;
    e.stopPropagation(); e.preventDefault();
    painting.lx = e.clientX; painting.ly = e.clientY;
    const { x0, y0 } = painting, x = e.clientX, y = e.clientY;
    useMark.setState((st) => ({ mark: st.mark && { ...st.mark, rect: { x0: Math.min(x0, x), y0: Math.min(y0, y), x1: Math.max(x0, x), y1: Math.max(y0, y) } } }));
  };
  const onUp = (e: PointerEvent) => {
    if (!painting || e.pointerId !== painting.pointer) return;
    const { x0: sx, y0: sy } = painting, x = e.clientX, y = e.clientY;
    painting = null;
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onUp, true);
    view.controls.enabled = true;
    const box = { x0: Math.min(sx, x), y0: Math.min(sy, y), x1: Math.max(sx, x), y1: Math.max(sy, y) };
    fillBox(box.x0, box.y0, box.x1, box.y1);
    // after the 3D's own click handler (a short drag would select one piece): the mark lights all of its pieces
    setTimeout(() => endMark(box.x1, box.y0), 0);
  };
  const onTouchUp = (e: PointerEvent) => { if (hold && e.pointerId === hold.pointer) cancelHold(); };
  const onContext = (e: Event) => { if (painting || e.target === canvas) e.preventDefault(); };

  host.addEventListener("pointerdown", onDown, true);
  window.addEventListener("pointerup", onTouchUp, true);
  window.addEventListener("pointercancel", onTouchUp, true);
  host.addEventListener("contextmenu", onContext, true);

  // ---------- the marks on the cloth ----------
  const overlays = new Map<string, { mesh: THREE.Mesh; key: unknown[] }>();
  const mats = { mark: mat(MARK_COLOR, 0.38), rec: mat(REC_COLOR, 0.45), flash: mat(FLASH_COLOR, 0.6) };
  let raf = 0;
  const tick = () => {
    raf = requestAnimationFrame(tick);
    const s = markUi();
    const zones = zonesNow(s);
    const seen = new Set<string>();
    for (const z of zones) {
      const per = new Map<string, Dab[]>();
      for (const d of z.dabs) (per.get(d.pieceId) ?? per.set(d.pieceId, []).get(d.pieceId)!).push(d);
      for (const [pieceId, dabs] of per) {
        const o = view.objects.get(pieceId);
        if (!o || !o.mesh.visible) continue;
        const id = `${z.kind}:${pieceId}`;
        seen.add(id);
        const pos = o.mesh.geometry.getAttribute("position");
        const key = [dabs.length, z.dabs, o.flat, o.mesh, pos];
        const cur = overlays.get(id);
        if (cur && cur.key.every((k, i) => k === key[i])) continue;
        if (cur) drop(cur.mesh);
        const mesh = overlayFor(o, dabs, mats[z.kind]);
        if (mesh) overlays.set(id, { mesh, key }); else overlays.delete(id);
      }
    }
    for (const [id, o] of overlays) if (!seen.has(id)) { drop(o.mesh); overlays.delete(id); }
    // the applied zone flashes (two soft pulses that fade), then goes
    const left = s.flashUntil - performance.now();
    if (left > 0) {
      const t = 1 - left / FLASH_MS;
      mats.flash.opacity = 0.8 * (1 - t * t) * (0.75 + 0.25 * Math.cos(t * Math.PI * 4));
    }
  };
  tick();

  return () => {
    cancelAnimationFrame(raf);
    cancelHold();
    host.removeEventListener("pointerdown", onDown, true);
    window.removeEventListener("pointerup", onTouchUp, true);
    window.removeEventListener("pointercancel", onTouchUp, true);
    host.removeEventListener("contextmenu", onContext, true);
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onUp, true);
    for (const o of overlays.values()) drop(o.mesh);
    for (const m of Object.values(mats)) m.dispose();
    if (painting) view.controls.enabled = true;
  };
}

function mat(color: THREE.Color, opacity: number) {
  return new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
}

function drop(mesh: THREE.Mesh) {
  mesh.removeFromParent();
  mesh.geometry.deleteAttribute("position");   // the cloth's own buffer: dispose only the overlay's index
  mesh.geometry.dispose();
}

/** The triangles of a piece under its dabs, as a mesh on the cloth's own vertices. */
function overlayFor(o: PieceObject, dabs: Dab[], material: THREE.Material): THREE.Mesh | null {
  const f = o.flat.flat, tris = o.flat.tris;
  const nv = f.length / 2;
  const on = new Uint8Array(nv);
  for (let i = 0; i < nv; i++) {
    const x = f[2 * i], y = f[2 * i + 1];
    for (const d of dabs) if ((x - d.x) ** 2 + (y - d.y) ** 2 <= d.r * d.r) { on[i] = 1; break; }
  }
  const idx: number[] = [];
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    if (on[a] + on[b] + on[c] >= 2) idx.push(a, b, c);
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", o.mesh.geometry.getAttribute("position"));
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, material);
  mesh.renderOrder = 8;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.userData.mark = true;
  o.mesh.add(mesh);
  return mesh;
}
