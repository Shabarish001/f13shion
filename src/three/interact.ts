// Hands on the 3D garment: pull the cloth with the mouse, see which piece is under the cursor.
// - Press on the garment and drag: the nearest cloth particle follows the pointer on a plane facing the camera
//   (at most MAX_PULL cm from where it was taken), the rest of the cloth follows with the physics; release and it
//   settles again. The camera does not orbit while pulling. Dragging empty space orbits as before, and with the
//   physics off (or on a piece that is not simulated, like the interfaced collar) a drag always orbits.
// - Hover: the piece under the cursor glows softly and a small label names it ("Sleeve (left)").
import * as THREE from "three";
import type { Cloth } from "./cloth";
import { currentCloth } from "./physics";
import type { ShirtView } from "./scene";
import { pickSeamAt } from "./seams";
import { useSewing } from "./sewingView";

const MAX_PULL = 25;   // cm

export function attachInteraction(view: ShirtView, host: HTMLElement): () => void {
  const canvas = view.renderer.domElement;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const label = document.createElement("div");
  Object.assign(label.style, {
    position: "absolute", pointerEvents: "none", padding: "3px 8px", borderRadius: "6px", font: "12px/1.3 system-ui, sans-serif",
    background: "rgba(20, 20, 20, 0.78)", color: "#fff", whiteSpace: "nowrap", transform: "translate(12px, -28px)", display: "none", zIndex: "5",
  } satisfies Partial<CSSStyleDeclaration>);
  host.appendChild(label);

  const hitAt = (x: number, y: number) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, view.camera);
    const meshes = [...view.objects.values()].filter((o) => o.mesh.visible).map((o) => o.mesh);
    return ray.intersectObjects(meshes, false)[0] ?? null;
  };

  // ---- pulling ----
  let drag: { cloth: Cloth; particle: number; plane: THREE.Plane; origin: THREE.Vector3; pointer: number } | null = null;
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const cloth = currentCloth();
    if (!cloth || cloth.status === "failed") return;
    const hit = hitAt(e.clientX, e.clientY);
    if (!hit?.face) return;
    const pieceId = hit.object.userData.pieceId as string;
    const local = hit.object.worldToLocal(hit.point.clone());   // the mesh's positions are in its own frame
    // the corner of the hit triangle nearest the hit point
    const P = (hit.object as THREE.Mesh).geometry.getAttribute("position");
    const v = new THREE.Vector3();
    let best = Infinity, vi = -1;
    for (const k of [hit.face.a, hit.face.b, hit.face.c]) {
      const d = v.fromBufferAttribute(P, k).distanceToSquared(local);
      if (d < best) { best = d; vi = k; }
    }
    const particle = cloth.particleOf(pieceId, vi);
    if (particle < 0) return;   // not simulated: orbit as usual
    const origin = new THREE.Vector3().fromArray(cloth.pos, 3 * particle);
    const normal = view.camera.getWorldDirection(new THREE.Vector3()).negate();
    drag = { cloth, particle, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point), origin, pointer: e.pointerId };
    view.controls.enabled = false;   // OrbitControls listens after us on the same canvas: it ignores this press
    view.holdStill();
    canvas.setPointerCapture(e.pointerId);
    hover(null);
  };
  const target = new THREE.Vector3();
  const onMove = (e: PointerEvent) => {
    if (drag && e.pointerId === drag.pointer) {
      // the cloth the drag started on: a rebuild under the pointer ends the drag (its particles are gone)
      const cloth = drag.cloth;
      if (currentCloth() !== cloth) { endDrag(); return; }
      const r = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, view.camera);
      if (!ray.ray.intersectPlane(drag.plane, target)) return;
      view.garment.worldToLocal(target);   // the cloth lives in the garment's frame (turned by a pose)
      const d = target.distanceTo(drag.origin);
      if (d > MAX_PULL) target.sub(drag.origin).multiplyScalar(MAX_PULL / d).add(drag.origin);
      cloth.setGrab(drag.particle, target.x, target.y, target.z);
      return;
    }
    if (e.buttons) { hover(null); return; }   // orbiting
    queueHover(e.clientX, e.clientY);
  };
  const endDrag = () => {
    if (!drag) return;
    if (canvas.hasPointerCapture(drag.pointer)) canvas.releasePointerCapture(drag.pointer);
    const was = drag.cloth;
    drag = null;
    if (currentCloth() === was) was.release();
    view.controls.enabled = true;
  };
  const onUp = (e: PointerEvent) => { if (drag && e.pointerId === drag.pointer) endDrag(); };

  // ---- hover ----
  let hovered: string | null = null, hoveredSeam: string | null = null, pending: [number, number] | null = null, raf = 0;
  const setSeamHover = (id: string | null) => {
    if (id === hoveredSeam) return;
    hoveredSeam = id;
    if (useSewing.getState().hoveredId !== id) useSewing.setState({ hoveredId: id });
  };
  const hover = (id: string | null, x = 0, y = 0, seamId: string | null = null) => {
    if (id !== hovered) { hovered = id; view.setHovered(id); }
    setSeamHover(seamId);
    if (!id) { label.style.display = "none"; return; }
    const o = view.objects.get(id);
    const base = o ? pieceLabel(o.piece.name, o.piece.id) : id;
    label.textContent = seamId ? `${base} · ${seamId.replace(/_/g, " ")}` : base;
    const r = host.getBoundingClientRect();
    label.style.left = `${x - r.left}px`; label.style.top = `${y - r.top}px`;
    label.style.display = "block";
  };
  const queueHover = (x: number, y: number) => {
    pending = [x, y];
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!pending || drag) return;
      const [px, py] = pending;
      const hit = hitAt(px, py);
      const pieceId = (hit?.object.userData.pieceId as string | undefined) ?? null;
      let seamId: string | null = null;
      if (hit?.uv && pieceId) {
        const o = view.objects.get(pieceId);
        if (o) {
          const [x0, y0, x1, y1] = o.piece.bbox;
          const seam = pickSeamAt(o.piece, view.seams, x0 + hit.uv.x * (x1 - x0), y0 + (1 - hit.uv.y) * (y1 - y0));
          seamId = seam?.id ?? null;
        }
      }
      hover(pieceId, px, py, seamId);
    });
  };
  const onLeave = () => { pending = null; hover(null); };

  canvas.addEventListener("pointerdown", onDown, { capture: true });
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("pointerleave", onLeave);
  return () => {
    endDrag();
    cancelAnimationFrame(raf);
    setSeamHover(null);
    canvas.removeEventListener("pointerdown", onDown, { capture: true });
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerup", onUp);
    canvas.removeEventListener("pointercancel", onUp);
    canvas.removeEventListener("pointerleave", onLeave);
    label.remove();
  };
}

/** "sleeve_left" or "Sleeve left" → "Sleeve (left)". */
export function pieceLabel(name: string, id: string): string {
  const s = (name || id).replace(/_/g, " ").trim();
  const m = /^(.*?)[\s(]+(left|right)\)?$/i.exec(s);
  const base = m ? m[1] : s;
  const cap = base.charAt(0).toUpperCase() + base.slice(1);
  return m ? `${cap} (${m[2].toLowerCase()})` : cap;
}
